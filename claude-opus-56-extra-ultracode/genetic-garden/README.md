# Genetic Garden

Un pré d'un hectare, en 3D, où fleurs et arbres poussent, se reproduisent et meurent. Jeu contemplatif, à la première personne.

**Jouer :** ouvrir `index.html` (double-clic). Aucun serveur, aucune installation, aucun accès réseau. Il faut un navigateur avec WebGL 2.

## L'ADN

- Chaque plante a un génome diploïde : 8 chromosomes de 8 gènes, deux allèles par gène (mère et père), 6 bases ACGT par allèle (4 pour la valeur, 2 pour la dominance).
- La forme est générée à partir des gènes : nombre, forme, courbure et couleurs des pétales, feuilles, tiges, écorce, ramure, port, saison de floraison, dispersion des graines…
- La reproduction est sexuée : méiose avec enjambements chez chaque parent, puis fusion des deux gamètes, avec quelques mutations ponctuelles.
- **Chaque tronçon d'arbre entre deux embranchements porte son propre ADN**, copié du tronçon précédent avec une chance de mutation. Une branche peut donc fleurir autrement que le reste de l'arbre, et ses graines héritent de *son* ADN.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `js/core.js` | constantes, hasard, bruit, couleurs, relief |
| `js/genome.js` | table des gènes, méiose, mutations, expression, noms |
| `js/plants.js` | croissance des arbres (tronçons) et plan des fleurs, grille d'ombre |
| `js/world.js` | écosystème : sol, météo, saisons, insectes, graines, sélection, sauvegarde |
| `js/gfx-core.js` | moteur de rendu, éclairage, ombres, texture des phénotypes, post-traitement |
| `js/sky.js`, `terrain-gfx.js`, `trees-gfx.js`, `herbs-gfx.js`, `fauna.js` | ce que l'on voit |
| `js/sound.js` | ce que l'on entend, dont une musique lue dans l'ADN des plantes proches |
| `js/player.js`, `hands.js`, `tools.js` | déplacements et outils |
| `js/hud.js`, `journal.js`, `carnet.js`, `portrait.js` | interfaces |
| `lib/three.min.js` | three.js r183 (licence MIT) |

Paramètres d'adresse utiles : `?neuf` (ignore la sauvegarde), `?graine=123` (pré reproductible), `?ans=30` (années simulées avant l'arrivée).
