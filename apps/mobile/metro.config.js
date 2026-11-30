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
 *   This config does two things:
 *     1. Adds packages/ to watchFolders so Metro tracks changes there.
 *     2. Resolves @ai-cage/* to their TypeScript sources, letting
 *        babel-preset-expo (Babel) transpile them — exactly as Jest does
 *        via moduleNameMapper pointing to src/index.ts.
 *
 *   This matches the existing jest.config.js strategy and does NOT touch
 *   the packages themselves (no CJS build added, no package.json changed).
 */

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// ── 1. Watch the monorepo packages folder ────────────────────────────────────
config.watchFolders = [workspaceRoot];

// ── 2. Tell Metro where to look for modules ──────────────────────────────────
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// ── 3. Resolve @ai-cage/* to TypeScript sources (not ESM dist/) ──────────────
//
// Metro resolves these before node_modules lookup. Babel then transpiles
// the .ts files via babel-preset-expo — same path as jest.config.js uses.
config.resolver.extraNodeModules = {
  '@ai-cage/core':          path.resolve(workspaceRoot, 'packages/core/src'),
  '@ai-cage/presidio-lite': path.resolve(workspaceRoot, 'packages/presidio-lite/src'),
};

// ── 4. Enable TypeScript source file resolution ───────────────────────────────
//
// Metro needs to resolve .ts and .tsx from the packages/*/src/ directories.
// The default sourceExts already includes ts/tsx for the project root;
// we keep them and ensure they apply to watched folders too.
config.resolver.sourceExts = [
  'ts', 'tsx', 'js', 'jsx', 'json', 'cjs', 'mjs',
];

module.exports = config;
