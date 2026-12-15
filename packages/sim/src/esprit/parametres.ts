import type { ProfilCoureur } from '../contrats/index.ts';
// Paramètres chiffrés de l'esprit du coureur : SES idées sur lui-même et sur la route, distinctes de la vérité du monde.
// Valeurs du coureur de référence ; les profils de coureurs (chantier 6) les feront varier.

/**
 * Cadence et seuils du Vouloir hiérarchique. Les plafonds du cadre se rapportent au seuil qu'il se croit (`soi.seuilCru_w`, voir `EFFORT`) :
 * c'est son seul modèle de ce qu'il peut tenir (chantier 3 bis : le modèle « vitesse visée » du chantier 1 a disparu).
 */
export const VOULOIR = {
  cadenceIntention_s: 10, // l'intention se réévalue au plus tard toutes les 10 s
  lanceRapport_ratio: 0.8, // UF 6.6 : il ne commence à rapporter l'allure de son groupe à son plan qu'une fois lancé (à 80 % de l'allure de son plan)
  seuilReserveBasse_ratio: 0.3, // événement « reserve_basse » : déclenche l'intention
  seuilReserveVide_ratio: 0.05, // en dessous : l'intention déclare qu'elle ne peut plus rien tenir
  seuilFinProche_m: 500, // événement « fin_de_piste_proche » : déclenche l'objectif
  plafondObjectifNormal_ratio: 1.4, // cadre de l'objectif : au plus son seuil + 40 % (la surpuissance la plus haute qu'il envisage, `EFFORT.surpuissanceMax_ratio`)
  plafondObjectifEnForce_ratio: 1.5, // en finale
  plafondObjectifPrudent_ratio: 0.6, // à bout de fond, il ne force plus : 60 % de son seuil (sous son régime d'étape)
  plancherCadreIntention_ratio: 1, // le cadre de l’intention lui laisse toujours au moins son seuil (de quoi relancer sur une bosse que son plan, moyenné, ne voit pas)
} as const;

/**
 * Lire la course (UF 6.2) : ce qu'il retient des autres et comment il en juge. Il relit la course toutes les 4 s (pas à chaque pas : estimer la puissance
 * de chacun coûte ; toutes les secondes, un pas à 50 coureurs coûtait 55 % de plus). La puissance qu'il prête à un autre : SON modèle de l'effort (`EFFORT` :
 * sa masse, son air), à la vitesse et à l'accélération qu'il lui voit, sur la pente où il est, dans le vent, avec l'abri qu'il croit qu'il a ; lissée
 * sur 20 s, comme se lit la peine. Ce qu'il sait de la peine qu'on montre (ses propres seuils, `aiseMax_ratio`, `blocMin_ratio` : proches de ceux du monde,
 * pas liés à eux) : à l'aise à 300 W, son seuil est au-dessus de 300 / 0,85 ; à bloc, au-dessous de 300 / 1,02 ; ça tire, entre les deux. Chaque lecture
 * rapproche ses bornes d'un tiers de ce qu'elle indique (une lecture seule, faussée par un abri mal jugé ou un à-coup, ne suffit pas). À 5 % près, il le
 * juge égal à lui. Sa confiance croît avec le temps qu'il l'a vu (à moitié après 5 min) et s'efface quand il ne le voit plus (à moitié après 10 min).
 * (Essayé d'abord sans la peine, avec la puissance en tête et celle qui l'a lâché, lues comme s'il roulait comme lui : corrélation 0,2 à 0,3 avec la
 * vérité, les décrochages à rebours ; voir l'UF 6.2.)
 */
export const LECTURE = {
  cadence_s: 4,
  lissage_s: 20,
  aiseMax_ratio: 0.85,
  blocMin_ratio: 1.02,
  rapprochement_ratio: 1 / 3,
  confirme_s: 30, // un décrochage compte s'il dure 30 s (le groupe continuant sans lui)
  marge_ratio: 0.05,
  cote_ratio: 0.03, // un décrochage sur une pente de 3 % ou plus est « en côte »
  // (UF 6.11) qui coince quand il force (au moins 115 % de son seuil, en tête de son groupe, en côte) n'est pas plus fort que lui : il le croit
  forceVue_ratio: 1.15,
  coinceHaut_ratio: 1,
  descente_ratio: -0.01, // en descente (pente sous −1 %), et pendant `lissage_s` ensuite, il ne lit pas la peine : on y roule en roue libre, on freine, sa puissance crue n'y vaut rien
  confiance_s: 300,
  oubli_s: 600,
  recolle_s: 6, // il l'a vu revenir s'il l'avait vu, hors de son groupe, à sa lecture d'avant (moins de 6 s)
  bandeLaterale_m: 5.2, // pour l'abri d'un autre, il ne regarde que ceux à moins de 5,2 m de lui sur le côté (4 largeurs du sillage le plus large, 1,2 m, plus le mur)
  partage_s: 900, // UF 6.5 : le travail de tête récent, le sien et celui des autres, s'efface en 15 min (un temps de tête d'il y a 15 min compte pour 37 %)
} as const;

/**
 * L'Intention passe par la brique « décider » (UF 6.1). Ses envies et leurs poids, à comportement égal à celui de la 0.6.0 : « suivre mon plan » (la part de
 * son plan que le choix lui laisse donner) et « rester dans le groupe » (le choix lui laisse-t-il de quoi ne pas perdre ceux qu'il voit). Les notes sont
 * encore tout ou rien pour « rester dans le groupe » ; elles deviendront continues quand l'Intention comparera ce que le groupe lui rapporte à ce qu'il
 * ferait seul (UF 6.3, 6.6). Pas de tenue : ses choix suivent sa situation à chaque réévaluation (toutes les 10 s, ou sur déclencheur), comme avant.
 */
/**
 * Se comparer (UF 6.5) : il juge ceux de son groupe qu'il a vus au moins 7 min 30 ces dernières minutes (le départ arrêté, où le premier mène seul, ne compte plus guère) (temps compté qui s'efface, `LECTURE.partage_s`)
 * et qu'il voit encore. Mécontent quand les autres font moins de 50 % de ce que leur force permettrait s'ils en faisaient autant que lui (au-delà de la
 * tolérance), pleinement à moins de 15 % ; seulement s'il a lui-même mené au moins la moitié d'une part égale.
 */
export const COMPARER = {
  vuMin_s: 450,
  nonVuMax_s: 30,
  tolerance_ratio: 0.5,
  plein_ratio: 0.85,
  partMinimale_ratio: 0.5,
  // ce qu'il attend d'un autre suit sa force crue à la puissance 6 : d'un coureur qu'il croit à 90 % de lui, 53 % de sa part (UF 6.4 : à 17 % de forme d'écart, le temps en tête va de 1 à 5)
  sensibiliteForce: 6,
} as const;

/**
 * L'Objectif (UF 6.9) : une envie, finir le plus tôt (la puissance qu'il s'accorde), et les poids qu'il donne aux envies de l'Intention, par but : un
 * facteur sur `INTENTION.poids` (absent : 1). À comportement égal, aucun ; les profils (UF 6.10) en mettront.
 */
export const OBJECTIF = {
  // (UF 6.10) jouer ma carte : l'ambition de son profil (`PROFILS`), contre « finir le plus tôt »
  poids: { temps: 1, ambition: 1 },
  stabilite: { tenueMini_s: 0, gainChangement: 0 }, // sans tenue : ses choix suivent sa situation, comme avant
  // (UF 6.10) gagner au sprint : il ménage tout pour la fin (il partage peu l'effort, ne cherche pas à arriver plus tôt seul) ;
  // gagner seul : finir plus tôt que les autres compte plus que tout
  ponderations: {
    finir_en_force: {}, gagner_au_sprint: { partager: -0.4, temps: 0.5 }, gagner_seul: { temps: 1.5 }, finir_selon_mon_plan: {}, finir: {}, finir_sans_forcer: {},
  } as Readonly<Record<string, Readonly<Record<string, number>>>>,
} as const;

