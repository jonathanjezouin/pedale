// L'abri que le coureur croit trouver (UF 4.3) : il le déduit de ce qu'il voit des coureurs devant lui, avec SON idée du sillage (`ABRI`).
import type { CoureurVisible } from '../../contrats/index.ts';
import { ABRI } from '../parametres.ts';

/** Abri qu'il se croit derrière un coureur : `x_m` de sa roue arrière à ma roue avant, `y_m` mon décalage à son axe. */
function sillageCru(x_m: number, y_m: number): number {
  if (!(x_m >= 0) || x_m > ABRI.portee_m) return 0;
  const sigma = ABRI.sigma0_m + ABRI.elargissement_ratio * x_m;
  return ABRI.base_ratio * Math.exp(-x_m / ABRI.longueur_m) * Math.exp(-(y_m * y_m) / (2 * sigma * sigma));
}

/** Son abri estimé et la roue qui l'abrite le plus (null : il est au vent). */
export function abriEstime(autres: readonly CoureurVisible[]): { readonly abri_ratio: number; readonly roue: CoureurVisible | null; readonly ecartRoues_m: number } {
  const sillages = autres
    .filter((c) => c.ecartDevant_m > 0)
    .map((c) => ({ c, x: c.ecartDevant_m - ABRI.longueurVelo_m, r: sillageCru(c.ecartDevant_m - ABRI.longueurVelo_m, -c.ecartLateral_m) }))
    .filter((v) => v.r > 0)
    .sort((a, b) => b.r - a.r);
  const abri = Math.min(ABRI.plafond_ratio, 1 - sillages.slice(0, ABRI.sillagesCumules_n).reduce((p, v) => p * (1 - v.r), 1));
  const m = sillages[0];
  return { abri_ratio: m ? abri : 0, roue: m?.c ?? null, ecartRoues_m: m?.x ?? Infinity };
}
