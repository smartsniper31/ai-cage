// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — TypeScript bridge to CageVpnModule (Kotlin NativeModule)
// Licensed under Business Source License 1.1

/**
 * @file CageVpn.ts
 * Typed TypeScript wrapper around the Android NativeModule "CageVpn".
 *
 * This is the ONLY file in the codebase that imports NativeModules.
 * All other TypeScript code imports from this file — never from NativeModules directly.
 *
 * USAGE:
 *   import { CageVpn } from '../native/CageVpn';
 *
 *   const granted = await CageVpn.prepareVpn();   // shows Android system dialog
 *   if (granted) await CageVpn.startVpn();
 *
 * EVENTS:
 *   import { CageVpnEvents } from '../native/CageVpn';
 *   CageVpnEvents.addListener('VpnStatusChanged', ({ active }) => { ... });
 */

import { NativeModules, NativeEventEmitter, Platform } from 'react-native';

// ── Type contract mirroring CageVpnModule.kt ─────────────────────────────────

export interface ICageVpnModule {
  /**
   * Requests Android VPN permission via VpnService.prepare().
   * Shows the system dialog on first call; resolves instantly if already granted.
   * @returns true if permission granted, false if user declined.
   */
  prepareVpn(): Promise<boolean>;

  /**
   * Starts the AI CAGE VPN service.
   * Requires prepareVpn() to have returned true first.
   * Throws 'CONSENT_REQUIRED' if called without prior consent.
   */
  startVpn(): Promise<void>;

  /**
   * Stops the AI CAGE VPN service and closes the TUN interface.
   */
  stopVpn(): Promise<void>;

  /**
   * Returns the current VPN active state.
   */
  getVpnStatus(): Promise<boolean>;

  /**
   * Cages PII in a text string using the on-device engine.
   * Primarily for testing — normal caging happens transparently in the proxy.
   */
  cageText(text: string): Promise<string>;

  /**
   * Writes the local CA certificate to Downloads and opens the Android cert installer.
   * @returns `true` if the KeyChain intent launched; a `string` file path if no
   *          Activity was available (JS must open Settings manually).
   */
  installCaCert(): Promise<boolean | string>;

  /**
   * Checks whether the AI CAGE CA certificate is actually installed in the
   * Android user trust store. This is the only reliable verification method —
   * activity result codes cannot be trusted across all Android ROMs.
   * @returns true if the CA is present in the trust store, false otherwise.
   */
  isCaCertInstalled(): Promise<boolean>;

  /**
   * Resets the CA: deletes the stored private key and certificate from
   * app-private internal storage, then generates a fresh CA.
   *
   * Call this when the installed CA is stale (wrong Subject, old fingerprint)
   * or when you want to force a full re-installation cycle.
   *
   * After reset, call installCaCert() to install the new CA on the device.
   * The old CA that was previously installed will be rejected by the proxy.
   *
   * @returns The SHA-256 fingerprint of the newly generated CA,
   *          format "AA:BB:CC:..." (colon-separated hex, uppercase).
   */
  resetCa(): Promise<string>;

  /**
   * Returns the SHA-256 fingerprint of the current CA certificate.
   * Format: "AA:BB:CC:..." (colon-separated hex, uppercase).
   * This matches the format shown in Android Settings → Trusted Credentials.
   * Compare this value with the installed CA to verify they are the same.
   */
  getCaFingerprint(): Promise<string>;

  /**
   * Returns the RFC2253 Subject DN of the current CA certificate.
   * Expected value for a valid CA: "C=TN,O=AI CAGE,CN=AI CAGE Local CA"
   * If this returns anything else (e.g. "CN=ai-cage-ca"), the CA is stale
   * and resetCa() should be called.
   */
  getCaSubject(): Promise<string>;
}

// ── Event types ──────────────────────────────────────────────────────────────

export interface VpnStatusChangedEvent {
  active: boolean;
}

export interface CageEventPayload {
  caged: number;
  timestamp: number;
}

// ── Module access ────────────────────────────────────────────────────────────

const { CageVpn: _CageVpn } = NativeModules;

/** Sentinel error code thrown when the Kotlin NativeModule is not registered.
 *  Distinct from USER_DENIED — the user never saw a dialog. */
export const NATIVE_MODULE_UNAVAILABLE = 'NATIVE_MODULE_UNAVAILABLE';

if (!_CageVpn && Platform.OS === 'android') {
  console.error(
    '[AI CAGE] CageVpn NativeModule not found. ' +
    'Run `expo prebuild` and rebuild the native Android project. ' +
    'The module is registered via withVpnPermissions.js config plugin.',
  );
}

/**
 * Typed access to the CageVpn NativeModule.
 *
 * On non-Android: all methods resolve gracefully (no-op).
 * On Android with missing module: prepareVpn() REJECTS with
 * NATIVE_MODULE_UNAVAILABLE — never resolves false (which would be
 * misinterpreted as a user denial).
 */
export const CageVpn: ICageVpnModule = _CageVpn ?? {
  prepareVpn: () =>
    Platform.OS === 'android'
      ? Promise.reject(new Error(NATIVE_MODULE_UNAVAILABLE))
      : Promise.resolve(false),
  startVpn:          () => Promise.resolve(),
  stopVpn:           () => Promise.resolve(),
  getVpnStatus:      () => Promise.resolve(false),
  cageText:          (text: string) => Promise.resolve(text),
  installCaCert:     () => Promise.resolve(false),
  isCaCertInstalled: () => Promise.resolve(false),
  resetCa:           () => Promise.resolve(''),
  getCaFingerprint:  () => Promise.resolve(''),
  getCaSubject:      () => Promise.resolve(''),
};

/**
 * Event emitter for VPN status and cage activity events.
 *
 * @example
 * ```ts
 * const sub = CageVpnEvents.addListener('VpnStatusChanged', ({ active }) => {
 *   setVpnActive(active);
 * });
 * return () => sub.remove();
 * ```
 */
export const CageVpnEvents = _CageVpn
  ? new NativeEventEmitter(_CageVpn)
  : { addListener: () => ({ remove: () => {} }) } as unknown as NativeEventEmitter;
