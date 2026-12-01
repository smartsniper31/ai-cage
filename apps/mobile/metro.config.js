// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile — Metro Bundler configuration for pnpm monorepo
// Licensed under Business Source License 1.1

/**
 * @file metro.config.js
 *
 * WHY THIS FILE EXISTS:
 *   @ai-cage/core and @ai-cage/presidio-lite are compiled with module:"ESNext"
 *   (required by the VS Code extension and desktop app). Metro cannot process
 *   raw ESM .js files outside of node_modules without explicit configuration.
 *
 *   CRITICAL CONSTRAINT — pnpm virtual store + AppEntry.js path:
 *     expo/AppEntry.js contains `import App from '../../App'`.
 *     This relative path is correct only when Metro resolves expo from
 *     apps/mobile/node_modules/expo (a symlink to the project root).
 *     If nodeModulesPaths includes the monorepo root node_modules, Metro
 *     finds expo inside the pnpm virtual store (.pnpm/expo@51.../), where
 *     ../../App resolves to a nonexistent path → build fails.
 *
 *   SOLUTION:
 *     - Do NOT add the monorepo root node_modules to nodeModulesPaths.
 *     - Use watchFolders to make Metro aware of packages/ source files.
 *     - Use extraNodeModules only for @ai-cage/* workspace packages,
 *       pointing them directly to their TypeScript sources.
 *     - Leave all other module resolution (expo, react-native, etc.)
 *       to Metro's default: apps/mobile/node_modules/ symlinks.
 */

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// ── 1. Watch workspace packages so Metro tracks changes in sources ────────────
//   watchFolders tells Metro which directories to watch for file changes.
//   It does NOT affect module resolution — only file watching.
config.watchFolders = [workspaceRoot];

// ── 2. Resolve @ai-cage/* workspace packages to TypeScript sources ────────────
//   extraNodeModules intercepts specific package names before the normal
//   node_modules lookup. We point them to packages/*/src so Metro+Babel
//   transpiles the TS sources directly (same strategy as jest.config.js).
//
//   We do NOT touch nodeModulesPaths here — that would cause Metro to
//   resolve expo from the pnpm virtual store, breaking AppEntry.js.
config.resolver.extraNodeModules = {
  '@ai-cage/core':          path.resolve(workspaceRoot, 'packages/core/src'),
  '@ai-cage/presidio-lite': path.resolve(workspaceRoot, 'packages/presidio-lite/src'),
};

// ── 3. Source extensions including TypeScript ─────────────────────────────────
//   Required so Metro resolves .ts/.tsx files from packages/*/src/ correctly.
config.resolver.sourceExts = [
  'ts', 'tsx', 'js', 'jsx', 'json', 'cjs', 'mjs',
];

module.exports = config;
