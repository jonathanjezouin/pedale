import type { CoureurId, Raison } from './commun.ts';

/** Les trois niveaux de Vouloir, du plus lent au plus rapide (voir architecture.md §4). */
export type NiveauVouloir = 'objectif' | 'intention' | 'manoeuvre';

/** Grandeurs qu'un niveau supérieur peut borner pour le niveau inférieur. */
export type GrandeurCadree =
  | 'puissanceVisee_w'
  | 'vitesseVisee_m_s'
  | 'decelerationVisee_m_s2'
  | 'positionLateraleVisee_m'
  | 'ecartRoueProche_m'
  /** La puissance la plus haute qu'il s'accorde sur un effort court, pour ne pas perdre un groupe (UF 5.3). */
  | 'puissanceEffortCourt_w'
  | 'abriMinimal_ratio'
  /** L'abri sur lequel il compte en restant dans le groupe (UF 6.3) : une décision de l'Intention ; à la puissance de son plan, l'allure qu'il vise en tient compte. */
  | 'abriCompte_ratio';

/** Une borne simple : min et/ou max (null = pas de borne de ce côté). */
export interface Borne {
  readonly grandeur: GrandeurCadree;
  readonly min: number | null;
  readonly max: number | null;
}

/** Cadre descendant : ce que le niveau inférieur n'a pas le droit de dépasser. */
export type Cadre = readonly Borne[];

/** Une valeur voulue pour une grandeur (l'unité est celle de la grandeur : « puissanceVisee_w » = watts). */
export interface Visee {
  readonly grandeur: GrandeurCadree;
  readonly valeur: number;
}

/** Volonté d'un niveau. */
export interface Volonte {
  readonly niveau: NiveauVouloir;
  /** Instant de la dernière évaluation de ce niveau (permet de voir quand il s'est réévalué). */
  readonly evalueeA_s: number;
  /** Ce qui est voulu, en un nom stable (ex. « rester_dans_le_groupe »). */
  readonly but: string;
  readonly raisons: readonly Raison[];
  /** Valeurs chiffrées voulues (utile surtout à la Manœuvre, que Agir traduit en Commandes). */
  readonly visees: readonly Visee[];
  /** Cadre donné au niveau d'en dessous (vide pour la Manœuvre : elle va vers Agir). */
  readonly cadre: Cadre;
  /** Instant de réévaluation prévu (null = seulement sur déclencheur). */
  readonly echeance_s: number | null;
  /** Événements qui forcent une réévaluation avant l'échéance (ex. « fin_de_relais »). */
  readonly declencheurs: readonly string[];
  /** Renseigné quand ce niveau ne peut plus tenir son cadre : le niveau au-dessus réévalue. */
  readonly impossibilite: Raison | null;
  /** Ce que la brique « décider » a arbitré à cette évaluation (UF 6.1 : l'Intention ; UF 6.9 : l'Objectif ; absent : ce niveau ne passe pas par elle). */
  readonly arbitrage?: Arbitrage | null;
  /** L'Objectif (UF 6.9) : les poids qu'il donne aux envies de l'Intention, en facteur de leurs poids ordinaires, par nom (absent : 1 pour toutes). */
  readonly ponderations?: Readonly<Record<string, number>>;
}

/**
 * Son plan d'effort sur le reste de l'étape (UF 3.8) : la puissance qu'il compte donner sur chaque tronçon du parcours (même découpage que le profil connu),
 * à partir du tronçon `premierTroncon_n`, jusqu'à l'arrivée qu'il croit. Recalculé de temps en temps avec ce qu'il ressent ; les tableaux sont partagés entre deux calculs.
 */
export interface PlanEffort {
  readonly planifieA_s: number;
  readonly pas_m: number;
  readonly premierTroncon_n: number;
  /** Position (depuis le départ) à laquelle il a fait ce plan. */
  readonly depart_m: number;
  /** Où il croit que l'étape finit. */
  readonly fin_m: number;
  readonly puissance_w: readonly number[];
  readonly vitesse_m_s: readonly number[];
  /** Temps qu'il compte mettre à finir, selon ce plan. */
  readonly tempsRestant_s: number;
  /** Ce qu'il compte dépenser de son fond jusqu'à l'arrivée (joules pondérés), et ce qu'il lui en reste à ce moment-là. */
  readonly fondADepenser_j: number;
  /** Prix du fond dans ce plan : 0 = il en a de reste partout (il roule à son seuil), plus grand = il économise là où ça rapporte le moins. */
  readonly prixDuFond_ratio: number;
}

/**
 * La roue que sa manœuvre a choisi de tenir (UF 4.4), et ce qu'il en croit à cet instant : Agir, qui ne voit que les Volontés, y trouve de quoi
 * régler son effort pour tenir l'écart voulu. Les écarts sont entre roues (de la roue arrière de l'autre à sa roue avant).
 */
