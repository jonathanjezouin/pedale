# Pédale — Structuration du code

> Préconisation pour tous les chantiers. Elle est mise en place et validée par le chantier 1 (voir `chantiers.md`), puis elle s'impose.
> Les noms de types sont indicatifs : ce qui compte, ce sont les frontières et le sens des flux.

## 1. Idée directrice

Un coureur est une **chaîne de quatre fonctions**, et rien d'autre ne décide à sa place :

```
 MONDE (vérité)                                   COUREUR
 ┌──────────────┐   observation    ┌───────────────────────────────────────────┐
 │ route, vent  │ ───────────────▶ │ 1 PERCEVOIR   : monde + moi  → Perçu       │
 │ autres       │                  │ 2 INTERPRÉTER : Perçu        → Croyances   │
 │ coureurs     │                  │ 3 VOULOIR     : Croyances    → Volontés    │
 │ physique     │ ◀─────────────── │ 4 AGIR        : Volontés     → Commandes   │
 └──────────────┘    commandes     └───────────────────────────────────────────┘
        │                                         │
        └──── la physique applique les commandes ─┘      chaque étage écrit sa TRACE
```

Trois conséquences qui évitent de « partir dans tous les sens » :

1. **Seule la physique modifie la position et l'énergie d'un coureur.** Les étages de décision produisent des données, jamais des effets.
2. **Un étage ne lit que la sortie de l'étage précédent** (plus sa propre mémoire explicite). En particulier, *Vouloir* et *Agir* ne voient jamais la vérité du monde, seulement les croyances. C'est ce qui rend possible le brouillard de perception (chantier 8) sans rien réécrire.
3. **Tout ce qu'une fonctionnalité ajoute a une place prévue** : elle s'ajoute à un étage, pas à côté. Le tableau du §6 indique laquelle.

## 2. Les cinq couches du code

```
packages/sim/src/
  contrats/     types partagés : Observation, Perçu, Croyances, Volontés, Commandes, Trace  (aucune logique)
  monde/        route, vent, physique, autres coureurs : la vérité. N'importe ni esprit/ ni app
  esprit/       percevoir/ interpreter/ vouloir/ agir/  : n'importe que contrats/
  trace/        enregistrement et lecture des traces
  moteur/       la boucle : pas fixe, ordre d'appel, seed. Seul endroit qui connaît tout
apps/jeu/       affichage, interface, entrées clavier : lit des instantanés, n'écrit jamais dans monde/
```

**Règles de dépendance** (vérifiées automatiquement, chantier 1) :

| Couche | Peut importer | Ne peut jamais importer |
|---|---|---|
| `contrats` | rien | tout |
| `monde` | `contrats` | `esprit`, `apps` |
| `esprit` | `contrats` | `monde`, `apps` |
| `moteur` | tout de `sim` | `apps` |
| `apps` | `contrats`, `moteur` (via instantané) | `monde`, `esprit` en écriture |

**Étanchéité des étages** (vérifiée aussi) : dans `esprit/`, chaque dossier d'étage (`percevoir/`, `interpreter/`, `vouloir/`, `agir/`) ne peut importer que `contrats/`, son propre dossier et `esprit/parametres.ts`. Seul `moteur/` les assemble.

Autres règles communes :
- **Pas de `Math.random` ni de `Date`** dans `sim` : le hasard vient d'un générateur seedé passé en paramètre.
- **Pas fixe** (par exemple 0,25 s). L'accélération du temps enchaîne plusieurs pas par image ; le résultat ne doit pas dépendre du nombre d'images.
- **Unités SI partout** (mètres, secondes, watts, radians) dans `sim`. Les conversions (km/h…) n'existent qu'à l'affichage.
- **Tous les paramètres chiffrés** (poids, SCx, seuils…) vivent dans des fichiers de configuration nommés, avec unité et source, pas dans la logique.
- **Une fonction d'étage est pure** : mêmes entrées, mêmes sorties. L'état persistant du coureur (mémoire) est une donnée explicite passée en entrée et rendue en sortie.

