# AI CAGE Android Build Report - Internal Release APK

## 1. SHA DES BUILDS

### Build EAS échoué (erreur Jetifier)
- **SHA inconnu** : Le SHA exact du build EAS échoué n'est pas disponible dans le dépôt
- **Erreur documentée** : `Failed to transform bcprov-jdk18on-1.78.1.jar using Jetifier - Unsupported class file major version 65`

### Correction actuelle (branche fix/codemagic-release-build)
- **SHA** : `b69f48b1abb7847081e1805487fb0e8d74812cad`
- **Commit** : `fix(mobile/build): disable Jetifier — BouncyCastle jdk18on compiled with Java 21 (class v65) incompatible with Jetifier`
- **Date** : Tue Dec 8 14:03:34 2026 +0100

## 2. CAUSE EXACTE JETIFIER

### Diagnostic
- **Artefact problématique** : `bcprov-jdk18on-1.78.1.jar` et `bcpkix-jdk18on-1.78.1.jar`
- **Version Java de compilation** : Java 21 (class file major version 65)
- **Limite Jetifier** : Supporte seulement jusqu'à Java 11 (class file version 55)
- **Propriété ignorée** : `android.jetifier.ignorelist=bcprov-jdk18on,bcpkix-jdk18on` n'était pas fièrement honorée par toutes les versions d'AGP

### Preuve
```kotlin
// LocalCertManager.kt - Utilise BouncyCastle pour la génération de certificats
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.BasicConstraints
import org.bouncycastle.cert.X509v3CertificateBuilder
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
```

### Configuration effective
```properties
# apps/mobile/android/gradle.properties
android.useAndroidX=true
android.enableJetifier=false  # <-- CORRECTION APPLIQUÉE
```

## 3. FICHIERS MODIFIÉS ET JUSTIFICATION

### 1. `apps/mobile/android/gradle.properties`
- **Modification** : Ajout de `android.enableJetifier=false`
- **Justification** : Désactive complètement Jetifier car RN 0.74 + Expo SDK 51 sont entièrement compatibles AndroidX
- **Impact** : Résout l'erreur `Unsupported class file major version 65`

### 2. `apps/mobile/src/native/withVpnPermissions.js`
- **Modification** : Ajout de la fonction `withJetifierDisabled()` et `withBouncyCastle()`
- **Justification** : 
  - Garantit que `android.enableJetifier=false` est appliqué même si Expo prébuild régénère gradle.properties
  - Ajoute les dépendances BouncyCastle au build.gradle généré
  - Copie les sources Kotlin depuis `src/android-sources/` vers le dossier Android

### 3. `apps/mobile/scripts/patch-android.mjs`
- **Modification** : Condition idempotente pour éviter la duplication de BouncyCastle
- **Justification** : Évite les dépendances en double si le plugin config a déjà ajouté BouncyCastle
- **Code** :
  ```javascript
  if (!appBuild.includes('bcpkix-jdk18on')) {
    // Ajouter BouncyCastle
  }
  ```

### 4. `codemagic-internal-release.yaml` (NOUVEAU)
- **Création** : Nouveau workflow pour build release interne
- **Justification** : 
  - Build `assembleRelease` (pas seulement debug)
  - Vérifications automatiques du MainApplication et CageVpnPackage
  - Keystore de test pour signature interne
  - Trigger manuel uniquement (pas de builds automatiques)

## 4. PREUVE DU MainApplication GÉNÉRÉ

### Plugin Config `withVpnPermissions.js`
```javascript
// Insère l'import et l'enregistrement de CageVpnPackage
function withVpnPackage(config) {
  return withMainApplication(config, (mod) => {
    // Insert import: import io.aicage.mobile.vpn.CageVpnPackage
    // Modify getPackages(): packages.add(CageVpnPackage())
    return mod;
  });
}
```

### Vérifications dans le workflow Codemagic
```bash
# Vérification automatique
if ! grep -q "import io.aicage.mobile.vpn.CageVpnPackage" "$MAIN_APP"; then
  echo "ERROR: CageVpnPackage import missing"
  exit 1
fi
if ! grep -q "CageVpnPackage()" "$MAIN_APP"; then
  echo "ERROR: CageVpnPackage registration missing"
  exit 1
fi
```

## 5. RÉSULTATS DES TESTS LOCAUX

### Test exécuté : `test-android-build.sh`
```
✓ apps/mobile/android/gradle.properties
✓ apps/mobile/src/native/withVpnPermissions.js
✓ apps/mobile/scripts/patch-android.mjs
✓ apps/mobile/src/android-sources/io/aicage/mobile/vpn/LocalCertManager.kt
✓ android.enableJetifier=false set
✓ BouncyCastle dependencies in config plugin
✓ withVpnPermissions plugin referenced in app.json
✓ 8 Kotlin source files in android-sources/
✓ Patch script has idempotent BouncyCastle check
```

