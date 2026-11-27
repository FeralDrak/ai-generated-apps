# Herbier

Ouvre **index.html** dans un navigateur prenant en charge WebGL 2 pour entrer dans le Pré des Aulnes. Le jeu fonctionne hors ligne. La prairie de 100 × 100 mètres, les arbres, les fleurs, leurs illustrations et les sons sont générés sur place.

## Se promener

Clique dans la prairie pour explorer. Utilise **ZQSD** sur un clavier AZERTY ou **WASD** sur un clavier QWERTY. La souris oriente le regard, **Maj** accélère la marche et **Échap** libère le pointeur. Tu peux aussi faire glisser la vue. Sur écran tactile, les flèches permettent de marcher.

Les chiffres **1 à 5** et la molette changent d’outil. **F** ouvre le génome du spécimen sélectionné, **M** ouvre la carte et **H** affiche toutes les commandes.

| Outil | Utilisation |
| --- | --- |
| Observer | Clique sur une fleur ou sur un tronçon d’arbre. Ouvre sa fiche ADN pour examiner ses caractères et sa filiation. |
| Polliniser | Prélève du pollen sur un adulte, puis clique sur un autre adulte de la même espèce. Le descendant pousse près du second parent. Sélectionne de nouveau le pinceau pour le nettoyer. |
| Semer | Choisis une espèce et clique sur le sol à proximité. Clique de nouveau sur le semoir ou presse **3** pour changer de graine. |
| Arroser | Arrose une plantule pour accélérer sa croissance pendant deux jours et demi de simulation. |
| Tailler | Coupe une fleur ou une branche. La coupe d’une branche emporte ses ramifications. |

**P** suspend le temps. **T** parcourt les vitesses ×1, ×8, ×64 et ×512. Au rythme normal, une journée dure dix minutes. Accélère le temps après un semis pour observer le déploiement des tiges, des pétales et des ramifications.

## Hérédité

Chaque spécimen porte dix caractères à deux allèles. Ils déterminent notamment la hauteur, le diamètre, la pigmentation, les pétales, la courbure et les ramifications. Un croisement réunit un allèle de chaque parent pour chacun des caractères.

Le premier tronçon d’un aulne porte une copie du génome de la graine. À chaque fourche, chaque nouveau tronçon copie indépendamment l’ADN de son parent, avec une probabilité de mutation de 18 %. Les mutations se transmettent aux tronçons suivants. Le pollen recueilli sur une branche transmet le génome de cette branche. Dans la fiche **Filiation**, tu peux parcourir les tronçons parents et enfants et identifier le caractère qui a muté.

Les plantes adultes se reproduisent aussi spontanément à proximité de partenaires compatibles. Elles vieillissent, se dessèchent et libèrent de la place. La sauvegarde automatique conserve les spécimens, les filiations, les tailles et ta position dans le stockage du navigateur. Le temps de la prairie s’écoule lorsque le jeu est visible.

## Sources

Le jeu livré est déjà compilé. Pour le modifier, installe les dépendances avec `npm ci`, puis utilise `npm run build` pour reconstruire **garden.js**. La commande `npm start` ouvre un serveur local sur le port 4173. La commande `npm test` vérifie la reproduction, les mutations, les ramifications, la taille et le renouvellement de la population.

Le rendu utilise Three.js, distribué sous licence MIT dans **LICENSE-three.txt**.
