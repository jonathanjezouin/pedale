import type { CoureurId, EchantillonRoute, ProfilConnu } from './commun.ts';

/** Ce que le coureur pense de lui-même. */
export interface CroyancesSoi {
  readonly vitesse_m_s: number;
  readonly fondEstime_ratio: number;
  readonly explosionEstimee_ratio: number;
  /** Puissance qu'il croit pouvoir tenir longtemps. */
  readonly puissanceSoutenable_w: number;
  /** Ce qu'il croit de ses capacités pour planifier son effort : son seuil, son fond et son explosion, tels qu'il les estime (il peut se surestimer ou se sous-estimer, UF 3.8). */
  readonly seuilCru_w: number;
  readonly fondMaxCru_j: number;
  readonly explosionMaxCru_j: number;
  /** Part de l'effort aérodynamique évitée grâce à l'abri : 0 = plein vent, 1 = totalement abrité. */
  readonly abriEstime_ratio: number;
}

/** Estimation du reste à parcourir (chantier 3, UF 3.8). */
export interface CroyancesReste {
  /** Distance qu'il croit avoir encore à parcourir (peut se tromper : voir `biaisReste_ratio`, UF 3.8). */
  readonly distance_m: number;
  /** Temps qu'il croit y mettre, en gardant sa vitesse du moment. */
  readonly tempsEstime_s: number;
  /** Ce qu'il sait du parcours (null : il ne le connaît pas, il roule sans plan). */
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

/** Sortie d'INTERPRÉTER : ce que le coureur en conclut. */
export interface Croyances {
  readonly etage: 'croyances';
  readonly instant_s: number;
  readonly soi: CroyancesSoi;
  readonly resteAParcourir: CroyancesReste;
  readonly routeDevant: readonly EchantillonRoute[];
  /** Les virages marqués qu'il voit devant (du plus proche au plus lointain). */
  readonly virages: readonly CroyanceVirage[];
  readonly autres: readonly CroyanceAutre[];
}