/**
 * Les profils (UF 6.10) : ce que chacun vise et les poids qu'il donne aux envies de l'Intention, pour l'essentiel. `envies` : un facteur sur
 * `INTENTION.poids` (absent : 1), quel que soit son objectif. `ambition` : son envie de jouer sa carte, gagner au sprint ou gagner seul (0 : il n'y
 * pense pas ; le choix n'existe pas pour lui). `jugement` : ses erreurs propres (UF 3.8), nulles chez le polyvalent : l'attaquant se croit plus fort
 * qu'il n'est et son effort est irrégulier (il se crame) ; le sprinteur croit qu'il lui reste plus de route qu'il n'en reste (il finit frais).
 * Le rouleur aime partager l'effort et n'en veut guère à qui ne relaie pas ; l'opportuniste partage peu et ne roule pas pour les autres.
 */
export const PROFILS: Readonly<Record<ProfilCoureur, {
  readonly envies: Readonly<Record<string, number>>;
  readonly ambition: { readonly sprint: number; readonly seul: number };
  readonly jugement: { readonly appreciationForme_ratio: number; readonly biaisReste_ratio: number; readonly irregularite_ratio: number };
}>> = {
  polyvalent: { envies: { sprint: 1, chasse: 1 }, ambition: { sprint: 0, seul: 0 }, jugement: { appreciationForme_ratio: 0, biaisReste_ratio: 0, irregularite_ratio: 0 } },
  rouleur: { envies: { chasse: 1, partager: 1.6, rancoeur: 0.6, rythme: 1, attaque: 0.6, suivre: 1, echappee: 1, sprint: 1, placeCote: 0.5 }, ambition: { sprint: 0, seul: 0.3 }, jugement: { appreciationForme_ratio: 0, biaisReste_ratio: 0, irregularite_ratio: 0.02 } },
  sprinteur: { envies: { chasse: 1, partager: 0.8, suivre: 0.8, sprint: 1.5, placeSprint: 2.5 }, ambition: { sprint: 1, seul: 0 }, jugement: { appreciationForme_ratio: 0, biaisReste_ratio: 0.05, irregularite_ratio: 0 } },
  grimpeur: { envies: { chasse: 1, savoir: 1, rythme: 1, attaque: 1, suivre: 1, echappee: 1, sprint: 1, placeCote: 2.5 }, ambition: { sprint: 0, seul: 0.6 }, jugement: { appreciationForme_ratio: 0, biaisReste_ratio: 0, irregularite_ratio: 0.02 } },
  attaquant: { envies: { chasse: 1, partager: 0.8, temps: 1.3, savoir: 1.5, rythme: 1, attaque: 1.5, suivre: 1, echappee: 1, sprint: 1 }, ambition: { sprint: 0, seul: 1 }, jugement: { appreciationForme_ratio: 0.05, biaisReste_ratio: -0.03, irregularite_ratio: 0.04 } },
  opportuniste: { envies: { chasse: 0.5, partager: 0.5, rancoeur: 1.5, savoir: 0.7, attaque: 0.6, suivre: 1.5, echappee: 0.5, sprint: 1.2, placeSprint: 1 }, ambition: { sprint: 0.5, seul: 0.2 }, jugement: { appreciationForme_ratio: 0, biaisReste_ratio: 0, irregularite_ratio: 0 } },
};

/**
 * Tester (UF 6.11) : sur une bosse (au moins 3 % de moyenne sur les 250 m devant lui), il accélère à 125 % de son seuil pendant 20 s pour voir qui suit ;
 * ce qu'il en voit (la peine de chacun à cette allure, qui décroche) nourrit sa lecture (UF 6.2). Il ne teste que s'il lui reste 60 % de sa force (il ne se
 * met pas dans le rouge : l'effort en coûte moins de 10 %), pas plus d'une fois toutes les 10 min, et s'il est incertain d'au moins un coureur de son groupe
 * (une confiance sous 50 %). Ce qu'il croit y laisser (`cout_ratio`, de sa force) se paie contre « ménager ma force ».
 */
export const TEST = {
  puissance_ratio: 1.25,
  duree_s: 20,
  cout_ratio: 0.15,
  forceMin_ratio: 0.6,
  pente_ratio: 0.03,
  distance_m: 250,
  intervalle_s: 600,
  confianceSue_ratio: 0.5,
  devantMax_n: 2, // il ne teste que d'en tête de son groupe (au plus 2 devant lui) : de plus loin, il passerait 20 s à remonter le groupe
} as const;

/**
 * Mettre du rythme (UF 6.12) : quand un rival qu'il croit dangereux (de sa force ou plus fort, d'après sa lecture) est lâché derrière son groupe, à
 * moins de 300 m, celui que son profil y intéresse (un facteur `rythme` dans ses envies) collabore à 108 % de la puissance de son plan, pour l'empêcher
 * de revenir ; pas sous 30 % de sa force.
 */
export const RYTHME = {
  puissance_ratio: 1.08,
  porteeArriere_m: 300,
  forceMin_ratio: 0.3,
} as const;

/**
 * Attaquer, contrer, suivre (UF 6.13). Attaquer : un effort à 140 % de son seuil pendant 40 s, pour creuser un écart ; il ne le fait qu'avec 50 % de sa
 * force, pas plus d'une fois toutes les 8 min, d'au plus 4 places de la tête de son groupe. Son envie, « faire la différence » : la part de son groupe
 * qu'il croit plus faible que lui, ou leur mésentente (son mécontentement, UF 6.5) ; sur le plat, à moitié (`platAttaque_ratio`). Contrer : attaquer
 * juste après qu'une attaque a été reprise (le groupe souffle), entre 20 s et 2 min après l'avoir vue. Une attaque vue : un coureur devant lui, à moins
 * de 150 m, qui va 12 % plus vite que son groupe (et 1 m/s au moins). La suivre : 130 % de son seuil, au plus 40 s, s'il le croit dangereux (de sa force
 * ou plus fort, ou qu'il ne sait pas) ; sinon, il le laisse partir.
 */
export const ATTAQUE = {
  puissance_ratio: 1.4,
  duree_s: 40,
  cout_ratio: 0.15,
  forceMin_ratio: 0.5,
  envieBase_ratio: 0.3, // la course est à prendre : même sans raison lue, il y pense un peu
  sortie_m: 10, // une attaque vue : il est sorti à au moins 10 m devant tout son groupe
  intervalle_s: 480,
  devantMax_n: 4,
  platAttaque_ratio: 0.5,
  porteeVue_m: 150,
  vitesseVue_ratio: 1.12,
  vitesseVueMin_m_s: 1,
  contreApres_s: 20,
  contreAvant_s: 120,
  contreForceMin_ratio: 0.3, // UF 6.20 : un contre se tente avec 30 % de sa force, comme une chasse (une attaque, 50 %)
  suivre_ratio: 1.3,
  suivreDuree_s: 40,
  suivreCout_ratio: 0.12,
  suivreForceMin_ratio: 0.3,
} as const;