export interface RoueTenue {
  readonly id: CoureurId;
  readonly ecartVise_m: number;
  readonly ecartRoues_m: number;
  /** Décalage qu'il croit à l'autre par rapport à lui (positif : l'autre est sur sa gauche). */
  readonly ecartLateral_m: number;
  readonly vitesseRoue_m_s: number;
  /** Ce qu'il croit de lui en ce moment : sa vitesse, la pente sous ses roues, l'abri qu'il trouve. */
  readonly vitesse_m_s: number;
  readonly pente_ratio: number;
  readonly abri_ratio: number;
  /** L'effort le plus fort qu'il s'accorde pour revenir ou tenir cette roue. */
  readonly puissanceMax_w: number;
  /** Quand elle est derrière lui (il se laisse rejoindre) : de combien au plus il roule moins vite qu'elle (UF 5.4 ; absent : la marge ordinaire). */
  readonly margeRejoindre_m_s?: number;
  /**
   * Ce n'est pas une roue mais une allure (UF 5.11) : il vise `vitesseRoue_m_s` sans coureur à suivre (`ecartRoues_m` = `ecartVise_m`) ; il ne freine pas
   * pour elle. « groupe » : l'allure de ceux qu'il a devant lui (il accompagne ce qu'il leur voit faire). (« tete », l'allure du meneur dans le balancier, retirée à l'UF 6.1 : en tête, il roule son plan hors du balancier.)
   */
  readonly allure?: 'groupe';
}

/**
 * Le relais qu'il cède (UF 4.5, UF 5.11) : il mène, et son balancier le fait reculer ; il fait signe à celui qui est derrière lui de passer, et se décale.
 * Agir en tire le signe.
 */
export interface RelaisCede {
  /** Celui qui est dans sa roue (null : personne juste derrière lui). */
  readonly id: CoureurId | null;
  /** Le décalage (à l'axe de la route) où il va. */
  readonly decalage_m: number;
  /** Depuis quand il fait signe (UF 6.4 : s'il n'est pas relayé, il finit par reprendre sa route ; absent : il vient de commencer). */
  readonly depuis_s?: number;
  /** (UF 6.19) L'allure de la file quand il a fait signe : il ne se laisse pas glisser bien en dessous (absente : il ne s'en souvient pas). */
  readonly allure_m_s?: number;
}

/** La pression qu'il met (UF 5.11) : un écart de vitesse à l'allure du groupe autour de lui. */
export type Pression = 'reculer' | 'tenir' | 'remonter' | 'fort';

/**
 * Son balancier (UF 5.11) : ce que sa Manœuvre a choisi, une pression et un décalage où aller (à l'axe de la route) ; il s'en souvient d'un pas à
 * l'autre et n'en change que pour nettement mieux.
 */
export interface Balancier {
  readonly pression: Pression;
  readonly decalage_m: number;
  /** La roue qu'il tient dans son couloir, s'il la tient : c'est elle qu'il garde, où qu'elle aille. */
  readonly roue?: CoureurId | null;
  /** Depuis quand il l'a choisi. */
  readonly depuis_s: number;
}

/** Sortie de VOULOIR : la pile des trois niveaux. */
export interface Volontes {
  readonly etage: 'volontes';
  readonly instant_s: number;
  readonly objectif: Volonte;
  readonly intention: Volonte;
  readonly manoeuvre: Volonte;
  /** Son plan d'effort (null : il n'en fait pas). */
  readonly plan: PlanEffort | null;
  /** La roue qu'il tient (null : il roule seul, à son plan). */
  readonly roue: RoueTenue | null;
  /** Le relais qu'il cède (null : il ne cède rien). */
  readonly relais: RelaisCede | null;
  /** UF 6.4 : la dernière fois qu'il a fait signe sans que personne vienne le relayer (absent : jamais) ; il n'en refait pas tout de suite. */
  readonly relaisRefuse_s?: number;
  /** Son balancier dans le groupe (UF 5.11 ; null : il n'est pas dans un groupe). */
  readonly balancier?: Balancier | null;
  /** La roue qu'il chasse ou prend hors de son groupe, et l'effort qu'il s'y accorde (UF 5.3, 5.6 ; null : aucune). */
  readonly chasse?: Chasse | null;
  /** Ce que la brique « décider » a arbitré à ce pas (UF 5.3 ; null : rien à arbitrer). */
  readonly arbitrage?: Arbitrage | null;
}

/** La roue qu'il chasse ou prend hors de son groupe (UF 5.6) : il s'en souvient d'un pas à l'autre, et ne change d'effort que pour nettement mieux. */
export interface Chasse {
  readonly devant: CoureurId;
  /** L'effort qu'il s'accorde : une part de son seuil, ou null pour la puissance de son plan. */
  readonly pousse_ratio: number | null;
  readonly depuis_s: number;
}

/** La note d'une envie pour un choix (UF 5.3). */
export interface NoteEnvieTrace {
  readonly nom: string;
  readonly poids_ratio: number;
  readonly note_ratio: number;
}

/** Un choix arbitré, lisible, et ses notes. */
export interface ChoixArbitre {
  readonly choix: string;
  readonly notes: readonly NoteEnvieTrace[];
  /** La somme pondérée des notes. */
  readonly total_ratio: number;
}

/** Un choix écarté avant la notation par une règle dure (UF 6.1 : un veto), et la règle qui l'écarte. */
export interface ChoixEcarte {
  readonly choix: string;
  readonly raison: Raison;
}

/** L'arbitrage d'un niveau (UF 5.3) : le choix retenu, le meilleur autre, et s'il a gardé son choix d'avant ; les choix écartés par une règle dure (UF 6.1). */
export interface Arbitrage {
  readonly niveau: NiveauVouloir;
  readonly retenu: ChoixArbitre;
  readonly autre: ChoixArbitre | null;
  readonly garde: boolean;
  readonly ecartes?: readonly ChoixEcarte[];
}
