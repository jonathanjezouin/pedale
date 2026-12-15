# L'arbre de décision d'un coureur

*(UF 6.16, conclusion du chantier 6. Version 0.6.16. Les noms entre accents graves renvoient au code : `esprit/vouloir/` et `esprit/parametres.ts`.)*

Un coureur ne suit pas un arbre de règles du type « si… alors… ». Il **choisit**, à trois niveaux emboîtés, et chaque niveau choisit de la même façon :

1. il fait la **liste de ses choix** ;
2. des **règles dures** en écartent certains, et disent pourquoi (« La ligne est à 900 m : trop loin pour lancer le sprint. ») ;
3. il **note** chaque choix restant selon ses **envies** (« m'abriter », « partager l'effort », « gagner le sprint »…), chacune entre 0 et 1 ;
4. chaque envie a un **poids**, qui dépend de son **profil** et de l'**objectif** qu'il s'est donné ;
5. il retient le choix qui a la **meilleure somme pondérée** ; à égalité, le premier de sa liste. C'est la brique « décider » (`decider.ts`).

La trace garde tout : le choix retenu et ses notes, le suivant (« plutôt que… »), les choix écartés et leur raison. C'est elle que lit « pourquoi ? ».

Le niveau du dessus **cadre** celui du dessous : l'Objectif dit quelle puissance il s'accorde, l'Intention dit ce qu'il cherche à faire, la Manœuvre fait les gestes. Quand le dessous n'y arrive pas (« ma force est vide »), il le **remonte**, et le dessus choisit à nouveau.

## 1. Vue d'ensemble

```mermaid
flowchart TD
    P["Percevoir<br/>ce qu'il voit : la route, les autres, son corps"] --> I["Interpréter<br/>ce qu'il en croit : sa force, son groupe,<br/>ce que valent les autres (sa lecture)"]
    I --> O
    subgraph V["Vouloir : trois arbitrages emboîtés"]
        O["<b>Objectif</b> (toutes les 30 s)<br/>qu'est-ce que je vise dans cette course ?"]
        N["<b>Intention</b> (toutes les 10 s)<br/>qu'est-ce que je fais avec ce groupe ?"]
        M["<b>Manœuvre</b> (chaque pas, 1/4 s)<br/>où je me mets, quelle puissance, quelle roue ?"]
        O -- "cadre : la puissance qu'il s'accorde,<br/>et le poids de ses envies" --> N
        N -- "cadre : ce qu'il cherche à faire,<br/>la puissance de son effort" --> M
        M -. "impossible : « ma force est vide »" .-> N
        N -. "impossible : « mon intention ne tient plus »" .-> O
    end
    M --> A["Agir<br/>pédaler, freiner, se décaler"]
```

Chaque niveau se réévalue à son rythme, ou plus tôt quand un événement le déclenche (l'arrivée à moins de 500 m, la réserve qui baisse) ; dans son dernier kilomètre, celui qui veut gagner le sprint se demande chaque seconde s'il lance.

**Ce qu'il sait pour décider.** Ce qu'il voit, à 150 m : la route, les autres coureurs, leur vitesse, leur peine, leur signe de passer (pour ses trajectoires, ses roues, ses relais) ; ce dont il se souvient de chacun (sa lecture des autres : plus fort, plus faible) ; et, depuis l'UF 6.17, **la course en direct**, exacte et immédiate comme la télé et l'oreillette : tous les groupes, qui y est, et leurs écarts (« La course, de la tête à la queue : moi, seul ; un groupe de 11 à 27 s derrière ; un groupe de 3 à 37 s derrière »).

## 2. L'Objectif : qu'est-ce que je vise ? (`objectif.ts`)

```mermaid
flowchart LR
    subgraph Choix
        A1[finir en force]
        A2[finir selon mon plan]
        A3[gagner au sprint]
        A4[gagner seul]
        A5[finir]
        A6[finir sans forcer]
    end
    subgraph "Règles dures (vetos)"
        V1["finir en force : seulement à moins de 500 m de la ligne"]
        V2["gagner au sprint, gagner seul : seulement si son profil y pense"]
        V3["finir sans forcer : seulement si son intention ne tient plus"]
    end
    subgraph Envies
        E1["finir le plus tôt (poids 1)"]
        E2["jouer ma carte (poids 1 × l'ambition de son profil)"]
    end
```

- **Ce qu'il en tire pour la suite** : la puissance qu'il s'accorde (au plus 140 % de son seuil ; 150 % dans la finale ; sa pointe au sprint s'il veut le gagner), et des **pondérations** qui changent le poids des envies de l'Intention. Gagner au sprint : « partager l'effort » × −0,4 (il ne veut pas mener), « finir le plus tôt » × 0,5. Gagner seul : « finir le plus tôt » × 1,5.
- **Son profil** décide s'il pense à gagner (l'ambition) : le sprinteur vise le sprint (1), l'opportuniste aussi, un peu (0,5) ; l'attaquant vise de gagner seul (1), le grimpeur un peu (0,6) ; le rouleur rarement (0,3) ; le polyvalent n'y pense pas.

