import asyncio
import csv
import io
import json
import logging
import math
import os
import secrets
import uuid
from contextlib import suppress
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import List, Optional

from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.responses import Response
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.errors import BulkWriteError
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]
logger = logging.getLogger(__name__)

INDEXES: dict[str, list[IndexModel]] = {
    "devices": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("token", ASCENDING)], name="token", unique=True),
        IndexModel([("updated_at", DESCENDING)], name="updated_desc"),
    ],
    "telemetry": [
        IndexModel([("client_id", ASCENDING)], name="client_id", unique=True),
        IndexModel([("ts", DESCENDING)], name="ts_desc"),
        IndexModel([("lac", ASCENDING), ("cid", ASCENDING)], name="lac_cid"),
        IndexModel([("mnc", ASCENDING)], name="mnc"),
        IndexModel([("device_id", ASCENDING), ("ts", DESCENDING)], name="device_ts"),
    ],
    "location_history": [
        IndexModel([("device_id", ASCENDING), ("ts", DESCENDING)], name="device_ts"),
    ],
    "towers": [
        IndexModel([("mcc", ASCENDING), ("mnc", ASCENDING), ("lac", ASCENDING), ("cid", ASCENDING)], name="cell_key", unique=True),
        IndexModel([("cid", ASCENDING)], name="cid"),
        IndexModel([("lat", ASCENDING), ("lng", ASCENDING)], name="latlng"),
    ],
}

OPERATORS = {
    "telkomsel": {"name": "Telkomsel", "mncs": [10], "color": "#E1142B"},
    "indosat": {"name": "Indosat Ooredoo Hutchison", "mncs": [1, 21, 89], "color": "#FFC400"},
    "xl": {"name": "XLSmart", "mncs": [11, 8], "color": "#0055A5"},
    "smartfren": {"name": "Smartfren", "mncs": [9, 28], "color": "#E6007E"},
}


def operator_key(mnc: Optional[int]) -> Optional[str]:
    for k, v in OPERATORS.items():
        if mnc in v["mncs"]:
            return k
    return None


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


api_router = APIRouter(prefix="/api")


