"use strict";
// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — Expo Config Plugin: VPN permissions + MainApplication registration
// Licensed under Business Source License 1.1
Object.defineProperty(exports, "__esModule", { value: true });

/**
 * @file src/native/withVpnPermissions.js
 *
 * THIS IS THE FILE REFERENCED BY app.json "plugins": ["./src/native/withVpnPermissions.js"]
 * It runs during `expo prebuild` / EAS Build.
 *
 * Performs THREE operations, in order:
 *
 *  1. AndroidManifest: add VPN permissions
 *  2. AndroidManifest: declare AiCageVpnService
 *  3. MainApplication.kt: register CageVpnPackage in getPackages()
 *
 * WHY STEP 3 IS THE CRITICAL FIX:
 *   expo prebuild regenerates android/ from scratch each EAS build.
 *   Without this step, NativeModules.CageVpn === undefined at runtime.
 *   The JS fallback then rejects with NATIVE_MODULE_UNAVAILABLE — but
 *   BEFORE this fix, it resolved false, which was shown as "Permission Refused".
 *
 * IDEMPOTENCY:
 *   Every insertion is guarded with an existence check.
 *   Running this plugin multiple times produces the same result.
 *
 * EXPO/RN COMPATIBILITY:
 *   withMainApplication works with Expo SDK 51 (RN 0.74).
 *   The generated MainApplication.kt uses one of two forms for getPackages():
 *
 *   Form A (expression body — most common in Expo 51):
 *     override fun getPackages(): List<ReactPackage> = PackageList(this).packages
 *
 *   Form B (block body):
 *     override fun getPackages(): List<ReactPackage> {
 *       return PackageList(this).packages
 *     }
 *
 *   Both are detected and patched. The import is inserted once after the last
 *   existing import line.
 */

const { withAndroidManifest, withMainApplication } =
  require("expo/config-plugins");

// ─────────────────────────────────────────────────────────────────────────────
// Step 1 & 2 — AndroidManifest
// ─────────────────────────────────────────────────────────────────────────────

function withVpnManifest(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults;

    // Permissions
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
        manifest.manifest['uses-permission'].push({
          $: { 'android:name': perm },
        });
      }
    }

    // VpnService declaration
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

// ─────────────────────────────────────────────────────────────────────────────
// Step 3 — MainApplication.kt: register CageVpnPackage
// ─────────────────────────────────────────────────────────────────────────────

function withVpnPackage(config) {
  return withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents;

    // Idempotency guard — skip if already injected
    if (contents.includes('CageVpnPackage')) {
      return mod;
    }

    // Insert import after the last existing import line.
    // Regex: last "import ..." line followed by a non-import line.
    const importAdded = 'import io.aicage.mobile.vpn.CageVpnPackage\n';
    if (!contents.includes('import io.aicage.mobile.vpn.CageVpnPackage')) {
      contents = contents.replace(
        /(import [^\n]+\n)(?!import )/,
        (match) => match + importAdded
      );
    }

    // Form A — expression body (most common in Expo 51 generated code)
    const formA =
      /override fun getPackages\(\): List<ReactPackage> = PackageList\(this\)\.packages/;

    // Form B — block body
    const formB =
      /override fun getPackages\(\): List<ReactPackage> \{[\s\S]*?return PackageList\(this\)\.packages[\s\S]*?\}/;

    if (formA.test(contents)) {
      contents = contents.replace(
        formA,
        'override fun getPackages(): List<ReactPackage> =' +
          ' PackageList(this).packages.also { it.add(CageVpnPackage()) }'
      );
    } else if (formB.test(contents)) {
      // For block-body form, inject before `return` only if not already present
      // The committed MainApplication.kt already has packages.add(CageVpnPackage())
      // so the idempotency guard at the top of this function covers it.
      contents = contents.replace(formB, (match) =>
        match.replace(
          'return PackageList(this).packages',
          'val packages = PackageList(this).packages\n' +
            '            packages.add(CageVpnPackage())\n' +
            '            return packages'
        )
      );
    } else {
      // Neither form found — log a clear warning but do not silently fail.
      console.warn(
        '[AI CAGE withVpnPermissions] WARNING: could not locate getPackages() ' +
          'in the generated MainApplication.kt. ' +
          'CageVpnPackage was NOT injected. ' +
          'NativeModules.CageVpn will be undefined at runtime. ' +
          'Please check the generated MainApplication.kt and add ' +
          'CageVpnPackage() to getPackages() manually.'
      );
    }

    mod.modResults.contents = contents;
    return mod;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Compose & export
// ─────────────────────────────────────────────────────────────────────────────

const withVpnPermissions = (config) => {
  config = withVpnManifest(config);
  config = withVpnPackage(config);
  return config;
};

exports.default = withVpnPermissions;
