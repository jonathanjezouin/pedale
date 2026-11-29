import type { CoureurId, PositionRoute } from '../contrats/index.ts';
import type { Etape } from './etape.ts';
import type { VentReel } from './vent.ts';

/** Vérité sur un coureur. Les champs « cachés » ne sont jamais exposés par l'Observation. */
export interface CoureurReel {
  readonly id: CoureurId;
  readonly position: PositionRoute;
  readonly vitesse_m_s: number;
  readonly puissanceDelivree_w: number;
  readonly energieLongue_j: number;
  readonly energieLongueMax_j: number;
  readonly energieCourte_j: number;
  readonly energieCourteMax_j: number;
  // — cachés —
  readonly masse_kg: number;
  readonly puissanceMax_w: number;
}

/** Vérité du monde à un instant. */
export interface EtatMonde {
  readonly instant_s: number;
  /** La route : lue (jamais écrite) par la physique et par l'Observation. */
  readonly etape: Etape;
  /** Vent uniforme sur toute l'étape (UF 3.2). */
  readonly vent: VentReel;
  readonly coureurs: readonly CoureurReel[];
}