## 3. Les données qui circulent

Quatre sortes de données, une par frontière. Elles sont petites et lisibles.

- **Observation** (monde → coureur) : ce que le monde *expose* au coureur : la route devant lui (pente, courbure, largeur : jamais de ligne toute faite), le vent ressenti, les coureurs visibles autour avec leur position relative, ses propres jambes, et le profil de l'étape s'il l'a reconnu avant le départ. Elle est construite par `monde/`, qui décide de ce qui est visible. C'est le seul point où l'on triche ou non avec la vérité.
- **Perçu** : l'Observation après bruit de perception (biais, retard, grossièreté). Au début, Perçu = Observation.
- **Croyances** : ce que le coureur en conclut (« je suis frais », « il me reste 18 km », « ce groupe va vite »). Contient l'estimation du reste à parcourir (chantier 3, UF 3.8) et la route qu'il a en tête autour de lui (UF 3b.3).
- **Volontés** : voir §4.
- **Commandes** : ce que le corps tente de faire, au niveau le plus bas. Très peu de commandes : une **puissance visée** (W), un **déplacement latéral visé** (m ou vitesse latérale), éventuellement un freinage. La physique les applique **avec ses limites** : ce qui est demandé n'est pas toujours obtenu (la défaillance d'exécution se loge ici).

## 4. Plusieurs niveaux de « vouloir »

Ton exemple : « je veux rester dans ce groupe **et** améliorer mon abri ». Ce ne sont pas deux envies concurrentes, c'est une envie qui en cadre une autre. On modélise donc *Vouloir* comme une **pile de niveaux**, chacun avec son horizon de temps :

| Niveau | Horizon | Exemples | Change |
|---|---|---|---|
| **Objectif** | étape entière, heures | gagner, finir dans le temps, protéger mon leader | rarement : rôle, contrat, consigne du DS |
| **Intention** | minutes | rester dans ce groupe, attaquer, revenir, laisser filer | sur engagement terminé ou déclencheur |
| **Manœuvre** | secondes | améliorer mon abri, prendre la roue de X, passer à gauche, relancer | souvent |

Puis vient **Agir**, qui n'est plus une volonté mais la traduction en **Commandes**.

Fonctionnement, identique à chaque niveau :

```
Volonté(niveau n) = choisir( Croyances, Cadre reçu du niveau n-1, ma mémoire )
                    → { ce que je veux, raisons nommées, Cadre pour le niveau n+1, échéance et déclencheurs }
```

