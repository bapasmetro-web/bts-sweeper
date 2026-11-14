"""RF Telemetry & BTS Sector Sweeping API regression tests"""
import io
import json
import os
import uuid

import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"

_mongo = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREATED = {"devices": [], "client_ids": [], "towers": []}


def rec(**kw):
    base = dict(client_id=f"TEST_{uuid.uuid4()}", ts="2026-01-10T10:00:00+00:00", lat=-6.1754, lng=106.8272,
                gps_accuracy=8, rat="LTE", mcc=510, mnc=10, lac=10201, cid=51201, pci=101, band=3,
                earfcn=1850, rsrp=-90, rsrq=-10, sinr=12, source="TEST")
    base.update(kw)
    CREATED["client_ids"].append(base["client_id"])
    return base


@pytest.fixture(scope="session", autouse=True)
def cleanup():
    yield
    if CREATED["client_ids"]:
        _mongo.telemetry.delete_many({"client_id": {"$in": CREATED["client_ids"]}})
    for did in CREATED["devices"]:
        _mongo.telemetry.delete_many({"device_id": did, "source": "import"})
        _mongo.location_history.delete_many({"device_id": did})
        _mongo.devices.delete_one({"id": did})
    for t in CREATED["towers"]:
        _mongo.towers.delete_one(t)


@pytest.fixture(scope="session")
def device():
    r = requests.post(f"{API}/devices/register", json={"name": "TEST_unit_pytest"})
    assert r.status_code == 200, r.text
    d = r.json()
    CREATED["devices"].append(d["device_id"])
    return d


def auth(d):
    return {"Authorization": f"Bearer {d['token']}"}


# Health / meta
def test_root_and_operators():
    assert requests.get(f"{API}/").json()["status"] == "ok"
    ops = requests.get(f"{API}/operators").json()
    assert ops["mcc"] == 510 and "telkomsel" in ops["operators"]


# Device registration
def test_register_device(device):
    assert device["name"] == "TEST_unit_pytest"
    assert len(device["token"]) > 20 and device["device_id"]
    me = requests.get(f"{API}/devices/me", headers=auth(device))
    assert me.status_code == 200 and me.json()["id"] == device["device_id"] and "token" not in me.json()


def test_register_validation():
    assert requests.post(f"{API}/devices/register", json={"name": ""}).status_code == 422
    assert requests.post(f"{API}/devices/register", json={"name": "x" * 41}).status_code == 422


# Location -> team
def test_location_updates_team(device):
    r = requests.post(f"{API}/location", headers=auth(device),
                      json={"lat": -6.1754, "lng": 106.8272, "accuracy": 7, "mnc": 10, "rsrp": -88, "simulated": True})
    assert r.status_code == 200 and r.json()["ok"]
    team = requests.get(f"{API}/team").json()
    me = [t for t in team if t["id"] == device["device_id"]]
    assert me and me[0]["online"] is True and me[0]["last"]["operator"] == "telkomsel"
    assert all("token" not in t for t in team)


def test_location_requires_token():
    assert requests.post(f"{API}/location", json={"lat": 1, "lng": 1}).status_code == 401
    assert requests.post(f"{API}/location", json={"lat": 1, "lng": 1},
                         headers={"Authorization": "Bearer bogus"}).status_code == 401


# Telemetry batch + stable filter
def test_batch_filter_and_duplicates(device):
    good = rec()
    bad = [rec(mcc=999), rec(lac=0), rec(cid=0), rec(rsrp=-115), rec(sinr=-3), rec(gps_accuracy=26),
           rec(lat=0), rec(rsrp=None)]
    r = requests.post(f"{API}/telemetry/batch", headers=auth(device), json={"records": [good] + bad})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["accepted"] == 1 and j["inserted"] == 1 and j["duplicates"] == 0
    reasons = [x["reason"] for x in j["rejected"]]
    assert reasons == ["identitas_sel"] * 3 + ["kualitas_sinyal"] * 2 + ["akurasi_gps"] * 2 + ["kualitas_sinyal"]
    assert len(j["processed_ids"]) == 9
    # duplicate
    r2 = requests.post(f"{API}/telemetry/batch", headers=auth(device), json={"records": [good]}).json()
    assert r2["inserted"] == 0 and r2["duplicates"] == 1
    # boundary pass values
    edge = rec(rsrp=-114.9, sinr=-2.9, gps_accuracy=25)
    assert requests.post(f"{API}/telemetry/batch", headers=auth(device), json={"records": [edge]}).json()["inserted"] == 1


def test_batch_401():
    assert requests.post(f"{API}/telemetry/batch", json={"records": []}).status_code == 401


# Query / heatmap / export
def test_query_filters(device):
    cid = 51209
    r0 = rec(cid=cid, lac=10201, mnc=10)
    requests.post(f"{API}/telemetry/batch", headers=auth(device), json={"records": [r0]})
    docs = requests.get(f"{API}/telemetry", params={"lac": 10201, "cid": cid, "mnc": 10}).json()
    assert any(d["client_id"] == r0["client_id"] for d in docs)
    assert all(d["cid"] == cid and d["lac"] == 10201 for d in docs)
    assert all("_id" not in d for d in docs)
    dd = requests.get(f"{API}/telemetry", params={"device_id": device["device_id"]}).json()
    assert dd and all(d["device_id"] == device["device_id"] for d in dd)


