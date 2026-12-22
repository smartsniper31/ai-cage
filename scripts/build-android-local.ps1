# 🏗️ SCRIPT DE BUILD ANDROID LOCAL
# 📱 Génère APK debug/release localement

param(
    [Parameter(Mandatory=$false)]
    [ValidateSet("debug", "release")]
    [string]$BuildType = "debug",
    
    [Parameter(Mandatory=$false)]
    [switch]$Clean = $false,
    
    [Parameter(Mandatory=$false)]
    [switch]$Test = $false
)

Write-Host "=========================================" -ForegroundColor Cyan
Write-Host "🏗️  BUILD ANDROID LOCAL - AI CAGE MOBILE" -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan
Write-Host "📍 Build type: $BuildType" -ForegroundColor Yellow
Write-Host "📁 Workspace: $(Get-Location)" -ForegroundColor Yellow
Write-Host ""

# 1. Vérifier les pré-requis
Write-Host "🔍 Vérification des pré-requis..." -ForegroundColor Green

# Java
$javaVersion = java -version 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Java non installé ou non dans PATH" -ForegroundColor Red
    Write-Host "📥 Télécharger : https://adoptium.net/temurin/releases/" -ForegroundColor Yellow
    exit 1
}
Write-Host "✅ Java : $($javaVersion | Select-String 'version')" -ForegroundColor Green

# Node.js
$nodeVersion = node --version
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Node.js non installé" -ForegroundColor Red
    exit 1
}
Write-Host "✅ Node.js : $nodeVersion" -ForegroundColor Green

# Android SDK
if (-not $env:ANDROID_HOME) {
    Write-Host "⚠️  ANDROID_HOME non défini" -ForegroundColor Yellow
    Write-Host "ℹ️  Définir :" -ForegroundColor Gray
    Write-Host "   \$env:ANDROID_HOME = 'C:\Users\frik\AppData\Local\Android\Sdk'" -ForegroundColor Gray
    Write-Host "   OU installer Android Studio" -ForegroundColor Gray
}

# 2. Exécuter les tests si demandé
if ($Test) {
    Write-Host "🧪 Exécution des tests..." -ForegroundColor Cyan
    cd "$PSScriptRoot\.."
    pnpm --filter "@ai-cage/presidio-lite" test
    if ($LASTEXITCODE -ne 0) {
        Write-Host "❌ Tests presidio-lite échoués" -ForegroundColor Red
        exit 1
    }
    
    pnpm --filter "@ai-cage/core" test
    if ($LASTEXITCODE -ne 0) {
        Write-Host "❌ Tests core échoués" -ForegroundColor Red
        exit 1
    }
    Write-Host "✅ 202 tests core validés" -ForegroundColor Green
}

# 3. Aller dans le répertoire mobile
$mobileDir = "$PSScriptRoot\..\apps\mobile"
if (-not (Test-Path $mobileDir)) {
    Write-Host "❌ Répertoire mobile non trouvé : $mobileDir" -ForegroundColor Red
    exit 1
}

cd $mobileDir
Write-Host "📁 Répertoire mobile : $(Get-Location)" -ForegroundColor Green

# 4. Clean si demandé
if ($Clean) {
    Write-Host "🧹 Nettoyage des builds précédents..." -ForegroundColor Cyan
    if (Test-Path "android") {
        Remove-Item -Recurse -Force "android" -ErrorAction SilentlyContinue
        Write-Host "✅ Répertoire android supprimé" -ForegroundColor Green
    }
}

# 5. Préparer le projet Android avec Expo
Write-Host "🏗️  Préparation du projet Android avec Expo..." -ForegroundColor Cyan
npx expo prebuild --platform android --clean
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Expo prebuild échoué" -ForegroundColor Red
    exit 1
}
Write-Host "✅ Expo prebuild terminé" -ForegroundColor Green

# 6. Vérifier que les sources Kotlin sont copiées
Write-Host "🔍 Vérification des sources Kotlin..." -ForegroundColor Cyan
$vpnSrcDir = "android\app\src\main\kotlin\io\aicage\mobile\vpn"
if (-not (Test-Path $vpnSrcDir)) {
    Write-Host "❌ Répertoire sources VPN non trouvé" -ForegroundColor Red
    exit 1
}

$requiredFiles = @(
    "AiCageVpnService.kt",
    "AiEndpointMatcher.kt", 
    "CageBridge.kt",
    "CageNativeModule.kt",
    "CageVpnModule.kt",
    "CageVpnPackage.kt",
    "LocalCertManager.kt",
    "LocalMitmProxy.kt"
)

$missing = @()
foreach ($file in $requiredFiles) {
    if (-not (Test-Path "$vpnSrcDir\$file")) {
        $missing += $file
    }
}

if ($missing.Count -gt 0) {
    Write-Host "❌ Fichiers Kotlin manquants :" -ForegroundColor Red
    foreach ($file in $missing) {
        Write-Host "   - $file" -ForegroundColor Red
    }
    exit 1
}
Write-Host "✅ 8 fichiers Kotlin VPN présents" -ForegroundColor Green

