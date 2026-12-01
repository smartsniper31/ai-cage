// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — Metro Bundler configuration for pnpm monorepo
// Licensed under Business Source License 1.1

/**
 * @file metro.config.js
 *
 * WHY THIS FILE EXISTS — pnpm symlink problem with AppEntry.js
 * ─────────────────────────────────────────────────────────────
 * expo/AppEntry.js contains:
 *   import App from '../../App';
 *
 * This relative path resolves correctly ONLY if Metro loads AppEntry.js
 * from apps/mobile/node_modules/expo/ (a symlink to the pnpm store).
 * From that symlink path, ../../App points to apps/mobile/App.tsx. ✓
 *
 * Without explicit configuration, Metro follows symlinks to their real
 * physical location in the pnpm virtual store:
 *   .pnpm/expo@51.0.39_.../node_modules/expo/AppEntry.js
 * From there, ../../App points inside .pnpm/ — nonexistent. ✗
 *
 * FIX — two settings that work together:
 *
 *   1. unstable_enableSymlinks: true
 *      Tells Metro to treat symlinks as first-class paths. When Metro
 *      encounters apps/mobile/node_modules/expo (symlink), it uses the
 *      symlink path for relative resolution, not the realpath.
 *
 *   2. extraNodeModules: { expo: projectRoot/node_modules/expo, ... }
 *      Explicitly pins expo (and other React singletons) to resolve from
 *      apps/mobile/node_modules/. This ensures AppEntry.js is loaded via
 *      the symlink path and ../../App resolves to apps/mobile/App.tsx.
 *
 *   3. @ai-cage/* -> packages/*/src
 *      Resolves workspace packages to their TypeScript sources instead of
 *      the ESM-compiled dist/ (same strategy as jest.config.js).
 *
 * References:
 *   https://dev.to/isaacaddis/working-expo-pnpm-workspaces-configuration-4k2l
 *   https://github.com/expo/expo/issues/27312
 */

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// ── 1. Watch workspace sources ────────────────────────────────────────────────
config.watchFolders = [workspaceRoot];

// ── 2. Enable symlink-aware resolution ───────────────────────────────────────
//   Metro uses symlink paths (not realpaths) for relative imports.
//   Required so AppEntry.js ../../App resolves via the symlink, not the store.
config.resolver.unstable_enableSymlinks = true;

// ── 3. Pin singletons to apps/mobile/node_modules ────────────────────────────
//   Forces Metro to load these packages from the local symlink, not the store.
//   Critical for expo (AppEntry.js path) and react/react-native (single instance).
const singletons = [
  'expo',
  'react',
  'react-native',
  'expo-modules-core',
  'expo-constants',
  'expo-status-bar',
];
config.resolver.extraNodeModules = singletons.reduce((acc, name) => {
  acc[name] = path.resolve(projectRoot, 'node_modules', name);
  return acc;
}, {
  // Workspace packages: resolve to TypeScript sources, not ESM dist/
  '@ai-cage/core':          path.resolve(workspaceRoot, 'packages/core/src'),
  '@ai-cage/presidio-lite': path.resolve(workspaceRoot, 'packages/presidio-lite/src'),
});

// ── 4. Module search paths ────────────────────────────────────────────────────
//   app node_modules first, then workspace root for transitive deps.
//   The pnpm store (.pnpm/node_modules) is included for transitive resolution.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// ── 5. Source extensions ──────────────────────────────────────────────────────
config.resolver.sourceExts = [
  'ts', 'tsx', 'js', 'jsx', 'json', 'cjs', 'mjs',
];

module.exports = config;