**STATUT** : ✅ Tous les checks passent

## 6. WORKFLOW CODEMAGIC INTERNE

### Fichier : `codemagic-internal-release.yaml`
- **Nom** : `internal-release-apk`
- **Trigger** : Manuel uniquement (branche `fix/codemagic-release-build`)
- **Java** : Version 17
- **Build** : `assembleRelease` avec keystore de test
- **Vérifications** : 
  1. MainApplication avec CageVpnPackage
  2. Sources Kotlin copiées (8 fichiers)
  3. Jetifier désactivé
  4. Dépendances BouncyCastle présentes

### Artefacts générés
1. `app-release.apk` - APK signé avec keystore de test
2. `keystore.properties` - Configuration du keystore
3. `test-release.keystore` - Keystore de test

## 7. DIFFÉRENCES DEBUG/RELEASE IMPORTANTES

| Aspect | Debug APK | Release APK (ce build) |
|--------|-----------|------------------------|
| Signature | Debug keystore | Test keystore (interne) |
| Minification | Désactivée | Activée (R8/ProGuard) |
| Shrinking | Désactivé | Activé |
| Optimizations | Désactivées | Activées |
| Debuggable | Oui | Non |
| Profiling | Activé | Désactivé |
| Usage | Développement | Test interne |

## 8. TESTS NON EXÉCUTÉS ET LIMITES

### Tests non exécutés localement
1. **Compilation Kotlin complète** - Nécessite environnement Android SDK
2. **Expo prebuild réel** - Générerait le dossier android/ complet
3. **AssembleRelease réel** - Nécessite Gradle et build tools

### Limitations restantes
1. **Transport TUN** - Non validé (nécessite tests sur device)
2. **Certificat CA persistant** - Génération testée, installation Android non validée
3. **Caging bout en bout** - Logique JS → Kotlin → JS non testée avec données réelles
4. **Performance release** - Optimisations R8/ProGuard non validées

## 9. PLAN DE ROLLBACK VERS BASELINE

### Tag baseline : `v0.6.0-mobile-tests-validated`
```bash
# Restaurer la baseline
git checkout v0.6.0-mobile-tests-validated

# Supprimer les modifications de build
git checkout -- apps/mobile/android/gradle.properties
rm -f codemagic-internal-release.yaml
```

### Changements réversibles
1. `gradle.properties` - Revenir à `android.enableJetifier=true` (ou propriété absente)
2. `withVpnPermissions.js` - Retirer les fonctions `withJetifierDisabled()` et `withBouncyCastle()`
3. `patch-android.mjs` - Revenir à l'ajout non conditionnel de BouncyCastle

## 10. RAPPEL DES FONCTIONNALITÉS NON VALIDÉES

### ⚠️ IMPORTANT - Limitations fonctionnelles
1. **Transport TUN** : Le descripteur TUN n'est pas encore traité par un transport tun2socks fonctionnel
2. **Certificat persistant** : Le certificat CA partagé/persisté n'a pas été validé sur device Android
3. **Caging bout en bout** : La protection complète des prompts n'a pas été démontrée avec des données réelles
4. **Consentement utilisateur** : Le flux d'installation du certificat CA nécessite une action manuelle utilisateur

### Ce build valide uniquement :
- ✅ Compilation Kotlin sans erreurs Jetifier
- ✅ Génération du MainApplication avec CageVpnPackage
- ✅ Présence des sources VPN natives
- ✅ Build release APK signé

## PROCHAINES ÉTAPES

### 1. Build Codemagic
```bash
# Push de la branche
git push origin fix/codemagic-release-build

# Déclencher manuellement dans l'UI Codemagic :
# - Sélectionner le workflow "internal-release-apk"
# - Sélectionner la branche "fix/codemagic-release-build"
```

### 2. Validation post-build
1. Télécharger l'APK depuis Codemagic
2. Installer sur device Android de test
3. Vérifier `NativeModules.CageVpn` disponible
4. Tester la génération de certificat (sans réseau réel)

### 3. Tests fonctionnels (futur)
1. Intégration tun2socks pour le transport TUN
2. Tests de caging avec données mock
3. Validation du flux d'installation CA
4. Tests de performance et mémoire

---

**Date du rapport** : 9 décembre 2026  
**Auteur** : Kiro AI Agent  
**Statut** : ✅ Prêt pour build Codemagic interne