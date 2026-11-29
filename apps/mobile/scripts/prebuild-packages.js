#!/usr/bin/env node
/**
 * Prebuild @ai-cage/core and @ai-cage/presidio-lite before Metro bundle
 * Called by EAS Build via prebuildCommand
 * 
 * EAS will execute: pnpm expo node scripts/prebuild-packages.js --platform android
 * We explicitly ignore --platform flag (EAS appends it automatically).
 */

const { execSync } = require('child_process');
const path = require('path');

// Parse and ignore --platform flag that EAS appends
const args = process.argv.slice(2);
const platformIndex = args.indexOf('--platform');
if (platformIndex !== -1) {
  console.log(`ℹ️  Ignoring --platform ${args[platformIndex + 1]} (appended by EAS)\n`);
}

function run(cmd, cwd) {
  console.log(`🔨 Running: ${cmd}`);
  console.log(`📂 Directory: ${cwd}\n`);
  
  try {
    execSync(cmd, {
      cwd,
      stdio: 'inherit',
      shell: true
    });
  } catch (error) {
    console.error(`\n❌ Command failed: ${cmd}`);
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

const rootDir = path.resolve(__dirname, '../../..');

console.log('═══════════════════════════════════════════════════════');
console.log('📦 AI CAGE Prebuild — Compile TypeScript packages');
console.log('═══════════════════════════════════════════════════════\n');

// Build @ai-cage/presidio-lite first (core depends on it)
run('pnpm build', path.join(rootDir, 'packages/presidio-lite'));

// Build @ai-cage/core
run('pnpm build', path.join(rootDir, 'packages/core'));

console.log('\n═══════════════════════════════════════════════════════');
console.log('✅ Packages built — dist/ ready for Metro bundler');
console.log('═══════════════════════════════════════════════════════\n');
