import type { CoureurId, EchantillonRoute, ProfilConnu } from './commun.ts';

/** Ce que le coureur pense de lui-même. */
export interface CroyancesSoi {
  readonly vitesse_m_s: number;
  readonly fondEstime_ratio: number;
  readonly explosionEstimee_ratio: number;
  /** Ce qu'il croit de ses capacités pour planifier son effort : son seuil, son fond et son explosion, tels qu'il les estime (il peut se surestimer ou se sous-estimer, UF 3.8). */
  readonly seuilCru_w: number;
  readonly fondMaxCru_j: number;
  readonly explosionMaxCru_j: number;
  /** Part de l'effort aérodynamique évitée grâce à l'abri : 0 = plein vent, 1 = totalement abrité. */
  readonly abriEstime_ratio: number;
  /** Où il se croit sur la chaussée : son décalage à l'axe de la route (UF 4.4 : pour se mettre dans l'axe d'une roue, vue par rapport à lui). */
  readonly decalage_m: number;
  /** Ce que ses jambes ont pris de l'effort récent (UF 4.5) : monte quand il roule fort au-dessus d'une part de son seuil, redescend quand il souffle ; à 1, il a « fait son tour ». */
  readonly chargeJambes_ratio: number;
  /** Depuis combien de temps il mène (UF 4.5) : personne devant lui à portée ; 0 s'il a quelqu'un devant. */
  readonly enTeteDepuis_s: number;
}

/** Estimation du reste à parcourir (chantier 3, UF 3.8). */
export interface CroyancesReste {
  /** Distance qu'il croit avoir encore à parcourir (peut se tromper : voir `biaisReste_ratio`, UF 3.8). */
  readonly distance_m: number;
  /** Temps qu'il croit y mettre, en gardant sa vitesse du moment. */
  readonly tempsEstime_s: number;
  /** Le parcours tel qu'il le croit : celui qu'il a reconnu, ou plat s'il ne le connaît pas (null : il n'en a encore rien lu). */
  readonly profil: ProfilConnu | null;
  /** Où il se croit sur le parcours (distance depuis le départ) et où il croit que l'étape finit ; au-delà du profil connu il suppose du plat. */
  readonly position_m: number;
  readonly finCrue_m: number;
}

/** Ce que le coureur pense d'un autre coureur. */
export interface CroyanceAutre {
  readonly id: CoureurId;
  readonly ecartDevant_m: number;
  readonly ecartLateral_m: number;
  readonly vitesse_m_s: number;
  /** Comment il le voit accélérer (ou ralentir) : d'après sa vitesse d'une lecture à l'autre ; 0 la première fois qu'il le voit (UF 4.4). */
  readonly acceleration_m_s2: number;
  /** Il lui fait signe de passer (UF 4.5 : il cède le relais). */
  readonly signeDePasser: boolean;
  /** Fatigue qu'il lui prête (déduite de signes visibles, jamais lue directement). */
  readonly fatigueEstimee_ratio: number;
}

/** Un virage que le coureur croit voir devant lui (déduit de la courbure de la route, jamais lu tel quel). */
export interface CroyanceVirage {
  /** Distance jusqu'au début du virage ; 0 quand on y est déjà. */
  readonly devant_m: number;
  /** Longueur du virage vue d'ici (un virage long peut dépasser ce qu'on voit). */
  readonly longueurVue_m: number;
  /** Rayon le plus serré vu. */
  readonly rayon_m: number;
  readonly sens: 'gauche' | 'droite';
  /** Angle dont la route tourne sur la partie vue. */
  readonly angleVu_rad: number;
}

/**
 * La route qu'il a en tête autour de lui (UF 3b.3) : ce qu'il voit devant et ce dont il se souvient derrière, un point tous les `pas_m` mètres,
 * depuis `debut_m` (abscisse depuis le départ) jusqu'au plus loin qu'il voit. C'est sur elle qu'il trace sa ligne.
 */
export interface RouteConnue {
  readonly pas_m: number;
  readonly debut_m: number;
  /** Courbure de l'axe en chaque point (positive vers la gauche) ; 0 avant le départ. */
  readonly courbure_rad_m: readonly number[];
  /** Demi-largeur de la chaussée en chaque point (la plus étroite des deux moitiés). */
  readonly demiChaussee_m: readonly number[];
  /** Écart entre le point et l'endroit de la route où il l'a lu (il garde la lecture la plus juste) ; Infinity : point qu'il n'a pas lu, qu'il se figure entre ses voisins. */
  readonly ecartLecture_m: readonly number[];
}

/** Sortie d'INTERPRÉTER : ce que le coureur en conclut. */
export interface Croyances {
  readonly etage: 'croyances';
  readonly instant_s: number;
  readonly soi: CroyancesSoi;
  readonly resteAParcourir: CroyancesReste;
  readonly routeDevant: readonly EchantillonRoute[];
  /** La route qu'il a en tête autour de lui (vue devant, retenue derrière) : de quoi tracer sa ligne (UF 3b.3). */
  readonly routeConnue: RouteConnue;
  /** Les virages marqués qu'il voit devant (du plus proche au plus lointain). */
  readonly virages: readonly CroyanceVirage[];
  readonly autres: readonly CroyanceAutre[];
}
