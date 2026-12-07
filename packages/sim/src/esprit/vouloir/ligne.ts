import type { NomLigne, RouteConnue } from '../../contrats/index.ts';
import { CONDUITE, TRACE } from '../parametres.ts';

// La ligne que le coureur trace lui-même sur la route qu'il a en tête (UF 3b.3). Même méthode que les lignes de l'étape (UF 3.5), sur ce qu'il voit
// devant et ce dont il se souvient derrière ; au-delà de ce qu'il voit, il suppose la route droite. Rien n'est lu dans le monde.

const clamp = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/** Constantes du noyau gaussien : ∫|g′| = 2·g(0) = K1/σ et ∫|g″| = 4·|g′(σ)| = K2/σ² (g normalisé, écart type σ). */
const K1 = 2 / Math.sqrt(2 * Math.PI);
const K2 = (4 * Math.exp(-0.5)) / Math.sqrt(2 * Math.PI);

/** Échelle du lissage : la plus petite qui tienne les deux bornes pour une cible d'amplitude au plus `amplitudeMax_m`. */
export const ECHELLE_LIGNE_M = TRACE.securiteEchelle_ratio
  * Math.max((TRACE.amplitudeMax_m * K1) / TRACE.penteMax_ratio, Math.sqrt((TRACE.amplitudeMax_m * K2) / TRACE.courbureDecalageMax_par_m));

/** Le noyau, pour un pas de route donné (calculé une fois par pas, gardé). */
const noyaux = new Map<number, Float64Array>();
function noyau(h: number): Float64Array {
  let k = noyaux.get(h);
  if (k) return k;
  const sigma = ECHELLE_LIGNE_M;
  const demi = Math.ceil((TRACE.noyauEcartsTypes * sigma) / h);
  k = new Float64Array(2 * demi + 1);
  let somme = 0;
  for (let i = -demi; i <= demi; i++) { const w = Math.exp(-((i * h) ** 2) / (2 * sigma * sigma)); k[i + demi] = w; somme += w; }
  for (let i = 0; i < k.length; i++) k[i] = (k[i] as number) / somme;
  noyaux.set(h, k);
  return k;
}

/** Poids du virage : 0 pour une quasi-droite, 1 pour un virage serré, proportionnel entre les deux. */
const poidsVirage = (courbure: number): number =>
  clamp((Math.abs(courbure) - TRACE.courbureNegligeable_par_m) / (TRACE.courbureComplete_par_m - TRACE.courbureNegligeable_par_m), 0, 1);

/** Forme de la ligne de course selon la position v dans le virage, rapportée à sa longueur et comptée depuis le bord le plus proche : −1 extérieur, +1 intérieur. */
function formeCourse(v: number): number {
  const e0 = TRACE.exterieurEntree_ratio, e1 = TRACE.apex_ratio;
  if (v <= e0) return -1;
  if (v >= e1) return 1;
  return -Math.cos((Math.PI * (v - e0)) / (e1 - e0));
}

/** Plus petite valeur de `x` sur une fenêtre glissante de ± `demi` points (file monotone). */
function minimumGlissant(x: ArrayLike<number>, demi: number): Float64Array {
  const n = x.length, sortie = new Float64Array(n), file: number[] = [];
  let tete = 0;
  for (let j = 0; j < n + demi; j++) {
    if (j < n) {
      while (file.length > tete && (x[file[file.length - 1] as number] as number) >= (x[j] as number)) file.pop();
      file.push(j);
    }
    const i = j - demi;
    if (i < 0) continue;
    while ((file[tete] as number) < i - demi) tete++;
    sortie[i] = x[file[tete] as number] as number;
  }
  return sortie;
}

/**
 * Trace la ligne voulue sur la route qu'il a en tête et rend son décalage à l'axe (positif à gauche) en une abscisse s (depuis le départ).
 * Le décalage n'est calculé qu'aux points de la route qu'on lui demande (lissage à la demande), puis gardé.
 */