## 3. L'Intention : qu'est-ce que je fais avec ce groupe ? (`intention.ts`)

C'est le niveau le plus riche, celui où se jouent les comportements de course.

| Choix | Ce qu'il fait | Règles dures (vetos) | Envies qui le portent |
|---|---|---|---|
| mettre du rythme | collaborer à 108 % de son plan | un rival dangereux lâché derrière (moins de 300 m) ; au moins 30 % de force | garder les rivaux derrière ; partager l'effort ; garder notre avance |
| collaborer | prendre ses relais | quelqu'un avec qui rouler | partager l'effort ; garder notre avance (échappé) |
| suivre sans relayer | rester dans les roues, céder tout de suite | quelqu'un avec qui rouler | rester dans le groupe ; ménager ma force |
| ne plus rouler pour les autres | devant, rouler son plan, faire signe de passer | quelqu'un avec qui rouler | ne pas rouler pour les autres (son mécontentement) |
| suivre mon plan | rouler seul à son plan | personne avec qui rouler | suivre mon plan |
| laisser filer le groupe | ne rien s'accorder au-dessus de son plan pour les garder | quelqu'un avec qui rouler | finir le plus tôt, ménager ma force |
| finir seul | partir à son plan, plus vite qu'eux | assez roulé avec eux pour comparer ; il croit aller plus vite seul ; au moins la moitié incapables de tenir sa roue | finir le plus tôt |
| tester les autres | 125 % du seuil, 20 s, sur une bosse | son profil veut savoir ; une bosse ; 60 % de force ; en tête ; pas depuis 10 min ; un doute | savoir ce qu'ils valent |
| attaquer | 140 % du seuil, 40 s | son profil attaque ; 50 % de force ; à 4 places de la tête au plus ; pas depuis 8 min ; pas juste après une reprise (ce serait un contre) | faire la différence |
| contrer | attaquer juste après une reprise | une attaque reprise il y a 20 s à 2 min, ou une échappée qu'il savait devant (la course, UF 6.20) ; 30 % de force | faire la différence (le groupe souffle, sur le plat comme sur une bosse) |
| suivre l'attaque | 130 % du seuil, 40 s au plus | quelqu'un attaque ; 30 % de force | ne pas laisser partir un rival (s'il le croit dangereux) |
| rouler pour reprendre ceux de devant (chasser) | collaborer à 110 % de son plan ; ses tours, plus appuyés qu'ils sont nombreux à relayer (UF 6.19) | un groupe devant le sien ; pas trop loin (moins de 12 % de vitesse de plus qu'eux d'ici la ligne) ; 30 % de force | reprendre ceux de devant (contre son prix sur « ménager ma force ») |
| lancer le sprint | vider sa force sur la ligne, jusqu'à sa pointe | à 250 m de la ligne ; au moins 10 % de force ; à portée de victoire (personne devant lui, hors de son groupe, trop loin pour être repris : plus de 15 % de ce qui reste jusqu'à la ligne) | gagner le sprint |
| m'en tenir à mon seuil | récupérer | (imposé quand sa force est vide) | — |
| laisser rouler | rien | (imposé quand il n'a plus rien à parcourir) | — |

**Les envies de l'Intention et leurs poids** (`INTENTION.poids`, × la pondération de son Objectif, × le facteur de son profil) :

| Envie | Ce qu'elle note | Poids de base |
|---|---|---|
| suivre mon plan | la part de son plan que le choix lui laisse | 1 |
| rester dans le groupe | le choix lui laisse-t-il de quoi ne pas les perdre | 1 |
| partager l'effort | collaborer (ou mettre du rythme) : 1 | 0,5 |
| ménager ma force | ce que le choix lui coûte, rapporté à ce qu'il lui en reste | 1 |
| ne pas rouler pour les autres | 1 − son mécontentement (s'il relaie pour qui ne relaie pas) | 1 |
| finir le plus tôt | le temps qu'il attend de chaque choix, avec eux ou seul | 1 |
| garder les rivaux derrière, reprendre ceux de devant, faire la différence, ne pas laisser partir un rival, garder notre avance, savoir ce qu'ils valent, gagner le sprint | (une par comportement de course) | 1, **seulement si son profil y pense** (gagner le sprint, reprendre ceux de devant : tous, le polyvalent compris ; l'opportuniste chasse à moitié) |

**Les profils** : un facteur sur chaque poids (absent : 1 ; pour les envies de course, absent : il n'y pense pas).

| Profil | partager | rancœur | temps | savoir | rythme | attaque | suivre | échappée | sprint | bien placé (côte / sprint) |
|---|---|---|---|---|---|---|---|---|---|---|
| polyvalent | 1 | 1 | 1 | — | — | — | — | — | 1 | — / — |
| rouleur | 1,6 | 0,6 | 1 | — | 1 | 0,6 | 1 | 1 | 1 | 0,5 / — |
| sprinteur | 0,8 | 1 | 1 | — | — | — | 0,8 | — | 1,5 | — / 2,5 |
| grimpeur | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 2,5 / — |
| attaquant | 0,8 | 1 | 1,3 | 1,5 | 1 | 1,5 | 1 | 1 | 1 | — / — |
| opportuniste | 0,5 | 1,5 | 1 | 0,7 | — | 0,6 | 1,5 | 0,5 | 1,2 | — / 1 |

Ses aptitudes changent aussi ce qu'il peut (fond, force, pointe au sprint ; `APTITUDES`), et ses erreurs de jugement ce qu'il croit (l'attaquant se croit plus fort qu'il n'est).

Celui qui a un profil vise la victoire : il garde ses forces pour ce qui compte (UF 6.20). Son plan, fait pour finir au plus tôt, ne touche pas à 40 % de sa force (`ECONOMIE`) ; il les garde pour attaquer, contrer, chasser, sprinter.

## 4. La Manœuvre : où je me mets, quelle roue, quelle puissance ? (`niveaux.ts`)

```mermaid
flowchart TD
    M{"Où est-il ?"}
    M -- "dans son groupe,<br/>au moins 2 devant lui" --> B["<b>Balancier</b> (UF 5.11)<br/>reculer, tenir, remonter, remonter fort ;<br/>à gauche, à droite, dans quelle roue"]
    M -- "derrière un coureur à portée" --> R["<b>Roue</b> (UF 4.4)<br/>prendre, tenir, lâcher une roue ;<br/>la passer si elle décroche"]
    M -- "un coureur en vue, plus loin" --> C["<b>Chasse</b> (UF 5.6)<br/>pousser pour recoller, ou rouler son plan"]
    M -- "en tête" --> L["<b>Relais</b> (UF 6.4)<br/>mener son tour, puis céder ;<br/>ou céder tout de suite"]
    B --- EB["envies : m'abriter, rester dans le groupe, ménager ma force,<br/>tenir mon allure, garder de la marge, être bien placé (avant la côte, pour le sprint)"]
    C --- EC["envies : m'abriter, rester dans le groupe, suivre mon plan, ménager ma force"]
```

Les efforts que l'Intention a choisis (tester, attaquer, contrer, suivre, sprinter) changent la Manœuvre : il roule à la puissance de son effort, ne prend que la roue d'un coureur qui va au moins aussi vite, et au sprint, dans ses 150 derniers mètres, il déboîte.

« Être bien placé » (UF 6.15) est une envie du balancier : son avance dans le groupe. Elle ne pèse que pour une raison qu'il nomme — une côte qui vient (dans les 1,5 km), le sprint (dans les 3 derniers km) — d'autant plus que la raison approche, et selon son profil. Remonter coûte des watts : « tenir mon allure » et « ménager ma force » s'y opposent, et la trace donne les notes de chacune.

## 5. Un exemple réel : pourquoi ce sprinteur ne relaie pas

Une course en plaine, 8 coureurs, profils mêlés (graine 1). À 8 min de course, coureur-2, sprinteur, roule dans un groupe de 8. Sa trace dit, niveau par niveau :

**Objectif** — « Je choisis de **gagner au sprint** (finir le plus tôt 0,93, jouer ma carte 1,00) plutôt que finir selon mon plan (finir le plus tôt 0,93, jouer ma carte 0,00) ; écarté : finir en force (L'arrivée est encore loin : je ne force pas encore) ; finir (J'ai un plan : je le suis) ; finir sans forcer (Mon intention tient : je n'ai pas à m'économiser). » Et : « Je suis sprinteur : je vise le sprint ; d'ici là, je me ménage et je reste avec les autres. »

Ce choix change le poids de « partager l'effort » pour l'Intention : 0,5 (base) × 0,8 (sprinteur) × −0,4 (gagner au sprint) = **−0,16**. Collaborer lui coûte au lieu de lui rapporter.

**Intention** — « Je choisis de **suivre sans relayer** (suivre mon plan 1,00, rester dans le groupe 1,00, partager l'effort 0,00, ménager ma force 1,00, ne pas rouler pour les autres 1,00, finir le plus tôt 0,96, ne pas laisser partir un rival 0,00, gagner le sprint 0,00) plutôt que ne plus rouler pour les autres (mêmes notes) ; écarté : suivre mon plan (Je roule avec d'autres : je reste avec eux ou je les laisse filer) ; finir seul (Je n'en crois que 0 sur 7 incapables de tenir ma roue ici : les autres y resteraient) ; suivre l'attaque (Personne n'attaque) ; lancer le sprint (La ligne est à 26 195 m : trop loin pour lancer le sprint). »

Collaborer aurait eu les mêmes notes, sauf « partager l'effort » à 1 : avec un poids négatif, cela le fait passer derrière.

**Manœuvre** — « Je recule, à 38 % d'abri : m'abriter 0,38, rester dans le groupe 1,00, ménager ma force 1,00, tenir mon allure 0,70, garder de la marge 0,46. » Et quand il se retrouve en tête malgré lui, il mène un tour au plus, puis fait signe à celui qui suit de passer (UF 6.10).

Dans les 3 derniers kilomètres, la Manœuvre ajoute « être bien placé pour le sprint » : « Je tiens dans la roue de coureur-8, à 48 % d'abri : m'abriter 0,53, rester dans le groupe 1,00, ménager ma force 1,00, tenir mon allure 0,00, garder de la marge 0,14, être bien placé pour le sprint 0,14. » À 245 m, l'Intention écrit : « Je lance le sprint : la ligne est à 245 m ; il me reste 17 % de ma force, de quoi y mettre 467 W (ma pointe : 1213 W), et j'appuie de plus en plus jusqu'à la ligne. » Il a trop peu de force : il finit 4e, à 1,9 s ; l'autre sprinteur de la course gagne.

## 6. Ce qu'il faut retenir

- Il n'y a pas d'arbre de règles : il y a **trois arbitrages emboîtés**, tous faits de la même façon (choix, règles dures, envies pesées). Ajouter un comportement, c'est ajouter un choix, peut-être une règle dure, et une envie ; jamais une règle qui nomme le comportement collectif (« éventail », « échappée »).
- Le **profil** joue à deux endroits : ce qu'il vise (l'Objectif), et le poids de ses envies (l'Intention, la Manœuvre). Ses **aptitudes** et ses **erreurs de jugement** changent ce qu'il peut et ce qu'il croit.
- Tout se lit dans la trace : pour chaque niveau, le choix retenu, ses notes, le suivant, les choix écartés et pourquoi.
