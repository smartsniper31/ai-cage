/**
 * @file index.js — AI CAGE Mobile entry point
 *
 * WHY THIS FILE EXISTS:
 *   The default entry point "node_modules/expo/AppEntry.js" contains:
 *     import App from '../../App';
 *   This relative path resolves correctly only when Metro loads AppEntry.js
 *   via the symlink at apps/mobile/node_modules/expo/. On EAS (Linux pnpm),
 *   Metro 0.80 normalises the projectRoot via fs.realpath() before building
 *   module paths, so AppEntry.js ends up loaded from the pnpm virtual store
 *   (.pnpm/expo@51.../node_modules/expo/), where ../../App points nowhere.
 *
 *   This file replaces AppEntry.js entirely. It lives in apps/mobile/ — the
 *   projectRoot itself — so Metro always loads it from an absolute path with
 *   no symlink traversal. The import './App' is then resolved relative to
 *   apps/mobile/, which is correct on every platform and every package manager.
 *
 *   package.json "main" is updated to point here instead of AppEntry.js.
 *
 * BOOT ORDER (preserved from App.tsx):
 *   registerCageBridgeGlobal() runs as the first side-effect in App.tsx
 *   (top-level import + immediate call). Importing App below triggers that
 *   side-effect before registerRootComponent mounts the component tree,
 *   which is the same order AppEntry.js used.
 */
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
