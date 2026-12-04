// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — CageNativeModule (JS bridge via DeviceEventEmitter)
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
 * CageNativeModule — Kotlin → Hermes JS bridge via DeviceEventEmitter.
 *
 * CALL FLOW (Voie A — public RN 0.74 APIs only):
 *
 *   Proxy thread (Kotlin)
 *     cageTextSync(text, 5000ms)
 *       1. Generate UUID requestId
 *       2. Store CountDownLatch in pendingRequests[requestId]
 *       3. Emit DeviceEventEmitter event "CageRequest" {id, body}
 *       4. latch.await(5000ms)
 *
 *   JS thread (cageBridgeGlobal.ts listener)
 *       5. DeviceEventEmitter.addListener('CageRequest', ({id, body}) => {
 *              const json = global.__aiCageCageText(body)   // {ok,result}/{ok:false,error}
 *              CageVpn.deliverCagedResult(id, json)         // @ReactMethod
 *          })
 *
 *   Kotlin @ReactMethod deliverCagedResult(id, resultJson)
 *       6. Parse JSON: ok==true → store result; ok==false → store null
 *       7. latch.countDown()
 *
 *   Proxy thread resumes:
 *       8. Returns result or null
 *
 * FAIL-CLOSED POLICY:
 *   - Timeout               → null → CageBridge closes the connection (no body sent)
 *   - ok==false (exception) → null → same
 *   - JSON malformed        → null → same
 *   - Interrupted           → null → same
 *   - JS listener absent    → timeout → null → same
 *
 * THREADING:
 *   pendingRequests and pendingResults use ConcurrentHashMap — safe for concurrent
 *   calls from multiple proxy threads. Each request has a unique UUID so responses
 *   are never mixed between concurrent calls.
 *
 * LIFECYCLE:
 *   On service stop, proxy threads are interrupted. InterruptedException in
 *   latch.await() catches this, sets null, and cleans up the maps.
 *   Late deliverCagedResult calls find no entry in pendingRequests — ignored safely.
 */
class CageNativeModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "CageNativeModule"
        // Event name emitted to JS — must match the listener in cageBridgeGlobal.ts
        const val EVENT_CAGE_REQUEST = "CageRequest"
    }

    // Map requestId → CountDownLatch (one per in-flight request)
    private val pendingRequests = ConcurrentHashMap<String, CountDownLatch>()
    // Map requestId → caged result (null = failure/timeout)
    private val pendingResults  = ConcurrentHashMap<String, String?>()

    override fun getName(): String = "CageNativeInternal"

    // ── Public API called from CageBridge (proxy threads) ────────────────────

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

        // Emit to JS — if no listener is registered the event is silently dropped,
        // the latch will expire, and we return null (fail-closed).
        emitCageRequest(id, text)

        return try {
            val completed = latch.await(timeoutMs, TimeUnit.MILLISECONDS)
            if (!completed) {
                Log.w(TAG, "cageTextSync[$id] timed out after ${timeoutMs}ms — blocking request")
                pendingRequests.remove(id)
                pendingResults.remove(id)
                null
            } else {
                val result = pendingResults.remove(id)
                pendingRequests.remove(id)
                result  // null means ok:false from JS → caller blocks request
            }
        } catch (e: InterruptedException) {
            Log.w(TAG, "cageTextSync[$id] interrupted — blocking request")
            Thread.currentThread().interrupt()
            pendingRequests.remove(id)
            pendingResults.remove(id)
            null
        }
    }

    // ── @ReactMethod called from JS after caging ──────────────────────────────

    /**
     * Called by the JS listener after executing __aiCageCageText(body).
     *
     * [resultJson] must be a CageBridgeResponse:
     *   {"ok":true,"result":"..."} — caged text stored, latch released
     *   {"ok":false,"error":"..."} — null stored (fail-closed), latch released
     *
     * Any parse error → null stored (fail-closed).
     * Late calls (after timeout) → requestId not in map → ignored safely.
     */
    @ReactMethod
    fun deliverCagedResult(id: String, resultJson: String) {
        val latch = pendingRequests[id] ?: run {
            // Late response after timeout — ignore safely, no state to update
            Log.d(TAG, "deliverCagedResult[$id] arrived after timeout — ignored")
            return
        }

        try {
            val obj = JSONObject(resultJson)
            if (obj.getBoolean("ok")) {
                val cagedText = obj.getString("result")
                pendingResults[id] = cagedText
                Log.d(TAG, "deliverCagedResult[$id] ok, caged length=${cagedText.length}")
            } else {
                val errorMsg = obj.optString("error", "unknown")
                Log.w(TAG, "deliverCagedResult[$id] ok:false — $errorMsg — blocking request")
                pendingResults[id] = null
            }
        } catch (e: Exception) {
            Log.e(TAG, "deliverCagedResult[$id] JSON parse error: ${e.message} — blocking request")
            pendingResults[id] = null
        } finally {
            latch.countDown()
        }
    }

    // ── Private helpers ────────────────────────────────────────────────────────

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
            Log.w(TAG, "emitCageRequest[$id] failed — bridge not ready: ${e.message}")
            // The latch will timeout → null → fail-closed
        }
    }
}