/**
 * S'entendre dans une échappée (UF 6.14) : il se croit échappé quand il ne voit personne devant lui hors de son groupe, que son groupe compte au plus 4
 * coureurs, et qu'il en sait au moins 3 autres derrière, hors de son groupe (vus, ou laissés derrière il y a moins de 10 min). Celui que son profil y intéresse (un facteur `echappee`) a envie de garder
 * leur avance : il collabore.
 */
/**
 * Rattraper ceux de devant (UF 6.18) : il collabore à 110 % de son plan pour reprendre le groupe de tête. Son envie, « reprendre ceux de devant » :
 * la vitesse de plus qu'il faudrait à son groupe pour les reprendre avant la ligne, pleine à 4 % ; au-delà de 12 %, on ne les reprendra pas ; s'il
 * les croit tous plus faibles que lui, à moitié (ils craqueront). Pas sous 30 % de sa force.
 */
export const CHASSE = {
  puissance_ratio: 1.1,
  besoinPlein_ratio: 0.04,
  cout_ratio: 0.5, // contre « ménager ma force » : il ne chasse que si son urgence passe la moitié (2 % de vitesse de plus qu'eux)
  besoinMax_ratio: 0.12,
  dangerFaible_ratio: 0.5,
  forceMin_ratio: 0.3,
  // UF 6.19 : l'intensité de ses tours. Il accepte de laisser dans la chasse sa force au-dessus de `garde_ratio` de sa force pleine, sur `horizon_s` ;
  // il n'en mène que sa part (1 sur le nombre de ceux qui relaient) : plus ils sont, plus ses tours sont appuyés, jusqu'à `tourMax_ratio` de son seuil
  garde_ratio: 0.5,
  horizon_s: 900,
  tourMax_ratio: 1.4,
} as const;

/**
 * Garder ses forces pour ce qui compte (UF 6.20 ; le propriétaire, 2026-12-15 : celui qui vise la victoire garde ses forces tant que rien ne presse).
 * Son plan, fait pour finir au plus tôt, dépenserait sa force dans chaque bosse ; celui qui a un profil (il vise la victoire) n'y laisse pas les
 * `forceGardee_ratio` de sa force : il les garde pour ses décisions (attaquer, contrer, chasser, sprinter).
 */
export const ECONOMIE = {
  forceGardee_ratio: 0.4,
} as const;

export const ECHAPPEE = {
  groupeMax_n: 4,
  derriereMin_n: 3,
  oubli_s: 600, // au-delà de sa vue (150 m), il se souvient de ceux qu'il a laissés derrière : 10 min
} as const;

export const INTENTION = {
  // (UF 6.4) partager l'effort, ménager ma force : il collabore tant qu'il croit avoir plus de 15 % de sa force (à 0,5 contre 1, `forceRelais_ratio` à 30 %)
  // (UF 6.5) ne pas rouler pour qui ne relaie pas : contre « collaborer » dès la moitié du mécontentement, contre « suivre sans relayer » au-delà de `nePlusRouler_ratio`
  // (UF 6.11) savoir ce qu'ils valent : seuls les profils qui le veulent (un facteur `savoir` dans leurs envies) testent les autres
  // (UF 6.12) garder les rivaux derrière : seuls les profils qui y ont intérêt (un facteur `rythme`) mettent du rythme
  // (UF 6.13) faire la différence, ne pas laisser partir un rival : seuls les profils qui ont un facteur `attaque`, `suivre` y pensent
  // (UF 6.14) garder notre avance : seuls les profils qui ont un facteur `echappee` y pensent
  // (UF 6.15) gagner le sprint : seuls les profils qui ont un facteur `sprint` sprintent
  poids: { plan: 1, groupe: 1, partager: 0.5, force: 1, rancoeur: 1, temps: 1, savoir: 1, rythme: 1, attaque: 1, suivre: 1, echappee: 1, sprint: 1, chasse: 1 },
  nePlusRouler_ratio: 0.7,
  rancune_ratio: 0.2, // UF 6.5 : qui a cessé de relayer s'y remet 20 points de mécontentement plus bas qu'il n'avait cessé
  // UF 6.6 : finir seul. Il compare son temps d'arrivée seul (son plan) à celui qu'il ferait avec son groupe (son plan, à l'allure du groupe rapportée à
  // celle de son plan, lissée sur `rapportGroupe_s`, après `rapportGroupeMin_s` avec eux). « Finir le plus tôt » note chaque choix par le temps qu'il
  // en attend : 0 à `ecartTemps_ratio` du meilleur. Il ne part seul que s'il croit au moins `lacherPart_ratio` de son groupe incapables de tenir sa roue.
  rapportGroupe_s: 120,
  rapportGroupeMin_s: 300,
  ecartTemps_ratio: 0.02,
  lacherPart_ratio: 0.5,
  margeLacher_ratio: 0.05, // il ne croit lâcher que ceux qu'il croit 5 % plus faibles que ce que sa roue leur demanderait
  forceRelais_ratio: 0.3,
  forceRelaisFaible_ratio: 0.3, // UF 6.4 : celui qui se croit plus faible que son groupe ménage plus sa force : jusqu'à 60 % de sa force avant de collaborer pleinement (le plus faible de tous) ; quand elle baisse, il saute ses tours

  stabilite: { tenueMini_s: 0, gainChangement: 0 },
  abriCompteMin_ratio: 0.05, // sous 5 % d'abri eu ces dernières minutes, il ne compte sur rien (UF 6.3) : son plan est celui d'un coureur seul
} as const;

/** Ce que le coureur pense de la route devant (UF 3.7) : à partir de quelle courbure il y voit un virage. */
export const INTERPRETATION = {
  courbureVirage_par_m: 1 / 400, // un rayon de 400 m ou moins est un virage
  // La route qu'il a en tête (UF 3b.3) : un point tous les 5 m (la ligne change de côté sur plusieurs dizaines de mètres), et il se souvient de 250 m
  // derrière lui (sa ligne d'ici dépend du virage qu'il vient de commencer).
  pasRouteConnue_m: 5,
  // L'abri qu'il a eu (UF 6.3) : lissé sur 10 min ; c'est ce qu'il peut compter avoir en restant où il est (en menant, il le perd peu à peu :
  // celui qui prend la tête y compte encore quelques minutes).
  abriVecu_s: 600,
  routeRetenueDerriere_m: 250,
} as const;

/**
 * Prudence, freinage et ligne du coureur (UF 3.7). Ce sont SES croyances sur lui-même, pas la vérité du monde : la route tient 3,0 m/s²
 * (`VIRAGE` de `monde/`), il s'en autorise 2,7 ; il freine à 2,5 m/s² quand la route le permet à 3,5. Le filet de sécurité de la physique ne sert donc que s'il s'est trompé.
 */
export const CONDUITE = {
  margeBordVoulue_m: 0.75, // reste à 0,75 m au moins du bord de la chaussée
  accelerationLateraleVoulue_m_s2: 2.7, // ce qu'il s'autorise en virage (≈ 0,28 g)
  freinageConfortable_m_s2: 2.5, // avec quoi il prépare un ralentissement
  margeVitesseFreinage_m_s: 0.5, // il commence à freiner dès qu'il est à moins de 0,5 m/s de la vitesse permise
  gainFreinage_par_s: 2, // décélération en plus par m/s au-dessus de la vitesse permise
  freinageMaxVoulu_m_s2: 4.5, // il ne demande pas plus à ses freins
  freinageMaxCorps_m_s2: 4.9, // ce qu'il croit que ses freins donnent à fond (0,5 g)
  decelerationNegligeable_m_s2: 0.05, // en dessous, il ne touche pas aux freins
  vitesseMaxCroyance_m_s: 25, // il ne se croit jamais capable de rouler plus vite
} as const;

