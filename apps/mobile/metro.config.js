// AI CAGE Mobile — Metro Bundler config for pnpm monorepo (Expo SDK 51)
//
// ENTRY POINT STRATEGY:
//   package.json "main" points to ./index.js (not node_modules/expo/AppEntry.js).
//   This eliminates the AppEntry.js ../../App symlink resolution problem entirely.
//   index.js lives in apps/mobile/ — the projectRoot — so Metro loads it via
//   an absolute path with no symlink traversal on any platform or package manager.
//
// @ai-cage/* RESOLUTION:
//   packages/core/src/index.ts re-exports with ".js" extensions (ESM convention).
//   Metro cannot resolve "./cage.js" when only "cage.ts" exists.
//   The resolveRequest hook intercepts:
//     a) bare @ai-cage/* names → packages/*/src/index.ts
//     b) "./something.js" imports from within packages/*/src/ → ./something.ts

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot   = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// ── 1. Watch workspace root ───────────────────────────────────────────────────
config.watchFolders = [workspaceRoot];

// ── 2. Enable symlink-aware resolution ───────────────────────────────────────
//    Still needed so Metro follows pnpm symlinks for transitive deps
//    (react-native, navigation, etc.) without resolving to realpaths.
config.resolver.unstable_enableSymlinks = true;

// ── 3. Module search paths — app-local first, then workspace root ─────────────
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot,   'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// ── 4. Pin React singletons to prevent duplicate instances ────────────────────
//    expo is NOT pinned here — index.js is the entry point now, so Metro
//    never needs to follow a symlink into the pnpm store for the entry file.
const singletons = ['react', 'react-native', 'expo-modules-core'];
config.resolver.extraNodeModules = singletons.reduce(function (acc, name) {
  acc[name] = path.resolve(projectRoot, 'node_modules', name);
  return acc;
}, {});

// ── 5. resolveRequest: @ai-cage/* and .js→.ts for workspace sources ──────────
const AI_CAGE_ENTRIES = {
  '@ai-cage/core':          path.resolve(workspaceRoot, 'packages/core/src/index.ts'),
  '@ai-cage/presidio-lite': path.resolve(workspaceRoot, 'packages/presidio-lite/src/index.ts'),
};

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = function (context, moduleName, platform) {
  // a) Bare workspace package names
  if (AI_CAGE_ENTRIES[moduleName]) {
    return { filePath: AI_CAGE_ENTRIES[moduleName], type: 'sourceFile' };
  }

  // b) Sibling ".js" imports from inside packages/*/src/ → remap to ".ts"
  if (
    moduleName.startsWith('./') &&
    moduleName.endsWith('.js') &&
    context.originModulePath &&
    context.originModulePath.includes('packages' + path.sep) &&
    context.originModulePath.includes(path.sep + 'src' + path.sep)
  ) {
    const tsPath = path.resolve(
      path.dirname(context.originModulePath),
      moduleName.slice(0, -3) + '.ts'
    );
    return { filePath: tsPath, type: 'sourceFile' };
  }

  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

// ── 6. Source extensions ──────────────────────────────────────────────────────
config.resolver.sourceExts = ['ts', 'tsx', 'js', 'jsx', 'json', 'cjs', 'mjs'];

module.exports = config;