# 7. Vérifier Jetifier désactivé
Write-Host "🔧 Vérification Jetifier désactivé..." -ForegroundColor Cyan
$gradleProps = "android\gradle.properties"
if (Test-Path $gradleProps) {
    $jetifierDisabled = Select-String -Path $gradleProps -Pattern "^android\.enableJetifier=false"
    if (-not $jetifierDisabled) {
        Write-Host "❌ Jetifier n'est pas désactivé" -ForegroundColor Red
        # Corriger automatiquement
        Add-Content -Path $gradleProps -Value "`nandroid.enableJetifier=false" -NoNewline
        Write-Host "✅ Jetifier désactivé automatiquement" -ForegroundColor Green
    } else {
        Write-Host "✅ Jetifier déjà désactivé" -ForegroundColor Green
    }
}

# 8. Aller dans android directory
cd "android"
Write-Host "📁 Répertoire Android : $(Get-Location)" -ForegroundColor Green

# 9. Exécuter le build Gradle
Write-Host "🚀 Démarrage du build Gradle ($BuildType)..." -ForegroundColor Cyan

if ($BuildType -eq "debug") {
    # Build debug
    .\gradlew assembleDebug --no-daemon
    $apkPath = "app\build\outputs\apk\debug\app-debug.apk"
} else {
    # Build release avec keystore test
    Write-Host "🔑 Configuration keystore test..." -ForegroundColor Yellow
    
    $keystoreFile = "test-release.keystore"
    if (-not (Test-Path $keystoreFile)) {
        Write-Host "🔑 Génération keystore test..." -ForegroundColor Yellow
        keytool -genkeypair -v `
            -keystore $keystoreFile `
            -alias test-alias -keyalg RSA -keysize 2048 `
            -validity 10000 `
            -storepass testpassword `
            -keypass testpassword `
            -dname "CN=AI CAGE Test, OU=Mobile, O=AI CAGE, L=Tunis, ST=Tunisia, C=TN"
        Write-Host "✅ Keystore test généré" -ForegroundColor Green
    }
    
    # Créer keystore.properties
    $keystoreProps = @"
storePassword=testpassword
keyPassword=testpassword
keyAlias=test-alias
storeFile=test-release.keystore
"@
    Set-Content -Path "keystore.properties" -Value $keystoreProps
    
    Write-Host "🔑 Build release avec keystore test..." -ForegroundColor Yellow
    .\gradlew assembleRelease `
        -Pandroid.injected.signing.store.file=$keystoreFile `
        -Pandroid.injected.signing.store.password=testpassword `
        -Pandroid.injected.signing.key.alias=test-alias `
        -Pandroid.injected.signing.key.password=testpassword `
        --no-daemon
    
    $apkPath = "app\build\outputs\apk\release\app-release.apk"
}

# 10. Vérifier le résultat
if ($LASTEXITCODE -eq 0) {
    if (Test-Path $apkPath) {
        $apkSize = "{0:N2} MB" -f ((Get-Item $apkPath).Length / 1MB)
        Write-Host "" -ForegroundColor Green
        Write-Host "=========================================" -ForegroundColor Green
        Write-Host "🎉 BUILD RÉUSSI !" -ForegroundColor Green
        Write-Host "=========================================" -ForegroundColor Green
        Write-Host "📦 APK généré : $apkPath" -ForegroundColor Yellow
        Write-Host "📏 Taille : $apkSize" -ForegroundColor Yellow
        Write-Host "📁 Chemin complet : $(Resolve-Path $apkPath)" -ForegroundColor Yellow
        Write-Host ""
        
        # Informations supplémentaires
        if ($BuildType -eq "release") {
            Write-Host "🔑 Keystore test :" -ForegroundColor Cyan
            Write-Host "   Fichier : test-release.keystore" -ForegroundColor Gray
            Write-Host "   Password : testpassword" -ForegroundColor Gray
            Write-Host "   Alias : test-alias" -ForegroundColor Gray
            Write-Host ""
        }
        
        Write-Host "📱 Pour installer sur un appareil :" -ForegroundColor Cyan
        Write-Host "   adb install $(Resolve-Path $apkPath)" -ForegroundColor Gray
        Write-Host ""
        
        Write-Host "🔍 Pour vérifier l'installation :" -ForegroundColor Cyan
        Write-Host "   adb shell pm list packages | findstr aicage" -ForegroundColor Gray
    } else {
        Write-Host "⚠️  APK non trouvé à : $apkPath" -ForegroundColor Yellow
    }
} else {
    Write-Host "" -ForegroundColor Red
    Write-Host "❌ BUILD ÉCHOUÉ" -ForegroundColor Red
    Write-Host "=========================================" -ForegroundColor Red
    Write-Host "Dernière commande : .\gradlew assemble$($BuildType.ToUpper())" -ForegroundColor Red
    Write-Host "Code d'erreur : $LASTEXITCODE" -ForegroundColor Red
    exit 1
}

Write-Host "" -ForegroundColor Green
Write-Host "✅ Script terminé avec succès" -ForegroundColor Green
Write-Host "⏱️  Durée : $(Get-Date)" -ForegroundColor Gray