/**
 * Comment il trace sa ligne sur la route qu'il a en tête (UF 3b.3). Même méthode que les lignes de l'étape (UF 3.5) : une cible (extérieur à l'entrée,
 * intérieur au milieu, extérieur à la sortie) lissée par un noyau gaussien dont l'échelle tient les bornes de pente et de courbure du décalage.
 * Ce sont SES réglages : l'échelle est fixe (calculée pour la chaussée la plus large qu'il connaisse), sans rien lire de l'étape entière.
 */
export const TRACE = {
  amplitudeMax_m: 2.75, // il ne s'écarte jamais de plus de 2,75 m de l'axe (chaussée de 7 m moins sa marge au bord) : l'échelle du lissage en découle
  penteMax_ratio: 0.05, // |d′| ≤ 5 cm par mètre : 1 m/s de vitesse latérale à 20 m/s
  courbureDecalageMax_par_m: 0.003, // |d″| ≤ 0,003 m⁻¹ : 1,2 m/s² d'accélération latérale du décalage à 20 m/s
  courbureNegligeable_par_m: 1 / 3000, // en deçà (rayon > 3 km), le virage est une droite
  courbureComplete_par_m: 1 / 300, // au-delà (rayon < 300 m), toute l'amplitude ; entre les deux, proportionnellement
  anticipation_ratio: 0.1, // il se place à l'extérieur sur 10 % de la longueur du virage avant l'entrée et après la sortie...
  anticipationMax_m: 80, // ... au plus 80 m
  exterieurEntree_ratio: 0.05, // à l'extérieur jusqu'à 5 % du virage, à l'intérieur dès 20 % (et jusqu'à 80 %)
  apex_ratio: 0.2,
  securiteEchelle_ratio: 1.05, // marge sur l'échelle du lissage (noyau tronqué et échantillonné)
  noyauEcartsTypes: 4, // le noyau est tronqué à ± 4 écarts types
  fenetreAmplitudeEcartsTypes: 3, // l'écart permis est la demi-largeur utile la plus étroite à ± 3 écarts types
} as const;

/** Choix de la ligne par le coureur (UF 3.7) : la ligne de course dans un virage marqué, la médiane sinon. */
export const LIGNE = {
  rayonMaxVirageMarque_m: 250, // un virage plus ouvert ne vaut pas la peine de s'écarter de l'axe
  angleMinVirageMarque_rad: 0.5, // et il doit tourner d'au moins 29° sur ce qu'on voit
  angleMinDansLeVirage_rad: 0.15, // une fois dedans, on garde la ligne tant qu'il reste 9° à tourner
  vitesseMiniLigne_m_s: 4, // sous 14 km/h, la ligne ne change plus rien
  horizonMini_m: 40, // distance à laquelle il commence à se placer pour un virage : au moins 40 m...
  horizonTemps_s: 6, // ... et 6 secondes de route
  anticipationLaterale_s: 0.8, // il vise le décalage de la ligne 0,8 s devant lui (le temps de se déplacer de côté), au moins 10 m
  anticipationLateraleMini_m: 10,
  flaneriePeriodeLente_s: 120, // quand rien ne l'y oblige il ne reste pas rivé au centre : il dérive lentement de part et d'autre...
  flaneriePeriodeRapide_s: 70, // ... deux oscillations lentes se mêlent, pour que cela ne se voie pas comme une sinusoïde
  flanerieAmplitude_m: 0.9, // au plus 0,9 m de l'axe (la chaussée en fait au moins 5 m de large)
  flaneriePartRapide: 0.3,
} as const;

/**
 * Ce que le coureur croit de son corps et de sa machine pour planifier son effort (UF 3.8). Ce sont SES idées : proches de celles du monde mais
 * pas liées à elles (il se trompe un peu, et il prend une marge sur son seuil). Même nom que dans le monde ≠ même valeur.
 */
export const EFFORT = {
  masse_kg: 78,
  surfaceAero_m2: 0.3,
  resistanceRoulement_ratio: 0.0035,
  densiteAir_kg_m3: 1.225,
  gravite_m_s2: 9.81,
  seuil_w: 270, // il croit pouvoir tenir 270 W (un peu moins que le seuil réel : l'usure l'abaisse)
  fondMax_j: 7_000_000, // son fond de départ, d'après sa connaissance de lui
  intensiteReference_ratio: 0.7, // intensité d'un régime d'étape : un joule y pèse 1
  exposant: 2, // à partir de là, un joule pèse (I / I_réf)^2
  forceMax_j: 18_000, // ce qu'il croit pouvoir dépenser au-dessus de son seuil
  puissanceMax_w: 1_000, // sa pointe au sprint (UF 6.15), d'après sa connaissance de lui
  surpuissanceMax_ratio: 0.4, // au-dessus de son seuil il envisage jusqu'à +40 % (sa force le permet sur une côte courte)...
  pasSurpuissance_ratio: 0.05, // ... par pas de 5 % de son seuil
  rendementRechargeForce_ratio: 0.2, // son idée de la recharge de la force sous le seuil (même forme que `FORCE` du monde)
  plancherForce_ratio: 0.03, // il ne compte pas descendre sous 3 % de force : c'est son « vide »
  niveauxForce_n: 31, // finesse de son raisonnement sur sa force (31 niveaux de son plancher à plein)
  margeFondArrivee_ratio: 0.08, // il vise à arriver avec 8 % de fond : il ne s'estime pas à ce point près, et sous 5 % il se croit à bout (voir VOULOIR.seuilReserveVide_ratio)
  toleranceFond_ratio: 0.03, // son plan dépense ce qu'il a de fond à 3 % près (il le refait toutes les 30 s)
  prixFondMini_s_par_j: 1e-6, // en deçà, le prix de son fond est nul
  appelsPrixFond_n: 10, // au plus 10 optimisations pour trouver le prix de son fond
  pasPrixFond_ratio: 0.05, // il pense son prix du fond par crans de 5 % (UF 3b.5 : d'un plan à l'autre, il retrouve des prix déjà calculés)
  vitesseMaxPlan_m_s: 18, // il ne compte pas rouler plus vite en descente (virages, prudence)
  pasPuissance_w: 10, // finesse de son choix de puissance sous le seuil
  pasTroncon_m: 200, // finesse du plan
  cadencePlan_s: 30, // il refait son plan toutes les 30 s avec ce qu'il ressent
  margePlan_ratio: 1.08, // son cadre laisse 8 % au-dessus de la puissance la plus haute de son plan (de quoi absorber l'irrégularité de son effort, voir `ALEAS`)
  horizonCadre_m: 3_000, // le cadre de son intention couvre ce qu'il prévoit sur les 3 km qui viennent
  vitesseMiniPlan_m_s: 3, // sous 3 m/s (11 km/h) il pédale plus que son plan : il ne reste pas planté sur une bosse parce que son plan, moyenné sur le tronçon, annonce une descente
  gainRelance_w_par_m_s: 60, // ... de 60 W par m/s qui lui manque
  partVitessePlan_ratio: 0.8, // ... mais seulement s'il roule à moins de 80 % de la vitesse que son plan prévoit ici : dans une côte raide, son plan prévoit lui-même moins de 3 m/s
  anticipationPuissance_s: 3, // il lit son plan 3 s devant lui (le temps que la jambe réponde)
  grillesGardees_n: 4, // il garde en tête le calcul de son plan pour 4 étapes (ou arrivées crues) au plus...
  prixGardes_n: 16, // ... et, pour chacune, pour les 16 derniers prix du fond essayés (UF 3b.5)
} as const;

