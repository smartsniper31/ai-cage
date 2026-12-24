// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — CA Certificate Installation Guide Screen
// Licensed under Business Source License 1.1

/**
 * @file CertInstallScreen.tsx
 *
 * Guides the user through installing the local CA certificate.
 *
 * FLOW (KeyChain direct — no file, no Downloads, no file picker):
 *   1. User taps "Install Certificate"
 *   2. CageVpnModule.installCaCert() calls KeyChain.createInstallIntent()
 *      with EXTRA_CERTIFICATE (DER bytes in memory)
 *   3. Android shows its native "Name the certificate" dialog immediately
 *   4. User names it "AI CAGE Local CA", sets usage to "VPN and apps", taps OK
 *   5. When user returns, AppState 'active' triggers isCaCertInstalled()
 *   6. If confirmed → banner turns green "✅ Certificate installed"
 *   7. If not confirmed → banner prompts retry
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { CageVpn } from '../native/CageVpn';
import { EXPECTED_CA_SUBJECT } from '../hooks/useVpn';
import AsyncStorage from '@react-native-async-storage/async-storage';

type Props = NativeStackScreenProps<RootStackParamList, 'CertInstall'>;

// ── Steps shown before the user taps "Install Certificate" ───────────────────

const INSTALL_STEPS = [
  {
    num: '1',
    title: 'Tap "Install Certificate" below',
    desc: 'Android opens its security certificate installer directly.',
  },
  {
    num: '2',
    title: 'Name it "AI CAGE Local CA"',
    desc: 'Use this exact name so you can identify it later in Settings.',
  },
  {
    num: '3',
    title: 'Set usage to "VPN and apps"',
    desc: 'Required for HTTPS traffic interception to work.',
  },
  {
    num: '4',
    title: 'Tap "OK" and return here',
    desc: 'Once installed, tap "Done — Go to Dashboard" below.',
  },
];

// ── Main screen ───────────────────────────────────────────────────────────────

export function CertInstallScreen({ navigation }: Props) {
  const [loading,      setLoading]      = useState(false);
  const [installed,    setInstalled]    = useState(false);
  const [verifying,    setVerifying]    = useState(false);
  const [error,        setError]        = useState<string | null>(null);

  // Stale CA detection — loaded once on mount, refreshed after reset
  const [caSubject,    setCaSubject]    = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetDone,    setResetDone]    = useState(false);

  const caIsStale = caSubject.length > 0 && caSubject !== EXPECTED_CA_SUBJECT;

  useEffect(() => {
    CageVpn.getCaSubject()
      .then(sub => setCaSubject(sub))
      .catch(() => {});
  }, []);

  // ── Verify on return from Android installer ───────────────────────────────
  // AppState 'active' fires when the user comes back from the KeyChain dialog.
  // We check the trust store via fingerprint — not activity result codes
  // (unreliable on OPPO/Realme/Xiaomi).

  const checkInstallation = useCallback(async () => {
    if (!installed || verifying) return;
    setVerifying(true);
    try {
      const confirmed = await CageVpn.isCaCertInstalled();
      if (confirmed) {
        setError(null);
      } else {
        setError(
          'Certificate not detected in trust store. ' +
          'If you tapped "Install anyway", wait a moment and try again. ' +
          'If you cancelled, tap "Install Certificate" to retry.'
        );
        setInstalled(false);
      }
    } catch (_) {
      // Silent — do not block the user
    } finally {
      setVerifying(false);
    }
  }, [installed, verifying]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkInstallation();
    });
    return () => sub.remove();
  }, [checkInstallation]);

  // ── Reset CA ──────────────────────────────────────────────────────────────

  const handleReset = async () => {
    setResetLoading(true);
    setError(null);
    setResetDone(false);
    setInstalled(false);
    try {
      await CageVpn.resetCa();
      const newSub = await CageVpn.getCaSubject();
      setCaSubject(newSub);
      setResetDone(true);
    } catch (e) {
      setError(`Reset failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setResetLoading(false);
    }
  };

  // ── Install Certificate ───────────────────────────────────────────────────
  // CageVpnModule.installCaCert() uses KeyChain.createInstallIntent() with
  // EXTRA_CERTIFICATE bytes directly — no file, no Downloads, no file picker.

  const handleInstall = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await CageVpn.installCaCert();
      if (result === 'no_activity') {
        setError('Please open AI CAGE fully and try again.');
      } else {
        // KeyChain intent launched — Android dialog is now open
        setInstalled(true);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/password|pin|lock|keyguard/i.test(msg)) {
        setError(
          'Your phone requires a screen lock (PIN, pattern or password) ' +
          'to install certificates. ' +
          'Go to Settings → Security → Screen lock, set one, then try again.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  // ── Done ──────────────────────────────────────────────────────────────────

  const handleDone = async () => {
    try {
      await AsyncStorage.setItem('ai-cage:onboarding-done-v1', 'true');
    } catch (_) {}
    navigation.replace('Home');
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.icon}>🔑</Text>
          <Text style={styles.title}>Install Security Certificate</Text>
          <Text style={styles.subtitle}>
            One-time setup. This certificate is generated on your device and
            never transmitted anywhere.
          </Text>
        </View>

        {/* Why */}
        <View style={styles.whyBox}>
          <Text style={styles.whyTitle}>WHY IS THIS NEEDED?</Text>
          <Text style={styles.whyText}>
            AI APIs use HTTPS. To sanitise request bodies before they reach the
            AI, the VPN proxy decrypts the traffic locally. This requires a
            trusted certificate installed on your device.{'\n\n'}
            The certificate is generated fresh on your phone and never leaves it.
          </Text>
        </View>

        {/* Stale CA warning — hidden in normal operation */}
        {caIsStale && (
          <View style={styles.staleBox}>
            <Text style={styles.staleTitle}>⚠️ Certificate needs refresh</Text>
            <Text style={styles.staleText}>
              The certificate was generated by an older version of the app.
              Tap "Refresh" below — it takes one second. You will then need to
              install the new certificate once.
            </Text>
            <TouchableOpacity
              style={[styles.refreshButton, resetLoading && styles.disabled]}
              onPress={handleReset}
              disabled={resetLoading}
            >
              {resetLoading
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={styles.refreshButtonText}>🔄 Refresh Certificate</Text>}
            </TouchableOpacity>
            {resetDone && (
              <View style={styles.resetDoneBox}>
                <Text style={styles.resetDoneText}>
                  ✅ New certificate generated. Tap "Install Certificate" below.
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Steps */}
        {!installed && (
          <View style={styles.stepsContainer}>
            {INSTALL_STEPS.map((step) => (
              <View key={step.num} style={styles.stepRow}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>{step.num}</Text>
                </View>
                <View style={styles.stepContent}>
                  <Text style={styles.stepTitle}>{step.title}</Text>
                  <Text style={styles.stepDesc}>{step.desc}</Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Error */}
        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>⚠️ {error}</Text>
          </View>
        )}

        {/* Install button */}
        {!installed && (
          <TouchableOpacity
            style={[styles.installButton, loading && styles.disabled]}
            onPress={handleInstall}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel="Install AI CAGE certificate"
          >
            {loading
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.installButtonText}>Install Certificate</Text>}
          </TouchableOpacity>
        )}

        {/* Success banner — shown after KeyChain intent fired, confirmed by trust store check */}
        {installed && (
          <View style={styles.successBanner}>
            {verifying ? (
              <>
                <Text style={styles.successTitle}>⏳ Verifying installation…</Text>
                <ActivityIndicator color="#10b981" style={{ marginTop: 8 }} />
              </>
            ) : (
              <>
                <Text style={styles.successTitle}>✅ Certificate installed</Text>
                <Text style={styles.successText}>
                  The AI CAGE CA is now trusted on your device.{'\n'}
                  HTTPS traffic to AI endpoints will be intercepted and cleaned.
                </Text>
                <Text style={[styles.successText, { marginTop: 10, opacity: 0.7 }]}>
                  Tap "Done — Go to Dashboard" below to continue.
                </Text>
              </>
            )}
          </View>
        )}

        {/* Done */}
        <TouchableOpacity
          style={styles.doneButton}
          onPress={handleDone}
          accessibilityRole="button"
        >
          <Text style={styles.doneButtonText}>
            {installed ? 'Done — Go to Dashboard' : 'Skip for now'}
          </Text>
        </TouchableOpacity>

        {!installed && (
          <Text style={styles.skipNote}>
            You can install the certificate later from Dashboard → Settings.
            Without it, HTTPS traffic to AI APIs will not be intercepted.
          </Text>
        )}

      </ScrollView>
    </SafeAreaView>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const C = {
  bg:         '#0a0a0f',
  surface:    '#13131a',
  border:     '#1e1e2e',
  accent:     '#7c5cfc',
  accentMid:  '#a78bfa',
  text:       '#e2e8f0',
  muted:      '#94a3b8',
  success:    '#10b981',
  warning:    '#f59e0b',
  error:      '#ef4444',
};

const styles = StyleSheet.create({
  container:   { flex: 1, backgroundColor: C.bg },
  scroll:      { padding: 24, paddingBottom: 48 },

  // Header
  header:      { alignItems: 'center', marginBottom: 28 },
  icon:        { fontSize: 52, marginBottom: 12 },
  title:       { fontSize: 24, fontWeight: '800', color: C.text, marginBottom: 10, textAlign: 'center' },
  subtitle:    { fontSize: 14, color: C.muted, textAlign: 'center', lineHeight: 20 },

  // Why box
  whyBox:      { backgroundColor: C.surface, borderRadius: 14, padding: 18, marginBottom: 20, borderWidth: 1, borderColor: C.border },
  whyTitle:    { fontSize: 11, fontWeight: '700', color: C.accentMid, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1.2 },
  whyText:     { fontSize: 14, color: C.muted, lineHeight: 21 },

  // Stale CA warning
  staleBox:    { backgroundColor: '#1a1500', borderRadius: 14, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: '#a16207' },
  staleTitle:  { fontSize: 15, fontWeight: '800', color: C.warning, marginBottom: 8 },
  staleText:   { fontSize: 13, color: C.muted, lineHeight: 20, marginBottom: 14 },
  refreshButton: { backgroundColor: C.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  refreshButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  resetDoneBox: { backgroundColor: '#0d2d1f', borderRadius: 8, padding: 12, marginTop: 12, borderWidth: 1, borderColor: C.success },
  resetDoneText: { color: C.success, fontSize: 13, lineHeight: 18 },

  // Steps
  stepsContainer: { marginBottom: 24 },
  stepRow:     { flexDirection: 'row', marginBottom: 16, alignItems: 'flex-start' },
  stepBadge:   { width: 32, height: 32, borderRadius: 16, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginRight: 14, marginTop: 2 },
  stepBadgeText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  stepContent: { flex: 1 },
  stepTitle:   { fontSize: 15, fontWeight: '700', color: C.text, marginBottom: 3 },
  stepDesc:    { fontSize: 13, color: C.muted, lineHeight: 19 },

  // Error
  errorBox:    { backgroundColor: '#2d1515', borderRadius: 10, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: C.error },
  errorText:   { color: C.error, fontSize: 13, lineHeight: 19 },

  // Success
  successBanner: { backgroundColor: '#0d2d1f', borderRadius: 12, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: C.success },
  successTitle:  { color: C.success, fontSize: 15, fontWeight: '700', marginBottom: 10 },
  successText:   { color: C.success, fontSize: 14, lineHeight: 22 },

  // Buttons
  installButton:     { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 18, alignItems: 'center', marginBottom: 14 },
  installButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled:          { opacity: 0.6 },
  doneButton:        { borderWidth: 1, borderColor: C.accent, borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginBottom: 14 },
  doneButtonText:    { color: C.accentMid, fontSize: 16, fontWeight: '600' },
  skipNote:          { fontSize: 12, color: C.muted, textAlign: 'center', lineHeight: 18 },
});