# ---------------------------------------------------------------- models
class DeviceRegister(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class TelemetryRecord(BaseModel):
    client_id: str
    ts: str
    lat: float
    lng: float
    gps_accuracy: float
    speed: Optional[float] = None
    heading: Optional[float] = None
    battery: Optional[float] = None
    rat: Optional[str] = None
    mcc: int
    mnc: int
    lac: int
    cid: int
    pci: Optional[int] = None
    band: Optional[int] = None
    earfcn: Optional[int] = None
    rsrp: Optional[float] = None
    rsrq: Optional[float] = None
    rssi: Optional[float] = None
    sinr: Optional[float] = None
    rxlev: Optional[int] = None
    source: Optional[str] = None
    neighbors_count: Optional[int] = None


class TelemetryBatch(BaseModel):
    records: List[TelemetryRecord] = Field(max_length=1000)


class LocationUpdate(BaseModel):
    lat: float
    lng: float
    accuracy: Optional[float] = None
    speed: Optional[float] = None
    heading: Optional[float] = None
    battery: Optional[float] = None
    mnc: Optional[int] = None
    rsrp: Optional[float] = None
    simulated: bool = False


def is_stable(r: dict) -> Optional[str]:
    """Returns None when the record passes the stable-data filter, else the reason."""
    if r.get("mcc") != 510 or (r.get("lac") or 0) <= 0 or (r.get("cid") or 0) <= 0:
        return "identitas_sel"
    rsrp, sinr = r.get("rsrp"), r.get("sinr")
    if rsrp is None or sinr is None or rsrp <= -115 or sinr <= -3:
        return "kualitas_sinyal"
    acc = r.get("gps_accuracy")
    if acc is None or acc > 25 or (r.get("lat") or 0) == 0 or (r.get("lng") or 0) == 0:
        return "akurasi_gps"
    return None


# ---------------------------------------------------------------- auth
async def current_device(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Token perangkat diperlukan")
    token = authorization.split(" ", 1)[1].strip()
    dev = await db.devices.find_one({"token": token}, {"_id": 0})
    if not dev:
        raise HTTPException(401, "Token perangkat tidak valid")
    return dev


def public_device(d: dict) -> dict:
    out = {k: v for k, v in d.items() if k not in ("token", "_id")}
    upd = d.get("updated_at")
    online = False
    if upd:
        with suppress(Exception):
            online = datetime.now(timezone.utc) - datetime.fromisoformat(upd) < timedelta(minutes=2)
    out["online"] = online
    return out


# ---------------------------------------------------------------- routes
@api_router.get("/")
async def root():
    return {"service": "RF Telemetry & BTS Sector Sweeping", "status": "ok"}


@api_router.get("/operators")
async def operators():
    return {"mcc": 510, "operators": OPERATORS}


@api_router.post("/devices/register")
async def register_device(body: DeviceRegister):
    dev = {
        "id": str(uuid.uuid4()),
        "name": body.name.strip(),
        "token": secrets.token_urlsafe(32),
        "created_at": now_iso(),
        "updated_at": None,
        "last": None,
    }
    await db.devices.insert_one(dict(dev))
    return {"device_id": dev["id"], "token": dev["token"], "name": dev["name"]}


@api_router.get("/devices/me")
async def device_me(dev: dict = Depends(current_device)):
    return public_device(dev)


@api_router.post("/location")
async def update_location(body: LocationUpdate, dev: dict = Depends(current_device)):
    ts = now_iso()
    last = body.model_dump()
    last["operator"] = operator_key(body.mnc)
    last["ts"] = ts
    await db.devices.update_one({"id": dev["id"]}, {"$set": {"last": last, "updated_at": ts}})
    await db.location_history.insert_one({"device_id": dev["id"], **last})
    return {"ok": True, "ts": ts}


@api_router.get("/team")
async def team():
    docs = await db.devices.find({"last": {"$ne": None}}, {"_id": 0, "token": 0}).sort("updated_at", -1).to_list(200)
    return [public_device(d) for d in docs]


@api_router.post("/telemetry/batch")
async def telemetry_batch(body: TelemetryBatch, dev: dict = Depends(current_device)):
    accepted, rejected = [], []
    for rec in body.records:
        d = rec.model_dump()
        reason = is_stable(d)
        if reason:
            rejected.append({"client_id": rec.client_id, "reason": reason})
            continue
        d["device_id"] = dev["id"]
        d["device_name"] = dev["name"]
        d["operator"] = operator_key(d["mnc"])
        d["received_at"] = now_iso()
        accepted.append(d)
    inserted = 0
    if accepted:
        try:
            res = await db.telemetry.insert_many([dict(a) for a in accepted], ordered=False)
            inserted = len(res.inserted_ids)
        except BulkWriteError as e:
            inserted = e.details.get("nInserted", 0)
    return {
        "received": len(body.records),
        "accepted": len(accepted),
        "inserted": inserted,
        "duplicates": len(accepted) - inserted,
        "rejected": rejected,
        # client may delete everything it sent: accepted are stored, rejected will never pass
        "processed_ids": [r.client_id for r in body.records],
    }


def telemetry_query(lac, cid, mnc, device_id):
    q = {}
    if lac is not None:
        q["lac"] = lac
    if cid is not None:
        q["cid"] = cid
    if mnc is not None:
        q["mnc"] = mnc
    if device_id:
        q["device_id"] = device_id
    return q


@api_router.get("/telemetry")
async def list_telemetry(
    lac: Optional[int] = None,
    cid: Optional[int] = None,
    mnc: Optional[int] = None,
    device_id: Optional[str] = None,
    limit: int = Query(100, ge=1, le=1000),
):
    q = telemetry_query(lac, cid, mnc, device_id)
    docs = await db.telemetry.find(q, {"_id": 0}).sort("ts", -1).limit(limit).to_list(limit)
    return docs


@api_router.get("/telemetry/heatmap")
async def heatmap(mnc: Optional[int] = None, limit: int = Query(1500, ge=1, le=5000)):
    q = {"mnc": mnc} if mnc is not None else {}
    docs = await db.telemetry.find(q, {"_id": 0, "lat": 1, "lng": 1, "rsrp": 1, "mnc": 1}).sort("ts", -1).limit(limit).to_list(limit)
    return docs


@api_router.get("/telemetry/stats")
async def telemetry_stats():
    total = await db.telemetry.count_documents({})
    towers = await db.towers.count_documents({})
    devices = await db.devices.count_documents({})
    return {"telemetry": total, "towers": towers, "devices": devices}


EXPORT_FIELDS = ["ts", "device_name", "operator", "rat", "mcc", "mnc", "lac", "cid", "pci", "band", "earfcn",
                 "rsrp", "rsrq", "rssi", "sinr", "rxlev", "lat", "lng", "gps_accuracy", "speed", "heading", "battery", "source"]


@api_router.get("/telemetry/export")
async def export_telemetry(
    format: str = Query("csv", pattern="^(csv|json|kml)$"),
    lac: Optional[int] = None,
    cid: Optional[int] = None,
    mnc: Optional[int] = None,
    device_id: Optional[str] = None,
    limit: int = Query(5000, ge=1, le=50000),
):
    q = telemetry_query(lac, cid, mnc, device_id)
    docs = await db.telemetry.find(q, {"_id": 0}).sort("ts", -1).limit(limit).to_list(limit)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    if format == "json":
        body, media = json.dumps(docs, ensure_ascii=False, indent=1), "application/json"
    elif format == "csv":
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=EXPORT_FIELDS, extrasaction="ignore")
        w.writeheader()
        for d in docs:
            w.writerow(d)
        body, media = buf.getvalue(), "text/csv"
    else:
        marks = []
        for d in docs:
            desc = f"{d.get('operator') or d.get('mnc')} LAC {d.get('lac')} CID {d.get('cid')} RSRP {d.get('rsrp')} SINR {d.get('sinr')}"
            marks.append(
                f"<Placemark><name>{d.get('cid')}</name><description>{desc}</description>"
                f"<TimeStamp><when>{d.get('ts')}</when></TimeStamp>"
                f"<Point><coordinates>{d.get('lng')},{d.get('lat')},0</coordinates></Point></Placemark>"
            )
        body = ('<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'
                f"<name>RF Telemetry {stamp}</name>{''.join(marks)}</Document></kml>")
        media = "application/vnd.google-earth.kml+xml"
    return Response(content=body, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="rf_telemetry_{stamp}.{format}"'})


def _num(v, cast=float):
    if v is None or v == "":
        return None
    try:
        return cast(float(v)) if cast is int else cast(v)
    except (TypeError, ValueError):
        return None


@api_router.post("/telemetry/import")
async def import_telemetry(file: UploadFile = File(...), dev: dict = Depends(current_device)):
    raw = (await file.read()).decode("utf-8", errors="ignore")
    rows: list[dict] = []
    try:
        if raw.lstrip().startswith("[") or raw.lstrip().startswith("{"):
            data = json.loads(raw)
            rows = data if isinstance(data, list) else data.get("records", [])
        else:
            rows = list(csv.DictReader(io.StringIO(raw)))
    except (ValueError, csv.Error):
        raise HTTPException(400, "File log tidak valid (harus JSON atau CSV)")
    if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
        raise HTTPException(400, "Setiap baris log harus berupa objek")
    ints = {"mcc", "mnc", "lac", "cid", "pci", "band", "earfcn", "rxlev"}
    floats = {"lat", "lng", "gps_accuracy", "speed", "heading", "battery", "rsrp", "rsrq", "rssi", "sinr"}
    docs, rejected = [], 0
    for r in rows:
        d = {k: (_num(r.get(k), int) if k in ints else _num(r.get(k))) for k in ints | floats}
        d["ts"] = r.get("ts") or now_iso()
        d["rat"] = r.get("rat")
        d["source"] = "import"
        if is_stable(d):
            rejected += 1
            continue
        d["client_id"] = r.get("client_id") or str(uuid.uuid4())
        d["device_id"] = dev["id"]
        d["device_name"] = dev["name"]
        d["operator"] = operator_key(d["mnc"])
        d["received_at"] = now_iso()
        docs.append(d)
    inserted = 0
    if docs:
        try:
            res = await db.telemetry.insert_many(docs, ordered=False)
            inserted = len(res.inserted_ids)
        except BulkWriteError as e:
            inserted = e.details.get("nInserted", 0)
    return {"rows": len(rows), "inserted": inserted, "rejected": rejected}


# ---------------------------------------------------------------- towers (CLF v4)
def parse_clf_line(line: str) -> Optional[dict]:
    """CLF v4: MCCMNC;CID;LAC;TYPE;LAT;LON;POS-RAT;DESC;SYS;LABEL;AZI;HEIGHT;HBW;VBW;TILT;LOC"""
    line = line.strip()
    if not line or line.startswith("//") or line.startswith("#"):
        return None
    p = line.split(";")
    if len(p) < 6 or not p[0].strip().isdigit() or len(p[0].strip()) < 5:
        return None
    mccmnc = p[0].strip()
    try:
        mcc, mnc = int(mccmnc[:3]), int(mccmnc[3:])
        cid, lac = int(p[1]), int(p[2])
        lat, lng = float(p[4]), float(p[5])
    except ValueError:
        return None
    if lat == 0 and lng == 0:
        return None

    def g(i, cast=float):
        if len(p) > i and p[i].strip() != "":
            with suppress(ValueError):
                return cast(p[i])
        return None

    return {
        "mcc": mcc, "mnc": mnc, "cid": cid, "lac": lac,
        "type": g(3, int), "lat": lat, "lng": lng, "pos_rat": g(6, int),
        "desc": p[7].strip() if len(p) > 7 else "", "sys": g(8, int),
        "label": p[9].strip() if len(p) > 9 else "",
        "azimuth": g(10), "height": g(11), "hbw": g(12), "vbw": g(13), "tilt": g(14),
        "loc": p[15].strip() if len(p) > 15 else "",
        "operator": operator_key(mnc),
    }


async def upsert_towers(towers: list[dict]) -> int:
    from pymongo import UpdateOne
    if not towers:
        return 0
    ops = [UpdateOne({"mcc": t["mcc"], "mnc": t["mnc"], "lac": t["lac"], "cid": t["cid"]},
                     {"$set": {**t, "updated_at": now_iso()}}, upsert=True) for t in towers]
    total = 0
    for i in range(0, len(ops), 1000):
        res = await db.towers.bulk_write(ops[i:i + 1000], ordered=False)
        total += res.upserted_count + res.modified_count + res.matched_count - res.modified_count
    return total


@api_router.post("/towers/import")
async def import_towers(file: UploadFile = File(...), dev: dict = Depends(current_device)):
    raw = (await file.read()).decode("utf-8", errors="ignore")
    lines = raw.splitlines()
    towers = [t for t in (parse_clf_line(line) for line in lines) if t]
    count = await upsert_towers(towers)
    return {"lines": len(lines), "parsed": len(towers), "upserted": count, "skipped": len(lines) - len(towers)}


def haversine_km(lat1, lng1, lat2, lng2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


@api_router.get("/towers/search")
async def search_towers(
    mcc: int = 510,
    mnc: Optional[int] = None,
    lac: Optional[int] = None,
    cid: Optional[int] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    radius_km: float = Query(5, gt=0, le=50),
):
    exact: list[dict] = []
    if cid is not None:
        q = {"mcc": mcc, "cid": cid}
        if lac is not None:
            q["lac"] = lac
        if mnc is not None:
            q["mnc"] = mnc
        exact = await db.towers.find(q, {"_id": 0}).limit(20).to_list(20)
        if not exact and cid > 255:
            # LTE ECI = eNB * 256 + sector: also try sibling sectors of the same eNB
            enb = cid // 256
            q2 = {k: v for k, v in q.items() if k != "cid"}
            q2["cid"] = {"$gte": enb * 256, "$lt": enb * 256 + 256}
            exact = await db.towers.find(q2, {"_id": 0}).limit(20).to_list(20)
    elif lac is not None:
        q = {"mcc": mcc, "lac": lac}
        if mnc is not None:
            q["mnc"] = mnc
        exact = await db.towers.find(q, {"_id": 0}).limit(50).to_list(50)

    nearby: list[dict] = []
    if lat is not None and lng is not None:
        dlat = radius_km / 111.0
        dlng = radius_km / (111.0 * max(math.cos(math.radians(lat)), 0.01))
        q = {"mcc": mcc, "lat": {"$gte": lat - dlat, "$lte": lat + dlat}, "lng": {"$gte": lng - dlng, "$lte": lng + dlng}}
        if mnc is not None:
            q["mnc"] = mnc
        docs = await db.towers.find(q, {"_id": 0}).limit(2000).to_list(2000)
        for d in docs:
            d["distance_km"] = round(haversine_km(lat, lng, d["lat"], d["lng"]), 3)
        nearby = sorted([d for d in docs if d["distance_km"] <= radius_km], key=lambda x: x["distance_km"])[:30]
        for d in exact:
            d["distance_km"] = round(haversine_km(lat, lng, d["lat"], d["lng"]), 3)
    return {"exact": exact, "nearby": nearby}


@api_router.get("/towers/stats")
async def tower_stats():
    pipeline = [{"$group": {"_id": "$mnc", "count": {"$sum": 1}}}]
    by = await db.towers.aggregate(pipeline).to_list(100)
    return {"total": sum(b["count"] for b in by), "by_mnc": {str(b["_id"]): b["count"] for b in by}}


# Demo CLF v4 dataset around Monas, Jakarta (matches the in-app signal simulator)
SEED_CLF = []
for mnc, lac, base, sites in [
    (10, 10201, 51200, [(-6.1760, 106.8250), (-6.1822, 106.8301)]),
    (21, 20310, 61300, [(-6.1712, 106.8295), (-6.1795, 106.8350)]),
    (11, 30120, 71100, [(-6.1735, 106.8205), (-6.1850, 106.8240)]),
    (28, 40050, 81500, [(-6.1688, 106.8240), (-6.1830, 106.8190)]),
]:
    for si, (la, lo) in enumerate(sites):
        for sec, azi in enumerate([0, 120, 240]):
            cid = base + si * 10 + sec + 1
            SEED_CLF.append(f"510{mnc:02d};{cid};{lac};4;{la};{lo};-1;Demo site {si + 1} sektor {sec + 1};4;{cid}_{sec + 1};{azi};30;65;7;4;JKT{si + 1}")


async def seed_towers():
    if await db.towers.count_documents({}) == 0:
        await upsert_towers([t for t in (parse_clf_line(line) for line in SEED_CLF) if t])
        logger.info("Seeded %d demo towers", len(SEED_CLF))


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    with suppress(Exception):
        await seed_towers()


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