/**
 * Ce que le coureur croit du sillage d'un autre (UF 4.3) : sa propre idée de l'abri qu'il trouve derrière quelqu'un, à partir de ce qu'il voit (écart et décalage).
 * Même forme et mêmes valeurs que la loi du monde (`ASPIRATION` de `monde/`) : un coureur d'expérience sait ce que vaut une roue. C'est une croyance :
 * le brouillard de perception (chantier 7) ou un profil moins averti (chantier 6) pourront la fausser sans toucher à la physique.
 */
export const ABRI = {
  base_ratio: 0.45,
  longueur_m: 3,
  sigma0_m: 0.35,
  elargissement_ratio: 0.06,
  portee_m: 14,
  plafond_ratio: 0.85, // tous les sillages comptent (UF 5.1)
  /** Le mur (UF 5.2) : il sait que deux coureurs côte à côte abritent plus large qu'un seul (mêmes valeurs que la loi du monde). */
  mur: { remplissage_ratio: 0.25, lateralPlein_m: 0.8, lateralNul_m: 1.3, decalagePlein_m: 0.5, decalageNul_m: 1.75 },
  /** L'abri décalé (UF 5.5) : il sait que le sillage part du corps de l'autre (mêmes valeurs que la loi du monde). */
  chevauchement: { plein_m: 0.5, nul_m: 1.05 },
  longueurVelo_m: 1.75, // il voit les autres de milieu de vélo à milieu de vélo : l'écart entre roues est plus court d'une longueur de vélo
  // il sait que le sillage dérive sous le vent de côté (UF 5.12) : il en juge par l'air qu'il sent lui-même (même borne que la loi du monde)
  deriveMax_ratio: 1.2,
} as const;

/**
 * Sa place dans le groupe (UF 5.2). Ce sont SES réglages. Il regarde les couloirs que lui ouvrent les coureurs devant lui (l'axe de chacun, le milieu de
 * deux coureurs côte à côte), et dans chacun, la place derrière le plus proche ; il garde celles qui sont libres et qu'il peut atteindre, et prend la plus
 * abritée, moins ce que lui coûte d'y aller (se décaler, remonter, se laisser glisser). Il n'en change que pour une nettement meilleure.
 */
export const PLACE = {
  emprise_m: 0.6, // deux coureurs à moins de 0,6 m de côté (milieu à milieu) sont dans le même couloir : épaules et guidons se touchent
  longer_m: 0.5, // celui qui glisse le long de la file en faisant signe (UF 5.4) : on le longe à 0,5 m d'axe à axe (deux emprises côte à côte), sans le prendre pour un bouchon
  portee_m: 30, // il regarde les coureurs jusqu'à 30 m devant lui (entre les roues, comme pour une roue à prendre)
  coteACote_m: 1.75, // deux coureurs à moins d'une longueur de vélo l'un de l'autre sont côte à côte...
  murMin_m: 0.6, // ... et, entre 0,6 et 1,6 m de côté, ouvrent un couloir entre eux
  murMax_m: 1.6,
  memeCouloir_m: 0.15, // deux couloirs à moins de 15 cm l'un de l'autre n'en font qu'un
  marge_m: 0.2, // il ne prend pas une place où il serait à moins de 20 cm d'un vélo (devant ou derrière)
  coutLateral_par_m: 0.02, // se décaler d'un mètre lui coûte 2 points d'abri...
  coutAvance_par_m: 0.004, // ... remonter d'un mètre, 0,4 point (il faut appuyer)...
  coutRecul_par_m: 0.008, // ... se laisser glisser d'un mètre, 0,8 point (il perd sa place)
  reculMax_m: 1, // il ne se laisse pas glisser de plus d'un mètre pour une place : dans une file, ceux de derrière lui rentreraient dedans
  gainChangement_ratio: 0.03, // il ne change de place que pour 3 points d'abri de plus...
  tenueMini_s: 3, // ... et pas avant d'avoir tenu la sienne 3 s
  // UF 5.5 : viser le groupe, pas une roue
  trouDecroche_m: 2, // un coureur qui laisse plus de 2 m entre les roues au coureur devant lui...
  ouvertureDecroche_m_s: 0.2, // ... et le voit s'éloigner (de plus de 0,2 m/s en moyenne...
  ouvertureVue_s: 5, // ... les 5 s qui viennent, s'ils gardent l'accélération qu'il leur voit) décroche...
  trouRefermable_s: 3, // ... il voit une place derrière le groupe, au-delà de lui, tant que ce trou ne fait pas plus de 3 s à sa vitesse (refermer un vrai trou : UF 5.6)
  // UF 5.7 : les places le long de la file, à côté d'un coureur, à la hauteur où il tient la roue de celui de devant. Les emprises (0,5 m de large sur toute
  // la longueur du vélo) interdisent la mi-roue à 0,3 ou 0,45 m : à côté, ce sont deux emprises côte à côte, épaule contre épaule
  longeCote_m: 0.75, // à 0,75 m d'axe à axe du coureur dont il prend la roue (0,25 m entre les épaules ; le mur est plein jusqu'à 0,8 m)
  longeAxe_m: 0.3, // ... d'un coureur qui tient la roue de celui de devant dans son axe (à moins de 0,3 m de côté)
  longePortee_m: 15, // ... à côté des coureurs à moins de 15 m devant lui (entre les roues) : il remonte la file par étapes
  longeLibre_m: 0.5, // le couloir le long de la file est libre si aucun coureur n'y est à moins de 0,5 m de son axe, de lui jusqu'à la place
} as const;

/**
 * Le prix de la force (UF 5.10) : ce que lui coûte, à ses yeux, d'entamer sa force. Entamer de f₀ à f₁ (en part de sa force) coûte (1 − f₁)^n − (1 − f₀)^n :
 * presque rien quand elle est pleine, beaucoup près de zéro (le vallonné se tient, le départ trop rapide le crame). Le prix monte quand son plan en aura
 * besoin plus loin : la force que son plan prévoit de dépenser au-dessus de son seuil, chaque joule pesé par exp(−t / `besoinTemps_s`) (celle qu'il aura le
 * temps de refaire compte moins), rapportée à sa force, multiplie le prix par 1 + `besoinPoids` × ce besoin (au plus `besoinMax`). Ce sont SES réglages.
 */
export const PRIX_FORCE = {
  exposant: 3, // (1 − f)^3 : entamer les 10 premiers pourcents ne coûte presque rien ; de 30 % à 20 %, 17 fois plus que de 90 % à 80 %... (voir le test)
  nul: 0.3, // « ménager ma force » ne lui trouve plus rien quand le prix atteint 0,3 (vider sa force de moitié en partant plein : 0,125, 40 % de sa note)
  besoinTemps_s: 600, // il pèse la force que son plan dépensera dans les 10 minutes qui viennent plus que celle d'après (il la refera d'ici là)
  besoinPoids: 0.5,
  besoinMax: 2,
} as const;

/**
 * La carte de chaleur et le groupe tels qu'il les croit (UF 5.9). Ce sont SES réglages : où il regarde autour de lui, ce qu'il appelle son groupe,
 * et sur combien de temps il ressent les à-coups.
 */
