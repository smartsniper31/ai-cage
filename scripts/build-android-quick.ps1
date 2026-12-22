# 🚀 SCRIPT DE BUILD RAPIDE ANDROID
# 📱 Build debug APK en 1 commande

Write-Host "🚀 BUILD ANDROID RAPIDE - AI CAGE" -ForegroundColor Cyan
Write-Host "=================================" -ForegroundColor Cyan

# 1. Aller dans le répertoire mobile
cd "c:\Users\frik\Desktop\stuff-final\AI CAGE\ai-cage\apps\mobile"
Write-Host "📍 Répertoire : $(Get-Location)" -ForegroundColor Yellow

# 2. Préparer le projet Android
Write-Host "🏗️  Préparation Android..." -ForegroundColor Green
npx expo prebuild --platform android --clean

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Expo prebuild échoué" -ForegroundColor Red
    exit 1
}

# 3. Build debug APK
Write-Host "🔨 Build debug APK..." -ForegroundColor Green
cd "android"
.\gradlew assembleDebug --no-daemon

# 4. Résultat
if ($LASTEXITCODE -eq 0) {
    $apkPath = "app\build\outputs\apk\debug\app-debug.apk"
    if (Test-Path $apkPath) {
        $apkSize = "{0:N2} MB" -f ((Get-Item $apkPath).Length / 1MB)
        Write-Host "" -ForegroundColor Green
        Write-Host "🎉 BUILD RÉUSSI !" -ForegroundColor Green
        Write-Host "📦 APK : $apkPath ($apkSize)" -ForegroundColor Yellow
        Write-Host "📁 Chemin : $(Resolve-Path $apkPath)" -ForegroundColor Gray
    }
} else {
    Write-Host "❌ Build échoué" -ForegroundColor Red
}