export function tracerLigne(route: RouteConnue, ligne: NomLigne): (s_m: number) => number {
  if (ligne === 'mediane') return () => 0;
  const h = route.pas_m, n = route.courbure_rad_m.length;
  const k = route.courbure_rad_m;
  const sigma = ECHELLE_LIGNE_M;
  // Amplitude permise : la demi-largeur utile la plus étroite dans la fenêtre que couvre le lissage, et jamais plus que son écart maximal.
  const utile = new Float64Array(n);
  for (let i = 0; i < n; i++) utile[i] = clamp((route.demiChaussee_m[i] as number) - CONDUITE.margeBordVoulue_m, 0, TRACE.amplitudeMax_m);
  const amplitude = minimumGlissant(utile, Math.ceil((TRACE.fenetreAmplitudeEcartsTypes * sigma) / h));
  const signe = (i: number): number => (poidsVirage(k[i] as number) > 0 ? Math.sign(k[i] as number) : 0);

  const cible = new Float64Array(n);
  if (ligne === 'exterieure') {
    for (let i = 0; i < n; i++) cible[i] = -signe(i) * (amplitude[i] as number) * poidsVirage(k[i] as number);
  } else {
    const virages: { debut: number; fin: number; sg: number }[] = [];
    let i = 0;
    while (i < n) {
      const sg = signe(i);
      if (sg === 0) { i++; continue; }
      let j = i;
      while (j + 1 < n && signe(j + 1) === sg) j++;
      // Un virage coupé par le bord de ce qu'il a en tête (commencé avant ce dont il se souvient, ou qui continue au-delà de ce qu'il voit) :
      // il n'en connaît qu'un bout ; il compte la forme depuis le bord qu'il connaît.
      const ouvertAvant = i === 0, ouvertApres = j === n - 1;
      const longueur = j - i;
      for (let m = i; m <= j; m++) {
        const u = longueur > 0 ? (m - i) / longueur : 0.5;
        const v = ouvertAvant && ouvertApres ? 0.5 : ouvertAvant ? 1 - u : ouvertApres ? u : Math.min(u, 1 - u);
        cible[m] = sg * (amplitude[m] as number) * poidsVirage(k[m] as number) * formeCourse(v);
      }
      virages.push({ debut: i, fin: j, sg });
      i = j + 1;
    }
    // La préparation, à l'extérieur, avant l'entrée et après la sortie, là où aucun autre virage ne réclame la place.
    for (const { debut, fin, sg } of virages) {
      const nb = Math.round(Math.min(TRACE.anticipation_ratio * (fin - debut) * h, TRACE.anticipationMax_m) / h);
      for (let m = 1; m <= nb; m++) {
        for (const [idx, bord] of [[debut - m, debut], [fin + m, fin]] as const) {
          if (idx < 0 || idx >= n || signe(idx) !== 0 || cible[idx] !== 0) continue;
          cible[idx] = -sg * (amplitude[idx] as number) * poidsVirage(k[bord] as number);
        }
      }
    }
  }

  // Lissage à la demande : le décalage en un point de la grille ; hors de ce qu'il a en tête, la cible est l'axe.
  const g = noyau(h), demi = (g.length - 1) / 2;
  const lisse = new Float64Array(n).fill(NaN);
  const decalageEn = (i: number): number => {
    const deja = lisse[i] as number;
    if (!Number.isNaN(deja)) return deja;
    let v = 0;
    for (let m = Math.max(-demi, -i); m <= Math.min(demi, n - 1 - i); m++) v += (g[m + demi] as number) * (cible[i + m] as number);
    lisse[i] = v;
    return v;
  };
  return (s_m: number): number => {
    if (n === 0) return 0;
    const x = clamp((s_m - route.debut_m) / h, 0, n - 1);
    const i = Math.min(n - 2, Math.floor(x));
    if (i < 0) return decalageEn(0);
    const u = x - i;
    return decalageEn(i) * (1 - u) + decalageEn(i + 1) * u;
  };
}