export const CARTE = {
  devant_m: [-4, -2, 0, 2, 4], // les points de la carte : de 4 m derrière lui à 4 m devant (milieu du vélo)...
  gauche_m: [-1.2, -0.6, 0, 0.6, 1.2], // ... et de 1,2 m à droite à 1,2 m à gauche
  libreDevant_m: 1.95, // un point n'est pas libre s'il y serait à moins d'une longueur de vélo et 20 cm d'un autre coureur (milieu à milieu)...
  libreCote_m: 0.55, // ... à moins de 0,55 m de côté (deux emprises de 0,5 m, et un peu d'air entre les épaules)
  // sous un vent de côté (UF 5.12 : le sillage dérive de plus de 0,1 m par mètre), il regarde aussi plus loin du côté où le vent pousse les sillages
  sousLeVent: { derive_ratio: 0.1, gauche_m: [1.8, 2.4] },
  trou_s: 1, // son groupe : ceux qui se suivent avec lui sans trou d'une seconde entre les roues (la règle des chronométreurs, UF 5.1)
  acoupsTemps_s: 30, // il ressent les à-coups sur une trentaine de secondes : la moyenne glissante de ses relances
} as const;

/**
 * Le balancier (UF 5.11) : dans son groupe, il ne vise pas une place, il choisit une pression (un écart de vitesse à l'allure de ceux qu'il a devant lui)
 * et un décalage (rester dans son couloir, glisser d'un pas à gauche ou à droite) ; la carte de chaleur lui dit où cela le mènerait. Ce sont SES réglages.
 */
export const BALANCIER = {
  pressions_m_s: { reculer: -0.3, tenir: 0, remonter: 0.3, fort: 0.8 }, // reculer, tenir, remonter, remonter fort : 0,3 m/s, c'est un vélo en 6 s
  horizon_s: 6, // il regarde où il serait dans 6 s (le point de la carte) : 1,8 m plus en arrière, 1,8 ou 4,8 m plus en avant
  derive_m: 0.6, // un pas de côté : une emprise
  memeDecalage_m: 0.15, // deux décalages à moins de 15 cm l'un de l'autre n'en font qu'un
  lance_ratio: 0.8, // il choisit sa zone une fois lancé, à 80 % de l'allure qu'il aurait seul ; avant (le départ arrêté), il prend la roue devant lui
  contact: { ecart_m: 3, rapprochement_m_s: 0.5 }, // il revient sur une roue à plus de 3 m, plus vite qu'elle de 0,5 m/s : il la prend d'abord (UF 4.4)
  evaluation_s: 20, // il juge ce que lui coûte un choix sur 20 s : le temps de s'y rendre, puis d'y rester
  reference_n: 3, // l'allure du groupe autour de lui : la vitesse moyenne des 3 coureurs de son groupe les plus proches devant lui
  accelerationAllure_m_s2: 0.08, // dans le groupe, il prend l'écart de vitesse qu'il a choisi sans à-coup : 0,08 m/s par seconde au plus...
  reponseAllure_s: 2, // ... et l'approche en 2 s (sans accompagner ce qu'il voit faire aux autres : côte à côte, chacun suivrait l'autre)
  /**
   * En tête, m'abriter compte moins quand ses jambes sont fraîches (UF 4.5, la charge des jambes) : à 15 % de ce qu'il compte quand elles ont fait leur
   * tour. C'est ce qui le garde en tête quelque temps.
   */
  abriFrais_ratio: 0,
  auVent_ratio: 0.15, // au vent (moins de 15 % d'abri), il peut reculer dans son couloir : celui qui est dans sa roue la tient
  lenteurNulle_m_s: 2, // « tenir mon allure » ne lui trouve plus rien quand il roulerait 2 m/s (7 km/h) moins vite que son plan seul
  // garder de la marge : son avance dans le groupe compte d'autant plus qu'il y subit des à-coups ; même sans à-coups, un peu (30 %)
  marge: { base_ratio: 0.3, acoupsPlein_m_s2: 0.03 },
  poids: { abri: 1, groupe: 1, force: 1, allure: 0.5, marge: 0.5 },
  // il garde son choix 5 s au moins et n'en change que pour 0,08 de plus (chaque changement fait relancer ou freiner ceux qui sont dans sa roue) ; mais pas
  // un choix qui lui fait perdre le groupe (la règle `rompre` de l'UF 5.5)
  stabilite: { tenueMini_s: 5, gainChangement: 0.08, rompre: { envie: 'rester dans le groupe', ecart: 0.5 } },
} as const;

/**
 * Ses envies dans la Manœuvre (UF 5.3) : leurs poids (les mêmes pour tous au chantier 5 ; les objectifs et les profils les feront varier au chantier 6), les
 * efforts qu'il envisage pour tenir sa place, et comment il juge de garder le contact. Ce sont SES réglages.
 */
export const ENVIES = {
  poids: { abri: 1, groupe: 1, plan: 0.5, force: 1 },
  efforts_ratio: [1, 1.15, 1.4], // pour tenir sa place, il envisage, en plus de la puissance de son plan, son seuil, 115 % et 140 % de son seuil (le plus fort que son objectif lui permet : `VOULOIR.plafondObjectifNormal_ratio`)
  horizon_s: 20, // il juge s'il garde le contact d'ici 20 s...
  // ... ou, s'il lui faut du temps pour refermer (UF 5.6), jusqu'à 15 s après avoir recollé, quand il serait de nouveau à l'abri : une chasse se juge à
  // ce qu'elle coûte et à ce qu'elle rend ; pas de portée fixe, mais il ne prévoit pas au-delà de 180 s
  apresContact_s: 15,
  horizonMax_s: 180,
  rapprochementMin_m_s: 0.05, // ... et seulement tant qu'il se rapproche (de plus de 5 cm par seconde)
  accelerationVue_s: 5, // ... en croyant que la roue garde 5 s l'accélération qu'il lui voit...
  contactPlein_m: 2, // ... pleinement s'il serait à moins de 2 m de la roue (entre les roues)...
  contactNul_m: 10, // ... plus du tout au-delà de 10 m
  excesPlanNul_ratio: 0.3, // « suivre mon plan » ne lui trouve plus rien à 30 % de son seuil au-dessus de son plan...
  // (la force qu'il y laisserait, c'est l'envie « ménager ma force », au prix de la force : UF 5.10, `PRIX_FORCE`)
  // il garde son choix 3 s au moins, et n'en change que pour 0,03 de plus ; mais pas un choix qui lui fait perdre le groupe (UF 5.5) : si un autre le garde
  // nettement mieux (0,5 de plus pour « rester dans le groupe »), il en change tout de suite
  stabilite: { tenueMini_s: 3, gainChangement: 0.03, rompre: { envie: 'rester dans le groupe', ecart: 0.5 } },
  // m'abriter, en watts (UF 5.7) : ce que la place lui épargne contre l'air, à la vitesse du coureur qu'il y suivrait, rapporté à son seuil ; la note est
  // pleine quand elle lui épargne autant que son seuil (85 % d'abri à 45 km/h pour le coureur de référence). Dix points d'abri valent ainsi moitié moins à
  // 30 km/h qu'à 40, et presque rien dans un col
  abriPlein_ratio: 1,
  /**
   * Le risque d'une place (UF 5.7, validé par le propriétaire) : les coureurs devant elle, dans son groupe, qui roulent seuls sur leur ligne (personne à côté
   * d'eux) sont autant de maillons où une cassure le décrocherait. Nul jusqu'à 3 maillons, il retire à « rester dans le groupe » jusqu'à `part_ratio` vers
   * 10. Un peu moins de la moitié : le risque seul ne doit jamais valoir de perdre le groupe (la règle `rompre` de l'UF 5.5 joue à 0,5).
   */
  // (UF 5.10 : il ne s'en soucie plus seulement tant qu'il a de la force : c'est le prix de la force qui retient un coureur entamé de remonter)
  // Une place le long de la file, à sa hauteur (elle ne le fait pas remonter), ne vaut que si elle l'abrite d'au moins 30 % : sinon, il y roulerait au vent
  risque: { maillonsSansRisque_n: 3, maillonsPlein_n: 10, part_ratio: 0.45, trouGroupe_s: 1, abriACote_ratio: 0.3 },
} as const;

