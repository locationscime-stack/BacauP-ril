# BacauPeril 🎓

Jeu web basé sur le principe du jeu du baccalauréat (petit bac), jouable directement depuis un navigateur via une simple URL. Aucune installation, aucun compte : on ouvre la page, on entre le code invité, on joue.

## Principe du jeu

Un tour se déroule ainsi :

1. **Décompte** : un écran blanc doux affiche un décompte **3… 2… 1…** pour mettre tous les joueurs en alerte.
2. **Lettre** : une lettre apparaît **en grand** au centre de l'écran.
3. **Thème** : 3 secondes plus tard, le thème s'affiche (ex. : *Animal*, *Ville*, *Métier*…). Il faut alors trouver un mot qui commence par la lettre affichée et qui correspond au thème.
4. **Chronomètre** : dès l'affichage du thème, un **bouton rouge clignotant** apparaît au milieu de l'écran, accompagné d'un chronomètre qui défile.
5. **Validation** : lorsqu'un joueur trouve la bonne réponse, il appuie sur le bouton rouge. Si la réponse est correcte, on passe directement au tour suivant (nouveau décompte, nouvelle lettre, nouveau thème).

## Déroulé d'une partie

- Chaque tour suit la même séquence : décompte → lettre → thème → chrono → bouton.
- Le tour ne se termine que lorsque le bouton rouge est pressé avec une réponse valide.
- Le joueur peut tenter plusieurs réponses tant que le chronomètre tourne.

## Interface

- Écran blanc doux (pas de contraste agressif), adapté à une projection ou un grand écran entre amis.
- La lettre est affichée en très grande taille pour être lisible par tous.
- Le bouton rouge clignote pour indiquer qu'une réponse est attendue ; le chronomètre défile en parallèle.
- Tout se joue sur une seule page : pas de navigation, pas de rechargement.
- Accès protégé par **code invité**.

## Déploiement (Render)

Le fichier `render.yaml` configure automatiquement un site statique nommé **BacauPeril** :

1. Sur render.com : **New** → **Blueprint**, connectez ce repository.
2. Render crée le service `bacau-peril` et fournit l'URL du jeu.

## Objectif

Amener le jeu du baccalauréat sous une forme simple, rythmée et visuelle : le stress du chrono, le clignotement du bouton rouge et l'enchaînement rapide des tours remplacent la feuille de papier et le crayon.
