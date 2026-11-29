#!/usr/bin/env node
/**
 * Prebuild @ai-cage/core and @ai-cage/presidio-lite before Metro bundle
 * Called by EAS Build via prebuildCommand
 * 
 * EAS will execute: pnpm expo node scripts/prebuild-packages.js --platform android
 * Node ignores unknown flags, so --platform android is harmless.
 */

const { execSync } = require('child_process');
const path = require('path');

function run(cmd, cwd) {
  console.log(`\n🔨 Running: ${cmd}`);
  console.log(`📂 Directory: ${cwd}\n`);
  
  try {
    execSync(cmd, {
      cwd,
      stdio: 'inherit',
      shell: true
    });
  } catch (error) {
    console.error(`❌ Command failed: ${cmd}`);
    process.exit(1);
  }
}

const rootDir = path.resolve(__dirname, '../../..');

console.log('═══════════════════════════════════════════════════════');
console.log('📦 Building AI CAGE workspace packages before Metro bundle');
console.log('═══════════════════════════════════════════════════════');

// Build @ai-cage/presidio-lite (core depends on it)
run('pnpm build', path.join(rootDir, 'packages/presidio-lite'));

// Build @ai-cage/core
run('pnpm build', path.join(rootDir, 'packages/core'));

console.log('\n✅ All packages built successfully');
console.log('📦 dist/ directories ready for Metro bundler\n');
