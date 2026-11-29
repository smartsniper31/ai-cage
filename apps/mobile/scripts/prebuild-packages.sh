#!/bin/bash
# Prebuild @ai-cage/core and @ai-cage/presidio-lite before Metro bundle
# Called by EAS Build before expo prebuild

set -e

echo "🔨 Building @ai-cage/core..."
cd ../../packages/core
pnpm build

echo "🔨 Building @ai-cage/presidio-lite..."
cd ../presidio-lite
pnpm build

echo "✅ Packages built successfully"
