// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — Global JS bridge registration for Kotlin access
// Licensed under Business Source License 1.1

/**
 * @file cageBridgeGlobal.ts
 *
 * Registers `global.__aiCageCageText` so the Kotlin CageNativeModule can call
 * the PII engine from the JS thread via DeviceEventEmitter/ReactMethod bridge.
 *
 * MUST be imported once at app startup — before the VPN service starts.
 * Import location: App.tsx (top of file, before any other import).
 *
 * SECURITY CONTRACT (fail-closed):
 *   - Returns a structured JSON result: {"ok":true,"result":"..."} on success.
 *   - Returns {"ok":false,"error":"..."} on ANY exception — never the original text.
 *   - Kotlin side: if ok==false or JSON is malformed → returns null → request blocked.
 *   - The entities array (which contains original PII values) is never passed to Kotlin.
 *   - No network calls, no disk writes. Runs entirely in the Hermes JS engine.
 *
 * WHY STRUCTURED RESULT:
 *   The previous implementation returned the original text on exception, which
 *   silently bypassed PII protection. The structured result forces Kotlin to
 *   distinguish success from failure and apply the fail-closed policy.
 */

import { cageText } from '@ai-cage/core';
import { NativeModules, DeviceEventEmitter } from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = globalThis as any;

/** Structured result returned to Kotlin via the bridge */
export interface CageBridgeResult {
  ok: true;
  result: string;
}
export interface CageBridgeError {
  ok: false;
  error: string;
}
export type CageBridgeResponse = CageBridgeResult | CageBridgeError;

/**
 * Registers the global cage function used by CageNativeModule.kt.
 * Call once at app startup.
 *
 * Returns a JSON-serialised CageBridgeResponse — never the raw original text.
 *
 * Also registers the DeviceEventEmitter listener that receives CageRequest
 * events from Kotlin and calls deliverCagedResult back via @ReactMethod.
 */
export function registerCageBridgeGlobal(): void {
  if (g.__aiCageCageText) {
    return;
  }

  // ── 1. Register the cage function ─────────────────────────────────────────
  g.__aiCageCageText = (text: string): string => {
    try {
      const { cagedText } = cageText(text);
      const response: CageBridgeResponse = { ok: true, result: cagedText };
      return JSON.stringify(response);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[AI CAGE] cageText() threw in global bridge:', msg);
      const response: CageBridgeResponse = { ok: false, error: msg };
      return JSON.stringify(response);
    }
  };

  // ── 2. Register the DeviceEventEmitter listener ───────────────────────────
  // Kotlin emits 'CageRequest' {id, body} from CageNativeModule.emitCageRequest().
  // We cage the body and call deliverCagedResult() so Kotlin's CountDownLatch fires.
  //
  // If NativeModules.CageNativeInternal is unavailable (non-Android, test env),
  // the listener is still registered but deliverCagedResult is a no-op.
  const nativeInternal = NativeModules.CageNativeInternal as
    { deliverCagedResult: (id: string, result: string) => void } | undefined;

  DeviceEventEmitter.addListener(
    'CageRequest',
    ({ id, body }: { id: string; body: string }) => {
      let resultJson: string;
      try {
        // __aiCageCageText is already registered above — always returns valid JSON
        resultJson = g.__aiCageCageText(body) as string;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const response: CageBridgeResponse = { ok: false, error: `listener error: ${msg}` };
        resultJson = JSON.stringify(response);
      }

      try {
        nativeInternal?.deliverCagedResult(id, resultJson);
      } catch (err) {
        // deliverCagedResult call failed — Kotlin latch will timeout → fail-closed
        console.warn('[AI CAGE] deliverCagedResult call failed:', err);
      }
    },
  );

  g.__aiCageReady = true;
  console.log('[AI CAGE] Global cage bridge registered — Hermes engine ready (fail-closed)');
}
