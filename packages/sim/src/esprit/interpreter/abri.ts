// L'abri que le coureur croit trouver (UF 4.3) : il le déduit de ce qu'il voit des coureurs devant lui, avec SON idée du sillage (`ABRI`).
import type { CoureurVisible } from '../../contrats/index.ts';
import { ABRI } from '../parametres.ts';

const rampe = (x: number, plein: number, nul: number): number => (x <= plein ? 1 : x >= nul ? 0 : (nul - x) / (nul - plein));

/**
 * Abri qu'il se croit derrière un coureur : `x_m` de sa roue arrière à ma roue avant (négative : nos roues se chevauchent), `y_m` mon décalage à son
 * axe. Il sait que le sillage part du corps de l'autre (UF 5.5) : décalé, roues qui se chevauchent, il reste à l'abri.
 */
function sillageCru(x_m: number, y_m: number): number {
  if (!(x_m > -ABRI.chevauchement.nul_m) || x_m > ABRI.portee_m) return 0;
  const sigma = ABRI.sigma0_m + ABRI.elargissement_ratio * Math.max(0, x_m);
  const long = x_m >= 0 ? Math.exp(-x_m / ABRI.longueur_m) : rampe(-x_m, ABRI.chevauchement.plein_m, ABRI.chevauchement.nul_m);
  return ABRI.base_ratio * long * Math.exp(-(y_m * y_m) / (2 * sigma * sigma));
}

/**
 * Le mur (UF 5.2), tel qu'il le croit : le sillage d'un coureur s'étend vers les voisins qu'il voit à côté de lui. `y_m` : mon décalage à son axe
 * (+ : je suis à sa gauche). Positions relatives à moi (devant, à gauche).
 */
type Vu = { readonly ecartDevant_m: number; readonly ecartLateral_m: number };

function decalageCru(c: Vu, autres: readonly Vu[], y_m: number): number {
  const M = ABRI.mur;
  let ext = 0;
  for (const k of autres) {
    if (k === c) continue;
    const dd = k.ecartLateral_m - c.ecartLateral_m;
    if (dd === 0 || (dd > 0) !== (y_m > 0)) continue;
    const w = rampe(Math.abs(dd), M.lateralPlein_m, M.lateralNul_m) * rampe(Math.abs(k.ecartDevant_m - c.ecartDevant_m), M.decalagePlein_m, M.decalageNul_m);
    if (w > 0) ext = Math.max(ext, M.remplissage_ratio * w * Math.abs(dd));
  }
  return Math.sign(y_m) * Math.max(0, Math.abs(y_m) - ext);
}

/**
 * De combien il croit que le sillage des autres dérive sur le côté, par mètre derrière eux (UF 5.12), d'après l'air qu'il sent lui-même : `−tan β`
 * (positif : vers la gauche ; un air venu de la gauche pousse le sillage à droite), borné. Ceux qui roulent avec lui sentent à peu près le même air.
 */
export function deriveCrue(travers_m_s: number, enAvant_m_s: number): number {
  const M = ABRI.deriveMax_ratio;
  if (travers_m_s === 0) return 0;
  if (enAvant_m_s <= 0) return -Math.sign(travers_m_s) * M;
  return Math.max(-M, Math.min(M, -travers_m_s / enAvant_m_s));
}

/** Son abri estimé et la roue qui l'abrite le plus (null : il est au vent). `derive_ratio` : la dérive des sillages sous le vent (UF 5.12). */
export function abriEstime(
  autres: readonly CoureurVisible[], derive_ratio = 0,
): { readonly abri_ratio: number; readonly roue: CoureurVisible | null; readonly ecartRoues_m: number } {
  // (seuls comptent ceux dont le sillage peut l'atteindre, et pour leur mur, leurs voisins : le même résultat, sans parcourir tout le peloton)
  const haut = ABRI.longueurVelo_m + ABRI.portee_m;
  const voisins = autres.filter((c) => c.ecartDevant_m > -ABRI.mur.decalageNul_m && c.ecartDevant_m < haut + ABRI.mur.decalageNul_m);
  const sillages = voisins
    .filter((c) => c.ecartDevant_m > 0 && c.ecartDevant_m <= haut)
    .map((c) => ({
      c, x: c.ecartDevant_m - ABRI.longueurVelo_m,
      r: sillageCru(c.ecartDevant_m - ABRI.longueurVelo_m, decalageCru(c, voisins, -c.ecartLateral_m - derive_ratio * c.ecartDevant_m)),
    }))
    .filter((v) => v.r > 0)
    .sort((a, b) => b.r - a.r);
  const abri = Math.min(ABRI.plafond_ratio, 1 - sillages.reduce((p, v) => p * (1 - v.r), 1));
  const m = sillages[0];
  return { abri_ratio: m ? abri : 0, roue: m?.c ?? null, ecartRoues_m: m?.x ?? Infinity };
}

