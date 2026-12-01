import type { CoureurId, EchantillonRoute } from './commun.ts';

/** Ce que le coureur pense de lui-même. */
export interface CroyancesSoi {
  readonly vitesse_m_s: number;
  readonly fondEstime_ratio: number;
  readonly explosionEstimee_ratio: number;
  /** Puissance qu'il croit pouvoir tenir longtemps. */
  readonly puissanceSoutenable_w: number;
  /** Part de l'effort aérodynamique évitée grâce à l'abri : 0 = plein vent, 1 = totalement abrité. */
  readonly abriEstime_ratio: number;
}

/** Estimation du reste à parcourir (chantier 3, UF 3.8). */
export interface CroyancesReste {
  readonly distance_m: number;
  readonly tempsEstime_s: number;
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
