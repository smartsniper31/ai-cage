# Étapes suivantes pour le build Android Release Interne

## État actuel
✅ **Toutes les corrections sont prêtes** dans la branche `fix/codemagic-release-build`

## Fichiers créés/modifiés
1. ✅ `codemagic-internal-release.yaml` - Nouveau workflow pour build release
2. ✅ `ANDROID_BUILD_REPORT.md` - Rapport complet du diagnostic et corrections
3. ✅ `test-android-build.sh` - Script de vérification locale
4. ✅ `patch-android.mjs` - Mise à jour pour éviter la duplication BouncyCastle

## Problème résolu
**Erreur Jetifier** : `Failed to transform bcprov-jdk18on-1.78.1.jar using Jetifier - Unsupported class file major version 65`

**Solution** : `android.enableJetifier=false` dans gradle.properties + plugin config

## Étapes à suivre

### 1. Push de la branche
```bash
git add .
git commit -m "fix: Android release build with Jetifier disabled and internal APK workflow"
git push origin fix/codemagic-release-build
```

### 2. Configuration Codemagic
1. Aller sur **Codemagic Dashboard**
2. Sélectionner l'app **AI CAGE**
3. Aller dans **Workflow editor**
4. Cliquer sur **"Add workflow from YAML"**
5. Sélectionner `codemagic-internal-release.yaml`
6. Sauvegarder

### 3. Déclenchement du build
1. Dans Codemagic, aller dans **Builds**
2. Cliquer sur **"Start new build"**
3. Sélectionner :
   - **Workflow** : `internal-release-apk`
   - **Branch** : `fix/codemagic-release-build`
   - **Trigger** : Manual
4. Cliquer sur **"Start build"**

### 4. Vérifications attendues pendant le build
✅ **Phase 1** : Installation dépendances et tests (202 tests)
✅ **Phase 2** : Expo prebuild avec plugin config
✅ **Phase 3** : Vérifications automatiques :
   - MainApplication avec CageVpnPackage
   - Sources Kotlin copiées (8 fichiers)
   - Jetifier désactivé
   - BouncyCastle présent
✅ **Phase 4** : Build assembleRelease avec keystore test
✅ **Phase 5** : Génération APK release signé

### 5. Après le build réussi
1. **Télécharger l'APK** depuis les artefacts Codemagic
2. **Nom** : `app-release.apk` (~30-50 MB)
3. **Installer** sur device Android de test
4. **Vérifier** :
   ```javascript
   // Dans l'app React Native
   import { NativeModules } from 'react-native';
   console.log(NativeModules.CageVpn); // Devrait être défini
   ```

## Artifacts générés
- `app-release.apk` - APK signé pour tests internes
- `keystore.properties` - Configuration du keystore de test
- `test-release.keystore` - Keystore de test (password: testpassword)

## Notes importantes
⚠️ **Ce build est pour tests INTERNES uniquement**
⚠️ **Ne pas distribuer en production** - Keystore de test seulement
⚠️ **Le transport TUN n'est pas encore validé** - Build compile mais fonctionnalité réseau non testée

## Rollback si nécessaire
```bash
# Revenir au tag baseline
git checkout v0.6.0-mobile-tests-validated
```

## Support
- **Logs build** : Codemagic Dashboard → Build details
- **Code** : Branche `fix/codemagic-release-build`
- **Rapport complet** : `ANDROID_BUILD_REPORT.md`

---

**Prêt pour build** : ✅ OUI  
**Risques production** : ⚠️ AUCUN (build interne seulement)  
**Validation fonctionnelle** : ⚠️ PARTIELLE (compile mais pas testé end-to-end)