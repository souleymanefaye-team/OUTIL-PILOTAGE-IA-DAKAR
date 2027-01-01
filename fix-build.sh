bash fix-build.sh --dry-run   # montre ce qui serait fait
bash fix-build.sh             # applique, vérifie, commit, push
# depuis la racine de votre dépôt outil-pilotage-ia-dakar
cp -r /chemin/vers/le/clone/migrations/. migrations/
cp /chemin/vers/le/clone/fix-build.sh .
cp /chemin/vers/le/clone/FIX-BUILD.md .

bash fix-build.sh --dry-run   # contrôle avant d'agir
bash fix-build.sh             # supprime [[path]].js, vérifie, commit, push
