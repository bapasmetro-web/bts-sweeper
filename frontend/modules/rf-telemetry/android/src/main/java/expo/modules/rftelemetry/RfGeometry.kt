package expo.modules.rftelemetry

import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/** Azimuth / bearing math, V-shape sector cone polygon and the stable-telemetry filter. */
object RfGeometry {
  private const val R = 6371000.0
  private fun rad(d: Double) = Math.toRadians(d)
  private fun deg(r: Double) = Math.toDegrees(r)

  fun distanceM(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
    val dLat = rad(lat2 - lat1)
    val dLng = rad(lng2 - lng1)
    val h = sin(dLat / 2) * sin(dLat / 2) + cos(rad(lat1)) * cos(rad(lat2)) * sin(dLng / 2) * sin(dLng / 2)
    return 2 * R * asin(sqrt(h))
  }

  /** Initial bearing from point 1 to point 2, 0..360° clockwise from north. */
  fun bearing(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
    val p1 = rad(lat1)
    val p2 = rad(lat2)
    val dl = rad(lng2 - lng1)
    val y = sin(dl) * cos(p2)
    val x = cos(p1) * sin(p2) - sin(p1) * cos(p2) * cos(dl)
    return (deg(atan2(y, x)) + 360.0) % 360.0
  }

  fun destination(lat: Double, lng: Double, bearingDeg: Double, distM: Double): Pair<Double, Double> {
    val d = distM / R
    val b = rad(bearingDeg)
    val p1 = rad(lat)
    val l1 = rad(lng)
    val p2 = asin(sin(p1) * cos(d) + cos(p1) * sin(d) * cos(b))
    val l2 = l1 + atan2(sin(b) * sin(d) * cos(p1), cos(d) - sin(p1) * sin(p2))
    return Pair(deg(p2), ((deg(l2) + 540.0) % 360.0) - 180.0)
  }

  /** Fan polygon [site, arc…, site]; beamwidth clamped to 60°–120°. */
  fun sectorCone(lat: Double, lng: Double, azimuth: Double, beamwidth: Double, rangeM: Double, steps: Int = 24): List<Pair<Double, Double>> {
    val bw = beamwidth.coerceIn(60.0, 120.0)
    val start = azimuth - bw / 2
    val pts = mutableListOf(Pair(lat, lng))
    for (i in 0..steps) pts.add(destination(lat, lng, start + bw * i / steps, rangeM))
    pts.add(Pair(lat, lng))
    return pts
  }

  fun isStableTelemetry(mcc: Int?, lac: Int?, cid: Long?, rsrp: Double?, sinr: Double?, gpsAccuracy: Double?, lat: Double, lng: Double): Boolean {
    val identity = mcc == 510 && (lac ?: 0) > 0 && (cid ?: 0L) > 0L
    val signal = rsrp != null && sinr != null && rsrp > -115.0 && sinr > -3.0
    val gps = gpsAccuracy != null && gpsAccuracy <= 25.0 && lat != 0.0 && lng != 0.0
    return identity && signal && gps
  }
}
