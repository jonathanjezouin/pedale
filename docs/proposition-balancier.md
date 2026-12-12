# Proposition — Le balancier : choisir un effort, pas une place

> Proposition du 2026-12-12, issue de la discussion avec le propriétaire sur son expérience de course en groupe (Zwift : 15 à 20 individus, sans équipe).
> **Rien n'est décidé.** Ce document propose des changements au chantier 5, à partir de `main` après la fusion de l'UF 5.7. Une fois validé, il se range
> dans `chantiers.md` (nouvelles UF) et `architecture.md` (§4), comme les autres décisions.

## 1. Le constat

Le récit du propriétaire, en une phrase : **un coureur dans un groupe ne vise pas une place ; il s'autorise ou non un effort, et sa place en découle.**

- **L'abri est une zone de chaleur**, pas une case : bien abrité au cœur, derrière d'autres, quand le groupe est compact ; moins abrité mais mieux placé
  devant et sur les côtés ; en risque en queue, quand il peine à suivre. Tant que son objectif est de rester dans le groupe, il ne vise aucune place.
- **Le balancier est permanent** : il remonte quand il en a la capacité, pour ne pas subir une accélération ; il se réfugie dans les roues quand il est
  dans le dur. Ce n'est pas un seuil de force restante. Aussi frais qu'il soit, il ne sacrifie pas sa force pour une place quand l'allure est trop élevée.
- **La force (aujourd'hui l'explosion, W′)** a un prix qui n'est pas linéaire : en entamer un peu, puis récupérer, coûte peu (le parcours vallonné) ;
  les dernières gouttes coûtent énormément (se cramer). Ce prix dépend aussi de ce qui reste à faire (un grand col à la fin).

Ce que fait le code aujourd'hui (`esprit/vouloir/place.ts`, `niveaux.ts`, `roue.ts`) : la Manœuvre choisit **une place** dans une liste (l'axe d'un
coureur, un creux, la mi-roue décalée, le long de la file), et **un effort pour la tenir** (plan, seuil, 115 %, 140 %). L'effort sert la place. À chaque
forme de groupe qui n'émergeait pas, on a ajouté une sorte de place, puis de quoi la tenir : la dernière roue (de sa colonne), le bouchon, se laisser
rejoindre, le glisseur derrière, le risque compté en maillons, ouvert seulement au-dessus de 50 % d'explosion. Les chiffres de l'UF 5.7 en portent la
marque : la forme est là (1,73 coureur par rang), mais au prix des retenues (11,7 par course, 0 avant), des frôlements, d'un pas deux fois plus cher.

## 2. Ce qui ne change pas

- **La chaîne** Percevoir → Interpréter → Vouloir → Agir, ses règles (§1 de `architecture.md`), les niveaux Objectif / Intention / Manœuvre et la brique
  « décider ».
- **Le monde** : physique, aspiration (le sillage, le mur, l'abri décalé, le cumul), les emprises et leur filet (`separer`), les deux réserves.
- **L'Objectif et l'Intention**, la planification et son plan d'effort, le cadre « effort court en groupe ».
- **La tenue de roue d'Agir** et ses acquis contre l'accordéon (UF 5.4) : ne pas ralentir plus fort que la roue, ne freiner que s'il le faut, changer de
  roue n'est pas une accélération (UF 5.7).
- **Les acquis de raisonnement** : pas d'envie « faire ma part » (on passe devant parce que le groupe roule moins vite que son plan) ; « m'abriter » en
  watts ; « rester dans le groupe » mesuré au groupe, pas à une roue ; une chasse se juge à ce qu'elle coûte et à ce qu'elle rend (`prevoir`).
- **Les mesures du banc de groupe**, qui jugeront la proposition.

## 3. Ce qui change

### 3.1 La force (renommage)

« Explosion » devient **« force »** partout : code, traces, banc, docs (`explosion_j` → `force_j`, `explosionEstimee_ratio` → `forceEstimee_ratio`,
`EXPLOSION` → `FORCE`…). Un renommage pur, comme celui de l'UF 3.3a (réserves longue et courte devenues fond et explosion), sans changement de comportement :
tous les tests passent à l'identique. Environ 360 occurrences dans 40 fichiers.

Pour éviter une confusion : la force au sens mécanique (`force_N`, 8 occurrences dans `prevoir` et `agir.ts`) devient `resistance_N`.

### 3.2 La carte de chaleur (Interpréter)

Les **places vues** (`Croyances.places`, `esprit/interpreter/places.ts`) sont remplacées par une **carte** autour de lui : ce qu'il croit trouver s'il
était un peu ailleurs, quelques mètres devant ou derrière, un peu à gauche ou à droite. Pour chaque point, trois grandeurs qu'il croit :

| Grandeur | Ce que c'est | D'où il la tire |
|---|---|---|
| **abri** | ce que l'air lui coûterait là | `abriEn`, déjà là (le sillage, le mur, l'abri décalé) |
| **avance** | la part du groupe qui serait derrière lui | les coureurs qu'il voit |
| **libre** | il peut y aller sans toucher personne | les emprises (règle dure : retire les points, ne les note pas) |