def test_heatmap():
    h = requests.get(f"{API}/telemetry/heatmap", params={"mnc": 10}).json()
    assert isinstance(h, list) and h and set(h[0].keys()) <= {"lat", "lng", "rsrp", "mnc"}
    assert all(x["mnc"] == 10 for x in h)


@pytest.mark.parametrize("fmt,ct", [("csv", "text/csv"), ("json", "application/json"),
                                    ("kml", "application/vnd.google-earth.kml+xml")])
def test_export(device, fmt, ct):
    r = requests.get(f"{API}/telemetry/export", params={"format": fmt, "device_id": device["device_id"]})
    assert r.status_code == 200 and r.headers["content-type"].startswith(ct)
    assert f".{fmt}" in r.headers["content-disposition"]
    if fmt == "csv":
        assert r.text.startswith("ts,device_name,operator") and "TEST_unit_pytest" in r.text
    elif fmt == "json":
        assert len(r.json()) >= 1
    else:
        assert "<Placemark>" in r.text


def test_export_bad_format():
    assert requests.get(f"{API}/telemetry/export", params={"format": "xml"}).status_code == 422


# Telemetry import
def test_import_json_and_csv(device):
    rows = [rec(), rec(rsrp=-130)]
    f = {"file": ("t.json", io.BytesIO(json.dumps(rows).encode()), "application/json")}
    j = requests.post(f"{API}/telemetry/import", headers=auth(device), files=f).json()
    assert j == {"rows": 2, "inserted": 1, "rejected": 1}
    c = rec()
    csv_body = "client_id,ts,lat,lng,gps_accuracy,mcc,mnc,lac,cid,rsrp,sinr\n" \
               f"{c['client_id']},2026-01-10T10:00:00Z,-6.17,106.82,5,510,21,20310,61301,-95,5\n" \
               ",2026-01-10T10:00:00Z,-6.17,106.82,50,510,21,20310,61301,-95,5\n"
    f2 = {"file": ("t.csv", io.BytesIO(csv_body.encode()), "text/csv")}
    j2 = requests.post(f"{API}/telemetry/import", headers=auth(device), files=f2).json()
    assert j2 == {"rows": 2, "inserted": 1, "rejected": 1}
    assert requests.post(f"{API}/telemetry/import", files=f2).status_code == 401


def test_import_invalid_json(device):
    f = {"file": ("t.json", io.BytesIO(b"[{broken"), "application/json")}
    r = requests.post(f"{API}/telemetry/import", headers=auth(device), files=f)
    assert r.status_code in (400, 422), f"invalid JSON import returned {r.status_code}"


# Towers CLF v4
def test_tower_seed_exact_search():
    j = requests.get(f"{API}/towers/search", params={"lac": 10201, "cid": 51201}).json()
    assert len(j["exact"]) == 1
    t = j["exact"][0]
    assert t["mnc"] == 10 and t["azimuth"] == 0 and t["hbw"] == 65 and t["operator"] == "telkomsel"


def test_tower_nearby_search():
    j = requests.get(f"{API}/towers/search", params={"lat": -6.1754, "lng": 106.8272, "radius_km": 5}).json()
    assert len(j["nearby"]) >= 24
    d = [x["distance_km"] for x in j["nearby"]]
    assert d == sorted(d) and d[-1] <= 5
    j2 = requests.get(f"{API}/towers/search", params={"lac": 10201, "cid": 51201, "lat": -6.1754, "lng": 106.8272}).json()
    assert "distance_km" in j2["exact"][0]


def test_tower_eci_sibling_and_notfound():
    j = requests.get(f"{API}/towers/search", params={"lac": 10201, "cid": 51205}).json()
    assert j["exact"] and all(51200 <= x["cid"] < 51456 for x in j["exact"])
    nf = requests.get(f"{API}/towers/search", params={"lac": 1, "cid": 99}).json()
    assert nf == {"exact": [], "nearby": []}


def test_tower_import_clf():
    CREATED["towers"].append({"mcc": 510, "mnc": 99, "lac": 99901, "cid": 777001})
    body = ("// CLF v4 header\n"
            "51099;777001;99901;4;-6.2;106.8;-1;TEST site;4;TEST_lbl;90;25;60;7;3;TESTLOC\n"
            "garbage line\n"
            "51099;777002;99901;4;0;0;-1;zero coords\n")
    f = {"file": ("t.clf", io.BytesIO(body.encode()), "text/plain")}
    j = requests.post(f"{API}/towers/import", files=f).json()
    assert j["parsed"] == 1 and j["upserted"] == 1 and j["skipped"] == 3
    s = requests.get(f"{API}/towers/search", params={"mnc": 99, "lac": 99901, "cid": 777001}).json()
    assert s["exact"][0]["azimuth"] == 90 and s["exact"][0]["loc"] == "TESTLOC" and s["exact"][0]["label"] == "TEST_lbl"
