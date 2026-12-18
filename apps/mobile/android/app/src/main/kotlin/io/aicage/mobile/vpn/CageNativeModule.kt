// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile -- CageNativeModule (JS bridge via DeviceEventEmitter)
// Licensed under Business Source License 1.1

package io.aicage.mobile.vpn

import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * CageNativeModule -- Kotlin -> Hermes JS bridge via DeviceEventEmitter.
 *
 * FAIL-CLOSED POLICY: null result -> caller blocks request.
 *
 * CONCURRENTHASHMAP NULL SAFETY:
 *   ConcurrentHashMap does not accept null values (throws NullPointerException).
 *   We use a sealed class CageResult to represent success/failure explicitly
 *   instead of storing null in the map.
 */
class CageNativeModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "CageNativeModule"
        const val EVENT_CAGE_REQUEST = "CageRequest"
    }

    /** Explicit result type -- avoids null in ConcurrentHashMap */
    private sealed class CageResult {
        data class Success(val text: String) : CageResult()
        object Failure : CageResult()
    }

    private val pendingRequests = ConcurrentHashMap<String, CountDownLatch>()
    private val pendingResults  = ConcurrentHashMap<String, CageResult>()

    override fun getName(): String = "CageNativeInternal"

    // -- Public event emitter (called by LocalMitmProxy) -----------------------

    /**
     * Emits a VpnBridgeUnavailable event to React Native.
     * Public so LocalMitmProxy can call it without accessing the
     * protected reactApplicationContext directly.
     */
    fun emitBridgeUnavailable() {
        try {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(
                    "VpnBridgeUnavailable",
                    Arguments.createMap().apply { putString("reason", "caging_failed") }
                )
        } catch (e: Exception) {
            Log.w(TAG, "emitBridgeUnavailable failed: ${e.message}")
        }
    }

    /**
     * Cages [text] by calling the Hermes JS engine via DeviceEventEmitter.
     *
     * Blocks the calling thread for up to [timeoutMs] milliseconds.
     * Returns the caged string on success, or null on any failure.
     * Callers MUST treat null as a signal to block/drop the request.
     *
     * @param text      Raw text that may contain PII.
     * @param timeoutMs Maximum wait for JS response (default 5000ms in CageBridge).
     * @return Caged text, or null if the bridge is unavailable, timed out, or errored.
     */
    fun cageTextSync(text: String, timeoutMs: Long): String? {
        val id    = UUID.randomUUID().toString()
        val latch = CountDownLatch(1)
        pendingRequests[id] = latch

        emitCageRequest(id, text)

        return try {
            val completed = latch.await(timeoutMs, TimeUnit.MILLISECONDS)
            if (!completed) {
                Log.w(TAG, "cageTextSync[$id] timed out after ${timeoutMs}ms -- blocking request")
                pendingRequests.remove(id)
                pendingResults.remove(id)
                null
            } else {
                val result = pendingResults.remove(id)
                pendingRequests.remove(id)
                when (result) {
                    is CageResult.Success -> result.text
                    is CageResult.Failure, null -> null
                }
            }
        } catch (e: InterruptedException) {
            Log.w(TAG, "cageTextSync[$id] interrupted -- blocking request")
            Thread.currentThread().interrupt()
            pendingRequests.remove(id)
            pendingResults.remove(id)
            null
        }
    }

    // -- @ReactMethod called from JS after caging ------------------------------

    /**
     * Called by the JS listener after executing __aiCageCageText(body).
     *
     * [resultJson] must be a CageBridgeResponse:
     *   {"ok":true,"result":"..."} -- caged text stored, latch released
     *   {"ok":false,"error":"..."} -- null stored (fail-closed), latch released
     *
     * Any parse error -> null stored (fail-closed).
     * Late calls (after timeout) -> requestId not in map -> ignored safely.
     */
    @ReactMethod
    fun deliverCagedResult(id: String, resultJson: String) {
        val latch = pendingRequests[id] ?: run {
            // Late response after timeout -- ignore safely, no state to update
            Log.d(TAG, "deliverCagedResult[$id] arrived after timeout -- ignored")
            return
        }

        try {
            val obj = JSONObject(resultJson)
            if (obj.getBoolean("ok")) {
                val cagedText = obj.getString("result")
                pendingResults[id] = CageResult.Success(cagedText)
                Log.d(TAG, "deliverCagedResult[$id] ok, caged length=${cagedText.length}")
            } else {
                val errorMsg = obj.optString("error", "unknown")
                Log.w(TAG, "deliverCagedResult[$id] ok:false -- $errorMsg -- blocking request")
                pendingResults[id] = CageResult.Failure
            }
        } catch (e: Exception) {
            Log.e(TAG, "deliverCagedResult[$id] JSON parse error: ${e.message} -- blocking request")
            pendingResults[id] = CageResult.Failure
        } finally {
            latch.countDown()
        }
    }

    // -- Private helpers --------------------------------------------------------

    private fun emitCageRequest(id: String, body: String) {
        try {
            val params: WritableMap = Arguments.createMap().apply {
                putString("id",   id)
                putString("body", body)
            }
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(EVENT_CAGE_REQUEST, params)
        } catch (e: Exception) {
            // JS bridge not ready (service started before RN initialised)
            Log.w(TAG, "emitCageRequest[$id] failed -- bridge not ready: ${e.message}")
            // The latch will timeout -> null -> fail-closed
        }
    }
}
