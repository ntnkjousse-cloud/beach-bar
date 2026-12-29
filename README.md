# Beach Bar

Petite appli de téléphone pour l'inventaire d'un bar, partagée par une équipe de 2 ou 3 personnes : comptage du matin, commande, livraisons, mots à l'équipe.

- `docs/` : la page, hébergée par GitHub Pages
- `src/` : le lien Firebase (`fire.js`) et le mode hors ligne (`sw.js`), assemblés dans `docs/` par `npm run build`
- `firestore.rules` : qui a le droit de lire et d'écrire (à publier dans la console Firebase)
- `npm test` : tests des calculs

Le stock, les prénoms et le code d'équipe ne sont jamais dans ce dépôt.
La clé dans `docs/config.js` est l'identifiant public du projet Firebase, pas un mot de passe.
