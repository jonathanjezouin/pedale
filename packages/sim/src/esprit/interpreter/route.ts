import type { Percu, RouteConnue } from '../../contrats/index.ts';
import { INTERPRETATION } from '../parametres.ts';

/**
 * La route qu'il a en tête (UF 3b.3) : il reporte ce qu'il voit devant lui sur une grille fixe de la route (un point tous les `pasRouteConnue_m`),
 * garde de chaque point la lecture la plus proche (il voit les points à des distances qui changent à chaque pas), se souvient de ce qu'il a vu derrière
 * sur `routeRetenueDerriere_m`, et se figure les points qu'il n'a pas encore lus entre leurs voisins lus (la route ne change pas d'un coup).
 * Avant le départ, il n'y a pas de route : il la tient pour droite.
 */
export function retenirRoute(avant: RouteConnue | null, percu: Percu): RouteConnue {
  const h = INTERPRETATION.pasRouteConnue_m;
  const s = percu.position.s_m;
  const vue = percu.routeDevant;
  const loin_m = vue.length > 0 ? (vue[vue.length - 1]?.devant_m ?? 0) : 0;
  const j0 = Math.floor((s - INTERPRETATION.routeRetenueDerriere_m) / h);
  const j1 = Math.max(j0, Math.floor((s + loin_m) / h));
  const n = j1 - j0 + 1;
  const courbure = new Array<number>(n).fill(0);
  const demi = new Array<number>(n).fill(0);
  const ecart = new Array<number>(n).fill(Infinity);

  // Ce dont il se souvient (seulement ce qu'il a lu, pas ce qu'il s'était figuré).
  if (avant && avant.pas_m === h) {
    const a0 = Math.round(avant.debut_m / h);
    for (let i = 0; i < avant.ecartLecture_m.length; i++) {
      const e = avant.ecartLecture_m[i] as number;
      const j = a0 + i - j0;
      if (e === Infinity || j < 0 || j >= n) continue;
      courbure[j] = avant.courbure_rad_m[i] as number;
      demi[j] = avant.demiChaussee_m[i] as number;
      ecart[j] = e;
    }
  }
  // Ce qu'il voit maintenant.
  for (const p of vue) {
    const x = s + p.devant_m;
    const j = Math.round(x / h) - j0;
    if (j < 0 || j >= n) continue;
    const e = Math.abs(x - (j + j0) * h);
    if (e > (ecart[j] as number)) continue;
    courbure[j] = p.courbure_rad_m;
    demi[j] = Math.min(p.demiLargeurGauche_m, p.demiLargeurDroite_m);
    ecart[j] = e;
  }
  // Avant le départ : une route droite (on n'y roule pas ; elle ne sert qu'à prolonger la ligne).
  for (let j = 0; j < n && (j + j0) * h < 0; j++) { courbure[j] = 0; ecart[j] = 0; demi[j] = NaN; }
  // Les points qu'il n'a pas lus : entre leurs voisins lus (au-delà du dernier ou avant le premier, comme le plus proche).
  let precedent = -1;
  for (let j = 0; j <= n; j++) {
    if (j < n && (ecart[j] as number) !== Infinity) { precedent = j; continue; }
    if (j === n) break;
    let suivant = j + 1;
    while (suivant < n && (ecart[suivant] as number) === Infinity) suivant++;
    for (let m = j; m < suivant; m++) {
      if (precedent < 0 && suivant >= n) break;
      const a = precedent < 0 ? suivant : precedent, b = suivant >= n ? precedent : suivant;
      const u = a === b ? 0 : (m - a) / (b - a);
      courbure[m] = (courbure[a] as number) * (1 - u) + (courbure[b] as number) * u;
      demi[m] = (demi[a] as number) * (1 - u) + (demi[b] as number) * u;
    }
    j = suivant - 1;
  }
  // La largeur avant le départ : celle du départ.
  const premiere = demi.findIndex((x) => !Number.isNaN(x));
  for (let j = 0; j < n && Number.isNaN(demi[j] as number); j++) demi[j] = premiere >= 0 ? (demi[premiere] as number) : 0;
  return { pas_m: h, debut_m: j0 * h, courbure_rad_m: courbure, demiChaussee_m: demi, ecartLecture_m: ecart };
}
