#!/bin/bash
set -e

echo "🔧 CONFIGURATION BRANCHE EXCLUSIVE CODEMAGIC"
echo "============================================"

# Vérifier que nous sommes sur la bonne branche
BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [[ ! "$BRANCH" =~ ^fix/codemagic-release-build ]]; then
    echo "❌ ERREUR: Cette configuration est réservée à la branche Codemagic exclusive"
    echo "📍 Branche actuelle: $BRANCH"
    echo ""
    echo "Pour créer et configurer la branche:"
    echo "  git checkout -b fix/codemagic-release-build"
    echo "  bash scripts/setup-codemagic-exclusive.sh"
    exit 1
fi

echo "📍 Branche: $BRANCH"

# 1. Sauvegarder app.json original
if [ -f "apps/mobile/app.json" ]; then
    echo "📦 Sauvegarde de app.json..."
    mv "apps/mobile/app.json" "apps/mobile/app.json.backup"
    echo "✅ app.json sauvegardé → app.json.backup"
fi

# 2. Créer le lien symbolique ou copier app.codemagic.json
if [ ! -f "apps/mobile/app.codemagic.json" ]; then
    echo "❌ ERREUR: app.codemagic.json manquant"
    echo "ℹ️  Créez d'abord la configuration Codemagic"
    exit 1
fi

echo "🔗 Configuration de app.codemagic.json..."
cp "apps/mobile/app.codemagic.json" "apps/mobile/app.json"
echo "✅ app.codemagic.json configuré comme app.json"

# 3. Supprimer eas.json s'il existe
if [ -f "eas.json" ]; then
    echo "🗑️  Suppression de eas.json..."
    rm "eas.json"
    echo "✅ eas.json supprimé"
fi

if [ -f ".eas.json" ]; then
    echo "🗑️  Suppression de .eas.json..."
    rm ".eas.json"
    echo "✅ .eas.json supprimé"
fi

# 4. Vérifier les workflows Codemagic
if [ ! -f "codemagic-exclusive.yaml" ]; then
    echo "❌ ERREUR: codemagic-exclusive.yaml manquant"
    exit 1
fi

echo "✅ Workflow Codemagic configuré"

# 5. Vérifier la configuration
echo ""
echo "🔍 VÉRIFICATION FINALE"
echo "======================"

# Exécuter la validation
bash scripts/validate-codemagic-branch.sh

echo ""
echo "🎉 CONFIGURATION TERMINÉE"
echo "========================"
echo "✅ Branche exclusive Codemagic configurée"
echo "✅ app.json remplacé par version Codemagic"
echo "✅ EAS builds désactivés"
echo "✅ Workflows Codemagic prêts"

echo ""
echo "📋 COMMANDES SUIVANTES:"
echo "1. git status                         # Voir les changements"
echo "2. git add .                          # Ajouter tous les fichiers"
echo "3. git commit -m 'chore: Configure exclusive Codemagic branch'"
echo "4. git push origin $BRANCH           # Pousser la branche"
echo ""
echo "🏗️  POUR DÉCLENCHER UN BUILD:"
echo "1. Aller sur Codemagic UI"
echo "2. Sélectionner l'app AI CAGE"
echo "3. Workflow: internal-release-apk"
echo "4. Branche: $BRANCH"
echo "5. Déclencher manuellement"