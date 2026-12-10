#!/bin/bash
set -e

echo "🔍 VALIDATION BRANCHE EXCLUSIVE CODEMAGIC"
echo "========================================="

# 1. Vérifier que nous sommes sur la bonne branche
BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [[ ! "$BRANCH" =~ ^fix/codemagic-release-build ]]; then
    echo "❌ ERREUR: Vous n'êtes pas sur la branche Codemagic exclusive"
    echo "📍 Branche actuelle: $BRANCH"
    echo "✅ Requise: fix/codemagic-release-build*"
    echo ""
    echo "Pour créer la branche exclusive:"
    echo "  git checkout -b fix/codemagic-release-build"
    echo ""
    echo "Pour switcher:"
    echo "  git checkout fix/codemagic-release-build"
    exit 1
fi

echo "✅ Branche correcte: $BRANCH"

# 2. Vérifier les fichiers essentiels
ESSENTIAL_FILES=(
    "codemagic-exclusive.yaml"
    "CODEMAGIC_EXCLUSIVE_CONFIG.md"
    "apps/mobile/app.codemagic.json"
)

missing=0
for file in "${ESSENTIAL_FILES[@]}"; do
    if [ ! -f "$file" ]; then
        echo "❌ Fichier manquant: $file"
        missing=$((missing + 1))
    fi
done

if [ $missing -gt 0 ]; then
    echo "❌ $missing fichiers essentiels manquants"
    echo "ℹ️  Exécutez la configuration complète Codemagic"
    exit 1
fi

echo "✅ Tous les fichiers essentiels présents"

# 3. Vérifier absence de configuration EAS
if [ -f "eas.json" ] || [ -f ".eas.json" ]; then
    echo "❌ ERREUR: Configuration EAS détectée"
    echo "ℹ️  Cette branche est exclusive Codemagic"
    echo "ℹ️  Supprimez eas.json pour continuer"
    exit 1
fi

echo "✅ Aucune configuration EAS détectée"

# 4. Vérifier que app.json n'est pas utilisé (remplacé par app.codemagic.json)
if [ -f "apps/mobile/app.json" ]; then
    echo "⚠️  AVERTISSEMENT: app.json existe toujours"
    echo "ℹ️  Il sera ignoré au profit de app.codemagic.json"
fi

echo ""
echo "🎉 VALIDATION RÉUSSIE"
echo "==================="
echo "✅ Branche: $BRANCH (Codemagic exclusive)"
echo "✅ Configuration: Complète"
echo "✅ EAS: Désactivé"
echo "✅ Prêt pour les builds Codemagic"

echo ""
echo "📋 PROCHAINES ÉTAPES:"
echo "1. git add ."
echo "2. git commit -m 'chore: Configure exclusive Codemagic branch'"
echo "3. git push origin $BRANCH"
echo "4. Dans Codemagic:"
echo "   - Sélectionner workflow: internal-release-apk"
echo "   - Sélectionner branche: $BRANCH"
echo "   - Déclencher manuellement"