# Script de correction et build Android pour AI CAGE
# Usage: .\fix-and-build-android.ps1

param(
    [string]$BuildType = "debug"
)

Write-Host "🚀 AI CAGE Android Build Fixer" -ForegroundColor Cyan
Write-Host "======================================" -ForegroundColor Gray

# Configuration Java
$javaHome = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
$androidHome = "C:\Users\frik\AppData\Local\Android\Sdk"

# Vérification
Write-Host "🔍 Vérification environnement..." -ForegroundColor Yellow
if (-not (Test-Path $javaHome)) {
    Write-Host "❌ JAVA_HOME introuvable: $javaHome" -ForegroundColor Red
    exit 1
}
if (-not (Test-Path $androidHome)) {
    Write-Host "❌ ANDROID_HOME introuvable: $androidHome" -ForegroundColor Red
    exit 1
}

# Configuration environment
$env:JAVA_HOME = $javaHome
$env:ANDROID_HOME = $androidHome
$env:PATH = "$javaHome\bin;$androidHome\platform-tools;$env:PATH"

Write-Host "✅ Environnement configuré:" -ForegroundColor Green
Write-Host "   JAVA_HOME = $env:JAVA_HOME" -ForegroundColor Gray
Write-Host "   ANDROID_HOME = $env:ANDROID_HOME" -ForegroundColor Gray

# Vérification Java
Write-Host "🔍 Vérification Java..." -ForegroundColor Yellow
java -version 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Java non fonctionnel" -ForegroundColor Red
    exit 1
}

# Chemin des fichiers
$projectRoot = "c:\Users\frik\Desktop\stuff-final\AI CAGE\ai-cage"
$androidDir = "$projectRoot\apps\mobile\android"
$sourcesDir = "$projectRoot\apps\mobile\src\android-sources\io\aicage\mobile\vpn"
$kotlinDir = "$androidDir\app\src\main\kotlin\io\aicage\mobile\vpn"

# Étape 1: Correction des fichiers sources
Write-Host ""
Write-Host "🔧 Étape 1: Correction fichiers Kotlin..." -ForegroundColor Cyan

# Fix AiEndpointMatcher.kt - ajouter accolade manquante
$aiEndpointFile = "$sourcesDir\AiEndpointMatcher.kt"
if (Test-Path $aiEndpointFile) {
    # Vérifier si l'accolade fermante manque
    $content = Get-Content $aiEndpointFile -Raw
    $openBraces = ($content | Select-String -Pattern "\{" -AllMatches).Matches.Count
    $closeBraces = ($content | Select-String -Pattern "\}" -AllMatches).Matches.Count
    
    if ($openBraces -gt $closeBraces) {
        # Ajouter accolade manquante
        Add-Content -Path $aiEndpointFile -Value "}"
        Write-Host "✅ Accolade fermante ajoutée à AiEndpointMatcher.kt" -ForegroundColor Green
    } else {
        Write-Host "✅ AiEndpointMatcher.kt déjà correct" -ForegroundColor Green
    }
    
    # Copier vers le dossier Android
    Copy-Item -Path $aiEndpointFile -Destination "$kotlinDir\AiEndpointMatcher.kt" -Force
    Write-Host "✅ Fichier copié vers Android build" -ForegroundColor Green
} else {
    Write-Host "❌ Fichier introuvable: $aiEndpointFile" -ForegroundColor Red
    exit 1
}

# Étape 2: Vérifier LocalMitmProxy.kt
$localProxyFile = "$sourcesDir\LocalMitmProxy.kt"
if (Test-Path $localProxyFile) {
    Copy-Item -Path $localProxyFile -Destination "$kotlinDir\LocalMitmProxy.kt" -Force
    Write-Host "✅ LocalMitmProxy.kt copié" -ForegroundColor Green
}

# Étape 3: Prebuild Expo si nécessaire
Write-Host ""
Write-Host "🔧 Étape 2: Prebuild Expo..." -ForegroundColor Cyan
cd "$projectRoot\apps\mobile"
npx expo prebuild --platform android --clean 2>&1 | Out-Null
Write-Host "✅ Expo prebuild terminé" -ForegroundColor Green

# Étape 4: Build Android
Write-Host ""
Write-Host "🔧 Étape 3: Build Android ($BuildType)..." -ForegroundColor Cyan
cd $androidDir

if ($BuildType -eq "release") {
    $buildTask = "assembleRelease"
    $apkPath = "app\build\outputs\apk\release\app-release.apk"
} else {
    $buildTask = "assembleDebug"
    $apkPath = "app\build\outputs\apk\debug\app-debug.apk"
}

Write-Host "⚡ Démarrage du build (cela peut prendre 5-15 min)..." -ForegroundColor Yellow
$buildOutput = .\gradlew.bat $buildTask --no-daemon --console=plain 2>&1

# Analyser le résultat
$success = $buildOutput -match "BUILD SUCCESSFUL"
$failed = $buildOutput -match "BUILD FAILED"

if ($success) {
    Write-Host ""
    Write-Host "🎉 🎉 🎉 BUILD RÉUSSI !" -ForegroundColor Green
    
    if (Test-Path $apkPath) {
        $fileInfo = Get-Item $apkPath
        Write-Host "✅ APK généré:" -ForegroundColor Green
        Write-Host "   Chemin: $($fileInfo.FullName)" -ForegroundColor Gray
        Write-Host "   Taille: $([math]::Round($fileInfo.Length / 1024 / 1024, 2)) MB" -ForegroundColor Gray
        Write-Host "   Date: $($fileInfo.LastWriteTime)" -ForegroundColor Gray
        
        # Ouvrir le dossier
        explorer.exe /select,"$apkPath"
    }
} elseif ($failed) {
    Write-Host ""
    Write-Host "💥 BUILD ÉCHOUÉ" -ForegroundColor Red
    Write-Host "🔍 Extrait des erreurs:" -ForegroundColor Yellow
    
    # Extraire les erreurs Kotlin
    $kotlinErrors = $buildOutput | Select-String -Pattern "ERROR|FAILED|Unresolved reference|Missing" -Context 0,3
    foreach ($err in $kotlinErrors) {
        Write-Host "   $err" -ForegroundColor Red
    }
    
    # Écrire le log complet
    $logFile = "$projectRoot\android-build-error.log"
    $buildOutput | Out-File -FilePath $logFile -Encoding UTF8
    Write-Host "📄 Log complet: $logFile" -ForegroundColor Yellow
} else {
    Write-Host "❓ Build terminé avec statut inconnu" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "✨ Script terminé" -ForegroundColor Cyan