- **Le niveau supérieur donne un cadre, pas un ordre.** « Rester dans ce groupe » donne comme cadre : « écart à la roue la plus proche ≤ 10 m, puissance ≤ ma puissance soutenable + 15 % ». Le niveau Manœuvre cherche le meilleur abri *à l'intérieur* de ce cadre.
- **Chaque niveau a sa cadence de réévaluation** : l'Objectif presque jamais, l'Intention sur déclencheur (fin de relais, attaque d'un rival, pied de côte), la Manœuvre en continu.
- **Le niveau inférieur peut remonter une impossibilité** (« je ne peux plus rester dans ce cadre : réserve vide »). Le niveau au-dessus réévalue alors. C'est le *veto* du design fonctionnel, qui devient un mécanisme général.
- **Les priorités sont autre chose que les niveaux.** La hiérarchie « survie > consigne > objectif > opportunisme » dit *quelle raison pèse le plus* dans un choix. Elle ne dit pas *à quel niveau* le choix se fait. On ne mélange pas les deux.
- **Chaque niveau écrit ses raisons**, ce qui donne la trace « pourquoi ? » complète : « J'attaque (intention) parce que… ; je le fais en passant à gauche (manœuvre) parce que… ».

### Décider : plusieurs envies dans un même niveau (chantier 5, UF 5.3)

Les niveaux disent *qui cadre qui* ; ils ne disent pas comment un niveau choisit à l'intérieur de son cadre. Jusqu'à l'UF 5.2, la Manœuvre choisissait par une **suite de priorités figée** (freiner pour un virage, céder le relais, prendre une roue ou une place, dépasser, suivre son plan) : la première qui s'applique l'emporte, l'une ou l'autre, jamais un peu des deux. Le propriétaire a relevé à l'UF 5.2 qu'un coureur veut plusieurs choses à la fois, parfois conciliables, parfois non, et qu'il faut une brique qui arbitre ces vouloir, avec une entrée venue des objectifs. D'où, à partir de l'UF 5.3, une brique **« décider »**, dans Vouloir :

```
Percevoir → Interpréter → Vouloir                                  → Agir
                          ┌────────────────────────────────────┐
                          │ Objectif  : choix, envies → décider │
                          │    ↓ cadre                          │
                          │ Intention : choix, envies → décider │
                          │    ↓ cadre                          │
                          │ Manœuvre  : choix, envies → décider │──→ visées, roue, place
                          └────────────────────────────────────┘
```

- **Des choix possibles**, en nombre fini, propres au niveau (pour la Manœuvre : les places vues et quelques efforts ; quand personne n'est à portée de roue, le coureur en vue devant, à chasser, UF 5.6).
- **Ce qu'il prévoit de chaque choix** : la Manœuvre simule, dans son modèle, les 20 s qui viennent ; s'il lui faut du temps pour recoller, jusqu'à 15 s après être de nouveau à l'abri (UF 5.6) : une chasse se juge à ce qu'elle coûte et à ce qu'elle rend.
- **Des envies**, nommées, qui notent chaque choix de 0 à 1 : m'abriter, rester dans le groupe, suivre mon plan (UF 5.3) ; me positionner dans le groupe, au prix d'abri ou de force (chantier 6) ; être bien placé avant une côte, un sprint, une bordure (chantier 7). Pas de « faire ma part » : on relaie parce que le groupe va moins vite que son plan (UF 5.4).
- **Des poids** : fixes et les mêmes pour tous au chantier 5 ; au chantier 6, les objectifs (ceux du coureur, puis ceux du directeur sportif) y entrent : un objectif ne dicte pas un geste, il fait peser plus lourd certaines envies. Les profils de coureurs sont pour l'essentiel des poids différents.
- **Les règles dures ne sont pas des envies** : ne jamais toucher un autre coureur, rester sur la chaussée, freiner pour un virage, le cadre reçu du niveau au-dessus. Elles retirent des choix avant la notation, elles ne les notent pas.
- **Décider** retient le choix de plus haute somme pondérée, le garde un moment et n'en change que pour nettement mieux (sinon deux choix presque à égalité le feraient basculer d'un pas à l'autre).
- **La trace** dit le choix, l'envie qui l'a emporté et celle qu'il a sacrifiée : « je pousse à 115 % de mon seuil pour ne pas perdre le groupe ».
- **Une seule brique, générale**, utilisable à chaque niveau, chacun avec ses choix et ses envies à son échelle de temps. Branchée d'abord sur la Manœuvre (UF 5.3), puis sur l'Intention (UF 6.1 : ses choix, ses règles dures qui en écartent et le disent dans la trace, `Arbitrage.ecartes`) ; sur l'Objectif à l'UF 6.9. C'est là aussi que viendra la hiérarchie « survie > consigne > objectif > opportunisme » : des poids, et des envies qui en écrasent d'autres quand elles deviennent pressantes.

Ce découpage est une **hypothèse de départ à affiner** dans le chantier 1 puis aux chantiers 5 et 6. On pourra fusionner Objectif et Intention au début si cela suffit, mais l'interface (cadre descendant, impossibilité remontante) reste la même.

## 5. Trace, joueur, rendu

- **Trace** : chaque étage, à chaque décision, produit un enregistrement structuré : ce qu'il a reçu, ce qu'il a produit, et ses raisons. Aucune décision n'existe sans trace. L'interface « pourquoi ? », les tests et les statistiques lisent la même structure. La trace sait garder le **perçu et le réel côte à côte** (« je me crois frais, réel : 70 % »).
- **Joueur** : le joueur remplace *Vouloir* et *Agir* de son coureur. Il se branche en un point unique et propre : il fournit soit des **Volontés** (« attaque »), soit directement des **Commandes** (puissance, déplacement). Pour la physique, un coureur piloté et un coureur IA sont indiscernables. Le joueur ne reçoit que **Perçu** et **Croyances**, comme l'IA.
- **Rendu** : le moteur publie à chaque pas un **instantané immuable** (positions, états, trace récente). L'affichage l'interpole entre deux pas pour la fluidité. Il n'écrit jamais dans `monde/`. Si un défaut est visuel, la simulation est hors de cause, et inversement.

## 6. Où chaque chantier s'insère

| Chantier | Étage(s) touché(s) | Ce qui est ajouté |
|---|---|---|
| 1 Architecture | tous (squelette) | contrats, règles, un premier coureur avec chaîne complète triviale |
| 2 Route | `monde` | route, profil, repère `(s, d)` |
| 3 Coureur seul | `monde` (physique, route), `interpréter`, `vouloir`, `agir` | route branchée et **Observation** : la route devant (UF 3.1) ; physique et deux réserves, observation de ses propres jambes (3.2 à 3.4) ; Manœuvre « ligne » et Commande de déplacement latéral (3.5 à 3.7) ; Croyances sur le reste à parcourir, Intention « tenir un plan d'effort » (3.8) |
| 4 Deux coureurs : aspiration | `monde` (physique), `percevoir` ; affichage | sillage dans la physique ; observation des coureurs proches ; coureur dessiné à l'échelle (UF 4.1, `apps/jeu/src/coureurs/`, posture et jambes déduites de l'instantané, sans effet sur la simulation) ; départ et forme de chaque coureur (`DepartCoureur`), arrivée (un coureur arrivé ne court plus), les autres vus dans l'Observation (UF 4.2) ; aspiration dans la physique (`monde/aspiration.ts`) et abri cru par le coureur (`esprit/interpreter/abri.ts`, UF 4.3) ; prise de roue : la Manœuvre choisit la roue (`esprit/vouloir/roue.ts`), Agir la tient (`esprit/agir/agir.ts`), dépassement par le côté (UF 4.4) ; relais à deux : charge des jambes et durée en tête dans les croyances, « céder le relais » dans la Manœuvre (`RelaisCede`, `Volontes.relais`), « rejoindre » (la roue visée peut être devant lui ou un coureur qui le passe : la même tenue de roue dans les deux sens), signe de passer dans les Commandes, le monde et l'Observation (`signeDePasser`) ; sillage dessiné d'après la loi de la physique (`apps/jeu/src/coureurs/sillage.ts`, UF 4.5) |
| 5 Le groupe | `monde` (physique), `interpréter`, `vouloir` | le mur et l'emprise dans la physique, places vues dans les croyances (UF 5.2) ; la brique « décider » et ses envies, branchée sur la Manœuvre (UF 5.3, §4) : m'abriter, rester dans le groupe, suivre mon plan ; la file et ses relais, sans envie « faire ma part » (UF 5.4) ; l'abri décalé dans la physique et dans leur tête, celui qui décroche vu dans les places (UF 5.5) ; chasser le groupe devant (UF 5.6) |
| 6 La course | `interpréter`, `vouloir` (tous niveaux), `percevoir` ; affichage | « décider » branchée sur l'Intention (UF 6.1, `esprit/vouloir/intention.ts`) puis sur l'Objectif, objectifs entrant par les poids ; la mémoire de la course et l'estimation des autres dans Interpréter (UF 6.2, `esprit/interpreter/lecture.ts`, relue toutes les 4 s, d'après le signe de peine que montre l'Observation, `CoureurVisible.peine`) ; collaborer ou suivre, se comparer, rester ou finir seul ; tester, attaquer, contrer, s'entendre ; être bien placé ; profils de coureurs (des poids) |
| 7 Le joueur | `percevoir`, injection | brouillard de perception, remplacement de Vouloir/Agir, radio |

Le point de vigilance : **un coureur seul (chantier 3) utilise déjà la chaîne complète.** Sa décision est simple, mais elle passe par les quatre étages et laisse une trace, de sorte qu'aucun chantier n'a à « ajouter l'architecture » après coup.

## 7. Ce qu'on refuse explicitement

- Un coureur qui lit directement l'état d'un autre coureur ou du monde sans passer par l'Observation.
- Une fonction de décision qui modifie la position, la vitesse ou l'énergie.
- Un comportement qui n'existe que dans l'affichage (si on le voit, il est dans la simulation).
- Une constante magique dans la logique.
- Un « cas particulier » dans `moteur` pour un type de coureur : l'individualité vient des paramètres, pas du code.

## 8. Décisions du chantier 1

Statut : **retenu pour démarrer**, à réviser aux chantiers 5 et 6 si l'expérience l'exige. Les points marqués « par défaut » n'ont pas été tranchés en profondeur : on a pris le choix le plus simple et le moins coûteux à changer.

1. **Niveaux de Vouloir** : trois (Objectif, Intention, Manœuvre) dès le début. *(décidé)*
2. **Cadre descendant** : *par défaut*, un cadre est une liste de **bornes simples** sur des grandeurs que le niveau inférieur produit ou observe (ex. « puissance visée ≤ X W », « écart à la roue la plus proche ≤ 10 m »). Le niveau inférieur choisit librement à l'intérieur ; un test peut vérifier qu'il n'en sort jamais.
3. **Remontée d'impossibilité** : *par défaut*, **immédiate** : dès qu'un niveau constate qu'il ne peut plus respecter son cadre, le niveau juste au-dessus (et lui seul) se réévalue au pas suivant, sans attendre sa cadence normale.
4. **Point d'injection du joueur** : un point unique, placé **après Interpréter**. La source externe reçoit `{ percu, croyances }` (type `EntreePilote`, sans aucun champ pour le monde) et rend soit des **Volontés** (Agir les traduit), soit des **Commandes** (Vouloir et Agir sont alors contournés). *(retenu, réalisé à l'UF 1.6 ; à confirmer au chantier 8)*
5. **Mémoire du coureur** : *par défaut*, **un bloc de mémoire par étage**, passé en entrée et rendu en sortie de la fonction (fonctions pures), et visible dans la trace.