Et deux croyances sur **le groupe**, plus sur une place :
- **l'allure du groupe** (la vitesse de ceux qui l'entourent) : c'est à elle qu'il compare son effort ;
- **les à-coups qu'il subit** : ce qu'il a dû donner, ces dernières dizaines de secondes, au-dessus de ce que l'allure du groupe demandait
  (relances après un ralentissement, accélérations de la roue). C'est ce qu'il **ressent** de sa place, pas un décompte : en queue d'une file qui
  accordéonne, beaucoup ; au cœur d'un paquet calme, presque rien ; en tête, rien (c'est lui qui donne l'allure).

Le « risque compté en maillons » de l'UF 5.7 disparaît : il est remplacé par ce que le coureur ressent. Une cassure qui se referme par les côtés dans
un paquet ne donne pas d'à-coup ; c'est la physique et le comportement des autres qui le disent, pas une règle sur la forme du groupe.

**Au banc d'essai** : la carte du coureur suivi dessinée autour de lui (abri en couleur chaude), à côté des lectures « Envies ».

### 3.3 Le balancier (Manœuvre)

**Les choix.** La Manœuvre ne choisit plus une place, elle choisit **une pression et une dérive** :

- *longitudinale* : **reculer**, **tenir**, **remonter** (un écart de vitesse à l'allure du groupe : un peu moins, autant, un peu plus ; et, derrière
  le groupe, **chasser**, qui est un « remonter » plus fort : l'UF 5.6) ;
- *latérale* : **à gauche**, **sur place**, **à droite** (un pas de quelques dizaines de centimètres sur la carte).

Soit une dizaine de choix, toujours les mêmes, quel que soit le nombre de coureurs. Il ne choisit pas « derrière X » : il choisit « un peu plus vite que le
groupe, en me décalant vers la gauche ». La place est ce qui en résulte, et la trace la dit après coup (« je remonte par la gauche, à 30 % d'abri »).

**Ce qu'il prévoit de chaque choix** (`prevoir`, conservé et simplifié) : où il serait sur la carte d'ici quelques secondes, ce que ça lui coûterait
(puissance, force), à quelle distance du groupe il serait.

**Les envies, toutes permanentes, toutes continues :**

| Envie | Ce qu'elle note | Remplace |
|---|---|---|
| **m'abriter** | les watts que lui épargne l'endroit où il serait (abri × air, rapporté à son seuil) | inchangée (UF 5.7) |
| **rester dans le groupe** | le contact avec le groupe d'ici l'horizon | inchangée, sans le risque des maillons |
| **ménager ma force** | ce que le choix lui coûte en force, **au prix de la force** (§3.4) | la moitié « explosion » de « suivre mon plan » |
| **tenir mon allure** | l'écart entre l'allure qu'il aurait et celle de son plan, dans les deux sens : plus vite lui coûte (au-dessus du plan), plus lent le retarde | l'autre moitié de « suivre mon plan », et le « trop lent » de la prise de roue (UF 4.4) |
| **garder de la marge** | ce qu'être plus en avant lui épargnerait en à-coups (la carte : l'avance ; ses croyances : les à-coups qu'il subit) | le risque d'une place (UF 5.7) ; « me positionner dans le groupe » (chantier 6) |

Le balancier n'est écrit nulle part ; il sort de ces envies :
- **frais, allure modérée** : remonter en semi-abri coûte peu (peu de watts d'air à 35 km/h, pas de force), la marge vaut quelque chose : il remonte, se
  décale ; c'est ainsi que le paquet se forme, par glissements, sans que personne ait à « faire le premier pas » ;
- **frais, allure très élevée** : l'air coûte cher (en v³), remonter prendrait de la force ; m'abriter et ménager ma force l'emportent sur la marge : il
  reste dans les roues, et le groupe s'étire en file de lui-même ;
- **dans le dur** : le prix de la force est élevé ; il recule dans les roues, quitte à subir les à-coups ;
- **plus de force** : le prix devient prohibitif ; il ne tient plus que ce qu'il peut à son seuil, et décroche si le groupe va plus vite.

**Le relais sans règle propre.** Celui qui est en tête n'a plus d'abri. S'il roule au-dessus de son plan, « ménager ma force » et « tenir mon allure »
lui disent de reculer ; s'il roule moins vite que son plan, « tenir mon allure » le garde devant (c'est l'idée de l'UF 5.4 : les plus forts mènent plus).
Quand il recule, il fait le **signe de passer** (inchangé : c'est le seul moyen de se parler) et se décale ; il s'arrête de reculer **là où le
balancier le dit**, pas à la dernière roue. Disparaissent : `cederLeRelais` et ses phases, `derniereRoue`, `decalageLeLongDeLaFile`, le glisseur
derrière, l'allure gardée à la relève (si la tête ralentit, celui qui s'y retrouve juge lui-même s'il tient l'allure).

**Agir** traduit la pression en puissance : il vise l'allure du groupe, plus ou moins l'écart choisi, et tient la distance au coureur juste devant lui
dans son couloir quand il y en a un (la tenue de roue actuelle, qui garde ses acquis contre l'accordéon) ; la dérive en position latérale visée, sans se
rabattre sur un voisin (`eviterLesVoisins`, inchangé).

**Décider** reste la même brique ; sa stabilité (tenir un choix 3 s, n'en changer que pour mieux) devient moins critique : les choix sont des écarts
voisins, et passer de « tenir » à « remonter un peu » ne fait pas sauter le coureur d'une place à l'autre.

### 3.4 Le prix de la force

Aujourd'hui, « suivre mon plan » retire jusqu'à la moitié de sa note selon la **part** de force qu'il entamerait : 10 % de force coûtent autant pleine
que presque vide. Proposition : un **prix** qui croît quand la force baisse, faible quand elle est pleine, très élevé près de zéro (convexe), et qui
monte aussi quand **le plan en aura besoin plus loin** (une côte, un col final : la planification sait déjà où le plan passe au-dessus du seuil, et
raisonne déjà par un prix du fond).

C'est ce qui donne :
- le vallonné tenu : entamer sa force, puis la refaire, coûte peu ;
- ne pas se cramer en début de course : suivre une allure trop élevée vide la force et en fait monter le prix ; il laisse filer avant zéro ;
- l'économie avant un grand col : la force est plus chère tant que le col est devant ;
- et la remarque du propriétaire : aussi frais qu'il soit, il ne la dépense pas pour une place quand l'allure est trop élevée.

Le seuil de 50 % de l'UF 5.7 (`forceNulle_ratio`, `forcePleine_ratio`) disparaît : le prix joue en continu.

## 4. Réponses aux questions de méthode

**Objectif, intention, manœuvre dans la chaîne.** Ce sont trois étages *à l'intérieur de Vouloir*, à trois échelles de temps. À chaque pas, la chaîne
passe une fois par Percevoir, Interpréter, Vouloir, Agir ; dans Vouloir, l'Objectif (l'étape : « finir selon mon plan », réévalué toutes les 30 s environ)
donne un cadre à l'Intention (les minutes : « suivre mon plan, en groupe je m'accorde jusqu'à 140 % sur un effort court »), qui donne un cadre à la
Manœuvre (les secondes : ce qu'il fait maintenant). Seule la Manœuvre parle à Agir.

**Un ou plusieurs vouloirs à la fois ?** À chaque niveau, **une seule volonté** sort, et Agir n'exécute que celle de la Manœuvre. Les **envies** ne sont pas
des volontés concurrentes qui agiraient chacune de leur côté : ce sont des critères qui notent les mêmes choix. Décider retient le choix qui les
satisfait le mieux ensemble : un compromis, pas un vainqueur qui fait taire les autres. Avec le balancier, le compromis est fin : « remonter un peu, en
semi-abri » satisfait à la fois la marge et l'abri. C'est la différence avec l'ancien système (avant l'UF 5.3), où une suite de priorités figée faisait
gagner une seule règle.

## 5. Découpage proposé

Le chantier 5 reste celui du groupe ; « me positionner dans le groupe » y revient du chantier 6, car c'est le balancier, pas une stratégie. Les UF 5.1 à
5.7 restent validées comme étapes : ce qu'elles ont appris reste (physique, mesures, Agir) ; ce qu'elles ont écrit pour tenir une place est retiré.

| UF | Contenu | Critères principaux |
|---|---|---|
| **5.8 La force** | Renommage pur (§3.1) | tous les tests et le banc navigateur passent à l'identique ; aucune occurrence d'« explosion » hors archives et journal |
| **5.9 La carte de chaleur** | Interpréter (§3.2) : la carte, l'allure du groupe, les à-coups subis. Rien ne s'en sert encore ; lecture au banc | la carte suit `abriEn` (au cœur d'un quinconce, plus chaud qu'en file) ; les à-coups plus forts en queue d'une file de 8 qu'à sa tête et qu'au cœur d'un paquet ; coût d'un pas mesuré |
| **5.10 Le prix de la force** | Dans la Manœuvre actuelle, remplacer la part d'explosion par le prix (§3.4) ; retirer le seuil de 50 % | même parcours vallonné : il entame et récupère ; départ trop rapide : il laisse filer avant d'être cramé ; col final : il dépense moins avant ; banc de groupe pas dégradé |
| **5.11 Le balancier** | La Manœuvre choisit une pression et une dérive (§3.3), les cinq envies ; le relais sans règle propre ; retrait des places, des colonnes, du bouchon, de la dernière roue, des maillons | voir ci-dessous |
| **5.12 Éventail et bordure, vérifiés** | l'ex-UF 5.8, inchangée | |
| **5.13 Le peloton et le jalon, vérifiés** | l'ex-UF 5.9, inchangée | |

**Critères de l'UF 5.11** (à fixer avec le propriétaire) :
- [auto] À 20, allure modérée : un paquet, pas une file (au moins 1,5 coureur par rang, au plus 1,5 m par coureur, comme à l'UF 5.7) ; à allure élevée,
  le même groupe plus étiré.
- [auto] Le balancier : les coureurs les plus frais passent plus de temps dans la moitié avant que les plus entamés ; un coureur qu'on entame (forme
  baissée en cours de course au banc) recule.
- [auto] Le passage en tête change sans être organisé ; les plus forts mènent plus ; personne ne fait tout (comme l'UF 5.4, sans exiger une rotation
  en file).
- [auto] Rien ne se dégrade par rapport à l'UF 5.6 : décrochages, pertes de roue, **retenues**, aucun chevauchement ; coût d'un pas à 20 sous 2 ms.
- [auto] Retrait des causes : sans « garder de la marge », ils restent dans les roues (file à haute vitesse, paquet mou en queue) ; sans le prix de la
  force, les frais se crament à remonter.
- [auto] Le code des places et des relais à colonnes est retiré, pas laissé à côté (`places.ts`, une bonne part de `roue.ts` et de `niveaux.ts`).
- [visuel] La lecture « Envies » et la carte : « je remonte par la gauche : je subis des à-coups en queue, et ça ne me coûte presque rien à 34 km/h ».
- [valid] Le propriétaire regarde un groupe de 20 et le trouve fluide, « ni dans, ni à côté, ni en quinconce ».

**Tests.** Beaucoup de tests des UF 4.4 à 5.7 vérifient le mécanisme des places et des relais (une place dans la liste, la dernière roue, le glisseur) ;
ils deviennent sans objet. Proposition : garder ceux qui vérifient un **résultat** (pas de chevauchement, partage de l'effort, pas d'accordéon,
rejoindre sans relance, le coureur faible ne mène pas), les adapter si besoin, et retirer ceux qui vérifient un mécanisme disparu, avec une liste
soumise au propriétaire avant de toucher aux tests, comme d'habitude.

## 6. Risques

- **La forme pourrait ne pas émerger du premier coup.** L'abri en watts donne de bonnes raisons d'y croire (à allure modérée, le semi-abri ne coûte
  presque rien), mais rien ne le garantit. D'où l'ordre : la carte (5.9) et le prix de la force (5.10) d'abord, dans le code actuel, mesurés ; le
  balancier (5.11) ensuite.
- **L'allure du groupe** : sans relais organisés, qui la donne ? Ceux qui sont devant et dont le plan est plus rapide que le groupe. C'est le récit du
  propriétaire (un ou deux coureurs mènent le plus souvent), mais il faut vérifier que le groupe ne s'endort pas ni ne s'emballe.
- **Les frôlements** : un paquet qui se serre par glissements en fera plus qu'une file. La mesure (à moins de 0,2 m) est à revoir avec le propriétaire
  (UF 5.7), sans doute en ne comptant que les approches.
- **Le coût de la carte** : une dizaine de points par coureur et par pas, avec `abriEn` (déjà appelé pour chaque place aujourd'hui) ; probablement moins
  cher que les places, les maillons et leurs prévisions de l'UF 5.7.