/**
 * Imperfections du coureur (UF 3.8 : branchées, mais NULLES par défaut). Décision du propriétaire : le comportement de référence est celui d'un coureur parfaitement
 * juste ; les erreurs de jugement (sur sa forme, sur le reste) et l'irrégularité de l'effort viendront avec les profils (chantier 6) et le brouillard (chantier 7).
 * Elles se donnent par `Connaissance` (moteur) ; ces périodes règlent seulement la forme de l'irrégularité.
 */
export const ALEAS = {
  periodeEffortLente_s: 410,
  periodeEffortRapide_s: 170,
  partEffortRapide: 0.4,
} as const;

/**
 * La prise de roue (UF 4.4) : quelle roue il prend, et comment il la tient. Ce sont SES réglages.
 * Il prend la roue du coureur le plus proche devant lui, à portée, s'il ne roule pas trop lentement pour son plan ; il la lâche plus loin qu'il ne la prend
 * (sinon, à la limite, il la prendrait et la lâcherait à chaque pas). Pour la tenir, Agir vise une vitesse : celle de la roue, plus de quoi refermer l'écart,
 * proportionnellement à l'écart près de la roue (amorti critique avec le temps de réponse : ni oscillation ni dépassement), sans jamais dépasser ce qui
 * lui permet de ralentir en douceur avant d'y arriver ; puis l'effort que son idée de lui-même donne pour y aller (`EFFORT`), corrigé de ce qu'il constate.
 */
export const ROUE = {
  ecartVise_m: 0.5, // il se met à 0,5 m de la roue (entre les roues)...
  ecartViseVirage_m: 2, // ... mais à 2 m quand il voit venir un virage qui l'oblige à ralentir : si la roue freine fort, il ne la voit qu'au pas suivant
  margeVirage_m_s: 3, // (un virage où il se permet moins de 3 m/s de plus que sa vitesse)
  porteePrise_m: 30, // il prend une roue à 30 m au plus devant lui (entre les roues)...
  porteeLacher_m: 40, // ... et la lâche au-delà de 40 m
  vitesseMinPrise_ratio: 0.9, // il ne prend pas la roue d'un coureur qui roule à moins de 90 % de l'allure qu'il aurait seul ici (puissance de son plan, pente où il est)...
  vitesseMinLacher_ratio: 0.85, // ... et lâche celle qu'il tient sous 85 %
  vitesseMinPriseSeul_ratio: 1, // UF 6.6 : celui qui finit seul ne prend que la roue d'un coureur qui va au moins à son allure...
  vitesseMinLacherSeul_ratio: 0.97, // ... et lâche celle qu'il tient sous 97 %
  accelerationLancee_m_s2: 0.1, // un coureur qu'il voit accélérer de plus de 0,1 m/s² se lance (départ, relance) : il n'est pas trop lent, quelle que soit son allure
  surpuissance_ratio: 1.1, // pour revenir ou tenir la roue, il s'accorde au plus 110 % de son seuil, ou de la puissance de son plan si elle est plus haute
  gainEcart_par_s: 0.25, // près de la roue, il vise de rouler plus vite qu'elle de 0,25 m/s par mètre d'écart en trop...
  tempsReponse_s: 1, // ... et rattrape l'écart de vitesse en 1 s (0,25 × 1 × 4 = 1 : amortissement critique)
  vitesseApprocheMax_m_s: 1.5, // il revient à 1,5 m/s de plus que la roue au plus (5,4 km/h)...
  decelerationApproche_m_s2: 0.3, // ... et arrive sur elle en ralentissant de 0,3 m/s² au plus
  accelerationMax_m_s2: 4, // il ne demande pas plus d'accélération que cela (au départ, il suit la roue qui se lance ; sa puissance est bornée de toute façon)...
  decelerationMax_m_s2: 4.5, // ... ni plus de décélération (en roue libre puis aux freins : autant que ce qu'il demande à ses freins, si la roue freine fort devant un virage)
  apprentissage_ratio: 0.1, // ce qu'il apprend à chaque pas de l'écart entre l'accélération prévue et celle qu'il constate...
  ecartAccelerationMax_m_s2: 0.4, // ... sans jamais croire son idée de l'effort fausse de plus de 0,4 m/s² (31 N : 3 m/s de vent de face à 10 m/s)
  vitesseMiniTenue_m_s: 1, // sous 3,6 km/h (à l'arrêt, au tout premier pas du départ), il ne tient pas de roue
  porteeDepassement_m: 10, // un coureur dont il ne prend pas la roue, à moins de 10 m devant lui (entre les roues)...
  ecartDepassement_m: 1.2, // ... il le passe à 1,2 m de côté (de milieu de vélo à milieu de vélo), du côté du centre de la chaussée s'il y a la place, de l'autre sinon
  ecartLateralLibre_m: 0.8, // tant qu'il n'est pas à 0,8 m de côté...
  attentePassage_m: 3, // ... et qu'il arrive à 3 m de sa roue, il reste derrière lui (à l'écart voulu) le temps de se décaler
  // Se laisser rejoindre (UF 4.5) : la même tenue de roue, dans l'autre sens. Un coureur qui le passe (derrière lui ou à sa hauteur, décalé, plus rapide),
  // il ne l'attend pas à son allure pour devoir ensuite le rattraper : il règle déjà sa vitesse sur la sienne, un peu en dessous, pour qu'il passe et
  // que sa roue arrive devant lui à la même vitesse que lui.
  porteeRejoindre_m: 10, // un coureur à moins de 10 m derrière lui (entre les roues), ou à sa hauteur...
  ecartLateralRejoindre_m: 0.55, // ... décalé d'au moins 0,55 m (il est en train de passer, pas de se mettre dans sa roue)...
  vitesseRejoindre_m_s: 0.2, // ... et plus rapide que lui de 0,2 m/s au moins (ou qu'il se laisse déjà rejoindre)
  // UF 5.4 : l'accordéon. Dans une roue, freiner pour un rien fait freiner celui de derrière un peu plus fort, et ainsi de suite : en queue d'une
  // file de 20, un ralentissement de 0,1 km/h en tête en devenait un de 8 km/h. Il se laisse d'abord rouler, l'écart se resserre un peu, et il ne
  // freine que si la roue libre ne suffit pas à cesser de se rapprocher avant d'être à 0,3 m de la roue, ou s'il en est déjà à moins de 0,2 m.
  ecartViseMin_m: 0.2, // toucher la roue : à moins de 0,2 m d'elle
  prudence_ratio: 0.5, // il freine si, en roue libre, il ne cesserait de se rapprocher qu'en comptant sur plus de la moitié du ralentissement qu'elle lui donne
  enFile_m_s: 0.3, enFile_m: 0.5, // calé dans la roue (moins de 0,3 m/s d'écart de vitesse, et à moins de 0,5 m de plus que l'écart qu'il vise)...
  margeFile_m: 0.1, // ... tant qu'il serait encore à plus de 0,3 m d'une roue qui ralentit...
  delaiFile_s: 1, // ... dans 1 s, à la vitesse où il s'en approche...
  roueRalentit_m_s2: 0.1, // (qui ralentit de plus de 0,1 m/s² : en deçà, c'est l'allure du meneur qui flotte, et il se cale sans s'en soucier)...
  // ... il ne ralentit pas plus fort qu'elle
  margeRejoindre_m_s: 0.5, // il roule au plus 0,5 m/s moins vite que lui, de moins en moins à mesure qu'il passe ; sans freiner
} as const;

