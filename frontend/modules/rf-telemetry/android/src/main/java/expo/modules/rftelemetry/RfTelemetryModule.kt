package expo.modules.rftelemetry

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.CellIdentityNr
import android.telephony.CellInfo
import android.telephony.CellInfoGsm
import android.telephony.CellInfoLte
import android.telephony.CellInfoNr
import android.telephony.CellInfoWcdma
import android.telephony.CellSignalStrengthNr
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads serving + neighboring cells via TelephonyManager.getAllCellInfo().
 * Exposed to JS as requireOptionalNativeModule("RfTelemetry").
 */
class RfTelemetryModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context unavailable", null)

  override fun definition() = ModuleDefinition {
    Name("RfTelemetry")

    AsyncFunction("getCellInfo") {
      readCells()
    }

    Function("bearing") { lat1: Double, lng1: Double, lat2: Double, lng2: Double ->
      RfGeometry.bearing(lat1, lng1, lat2, lng2)
    }

    Function("sectorCone") { lat: Double, lng: Double, azimuth: Double, beamwidth: Double, rangeM: Double ->
      RfGeometry.sectorCone(lat, lng, azimuth, beamwidth, rangeM).map { listOf(it.first, it.second) }
    }
  }

  @SuppressLint("MissingPermission")
  private fun readCells(): Map<String, Any?> {
    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!granted) {
      throw CodedException("ERR_PERMISSION", "ACCESS_FINE_LOCATION required", null)
    }
    val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
    val infos: List<CellInfo> = tm.allCellInfo ?: emptyList()
    return mapOf(
      "cells" to infos.mapNotNull { toMap(it) },
      "simOperator" to tm.simOperator,
      "networkOperator" to tm.networkOperator
    )
  }

  private fun v(x: Int): Int? = if (x == Int.MAX_VALUE || x == Int.MIN_VALUE) null else x
  private fun v(x: Long): Long? = if (x == Long.MAX_VALUE || x == Int.MAX_VALUE.toLong()) null else x

  @Suppress("DEPRECATION")
  private fun toMap(info: CellInfo): Map<String, Any?>? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && info is CellInfoNr) {
      val id = info.cellIdentity as CellIdentityNr
      val s = info.cellSignalStrength as CellSignalStrengthNr
      val band = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) id.bands.firstOrNull() else null
      return mapOf(
        "rat" to "NR", "registered" to info.isRegistered,
        "mcc" to id.mccString?.toIntOrNull(), "mnc" to id.mncString?.toIntOrNull(),
        "lac" to v(id.tac), "cid" to v(id.nci), "pci" to v(id.pci), "band" to band,
        "earfcn" to v(id.nrarfcn), "rsrp" to v(s.ssRsrp), "rsrq" to v(s.ssRsrq),
        "rssi" to null, "sinr" to v(s.ssSinr), "rxlev" to null
      )
    }
    return when (info) {
      is CellInfoLte -> {
        val id = info.cellIdentity
        val s = info.cellSignalStrength
        val mcc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) id.mccString?.toIntOrNull() else v(id.mcc)
        val mnc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) id.mncString?.toIntOrNull() else v(id.mnc)
        val band = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) id.bands.firstOrNull() else null
        val rssi = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) v(s.rssi) else null
        // RSSNR: dB on API 29+, 0.1 dB units on older releases
        val sinr = v(s.rssnr)?.let { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) it.toDouble() else it / 10.0 }
        mapOf(
          "rat" to "LTE", "registered" to info.isRegistered,
          "mcc" to mcc, "mnc" to mnc, "lac" to v(id.tac), "cid" to v(id.ci), "pci" to v(id.pci),
          "band" to band, "earfcn" to v(id.earfcn), "rsrp" to v(s.rsrp), "rsrq" to v(s.rsrq),
          "rssi" to rssi, "sinr" to sinr, "rxlev" to null
        )
      }
      is CellInfoWcdma -> {
        val id = info.cellIdentity
        val s = info.cellSignalStrength
        val mcc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) id.mccString?.toIntOrNull() else v(id.mcc)
        val mnc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) id.mncString?.toIntOrNull() else v(id.mnc)
        mapOf(
          "rat" to "WCDMA", "registered" to info.isRegistered,
          "mcc" to mcc, "mnc" to mnc, "lac" to v(id.lac), "cid" to v(id.cid), "pci" to v(id.psc),
          "band" to null, "earfcn" to v(id.uarfcn), "rsrp" to null, "rsrq" to null,
          "rssi" to v(s.dbm), "sinr" to null, "rxlev" to null
        )
      }
      is CellInfoGsm -> {
        val id = info.cellIdentity
        val s = info.cellSignalStrength
        val mcc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) id.mccString?.toIntOrNull() else v(id.mcc)
        val mnc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) id.mncString?.toIntOrNull() else v(id.mnc)
        val dbm = v(s.dbm)
        mapOf(
          "rat" to "GSM", "registered" to info.isRegistered,
          "mcc" to mcc, "mnc" to mnc, "lac" to v(id.lac), "cid" to v(id.cid), "pci" to null,
          "band" to null, "earfcn" to v(id.arfcn), "rsrp" to null, "rsrq" to null,
          "rssi" to dbm, "sinr" to null, "rxlev" to dbm?.let { (it + 110).coerceIn(0, 63) }
        )
      }
      else -> null
    }
  }
}
