// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile -- CageBridge (Kotlin -> JS engine bridge)
// Licensed under Business Source License 1.1

package io.aicage.mobile.vpn

import android.util.Log
import org.json.JSONObject

/**
 * CageBridge -- calls the AI CAGE PII engine from Kotlin.
 *
 * FAIL-CLOSED POLICY (audit requirement):
 *   If caging fails for ANY reason (bridge unavailable, timeout, JS exception,
 *   JSON parse error), this class returns null. The caller (LocalMitmProxy)
 *   MUST close the connection without transmitting the body.
 *
 *   The original body is NEVER returned as a fallback. This is a deliberate
 *   security decision: sending uncaged PII is worse than a failed request.
 *
 * CALL FLOW:
 *   LocalMitmProxy (Kotlin)
 *     -> CageBridge.cageRequestBody()
 *       -> CageNativeModule.cageTextSync()
 *         -> DeviceEventEmitter "CageRequest" {id, body}
 *           -> JS: __aiCageCageText(body) -> {ok,result}/{ok:false,error}
 *           -> @ReactMethod deliverCagedResult(id, json)
 *          CountDownLatch released
 *        null (failure) or cagedText (success)
 *      null -> caller CLOSES connection
 *      cagedText -> caller forwards to AI server
 */
class CageBridge {

    companion object {
        private const val TAG = "AiCageBridge"
        private const val CAGE_TIMEOUT_MS = 5000L
    }

    private var nativeModule: CageNativeModule? = null

    fun setNativeModule(module: CageNativeModule) {
        nativeModule = module
    }

    /**
     * Cages PII in an HTTP request body string.
     *
     * @param body The raw HTTP request body.
     * @return Caged body string on success, or **null** on any failure.
     *         The caller MUST treat null as "close connection, do not forward".
     */
    fun cageRequestBody(body: String): String? {
        if (body.isBlank()) return body

        // Skip non-JSON bodies -- AI APIs always use JSON.
        // If the body is not JSON, we cannot safely cage it, so we block it.
        if (!body.trimStart().startsWith('{') && !body.trimStart().startsWith('[')) {
            Log.w(TAG, "Non-JSON body (${body.length} bytes) -- blocking (cannot cage safely)")
            return null
        }

        val module = nativeModule
        if (module == null) {
            Log.w(TAG, "JS bridge not ready -- blocking request (fail-closed)")
            return null
        }

        return try {
            val result = module.cageTextSync(body, CAGE_TIMEOUT_MS)
            if (result == null) {
                Log.w(TAG, "cageTextSync returned null -- blocking request (fail-closed)")
            }
            result  // null propagates to caller -> connection closed
        } catch (e: Exception) {
            Log.e(TAG, "cageRequestBody exception: ${e.message} -- blocking request (fail-closed)")
            null
        }
    }

    /**
     * Cages the "messages" array content of an OpenAI-style JSON body.
     * Returns null on any failure (fail-closed -- same contract as cageRequestBody).
     *
     * OpenAI format: { "model": "gpt-4", "messages": [{ "role": "user", "content": "..." }] }
     */
    fun cageOpenAiMessages(body: String): String? {
        return try {
            val json = JSONObject(body)
            val messages = json.optJSONArray("messages") ?: return cageRequestBody(body)

            for (i in 0 until messages.length()) {
                val msg = messages.getJSONObject(i)
                val content = msg.optString("content", "")
                if (content.isNotEmpty()) {
                    val caged = cageRequestBody(content) ?: return null  // fail-closed
                    msg.put("content", caged)
                }
            }
            json.put("messages", messages)
            json.toString()
        } catch (e: Exception) {
            Log.w(TAG, "OpenAI message parsing failed: ${e.message} -- blocking (fail-closed)")
            null
        }
    }
}
