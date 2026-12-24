// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — useVpn React hook
// Licensed under Business Source License 1.1

/**
 * @file useVpn.ts
 * React hook that manages VPN state, consent flow, cert installation,
 * and CA reset.
 *
 * USAGE:
 *   const { vpnActive, consentState, requestConsent, startVpn, stopVpn,
 *           installCaCert, resetCa, caFingerprint, caSubject } = useVpn();
 */

import { useState, useEffect, useCallback } from 'react';
import { Platform, Alert } from 'react-native';
import { CageVpn, CageVpnEvents } from '../native/CageVpn';

export type ConsentState =
  | 'unknown'      // not yet checked
  | 'pending'      // waiting for user to approve app-level consent screen
  | 'granted'      // user approved app screen + Android system dialog
  | 'declined'     // user declined either screen
  | 'revoked';     // user revoked via Android system settings

export type ConsentResult =
  | 'granted'                   // Android confirmed VPN permission
  | 'declined'                  // User tapped Deny on the Android dialog
  | 'blocked'                   // Dialog never appeared (MIUI/OneUI/timeout)
  | 'native_module_unavailable'; // Kotlin module not registered — never shown dialog

export interface UseVpnReturn {
  /** Whether the VPN tunnel is currently active. */
  vpnActive: boolean;
  /** Current state of the user's consent through the double-consent flow. */
  consentState: ConsentState;
  /** Whether any async VPN operation is in progress. */
  loading: boolean;
  /** Last error message, if any. */
  error: string | null;
  /**
   * SHA-256 fingerprint of the CA currently held in app-private storage.
   * Format: "AA:BB:CC:..." (colon-separated hex, uppercase).
   * Empty string if not yet loaded.
   */
  caFingerprint: string;
  /**
   * RFC2253 Subject DN of the current CA.
   * Expected: "C=TN,O=AI CAGE,CN=AI CAGE Local CA"
   * Any other value means the CA is stale — call resetCa().
   */
  caSubject: string;
  /**
   * Step 1 of the consent flow — called when the user taps "Enable Protection".
   * Triggers the Android system VPN dialog.
   *
   * @returns
   *   'granted'                    — Android confirmed VPN permission
   *   'declined'                   — User tapped Deny on the Android dialog
   *   'blocked'                    — Dialog blocked by system (MIUI/OneUI/timeout)
   *   'native_module_unavailable'  — Kotlin module not registered (bad build)
   *                                  NEVER confuse with user denial
   */
  requestConsent: () => Promise<ConsentResult>;
  /** Starts the VPN tunnel. Requires consentState === 'granted'. */
  startVpn: () => Promise<void>;
  /** Stops the VPN tunnel. */
  stopVpn: () => Promise<void>;
  /** Opens the Android cert installer for the local CA cert. */
  installCaCert: () => Promise<void>;
  /**
   * Resets the CA: deletes the stored files, regenerates a fresh CA,
   * and updates caFingerprint / caSubject in state.
   *
   * After calling this the user MUST reinstall the new CA via installCaCert().
   * Returns the SHA-256 fingerprint of the newly generated CA.
   */
  resetCa: () => Promise<string>;
}

// Expected RFC2253 Subject for a valid CA.
// If caSubject !== this, the CA is stale.
export const EXPECTED_CA_SUBJECT = 'C=TN,O=AI CAGE,CN=AI CAGE Local CA';

export function useVpn(): UseVpnReturn {
  const [vpnActive, setVpnActive]       = useState(false);
  const [consentState, setConsentState] = useState<ConsentState>('unknown');
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState<string | null>(null);
  const [caFingerprint, setCaFingerprint] = useState('');
  const [caSubject, setCaSubject]         = useState('');

  // ── Load CA info on mount ─────────────────────────────────────────────────

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    // Load fingerprint and subject so the UI can display them immediately,
    // and so the stale-CA banner can be shown without waiting for a user action.
    CageVpn.getCaFingerprint()
      .then(fp  => setCaFingerprint(fp))
      .catch(() => {/* module not ready yet — ignore */});
    CageVpn.getCaSubject()
      .then(sub => setCaSubject(sub))
      .catch(() => {});
  }, []);

  // ── Sync initial VPN state on mount ───────────────────────────────────────

  useEffect(() => {
    if (Platform.OS !== 'android') return;

    CageVpn.getVpnStatus()
      .then((active) => {
        setVpnActive(active);
        if (active) setConsentState('granted');
      })
      .catch((err) => setError(String(err)));
  }, []);

  // ── Listen for VPN status broadcasts from AiCageVpnService ───────────────

  useEffect(() => {
    const sub = CageVpnEvents.addListener(
      'VpnStatusChanged',
      ({ active }: { active: boolean }) => {
        setVpnActive(active);
        if (!active && consentState === 'granted') {
          setConsentState('revoked');
        }
      },
    );
    return () => sub.remove();
  }, [consentState]);

  // ── requestConsent ────────────────────────────────────────────────────────

  const requestConsent = useCallback(async (): Promise<ConsentResult> => {
    if (Platform.OS !== 'android') return 'declined';
    setLoading(true);
    setError(null);
    try {
      const granted = await CageVpn.prepareVpn();
      setConsentState(granted ? 'granted' : 'declined');
      return granted ? 'granted' : 'declined';
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);

      if (msg.includes('NATIVE_MODULE_UNAVAILABLE')) {
        setError('NATIVE_MODULE_UNAVAILABLE');
        setConsentState('declined');
        return 'native_module_unavailable';
      }

      const isBlocked = msg.includes('VPN_DIALOG_TIMEOUT') || msg.includes('NO_ACTIVITY');
      setError(isBlocked ? 'DIALOG_BLOCKED' : msg);
      setConsentState('declined');
      return isBlocked ? 'blocked' : 'declined';
    } finally {
      setLoading(false);
    }
  }, []);

  // ── startVpn ─────────────────────────────────────────────────────────────

  const startVpn = useCallback(async (): Promise<void> => {
    if (consentState !== 'granted') {
      setError('User consent required before starting VPN.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await CageVpn.startVpn();
      setVpnActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [consentState]);

  // ── stopVpn ───────────────────────────────────────────────────────────────

  const stopVpn = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      await CageVpn.stopVpn();
      setVpnActive(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  // ── installCaCert ─────────────────────────────────────────────────────────

  const installCaCert = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      await CageVpn.installCaCert();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      Alert.alert(
        'Certificate Installation',
        'Could not open the certificate installer. Please install the AI CAGE CA certificate manually via Settings → Security → Install certificate.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // ── resetCa ───────────────────────────────────────────────────────────────

  const resetCa = useCallback(async (): Promise<string> => {
    setLoading(true);
    setError(null);
    try {
      const newFingerprint = await CageVpn.resetCa();
      // Refresh both fingerprint and subject from the native layer
      const newSubject = await CageVpn.getCaSubject();
      setCaFingerprint(newFingerprint);
      setCaSubject(newSubject);
      return newFingerprint;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      return '';
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    vpnActive,
    consentState,
    loading,
    error,
    caFingerprint,
    caSubject,
    requestConsent,
    startVpn,
    stopVpn,
    installCaCert,
    resetCa,
  };
}