/**
 * Le relais (UF 4.5) : quand celui qui mène sent ses jambes charger, il fait signe à celui qui est dans sa roue, s'écarte et se laisse glisser ;
 * l'autre passe et mène à son tour. Ce sont SES réglages (ce que ses jambes lui disent, et comment il cède sa place).
 */
export const RELAIS = {
  seuilCharge_ratio: 0.75, // ses jambes chargent quand il pédale au-dessus de 75 % de son seuil (tel qu'il le croit)...
  tempsCharge_s: 60, // ... d'autant plus vite qu'il est au-dessus : à son seuil, elles sont pleines en 60 s (à 85 %, en 150 s)...
  tempsRecuperation_s: 20, // ... et se vident en 20 s quand il souffle en dessous (dans une roue) : plus vite qu'elles ne chargent, sinon la durée des tours dépendrait de la façon dont la course a commencé
  chargeTour_ratio: 1, // à ce niveau, il a fait son tour : il cède le relais s'il a quelqu'un dans sa roue...
  tourMini_s: 30, // ... et s'il a mené au moins 30 s (quand la roue ne repose pas, sur une bosse, ses jambes restent chargées : il ne cède pas pour autant à chaque instant)
  vitesseMinRelais_m_s: 7, // sous 25 km/h d'air de face (en montée), l'abri ne vaut presque rien : il ne cède pas le relais, chacun monte à son train ; face au vent (UF 5.4), c'est l'air qui compte, pas la vitesse au sol
  porteeEnTete_m: 30, // il mène quand il ne voit personne devant lui à moins de 30 m (de milieu de vélo à milieu de vélo)
  porteeRoueSuivie_m: 3, // quelqu'un est dans sa roue s'il est derrière lui à moins de 3 m (entre les roues)...
  ecartLateralRoueSuivie_m: 0.6, // ... et à moins de 0,6 m de son axe
  colonne_m: 0.4, // dans un groupe à plusieurs colonnes (UF 5.7), deux coureurs qui se suivent à moins de 0,4 m de côté sont dans la même colonne (deux colonnes côte à côte : 0,75 m)
  ecartCote_m: 1.2, // il s'écarte de 1,2 m (de milieu de vélo à milieu de vélo) pour laisser passer ; puis il se laisse rejoindre par l'autre (`ROUE`), pour prendre sa roue quand elle passe
  porteeRelais_m: 10, // il attend que l'autre l'ait passé ; s'il n'est plus à 10 m derrière lui, il reprend sa route
  relanceRefus_s: 120, // UF 6.4 : celui qui ne relaie pas et se retrouve devant fait signe de passer ; si personne n'est venu, il ne refait signe que 2 min plus tard
  attenteRelais_s: 20, // UF 6.4 : celui qu'il a invité à passer ne vient pas (il ne relaie pas) : au bout de 20 s (passer prend une dizaine de secondes), il reprend sa route
  tourSelonForce_ratio: 0.4, // UF 6.4 : celui qui se croit le plus faible de son groupe (`faiblesseCrue` à 1) cède le relais à 60 % de la charge et du temps d'un tour ; le plus fort (à −1), à 140 %
  forceParTour_ratio: 0.03, // UF 6.4 : un tour au-dessus de son seuil lui coûte au plus 3 % de la force qu'il croit avoir (sur `tourMini_s`)
  // UF 5.4 : céder sans freiner la file
  horsDeLaFile_m: 0.2, // il glisse une fois arrivé à 0,2 m du décalage où il s'écarte : avant, il roule comme en tête (la file ne freine pas derrière lui)
  trouFile_m: 3, // la file derrière lui : de roue en roue, tant que deux coureurs qui se suivent sont à moins de 3 m entre les roues ; sa dernière roue est au bout
  porteeGlisse_m: 50, // en tête, il garde sa ligne tant qu'il voit, à moins de 50 m derrière lui, un coureur qui a fait signe de passer (il glisse le long de la file)
  abriUtile_ratio: 0.1, // il ne cède le relais que s'il croit trouver au moins 10 % d'abri dans une roue (retrait des causes : sans abri, chacun roule à son train)
  penteTourMin_ratio: -0.01, // UF 6.4 : sous −1 % de pente, il ne prend pas de tour au-dessus de son plan (en descente, ça ne rapporte presque rien)
  allureFile_ratio: 1.05, // UF 6.4 : en tour, il garde l'allure du groupe si son plan donne moins, jusqu'à 110 % de son plan (sur sa puissance de tour)
  deriveAuVent_ratio: 0.3, // UF 6.7 : quand son sillage dérive de plus de 0,3 m par mètre (17° ; 20 km/h de vent de côté à 36 km/h : 0,55), celui qui mène et veut rester avec son groupe se met au vent, au bord de la chaussée utile
  leveLePied_m_s: 0.5, // UF 6.19 : en cédant, il ne se laisse pas glisser à plus de 0,5 m/s (1,8 km/h) sous l'allure qu'avait la file quand il a fait signe
  glisse_m_s: 1, // il glisse le long de la file à 1 m/s (3,6 km/h) de moins qu'elle au plus, de moins en moins à mesure que sa dernière roue arrive
} as const;

/**
 * Être bien placé (UF 6.15). Dans son groupe, il remonte, et le paie en watts, pour une raison qu'il nomme : une côte qui vient (dans les 1,5 km, au
 * moins 4 % de moyenne sur 500 m), le sprint (dans les 3 derniers km). Son envie « être bien placé » note son avance dans le groupe ; elle pèse d'autant
 * plus que la raison approche (pleine à `pleine_m` de la côte, ou de l'arrivée), et selon son profil (un facteur `placeCote`, `placeSprint` : les
 * autres n'y pensent pas). À son plein, elle pèse `poids`, le double de « garder de la marge ».
 */
export const PLACEMENT = {
  cote_m: 1_500,
  cotePente_ratio: 0.04,
  coteLongueur_m: 500,
  cotePleine_m: 200,
  sprint_m: 3_000,
  sprintPlein_m: 800,
  poids: 1,
} as const;

/**
 * Le sprint final (UF 6.15) : à `lancement_m` de la ligne, il lance ; il y met de quoi vider sa force (`force_ratio` de ce qu'il croit en avoir) sur la
 * ligne, en comptant `vitesse_m_s`, et appuie de plus en plus à mesure qu'elle approche ; jamais plus que sa pointe (`EFFORT.puissanceMax_w`, à sa forme
 * et à son aptitude ; la physique le borne à sa vraie pointe). Seuls les profils qui ont un facteur `sprint` y pensent (« gagner le sprint ») ; dans
 * leur dernier kilomètre, ils se le demandent chaque seconde.
 */
export const SPRINT = {
  lancement_m: 250,
  deboite_m: 150, // dans ses 150 derniers mètres, il sort de la roue où il s'abritait
  forceMin_ratio: 0.1, // sous 10 % de sa force, il ne lance pas
  vitesse_m_s: 16,
  force_ratio: 0.9,
  puissance_ratio: 3, // (s'il ne connaît pas sa pointe : 3 fois son seuil)
  reevaluation_s: 1,
  finale_m: 1_000,
  // (UF 6.16) à portée de victoire : s'il voit devant lui, hors de son groupe, un coureur à plus de 15 % de ce qui reste jusqu'à la ligne, il ne le reprendra pas
  portee_ratio: 0.15,
} as const;
