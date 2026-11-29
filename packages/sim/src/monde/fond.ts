import type { CoureurReel } from './etat.ts';
import { FOND } from './parametres.ts';

// Le fond : l'usure de la journée (UF 3.3b). Il ne se recharge pas pendant l'étape et il abaisse, un peu, le seuil soutenable.

/**
 * Poids d'un joule de travail selon l'intensité (puissance rapportée au seuil nominal) : (I / I_réf)^n, avec I plafonnée à 1.
 * Au-dessus du seuil, l'effort en plus est l'affaire de l'explosion ; le fond compte la puissance à l'intensité du seuil.
 */
export function poidsIntensite(intensite_ratio: number): number {
  const i = Math.min(Math.max(intensite_ratio, 0), FOND.intensiteMax_ratio);
  return Math.pow(i / FOND.intensiteReference_ratio, FOND.exposant);
}

/** Usure du fond (en joules pondérés) pour une puissance `puissance_w` tenue `dt_s` par un coureur de seuil nominal `seuil_w`. */
export function usureFond_j(puissance_w: number, seuil_w: number, dt_s: number): number {
  return puissance_w * poidsIntensite(puissance_w / seuil_w) * dt_s;
}

/**
 * Seuil soutenable effectif : le seuil nominal, abaissé progressivement (linéairement) de `sensibiliteFond_ratio` × usure.
 * Fond plein : le seuil nominal ; fond vide : (1 − sensibilité) × seuil nominal. Une sensibilité nulle isole les deux réserves.
 */
export function seuilEffectif_w(c: Pick<CoureurReel, 'seuil_w' | 'fond_j' | 'fondMax_j' | 'sensibiliteFond_ratio'>): number {
  const usure_ratio = 1 - c.fond_j / c.fondMax_j;
  return c.seuil_w * (1 - c.sensibiliteFond_ratio * usure_ratio);
}