/**
 * L'abri qu'il croit qu'il trouverait ailleurs (UF 5.2) : s'il était `devant_m` plus loin et `gauche_m` plus à gauche qu'il n'est, les autres restant où il les voit.
 * Un coureur qu'il verrait alors à moins de 2 cm de lui (celui dont il prendrait la place) ne compte pas.
 */
export function abriEn(autres: readonly Vu[], devant_m: number, gauche_m: number, derive_ratio = 0): number {
  let reste = 1;
  for (const c of autres) {
    const x = c.ecartDevant_m - devant_m - ABRI.longueurVelo_m;
    const y = gauche_m - c.ecartLateral_m - derive_ratio * (c.ecartDevant_m - devant_m);
    if (x <= -ABRI.chevauchement.nul_m || x > ABRI.portee_m) continue;
    reste *= 1 - sillageCru(x, decalageCru(c, autres, y));
  }
  return Math.min(ABRI.plafond_ratio, 1 - reste);
}

/**
 * L'abri qu'il croit qu'il trouverait en plusieurs endroits (UF 5.9, la carte de chaleur) : le même calcul que `abriEn`, point par point, mais le mur
 * de chaque coureur (ce que ses voisins de gauche et de droite élargissent son sillage) ne dépend que du côté : il n'est calculé qu'une fois.
 */
export function abrisEn(tous: readonly Vu[], points: readonly { readonly devant_m: number; readonly gauche_m: number }[], derive_ratio = 0): number[] {
  const M = ABRI.mur;
  // (seuls comptent ceux dont le sillage peut atteindre un des points, et pour leur mur, leurs voisins : le même résultat, sans parcourir tout le peloton)
  let dMin = Infinity, dMax = -Infinity;
  for (const p of points) { dMin = Math.min(dMin, p.devant_m); dMax = Math.max(dMax, p.devant_m); }
  const bas = dMin + ABRI.longueurVelo_m - ABRI.chevauchement.nul_m, haut = dMax + ABRI.longueurVelo_m + ABRI.portee_m;
  const autres = tous.filter((c) => c.ecartDevant_m > bas && c.ecartDevant_m <= haut);
  const voisins = tous.filter((c) => c.ecartDevant_m > bas - M.decalageNul_m && c.ecartDevant_m < haut + M.decalageNul_m);
  const ext = autres.map((c) => {
    let g = 0, d = 0;
    for (const k of voisins) {
      if (k === c) continue;
      const dd = k.ecartLateral_m - c.ecartLateral_m;
      if (dd === 0) continue;
      const w = rampe(Math.abs(dd), M.lateralPlein_m, M.lateralNul_m) * rampe(Math.abs(k.ecartDevant_m - c.ecartDevant_m), M.decalagePlein_m, M.decalageNul_m);
      if (w <= 0) continue;
      const e = M.remplissage_ratio * w * Math.abs(dd);
      if (dd > 0) g = Math.max(g, e); else d = Math.max(d, e);
    }
    return { g, d };
  });
  return points.map(({ devant_m, gauche_m }) => {
    let reste = 1;
    autres.forEach((c, i) => {
      const x = c.ecartDevant_m - devant_m - ABRI.longueurVelo_m;
      if (x <= -ABRI.chevauchement.nul_m || x > ABRI.portee_m) return;
      const y = gauche_m - c.ecartLateral_m - derive_ratio * (c.ecartDevant_m - devant_m); // (l'axe de son sillage, décalé sous le vent : UF 5.12)
      const e = ext[i] as { g: number; d: number };
      // comme `decalageCru` : vers la gauche (y > 0), les voisins de gauche ; sinon, ceux de droite (y = 0 : aucun décalage)
      const yMur = Math.sign(y) * Math.max(0, Math.abs(y) - (y > 0 ? e.g : e.d));
      // (loin de côté, le sillage est nul à 10⁻⁵ près : on s'épargne le calcul)
      const sigma = ABRI.sigma0_m + ABRI.elargissement_ratio * Math.max(0, x);
      if (yMur * yMur > 24 * sigma * sigma) return;
      reste *= 1 - sillageCru(x, yMur);
    });
    return Math.min(ABRI.plafond_ratio, 1 - reste);
  });
}
