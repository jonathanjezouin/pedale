// Aspiration (UF 4.3) : l'abri que trouve un coureur dans le sillage de ceux qui le précèdent. C'est une réduction de la traînée de l'air, dans la physique.
import type { CoureurId } from '../contrats/index.ts';
import type { EtatMonde } from './etat.ts';
import { ASPIRATION } from './parametres.ts';

/** Poids de 1 (jusqu'à `plein`) à 0 (à partir de `nul`), linéaire entre les deux. */
const rampe = (x: number, plein: number, nul: number): number => (x <= plein ? 1 : x >= nul ? 0 : (nul - x) / (nul - plein));

/**
 * Réduction de traînée derrière UN coureur (0 à `base_ratio`). `x_m` : distance de sa roue arrière à ma roue avant (négative : nos roues se chevauchent) ;
 * `y_m` : mon décalage latéral à son axe. Le sillage part de son corps, pas de sa roue arrière (UF 5.5) : roues qui se chevauchent, décalé, je garde
 * l'abri qu'il donne à sa roue arrière, de moins en moins à mesure que mon corps arrive à hauteur du sien (`chevauchement`).
 */
export function reductionSillage(x_m: number, y_m: number): number {
  const A = ASPIRATION;
  if (!(x_m > -A.chevauchement.nul_m) || x_m > A.portee_m) return 0;
  const avant = Math.max(0, x_m);
  const sigma = A.sigma0_m + A.elargissement_ratio * avant;
  const long = x_m >= 0 ? Math.exp(-x_m / A.longueur_m) : rampe(-x_m, A.chevauchement.plein_m, A.chevauchement.nul_m);
  return A.base_ratio * long * Math.exp(-(y_m * y_m) / (2 * sigma * sigma));
}

/** Cumul de plusieurs sillages : tous, multiplicativement, plafonné (UF 5.1 ; jusqu'à l'UF 4.5, les 3 plus forts et 48 %). */
export function cumulSillages(reductions: readonly number[]): number {
  let reste = 1;
  for (const r of reductions) if (r > 0) reste *= 1 - r;
  return Math.min(ASPIRATION.plafond_ratio, 1 - reste);
}


/**
 * Le mur (UF 5.2) : de combien le sillage de chaque coureur s'étend vers sa gauche (`gauche_m`, vers les d croissants) et vers sa droite, à cause des voisins
 * qu'il a à côté de lui. Positions (s, d) au milieu des vélos ; ne dépend que des coureurs de devant, pas de celui qui est derrière.
 */
export function extensionsMur(positions: readonly { readonly s_m: number; readonly d_m: number }[]): { gauche_m: number; droite_m: number }[] {
  const M = ASPIRATION.mur;
  return positions.map((j, a) => {
    let gauche_m = 0, droite_m = 0;
    positions.forEach((k, b) => {
      if (a === b) return;
      const dd = k.d_m - j.d_m;
      if (dd === 0) return;
      const w = rampe(Math.abs(dd), M.lateralPlein_m, M.lateralNul_m) * rampe(Math.abs(k.s_m - j.s_m), M.decalagePlein_m, M.decalageNul_m);
      if (w <= 0) return;
      const e = M.remplissage_ratio * w * Math.abs(dd);
      if (dd > 0) gauche_m = Math.max(gauche_m, e); else droite_m = Math.max(droite_m, e);
    });
    return { gauche_m, droite_m };
  });
}

/** Mon décalage à l'axe d'un coureur, réduit de l'extension de son sillage de mon côté (UF 5.2). */
export const decalageEffectif = (y_m: number, ext: { gauche_m: number; droite_m: number }): number =>
  Math.sign(y_m) * Math.max(0, Math.abs(y_m) - (y_m > 0 ? ext.gauche_m : ext.droite_m));

/**
 * Abri de chaque coureur encore en course, d'après les positions du monde (le même instant pour tous). Écart entre roues : différence d'abscisse moins une
 * longueur de vélo (les positions sont au milieu des vélos). Seuls comptent les coureurs devant, à portée ; un coureur arrivé ne fait plus d'abri.
 * Le sillage de chacun s'étend vers ses voisins de côté (le mur, UF 5.2).
 */
export function abris(monde: EtatMonde): ReadonlyMap<CoureurId, number> {
  const out = new Map<CoureurId, number>();
  const enCourse = monde.coureurs.filter((c) => c.arrivee_s === null);
  const ext = extensionsMur(enCourse.map((c) => c.position));
  const portee = ASPIRATION.portee_m + ASPIRATION.longueurVelo_m;
  for (const moi of enCourse) {
    const r: number[] = [];
    enCourse.forEach((autre, k) => {
      if (autre === moi) return;
      const ds = autre.position.s_m - moi.position.s_m;
      if (ds <= ASPIRATION.longueurVelo_m - ASPIRATION.chevauchement.nul_m || ds > portee) return;
      r.push(reductionSillage(ds - ASPIRATION.longueurVelo_m, decalageEffectif(moi.position.d_m - autre.position.d_m, ext[k] as { gauche_m: number; droite_m: number })));
    });
    out.set(moi.id, r.length ? cumulSillages(r) : 0);
  }
  return out;
}