### Précisions apprises en construisant l'UF 1.4

- **Réévaluation d'un niveau** : première fois, échéance atteinte, déclencheur qui vient d'**apparaître** (front montant : un événement qui dure ne redéclenche pas), cadre reçu modifié, ou impossibilité remontée. La cause est écrite en première raison du niveau (`reevaluation:…`).
- **Remontée** : immédiate, vers le niveau juste au-dessus seulement, au plus une fois par niveau et par pas ; les niveaux en dessous se réévaluent ensuite car leur cadre a pu changer. Seule une impossibilité **nouvelle** remonte.
- **Impossibilité** : un niveau est impossible quand son cadre ne lui laisse pas de quoi tenir ce qui est voulu, pas quand il est simplement plafonné en cours d'accélération.
- **Cadre figé entre deux réévaluations** : un niveau supérieur n'est pas recalculé à chaque pas ; le cadre peut donc être un peu périmé, ce qui est voulu (un cadre, pas un ordre).
- **Valeurs voulues** : une `Volonte` porte des `visees` chiffrées (ex. vitesse visée de l'intention, puissance visée de la manœuvre) ; Agir ne lit que celles de la manœuvre, et la roue qu'elle tient (`Volontes.roue`, UF 4.4) : qui, l'écart voulu entre les roues, ce que le coureur en croit à cet instant (écart, vitesse de la roue, sa propre vitesse, la pente, son abri) et l'effort le plus fort qu'il s'accorde. Agir n'a que les Volontés : ce qu'il lui faut des croyances pour régler son effort y est recopié par la Manœuvre. Sa mémoire (`MemoireAgir.tenue`) garde de quoi voir la roue accélérer et corriger peu à peu son idée de l'effort. Le relais qu'il cède (`Volontes.relais`, UF 4.5) : Agir en tire le **signe de passer** (`Commandes.signeDePasser`), un geste que le monde garde et que l'Observation montre aux autres ; c'est le seul moyen qu'ont deux coureurs de se « parler ».
- **Injection du joueur** : `Pilote = (entree: EntreePilote) => Volontes | Commandes`. Chaque décision pilotée garde ses quatre entrées de trace et un champ `source` (`ia`, `pilote_volontes`, `pilote_commandes`) ; la raison `pilote_externe` y est écrite. Un coureur peut être confié à une source externe puis repris par l'IA en cours de course (`Simulation.definirPilote`).

## 9. Précisions du chantier 3 bis

Le chantier 3 bis a remis le coureur seul en conformité avec ce document (aucune fonction nouvelle). Ce qui en découle pour la suite :

1. **Un coureur IA est autonome.** Rien ne lui impose une puissance ni une ligne : le moteur ne modifie jamais une sortie d'étage (un test le vérifie : la physique reçoit exactement les Commandes produites par Agir). Le seul court-circuit est le point d'injection du §8.4, réservé au joueur et aux scripts de test.
2. **Ce que le coureur sait du monde lui arrive par l'Observation.** Le profil de l'étape reconnu avant le départ est un fait du monde (`parcoursReconnu` sur le coureur réel), exposé à chaque pas (même objet, sans copie), transmis tel quel par Percevoir et gardé par Interpréter à sa première lecture. Le moteur ne place dans la mémoire initiale que les **traits propres** du coureur (graine de son penchant, erreurs d'estimation), jamais une connaissance du monde. Un futur brouillard de perception (chantier 8) pourra donc déformer le profil comme le reste.
3. **La ligne est celle du coureur.** L'Observation n'expose que la route ; Interpréter tient une carte locale de ce qu'il voit et de ce qu'il vient de voir (`routeConnue`) ; Vouloir y trace sa ligne. Les lignes calculées par le monde sur l'étape entière ne servent qu'à l'affichage et de référence aux tests.
4. **Constantes.** Les constantes de comportement vivent dans `monde/parametres.ts` et `esprit/parametres.ts`. Restent dans la logique, assumés : les garde-fous numériques (division par zéro, rayon minimal de 5 % dans le calcul d'un rayon décalé, epsilon de comparaison, vitesse minimale de 0,1 m/s pour un temps estimé) et les réglages d'algorithme (nombre d'itérations d'une dichotomie, taille d'une table).
5. **Hasard.** Tout tirage passe par le générateur seedé (`creerAlea`), y compris le penchant propre de chaque coureur, tiré de sa graine.
6. **Ce que le coureur garde en tête pour planifier (UF 3b.5).** Le plan d'effort reprend son calcul d'un plan à l'autre : pour un profil reconnu (le même objet pour tous les coureurs qui l'ont reconnu), un seuil, une force et une arrivée crue, il garde la durée, le coût et l'effet de chaque puissance par tronçon, et, pour ses derniers prix du fond, le résultat de la programmation dynamique. C'est une mémoire de calcul de la planification (`esprit/vouloir/planification.ts`), indexée par le profil (WeakMap) et non par le coureur : elle ne change aucun résultat (un test compare chaque plan repris au même plan calculé de zéro), elle ne fait qu'éviter de refaire un calcul identique. Le prix du fond se raisonne par crans de 5 % (`EFFORT.pasPrixFond_ratio`), pour que d'un plan à l'autre il retrouve des prix déjà calculés. Dans un peloton, chaque coureur refait son plan à son rythme : son premier plan est refait après (1 + décalage) × 30 s, le décalage (`Penchant.decalagePlan_ratio`) étant donné par le moteur selon son rang.

