"use strict";
// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — Expo Config Plugin: inject VPN permissions + package registration
// Licensed under Business Source License 1.1
Object.defineProperty(exports, "__esModule", { value: true });

/**
 * @file withVpnPermissions.js
 *
 * Expo config plugin that runs during `expo prebuild` / EAS Build to:
 *
 *   1. Add VPN permissions to AndroidManifest.xml
 *   2. Declare AiCageVpnService in AndroidManifest.xml
 *   3. Register CageVpnPackage in MainApplication.kt
 *
 * WHY STEP 3 IS CRITICAL:
 *   expo prebuild regenerates android/ from scratch. Any MainApplication.kt
 *   written manually is overwritten. Without this plugin injecting
 *   CageVpnPackage into MainApplication, NativeModules.CageVpn is undefined
 *   at runtime → CageVpn.ts falls back to the mock → prepareVpn() returns
 *   false → useVpn sees 'declined' → ConsentScreen shows "Permission Refused"
 *   without ever opening the Android VPN dialog.
 *
 * IDEMPOTENCY:
 *   Both manifest and MainApplication modifications are guarded — they check
 *   whether the entry already exists before inserting. Safe to run multiple times.
 */

const { withAndroidManifest, withMainApplication, createRunOncePlugin } =
  require("expo/config-plugins");

// ── Step 1 & 2 : AndroidManifest modifications ───────────────────────────────

function withVpnManifest(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults;

    // ── Permissions ──────────────────────────────────────────────────────────
    const permissions = [
      'android.permission.BIND_VPN_SERVICE',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.INTERNET',
    ];

    if (!manifest.manifest['uses-permission']) {
      manifest.manifest['uses-permission'] = [];
    }
    for (const perm of permissions) {
      const exists = manifest.manifest['uses-permission'].some(
        (p) => p.$['android:name'] === perm
      );
      if (!exists) {
        manifest.manifest['uses-permission'].push({ $: { 'android:name': perm } });
      }
    }

    // ── VpnService declaration ────────────────────────────────────────────────
    const application = manifest.manifest.application?.[0];
    if (!application) return mod;

    if (!application.service) application.service = [];

    const vpnServiceName = 'io.aicage.mobile.vpn.AiCageVpnService';
    const alreadyService = application.service.some(
      (s) => s.$['android:name'] === vpnServiceName
    );
    if (!alreadyService) {
      application.service.push({
        $: {
          'android:name': vpnServiceName,
          'android:permission': 'android.permission.BIND_VPN_SERVICE',
          'android:exported': 'false',
          'android:foregroundServiceType': 'specialUse',
        },
        'intent-filter': [
          { action: [{ $: { 'android:name': 'android.net.VpnService' } }] },
        ],
        property: [
          {
            $: {
              'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
              'android:value': 'Network traffic filtering for on-device PII protection',
            },
          },
        ],
      });
    }

    return mod;
  });
}

// ── Step 3 : MainApplication.kt — register CageVpnPackage ────────────────────

function withVpnPackage(config) {
  return withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents;

    // Guard — if already injected, do nothing (idempotent)
    if (contents.includes('CageVpnPackage')) {
      return mod;
    }

    // Add the import at the top of the Kotlin imports block
    if (!contents.includes('import io.aicage.mobile.vpn.CageVpnPackage')) {
      // Insert after the last existing import line
      contents = contents.replace(
        /(import [^\n]+\n)(?!import )/,
        '$1import io.aicage.mobile.vpn.CageVpnPackage\n'
      );
    }

    // Add CageVpnPackage() to the getPackages() list.
    // The generated MainApplication.kt contains:
    //   override fun getPackages(): List<ReactPackage> = PackageList(this).packages
    // We replace it with a version that appends our package.
    //
    // Pattern covers both common Expo-generated forms:
    //   Form A: override fun getPackages(): List<ReactPackage> = PackageList(this).packages
    //   Form B: override fun getPackages(): List<ReactPackage> {
    //             return PackageList(this).packages
    //           }
    const formA = /override fun getPackages\(\): List<ReactPackage> = PackageList\(this\)\.packages/;
    const formB = /override fun getPackages\(\): List<ReactPackage> \{[\s\S]*?return PackageList\(this\)\.packages[\s\S]*?\}/;

    if (formA.test(contents)) {
      contents = contents.replace(
        formA,
        'override fun getPackages(): List<ReactPackage> = PackageList(this).packages.also { it.add(CageVpnPackage()) }'
      );
    } else if (formB.test(contents)) {
      contents = contents.replace(
        formB,
        (match) => match.replace(
          'return PackageList(this).packages',
          'val pkgs = PackageList(this).packages\n        pkgs.add(CageVpnPackage())\n        return pkgs'
        )
      );
    } else {
      // Fallback: inject a comment so the developer knows what to do manually
      console.warn(
        '[AI CAGE] withVpnPermissions: could not locate getPackages() in MainApplication.kt. ' +
        'Please add CageVpnPackage() manually.'
      );
    }

    mod.modResults.contents = contents;
    return mod;
  });
}

// ── Compose and export ────────────────────────────────────────────────────────

const withVpnPermissions = (config) => {
  config = withVpnManifest(config);
  config = withVpnPackage(config);
  return config;
};

exports.default = withVpnPermissions;
