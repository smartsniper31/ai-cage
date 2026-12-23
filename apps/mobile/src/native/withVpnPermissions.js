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

const { withAndroidManifest, withMainApplication, withDangerousMod, withAppBuildGradle, withGradleProperties } =
  require("expo/config-plugins");
const path = require("path");
const fs   = require("fs");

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
      // Required on Android 9 and below to write to public Downloads
      'android.permission.WRITE_EXTERNAL_STORAGE',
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
// Step 3c — gradle.properties: disable Jetifier
//
// BouncyCastle bcprov-jdk18on-1.78.1 is compiled with Java 21 (class file
// major version 65). Jetifier cannot read class files beyond Java 11.
// Since RN 0.74 + Expo SDK 51 are fully AndroidX-compatible, Jetifier is
// unnecessary and must be disabled to avoid:
//   "Failed to transform bcprov-jdk18on-1.78.1.jar using Jetifier.
//    Unsupported class file major version 65."
//
// android.jetifier.ignorelist was attempted but did not reliably skip the
// transform across all AGP versions used by EAS. Disabling Jetifier entirely
// is the correct fix when the project is fully AndroidX.
// ─────────────────────────────────────────────────────────────────────────────

function withJetifierDisabled(config) {
  return withGradleProperties(config, (mod) => {
    const props = mod.modResults;

    // Remove enableJetifier=true if present
    const enableIdx = props.findIndex(
      (p) => p.type === "property" && p.key === "android.enableJetifier"
    );
    if (enableIdx !== -1) {
      props.splice(enableIdx, 1);
    }

    // Remove ignorelist if present (no longer needed)
    const ignoreIdx = props.findIndex(
      (p) => p.type === "property" && p.key === "android.jetifier.ignorelist"
    );
    if (ignoreIdx !== -1) {
      props.splice(ignoreIdx, 1);
    }

    // Set enableJetifier=false
    props.push({
      type: "property",
      key: "android.enableJetifier",
      value: "false",
    });

    console.log(
      "[AI CAGE withVpnPermissions] android.enableJetifier=false set in gradle.properties."
    );
    return mod;
  });
}
//
// expo prebuild regenerates app/build.gradle and removes any manually added
// dependencies. We re-add them here so LocalCertManager.kt can compile.
// ─────────────────────────────────────────────────────────────────────────────

function withBouncyCastle(config) {
  return withAppBuildGradle(config, (mod) => {
    const contents = mod.modResults.contents;

    // Idempotency guard
    if (contents.includes("bcpkix-jdk18on")) {
      return mod;
    }

    const bcBlock =
      "\n// AI CAGE — BouncyCastle for on-device TLS certificate generation\n" +
      "dependencies {\n" +
      '    implementation "org.bouncycastle:bcpkix-jdk18on:1.78.1"\n' +
      '    implementation "org.bouncycastle:bcprov-jdk18on:1.78.1"\n' +
      "}\n";

    mod.modResults.contents = contents + bcBlock;
    console.log("[AI CAGE withVpnPermissions] BouncyCastle added to app/build.gradle.");
    return mod;
  });
}
//
// WHY THIS IS NECESSARY:
//   expo prebuild --clean regenerates android/ from scratch. The Kotlin VPN
//   sources live in android/app/src/main/kotlin/ and are tracked in git, but
//   expo prebuild wipes and recreates android/. EAS Build does NOT run
//   `git checkout HEAD` to restore them (unlike Codemagic which did).
//   Without this step, CageVpnPackage.kt and its siblings are absent from the
//   source set → Kotlin compiler throws "Unresolved reference: vpn".
//
//   withDangerousMod runs after all other mods, just before prebuild writes the
//   android/ folder. We copy the Kotlin sources from their git-tracked location
//   into the destination source set so Gradle can compile them.
// ─────────────────────────────────────────────────────────────────────────────

function withVpnKotlinSources(config) {
  return withDangerousMod(config, [
    "android",
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;

      // Source: permanent location outside android/ (not wiped by prebuild --clean)
      const sourceDir = path.join(
        projectRoot,
        "src",
        "android-sources",
        "io",
        "aicage",
        "mobile",
        "vpn"
      );

      // Destination: the kotlin source set that Gradle compiles
      const destDir = path.join(
        projectRoot,
        "android",
        "app",
        "src",
        "main",
        "kotlin",
        "io",
        "aicage",
        "mobile",
        "vpn"
      );

      if (!fs.existsSync(sourceDir)) {
        console.error(
          `[AI CAGE withVpnPermissions] MISSING source directory: ${sourceDir}\n` +
            `  Run: cp -r android/app/src/main/kotlin/io/aicage/mobile/vpn src/android-sources/io/aicage/mobile/`
        );
        return mod;
      }

      // Create destination directory if it doesn't exist
      fs.mkdirSync(destDir, { recursive: true });

      // Copy each .kt file from permanent source to android/ source set
      const files = fs.readdirSync(sourceDir).filter((f) => f.endsWith(".kt"));
      let copied = 0;
      for (const file of files) {
        const src  = path.join(sourceDir, file);
        const dest = path.join(destDir, file);
        fs.copyFileSync(src, dest);
        copied++;
      }

      console.log(
        `[AI CAGE withVpnPermissions] Copied ${copied} Kotlin VPN source files to android source set.`
      );

      return mod;
    },
  ]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Compose & export
// ─────────────────────────────────────────────────────────────────────────────

const withVpnPermissions = (config) => {
  config = withVpnManifest(config);
  config = withVpnPackage(config);
  config = withJetifierDisabled(config);
  config = withBouncyCastle(config);
  config = withVpnKotlinSources(config);
  return config;
};

exports.default = withVpnPermissions;
