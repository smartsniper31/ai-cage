// AI CAGE Mobile - Metro Bundler config for pnpm monorepo (Expo SDK 51)
//
// PROBLEM CHAIN (documented for future maintainers):
//
//  1. extraNodeModules pointing to packages/*/src/ BREAKS Metro because
//     src/index.ts re-exports with ".js" extensions (e.g. './cage.js').
//     Those .js files don't exist in src/ — only .ts files do.
//     Metro cannot resolve './cage.js' when only 'cage.ts' is present.
//
//  2. The correct fix is to let Metro resolve @ai-cage/* through the
//     normal pnpm symlink in apps/mobile/node_modules/@ai-cage/, which
//     points to packages/*/  — where BOTH src/ and dist/ exist.
//     We then override the "main" field to point at src/index.ts instead
//     of dist/index.js via the resolver.resolveRequest hook, so Metro
//     compiles TypeScript sources directly (no ESM dist/ involved).
//
//  3. unstable_enableSymlinks: true — Metro uses symlink paths not
//     realpaths. Required so AppEntry.js "../../App" resolves via
//     apps/mobile/node_modules/expo (symlink) → apps/mobile/App.tsx.
//     Without this, Metro follows the symlink to the pnpm store and
//     "../../App" points into .pnpm/ — nonexistent.
//
//  4. nodeModulesPaths: [projectRoot/node_modules, workspaceRoot/node_modules]
//     Lets Metro find transitive deps from both the app and the workspace root.
//     The app's node_modules is listed FIRST so expo/AppEntry.js is loaded
//     via the local symlink (correct ../../App path), not the pnpm store.

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot  = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// ── 1. Watch workspace root so Metro tracks source changes ────────────────
config.watchFolders = [workspaceRoot];

// ── 2. Enable symlink-aware resolution (fixes AppEntry.js ../../App) ─────
config.resolver.unstable_enableSymlinks = true;

// ── 3. Module search paths — app-local first, then workspace root ─────────
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot,  'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// ── 4. Pin React singletons to apps/mobile to prevent duplicate instances ─
//    expo is pinned here too so AppEntry.js always loads via the local
//    symlink where ../../App correctly resolves to apps/mobile/App.tsx.
const singletons = [
  'expo',
  'react',
  'react-native',
  'expo-modules-core',
  'expo-constants',
  'expo-status-bar',
];
config.resolver.extraNodeModules = singletons.reduce(function (acc, name) {
  acc[name] = path.resolve(projectRoot, 'node_modules', name);
  return acc;
}, {});

// ── 5. Custom resolver: redirect @ai-cage/* to TypeScript sources ─────────
//    packages/core/src/index.ts re-exports with ".js" extensions.
//    Metro cannot resolve "./cage.js" when only "cage.ts" exists in src/.
//    Solution: intercept the package entry-point and return src/index.ts
//    directly, then let Metro resolve all subsequent ".js" sibling imports
//    as ".ts" via the sourceExts extension map.
const AI_CAGE_PACKAGES = {
  '@ai-cage/core':          path.resolve(workspaceRoot, 'packages/core/src/index.ts'),
  '@ai-cage/presidio-lite': path.resolve(workspaceRoot, 'packages/presidio-lite/src/index.ts'),
};

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = function (context, moduleName, platform) {
  // Intercept bare package names for workspace packages
  if (AI_CAGE_PACKAGES[moduleName]) {
    return { filePath: AI_CAGE_PACKAGES[moduleName], type: 'sourceFile' };
  }

  // Intercept ".js" sibling imports that come from inside packages/*/src/
  // e.g. "./cage.js" required from packages/core/src/index.ts
  // These files don't exist as .js — remap to .ts
  if (
    moduleName.startsWith('./') &&
    moduleName.endsWith('.js') &&
    context.originModulePath &&
    context.originModulePath.includes('packages' + path.sep) &&
    context.originModulePath.includes(path.sep + 'src' + path.sep)
  ) {
    const tsName = moduleName.slice(0, -3) + '.ts';
    const dir    = path.dirname(context.originModulePath);
    const tsPath = path.resolve(dir, tsName);
    return { filePath: tsPath, type: 'sourceFile' };
  }

  // Default resolution for everything else
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

// ── 6. Source extensions ──────────────────────────────────────────────────
config.resolver.sourceExts = ['ts', 'tsx', 'js', 'jsx', 'json', 'cjs', 'mjs'];

module.exports = config;
