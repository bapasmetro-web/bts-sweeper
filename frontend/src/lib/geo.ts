// Geodesic helpers: distance, bearing/azimuth, destination point and V-shape sector cone.
export type LatLng = { lat: number; lng: number };

const R = 6371000;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Initial bearing (azimuth) from a to b, 0..360 clockwise from true north. */
export function bearing(a: LatLng, b: LatLng): number {
  const p1 = toRad(a.lat);
  const p2 = toRad(b.lat);
  const dl = toRad(b.lng - a.lng);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(p: LatLng, bearingDeg: number, distM: number): LatLng {
  const d = distM / R;
  const b = toRad(bearingDeg);
  const p1 = toRad(p.lat);
  const l1 = toRad(p.lng);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: toDeg(p2), lng: ((toDeg(l2) + 540) % 360) - 180 };
}

/** Clamp antenna beamwidth to the sweeping range required by spec (60°–120°). */
export function clampBeamwidth(bw?: number | null): number {
  if (!bw || !isFinite(bw)) return 65;
  return Math.min(120, Math.max(60, bw));
}

/** V-shape sector cone polygon: [site, arc..., site] as [lat, lng] pairs. */
export function sectorCone(site: LatLng, azimuth: number, beamwidth: number, rangeM: number, steps = 24): [number, number][] {
  const bw = clampBeamwidth(beamwidth);
  const start = azimuth - bw / 2;
  const pts: [number, number][] = [[site.lat, site.lng]];
  for (let i = 0; i <= steps; i++) {
    const p = destination(site, start + (bw * i) / steps, rangeM);
    pts.push([p.lat, p.lng]);
  }
  pts.push([site.lat, site.lng]);
  return pts;
}

export function angleDiff(a: number, b: number): number {
  const d = Math.abs(((a - b + 540) % 360) - 180);
  return d;
}

/** True when point lies inside the sector cone of a site. */
export function insideSector(p: LatLng, site: LatLng, azimuth: number, beamwidth: number, rangeM: number): boolean {
  if (distanceM(site, p) > rangeM) return false;
  return angleDiff(bearing(site, p), azimuth) <= clampBeamwidth(beamwidth) / 2;
}

/** Rough coverage radius from RSRP (urban macro), for the cone length. */
export function estimateRangeFromRsrp(rsrp?: number | null): number {
  if (rsrp == null) return 1500;
  if (rsrp > -80) return 500;
  if (rsrp > -90) return 900;
  if (rsrp > -100) return 1500;
  if (rsrp > -110) return 2500;
  return 4000;
}

const CARDINALS = ["U", "TL", "T", "TG", "S", "BD", "B", "BL"];
export function cardinal(deg: number): string {
  return CARDINALS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

export function formatDistance(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}
