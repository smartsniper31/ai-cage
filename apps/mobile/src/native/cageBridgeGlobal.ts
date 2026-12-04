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
 */
export function registerCageBridgeGlobal(): void {
  if (g.__aiCageCageText) {
    return;
  }

  g.__aiCageCageText = (text: string): string => {
    try {
      const { cagedText } = cageText(text);
      // Structured success — Kotlin parses ok:true and uses result
      const response: CageBridgeResponse = { ok: true, result: cagedText };
      return JSON.stringify(response);
    } catch (err) {
      // Structured failure — Kotlin parses ok:false and blocks the request
      // The original text is NEVER returned here.
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[AI CAGE] cageText() threw in global bridge:', msg);
      const response: CageBridgeResponse = { ok: false, error: msg };
      return JSON.stringify(response);
    }
  };

  g.__aiCageReady = true;
  console.log('[AI CAGE] Global cage bridge registered — Hermes engine ready (fail-closed)');
}
