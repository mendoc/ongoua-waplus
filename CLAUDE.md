# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Extension Chrome (Manifest V3) qui ajoute une option « Envoyer de l'argent » (mobile money, Gabon) au menu « + » de WhatsApp Web. Interface, commentaires et messages de commit sont en français.

## Commandes

Deux paquets npm indépendants : `backend/` (fonctions Netlify) et `dev/` (environnement local et tests). Lancer `npm ci` dans chacun. Pas de linter.

```bash
cd dev
npm run services   # émulateur Firestore (8085), fonctions et simulateur (8888) ; à laisser tourner
npm test           # parcours complet sur un WhatsApp simulé (services requis)
npm test -- --headed --logs   # navigateur visible, logs de l'extension affichés
npm run browser    # vrai WhatsApp Web, rechargé à chaque modification de extension/
```

- `npm run browser` écrit la console et les exceptions de l'extension dans `dev/logs/extension.log` (sans les logs propres à WhatsApp). Il utilise Brave, le navigateur de l'utilisateur, avec un profil dédié (`dev/.browser-profile`) où il faut scanner le QR code une fois. `BROWSER_PATH` permet d'en choisir un autre. Ce WhatsApp est réel : un statut `ok` y envoie un vrai message.
- `node inspect.mjs` exécute dans la page ouverte par `npm run browser` le JavaScript lu sur l'entrée standard (`return` pour récupérer une valeur) ; avec `//node` en première ligne, le code reçoit `page` (Puppeteer) pour de vrais clics et frappes. C'est la session réelle de l'utilisateur : masquer numéros et messages dans les sorties, n'ouvrir que des conversations déjà lues, ne rien envoyer sans son accord.
- Brave Shields bloque les requêtes de WhatsApp vers localhost ; `whatsapp.mjs` le désactive pour ce site dans le profil dédié.
- `dev/whatsapp-mock.html` imite le DOM et les modules internes dont dépend l'extension. Si les sélecteurs changent, le mettre à jour aussi ; des tests verts ne prouvent pas la compatibilité avec le WhatsApp actuel.
- `firebase-tools` est fixé à la version 14 : la 16 exige Java 25.
- `npm run build` dans `backend/` est la commande de build Netlify.

Production et local : l'extension vise la production (`config.backendUrl`) sauf si `chrome.storage.local` contient `dev`, que les scripts de `dev/` renseignent dans leurs propres profils. Les fonctions (`NETLIFY_DEV`) et le simulateur (`localhost`) utilisent toujours l'émulateur en local. Ne pas contourner cette séparation : une écriture dans la base réelle peut déclencher un vrai transfert d'argent.

## Architecture

Trois parties sans code partagé, qui communiquent par le document Firestore `transactions/{device}`, où `device` est le numéro WhatsApp de l'utilisateur connecté (il n'y a donc qu'une transaction à la fois par utilisateur) :

1. L'extension mémorise la demande dans `chrome.storage.local` (`transfer:{numéro}`), puis appelle `POST /:device/:receipt/:amount?id=` (fonction `notify-phone`), qui écrit `{id, receipt, amount, createdAt, status: "pending"}`. Réponse 409 si une autre demande est `progress`, ou `pending` depuis moins de 60 s. Rejouer le même `id` est sans effet.
2. Le téléphone exécute le transfert et met à jour `status` (et `sms`) sans remplacer le document : `id` doit être conservé. Son application n'est pas dans ce dépôt ; `simulator/` joue son rôle pour les tests : y saisir le même identifiant et choisir un statut.
3. L'extension suit le document avec `onSnapshot`, même fenêtre fermée. Sur `ok`, elle envoie `tx.sms` (ou un texte par défaut) dans la conversation, puis efface la demande mémorisée.
4. Après 60 s en `pending`, elle appelle `/cancel/:device?id=`, qui remplace le document par `{}`. Le backend refuse (409) si le statut est `progress` ou `ok`. `force=1`, réservé au bouton « Débloquer », annule aussi `progress`.

`extension/scripts/transfers.js` porte ce suivi et la reprise : à l'ouverture de WhatsApp Web, une demande encore mémorisée est reprise selon son statut. Invariants à préserver : ne jamais annuler automatiquement un `progress` (l'argent est peut-être parti), n'effacer la demande qu'après l'envoi du message, et toujours comparer `id`. Les règles de création et d'annulation sont des transactions Firestore dans `backend/netlify/lib/transactions.mjs`.

Statuts du document : `pending`, `progress`, `ok`, `cancel`, `error`, `timeout`. En ajouter un implique `follow` dans `transfers.js`, `statuses` dans `dialog.js` et les `ion-chip` de `simulator/index.html`. `stuck`, `busy`, `lost` et `unsent` n'existent que dans l'affichage.

La configuration Firebase est dupliquée dans `backend/netlify/lib/db.mjs`, `extension/scripts/firebase-config.js` et `simulator/simulator.js`.

### Extension : deux contextes d'exécution

- `content.js` (monde isolé) : DOM, Firestore et appels réseau. Il charge les autres modules par `import(chrome.runtime.getURL(...))` ; tout nouveau script doit donc être ajouté à `web_accessible_resources` dans `manifest.json`.
- `inject.js` (contexte de la page, injecté quand `#pane-side` apparaît) : accède aux modules internes de WhatsApp par `window.require("WAWeb...")` pour connaître le compte, suivre la conversation active et envoyer des messages. Il n'a pas accès aux API `chrome.*`.

Ils dialoguent par `window.postMessage` : `USER` (numéro du compte) et `CHAT_CHANGED` (`chatId`, `phone`) de inject vers content, `TX_OK` (`id`, `chatId`, `content`) de content vers inject, qui répond `TX_SENT` (`id`, `ok`).

`firebase-app.js` et `firebase-firestore.js` sont des bibliothèques tierces embarquées : ne pas les modifier.

### Dépendance à WhatsApp

Quand WhatsApp change, deux endroits peuvent casser :

- les trois sélecteurs de `scripts/config.js`, fondés sur les rôles ARIA et non sur les classes CSS obfusquées, qui changent souvent. `addMenuItem` clone la dernière entrée du menu « + » ;
- les modules `WAWeb...` utilisés par `inject.js`, dont les fonctions sont parfois renommées.

La boîte de dialogue (`scripts/dialog.js`, `styles/dialog.css`) appartient à l'extension et ne dépend pas du DOM de WhatsApp.

### Numéros

La plupart des conversations sont identifiées par un LID (`...@lid`), qui n'est pas un numéro de téléphone : toujours passer par `getPhone` dans `inject.js`.

`validateNumber` n'accepte que les numéros gabonais (241) et convertit l'ancienne numérotation vers la nouvelle (préfixes 06 et 07). Pour un groupe ou un numéro étranger, `receiptPhoneNumber` reste vide et l'option de menu n'est pas ajoutée.
