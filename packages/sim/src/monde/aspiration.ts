// Aspiration (UF 4.3) : l'abri que trouve un coureur dans le sillage de ceux qui le précèdent. C'est une réduction de la traînée de l'air, dans la physique.
import type { CoureurId } from '../contrats/index.ts';
import type { EtatMonde } from './etat.ts';
import { ASPIRATION } from './parametres.ts';

/**
 * Réduction de traînée derrière UN coureur (0 à `base_ratio`). `x_m` : distance de sa roue arrière à ma roue avant ; `y_m` : mon décalage latéral à son axe.
 */
export function reductionSillage(x_m: number, y_m: number): number {
  const A = ASPIRATION;
  if (!(x_m >= 0) || x_m > A.portee_m) return 0;
  const sigma = A.sigma0_m + A.elargissement_ratio * x_m;
  return A.base_ratio * Math.exp(-x_m / A.longueur_m) * Math.exp(-(y_m * y_m) / (2 * sigma * sigma));
}

/** Cumul de plusieurs sillages : les `sillagesCumules_n` plus forts, multiplicativement, plafonné. */
export function cumulSillages(reductions: readonly number[]): number {
  const A = ASPIRATION;
  const fortes = [...reductions].filter((r) => r > 0).sort((a, b) => b - a).slice(0, A.sillagesCumules_n);
  return Math.min(A.plafond_ratio, 1 - fortes.reduce((p, r) => p * (1 - r), 1));
}

/**
 * Abri de chaque coureur encore en course, d'après les positions du monde (le même instant pour tous). Écart entre roues : différence d'abscisse moins une
 * longueur de vélo (les positions sont au milieu des vélos). Seuls comptent les coureurs devant, à portée ; un coureur arrivé ne fait plus d'abri.
 */
export function abris(monde: EtatMonde): ReadonlyMap<CoureurId, number> {
  const out = new Map<CoureurId, number>();
  const enCourse = monde.coureurs.filter((c) => c.arrivee_s === null);
  const portee = ASPIRATION.portee_m + ASPIRATION.longueurVelo_m;
  for (const moi of enCourse) {
    const r: number[] = [];
    for (const autre of enCourse) {
      if (autre === moi) continue;
      const ds = autre.position.s_m - moi.position.s_m;
      if (ds <= 0 || ds > portee) continue;
      r.push(reductionSillage(ds - ASPIRATION.longueurVelo_m, moi.position.d_m - autre.position.d_m));
    }
    out.set(moi.id, r.length ? cumulSillages(r) : 0);
  }
  return out;
}
