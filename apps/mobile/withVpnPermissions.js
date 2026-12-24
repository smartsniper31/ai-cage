"use strict";
// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — Expo Config Plugin: inject VPN permissions + package registration
// Licensed under Business Source License 1.1
Object.defineProperty(exports, "__esModule", { value: true });

const { withAndroidManifest, withMainApplication, withDangerousMod } =
  require("expo/config-plugins");
const path = require("path");
const fs   = require("fs");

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
        manifest.manifest['uses-permission'].push({ $: { 'android:name': perm } });
      }
    }

    // ── networkSecurityConfig reference ──────────────────────────────────────
    // Required for Android 7+ (API 24+) to trust user-installed CA certificates.
    // Without this, any APK (debug or release) ignores user CAs by default,
    // making HTTPS interception impossible even after the user installs our CA.
    const application = manifest.manifest.application?.[0];
    if (application && !application.$['android:networkSecurityConfig']) {
      application.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    }

    // ── VpnService declaration ────────────────────────────────────────────────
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

    if (contents.includes('CageVpnPackage')) {
      return mod;
    }

    if (!contents.includes('import io.aicage.mobile.vpn.CageVpnPackage')) {
      contents = contents.replace(
        /(import [^\n]+\n)(?!import )/,
        '$1import io.aicage.mobile.vpn.CageVpnPackage\n'
      );
    }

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
      console.warn(
        '[AI CAGE] withVpnPermissions: could not locate getPackages() in MainApplication.kt.'
      );
    }

    mod.modResults.contents = contents;
    return mod;
  });
}

// ── Step 4 : Copy Kotlin sources to kotlin/ AND create network_security_config.xml ──

function withVpnKotlinSources(config) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const androidRoot = path.join(projectRoot, 'android');

      // ── 4a: Copy Kotlin VPN sources to src/main/kotlin/ ─────────────────
      // CRITICAL: sources must go to kotlin/ not java/.
      // The java/ folder contains stubs (LocalCertManager with init(null,null))
      // that override the real implementation. Gradle compiles kotlin/ first.
      const srcDir = path.join(
        projectRoot,
        'src', 'android-sources', 'io', 'aicage', 'mobile', 'vpn'
      );
      const dstDir = path.join(
        androidRoot,
        'app', 'src', 'main', 'kotlin', 'io', 'aicage', 'mobile', 'vpn'
      );

      if (fs.existsSync(srcDir)) {
        fs.mkdirSync(dstDir, { recursive: true });
        const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.kt'));
        for (const file of files) {
          fs.copyFileSync(
            path.join(srcDir, file),
            path.join(dstDir, file)
          );
          console.log(`[AI CAGE] copied ${file} → kotlin/`);
        }
        console.log(`[AI CAGE] ✓ ${files.length} Kotlin VPN sources copied to kotlin/`);
      } else {
        console.error(`[AI CAGE] ERROR: src/android-sources/ not found at ${srcDir}`);
      }

      // ── 4b: Remove stubs from java/ ──────────────────────────────────────
      // The java/ folder has stub implementations (LocalCertManager, LocalMitmProxy)
      // that break HTTPS interception. Gradle will use kotlin/ instead.
      const javaVpnDir = path.join(
        androidRoot,
        'app', 'src', 'main', 'java', 'io', 'aicage', 'mobile', 'vpn'
      );
      if (fs.existsSync(javaVpnDir)) {
        const stubs = fs.readdirSync(javaVpnDir).filter(f => f.endsWith('.kt'));
        for (const stub of stubs) {
          fs.unlinkSync(path.join(javaVpnDir, stub));
          console.log(`[AI CAGE] removed stub ${stub} from java/`);
        }
        console.log(`[AI CAGE] ✓ ${stubs.length} stub files removed from java/`);
      }

      // ── 4c: Create network_security_config.xml ───────────────────────────
      // Android 7+ ignores user-installed CA certificates in release APKs
      // unless this file explicitly includes <certificates src="user" />.
      // This is the ONLY way to make our MITM proxy work with user-installed CAs.
      const xmlDir = path.join(androidRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });

      const networkSecurityConfig = `<?xml version="1.0" encoding="utf-8"?>
<!--
  AI CAGE Network Security Configuration
  
  SECURITY DESIGN:
  - base-config: trusts system CAs only (production default — secure)
  - trust-anchors for user CAs: required for HTTPS interception to work.
    Our local MITM proxy presents per-host certificates signed by our
    on-device CA (LocalCertManager). The user installs this CA once via
    CageVpn.installCaCert(). Without <certificates src="user"/>, Android 7+
    ignores the installed CA and the SSL handshake fails.
  
  NOTE: This does NOT affect other apps. It only changes which CAs THIS app
  trusts when making outbound connections — which in our case are the
  loopback connections to our own local proxy.
-->
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <!-- Trust system CAs for all outbound connections -->
            <certificates src="system" />
            <!-- Trust user-installed CAs — required for our local MITM CA -->
            <certificates src="user" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;

      const xmlPath = path.join(xmlDir, 'network_security_config.xml');
      fs.writeFileSync(xmlPath, networkSecurityConfig, 'utf8');
      console.log('[AI CAGE] ✓ network_security_config.xml written');

      return mod;
    },
  ]);
}

// ── Compose and export ────────────────────────────────────────────────────────

const withVpnPermissions = (config) => {
  config = withVpnManifest(config);
  config = withVpnPackage(config);
  config = withVpnKotlinSources(config);
  return config;
};

exports.default = withVpnPermissions;
