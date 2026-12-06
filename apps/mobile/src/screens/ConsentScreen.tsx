// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — Consent Screen (double-consent gate)
// Licensed under Business Source License 1.1

/**
 * @file ConsentScreen.tsx
 *
 * First screen the user sees. Implements the double-consent model:
 *   Gate 1 — App-level: user reads what will be intercepted and taps "Enable Protection"
 *   Gate 2 — Android system: VpnService.prepare() shows the OS-level VPN dialog
 *
 * The user proceeds to HomeScreen only after BOTH gates are cleared.
 * If the user declines either gate, they stay on this screen.
 *
 * LEGAL NOTE:
 *   This screen satisfies GDPR Art. 7 (freely given, specific, informed, unambiguous)
 *   and Android VPN permission requirements. Do not remove or simplify the disclosures.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useVpn, ConsentResult } from '../hooks/useVpn';

type Props = NativeStackScreenProps<RootStackParamList, 'Consent'>;

// What we intercept — shown to the user before they consent
const INTERCEPTED_SERVICES = [
  { name: 'ChatGPT / OpenAI', icon: '🤖' },
  { name: 'Claude (Anthropic)', icon: '🧠' },
  { name: 'Gemini (Google)', icon: '✨' },
  { name: 'Grok (xAI)', icon: '𝕏' },
  { name: 'DeepSeek', icon: '🔍' },
  { name: 'Mistral, Groq, Perplexity', icon: '⚡' },
  { name: '47 other AI endpoints', icon: '🌐' },
];

const GUARANTEES = [
  { text: 'All processing happens on this device', icon: '📱' },
  { text: 'Zero data sent to AI CAGE servers', icon: '🔒' },
  { text: 'No PII ever stored on disk', icon: '🗑️' },
  { text: 'You can disable at any time', icon: '✋' },
];

export function ConsentScreen({ navigation }: Props) {
  const { requestConsent, loading } = useVpn();
  const [step, setStep] = useState<
    'info' | 'requesting' | 'declined' | 'blocked' | 'module_missing'
  >('info');

  // Guard: prevent double-tap while request is in flight
  const handleEnable = async () => {
    if (loading || step === 'requesting') return;
    setStep('requesting');
    const result: ConsentResult = await requestConsent();
    if (result === 'granted') {
      navigation.replace('CertInstall');
    } else if (result === 'native_module_unavailable') {
      setStep('module_missing');
    } else if (result === 'blocked') {
      setStep('blocked');
    } else {
      // 'declined' — user explicitly tapped Deny on the Android dialog
      setStep('declined');
    }
  };

  const handleDeclined = () => {
    Alert.alert(
      'Permission Not Granted',
      'You tapped "Deny" on the Android confirmation.\n\n' +
        'AI CAGE needs this to intercept and clean your AI prompts on-device — ' +
        'nothing leaves your phone.',
      [
        { text: 'Try Again', onPress: () => setStep('info') },
        {
          text: 'Continue Without Protection',
          style: 'destructive',
          onPress: () => navigation.replace('Home'),
        },
      ],
    );
  };

  useEffect(() => {
    if (step === 'declined') handleDeclined();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // ── Module missing screen ─────────────────────────────────────────────────
  if (step === 'module_missing') {
    return (
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Text style={styles.logo}>⚠️</Text>
            <Text style={styles.title}>Update Required</Text>
            <Text style={styles.subtitle}>
              This build is missing a required component.{'\n'}
              Please uninstall and reinstall the latest version.
            </Text>
          </View>

          <View style={styles.noteBox}>
            <Text style={styles.noteText}>
              Technical detail: the Android VPN module (CageVpn) was not found.
              This is a build issue — it has nothing to do with your phone settings
              and is not caused by anything you did.
            </Text>
          </View>

          <View style={styles.noteBox}>
            <Text style={styles.noteText}>
              To fix:{'\n'}
              1. Uninstall AI CAGE from your phone.{'\n'}
              2. Download the latest APK from the official source.{'\n'}
              3. Install and reopen the app.
            </Text>
          </View>

          <TouchableOpacity
            style={styles.ctaButton}
            onPress={() => navigation.replace('Home')}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>Continue Without Protection</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Blocked dialog screen (MIUI / OneUI / Android restriction) ───────────
  if (step === 'blocked') {
    return (
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Text style={styles.logo}>⚙️</Text>
            <Text style={styles.title}>One Manual Step</Text>
            <Text style={styles.subtitle}>
              Your phone blocked the automatic VPN confirmation.{'\n'}
              This is a phone setting — not a refusal on your part.
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>How to enable it</Text>
            {MANUAL_VPN_STEPS.map((s, i) => (
              <View key={i} style={styles.manualRow}>
                <View style={styles.manualBadge}>
                  <Text style={styles.manualBadgeText}>{i + 1}</Text>
                </View>
                <View style={styles.manualContent}>
                  <Text style={styles.manualStepTitle}>{s.title}</Text>
                  <Text style={styles.manualStepDesc}>{s.desc}</Text>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.noteBox}>
            <Text style={styles.noteText}>
              Once you tap "Done — Try Again", AI CAGE checks the permission
              automatically and continues without showing the dialog again.
            </Text>
          </View>

          <TouchableOpacity
            style={styles.ctaButton}
            onPress={() => setStep('info')}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>Done — Try Again</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.skipButton}
            onPress={() => navigation.replace('Home')}
            accessibilityRole="button"
          >
            <Text style={styles.skipText}>Continue without protection</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Normal consent screen ─────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.logo}>🔐</Text>
          <Text style={styles.title}>AI CAGE</Text>
          <Text style={styles.subtitle}>
            Here is exactly what AI CAGE will do on your device — before you decide.
          </Text>
        </View>

        {/* What it intercepts */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>What will be intercepted</Text>
          <Text style={styles.sectionDesc}>
            AI CAGE creates a local VPN tunnel on your phone. When you send a
            message to an AI service, AI CAGE replaces your name, email, phone
            number and other personal data with safe placeholders before the
            message leaves your device. The AI never sees your real personal
            information.
          </Text>
          {INTERCEPTED_SERVICES.map((s) => (
            <View key={s.name} style={styles.listRow}>
              <Text style={styles.listIcon}>{s.icon}</Text>
              <Text style={styles.listText}>{s.name}</Text>
            </View>
          ))}
        </View>

        {/* Important limits */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Important limits</Text>
          <Text style={styles.sectionDesc}>
            Protection works for web browsers and apps that accept the security
            certificate AI CAGE installs. Some native Android apps (Android 7+)
            and apps with certificate pinning cannot be intercepted without
            additional steps.
          </Text>
        </View>

        {/* Guarantees */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Our guarantees</Text>
          {GUARANTEES.map((g) => (
            <View key={g.text} style={styles.listRow}>
              <Text style={styles.listIcon}>{g.icon}</Text>
              <Text style={styles.listText}>{g.text}</Text>
            </View>
          ))}
        </View>

        {/* Android note */}
        <View style={styles.noteBox}>
          <Text style={styles.noteText}>
            When you tap "Enable Protection" below, Android will show its own
            confirmation dialog. That dialog is mandatory — AI CAGE cannot skip
            it. Tap OK there to continue.
          </Text>
        </View>

        {/* CTA */}
        <TouchableOpacity
          style={[styles.ctaButton, (loading || step === 'requesting') && styles.ctaDisabled]}
          onPress={handleEnable}
          disabled={loading || step === 'requesting'}
          accessibilityRole="button"
          accessibilityLabel="Enable AI CAGE protection"
        >
          {loading || step === 'requesting' ? (
            <View style={styles.ctaLoadingRow}>
              <ActivityIndicator color="#fff" style={{ marginRight: 10 }} />
              <Text style={styles.ctaText}>Waiting for Android confirmation…</Text>
            </View>
          ) : (
            <Text style={styles.ctaText}>Enable Protection</Text>
          )}
        </TouchableOpacity>

        {/* Skip link */}
        <TouchableOpacity
          style={styles.skipButton}
          onPress={() => navigation.replace('Home')}
          disabled={loading || step === 'requesting'}
          accessibilityRole="button"
          accessibilityLabel="Continue without protection"
        >
          <Text style={styles.skipText}>Continue without protection</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

// ── Static data ───────────────────────────────────────────────────────────────

const MANUAL_VPN_STEPS = [
  {
    title: 'Open Android Settings',
    desc: 'Tap the gear icon on your home screen or pull down the notification bar and tap the settings icon.',
  },
  {
    title: 'Go to Network & Internet (or Connections)',
    desc: 'The exact name varies by phone brand — look for "Network", "Connections" or "Wi-Fi & Network".',
  },
  {
    title: 'Tap VPN',
    desc: 'You should see AI CAGE listed. Tap the toggle or tap "Connect".',
  },
  {
    title: 'Come back here and tap "Done — Try Again"',
    desc: 'AI CAGE will detect the permission automatically and continue.',
  },
];

// ── Styles ────────────────────────────────────────────────────────────────────

const COLORS = {
  bg:          '#0a0a0f',
  surface:     '#13131a',
  border:      '#1e1e2e',
  accent:      '#7c5cfc',
  accentLight: '#a78bfa',
  text:        '#e2e8f0',
  textMuted:   '#94a3b8',
  success:     '#10b981',
  warning:     '#f59e0b',
  error:       '#ef4444',
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  scroll: {
    padding: 24,
    paddingBottom: 48,
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logo: {
    fontSize: 56,
    marginBottom: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.text,
    letterSpacing: 2,
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 15,
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
  section: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.accentLight,
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  sectionDesc: {
    fontSize: 14,
    color: COLORS.textMuted,
    lineHeight: 20,
    marginBottom: 14,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  listIcon: {
    fontSize: 18,
    width: 32,
  },
  listText: {
    fontSize: 14,
    color: COLORS.text,
    flex: 1,
  },
  noteBox: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.accent,
  },
  noteText: {
    fontSize: 13,
    color: COLORS.textMuted,
    lineHeight: 20,
  },
  errorBox: {
    backgroundColor: '#2d1515',
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.error,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 13,
  },
  ctaButton: {
    backgroundColor: COLORS.accent,
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
    marginBottom: 16,
  },
  ctaDisabled: {
    opacity: 0.6,
  },
  ctaText: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  ctaLoadingRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  skipButton: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  skipText: {
    color: COLORS.textMuted,
    fontSize: 14,
  },
  // Manual VPN guide styles
  manualRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 18,
  },
  manualBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    marginTop: 2,
  },
  manualBadgeText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
  },
  manualContent: {
    flex: 1,
  },
  manualStepTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 3,
  },
  manualStepDesc: {
    fontSize: 13,
    color: COLORS.textMuted,
    lineHeight: 19,
  },
});
