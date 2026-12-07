import type { NomLigne } from '../contrats/index.ts';
import type { Etape } from './etape.ts';
import { TRAJECTOIRE } from './parametres.ts';

// Trajectoire (UF 3.5) : la ligne qu'un coureur suit sur la chaussée, décrite par son décalage latéral d(s) à l'axe (positif à gauche).
// Géométrie pure : elle ne connaît ni vitesse ni coureur. La vitesse en virage selon la ligne est l'UF 3.6, le choix de la ligne l'UF 3.7.

/** Les réglages de la trajectoire (les valeurs de `TRAJECTOIRE` par défaut) : réglables pour comparer des formes de ligne ou isoler un effet. */
export type ParametresTrajectoire = { readonly [K in keyof typeof TRAJECTOIRE]: number };

export const LIGNES = ['exterieure', 'mediane', 'course'] as const satisfies readonly NomLigne[];
export type Ligne = NomLigne;

export interface Trajectoire {
  readonly ligne: Ligne;
  readonly longueur_m: number;
  /** Écart type (m) du lissage : l'échelle sur laquelle la ligne change de côté. */
  readonly echelle_m: number;
  /** Décalage latéral d(s) à l'axe de la route, positif à gauche. */
  decalage(s_m: number): number;
  /** d′(s) : mètres de décalage par mètre parcouru. */
  pente(s_m: number): number;
  /** d″(s) : courbure du décalage. L'accélération latérale qu'il demande à la vitesse v est v²·d″. */
  courbureDecalage(s_m: number): number;
  /** Longueur réellement parcourue le long de la ligne entre les abscisses s0 et s1 (m). */
  longueurParcourue(s0_m: number, s1_m: number): number;
  /** Courbure de la ligne dans le plan (positive à gauche) : l'inverse du rayon qu'elle décrit. */
  courbure(s_m: number): number;
}

const clamp = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/** Constantes du noyau gaussien : ∫|g′| = 2·g(0) = K1/σ et ∫|g″| = 4·|g′(σ)| = K2/σ² (g normalisé, écart type σ). */
const K1 = 2 / Math.sqrt(2 * Math.PI);
const K2 = (4 * Math.exp(-0.5)) / Math.sqrt(2 * Math.PI);

/** Poids du virage : 0 pour une quasi-droite, 1 pour un virage serré, proportionnel entre les deux. */
const poidsVirage = (courbure: number, T: ParametresTrajectoire): number =>
  clamp((Math.abs(courbure) - T.courbureNegligeable_par_m) / (T.courbureComplete_par_m - T.courbureNegligeable_par_m), 0, 1);

/**
 * Forme d'un virage pour la ligne de course, en fonction de la position u dans le virage (0 = entrée, 1 = sortie) : −1 à l'extérieur, +1 à l'intérieur.
 * Extérieur jusqu'à u = e0, transition en cosinus jusqu'à u = e1, apex tenu jusqu'à 1 − e1, puis symétrique.
 */
function formeCourse(u: number, T: ParametresTrajectoire): number {
  const e0 = T.exterieurEntreeLigneCourse_ratio, e1 = T.apexLigneCourse_ratio;
  const v = Math.min(u, 1 - u); // symétrie entrée/sortie ; négatif avant l'entrée et après la sortie (préparation)
  if (v <= e0) return -1;
  if (v >= e1) return 1;
  return -Math.cos((Math.PI * (v - e0)) / (e1 - e0));
}

export function creerTrajectoire(etape: Etape, ligne: Ligne, reglages: ParametresTrajectoire = TRAJECTOIRE): Trajectoire {
  const T = reglages;
  const L = etape.longueur_m;
  const h: number = T.pas_m;
  const n = Math.ceil(L / h) + 1;

  const courbureEchantillon = new Float64Array(n);
  const demiLargeurUtile = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = Math.min(i * h, L);
    courbureEchantillon[i] = etape.lire(s).courbure_rad_m;
    demiLargeurUtile[i] = Math.max(0, etape.demiChaussee(s) - T.margeBord_m);
  }

  // Échelle du lissage : la plus petite qui tienne les deux bornes pour une cible d'amplitude au plus `aMax` (|d′| ≤ aMax·K1/σ, |d″| ≤ aMax·K2/σ²).
  let aMax = 0;
  for (let i = 0; i < n; i++) aMax = Math.max(aMax, demiLargeurUtile[i] as number);
  const sigma = aMax > 1e-9
    ? T.securiteEchelle_ratio * Math.max((aMax * K1) / T.penteMax_ratio, Math.sqrt((aMax * K2) / T.courbureDecalageMax_par_m))
    : 0;

  const d = new Float64Array(n);
  if (ligne !== 'mediane' && sigma > 0) {
    // Amplitude permise : la demi-largeur utile la plus étroite dans la fenêtre que couvre le lissage (la chaussée peut se rétrécir).
    const demiFenetre = Math.ceil((T.fenetreAmplitudeEcartsTypes * sigma) / h);
    const amplitude = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let m = Infinity;
      for (let j = Math.max(0, i - demiFenetre); j <= Math.min(n - 1, i + demiFenetre); j++) m = Math.min(m, demiLargeurUtile[j] as number);
      amplitude[i] = m;
    }

    // Cible : côté du virage × amplitude × poids du virage.
    const cible = new Float64Array(n);
    const signe = (i: number): number => (poidsVirage(courbureEchantillon[i] as number, T) > 0 ? Math.sign(courbureEchantillon[i] as number) : 0);
    if (ligne === 'exterieure') {
      for (let i = 0; i < n; i++) cible[i] = -signe(i) * (amplitude[i] as number) * poidsVirage(courbureEchantillon[i] as number, T);
    } else {
      // 1. Le cœur de chaque virage (suite d'échantillons de même côté) : la forme de course, pondérée par la courbure.
      const virages: { debut: number; fin: number; sg: number }[] = [];
      let i = 0;
      while (i < n) {
        const sg = signe(i);
        if (sg === 0) { i++; continue; }
        let j = i;
        while (j + 1 < n && signe(j + 1) === sg) j++;
        const longueur = j - i;
        for (let k = i; k <= j; k++) {
          const u = longueur > 0 ? (k - i) / longueur : 0.5;
          cible[k] = sg * (amplitude[k] as number) * poidsVirage(courbureEchantillon[k] as number, T) * formeCourse(u, T);
        }
        virages.push({ debut: i, fin: j, sg });
        i = j + 1;
      }
      // 2. La préparation : avant l'entrée et après la sortie, à l'extérieur, là où aucun autre virage ne réclame déjà la place.
      for (const { debut, fin, sg } of virages) {
        const longueur_m = (fin - debut) * h;
        const prepa = Math.min(T.anticipationLigneCourse_ratio * longueur_m, T.anticipationLigneCourseMax_m);
        const nb = Math.round(prepa / h);
        for (let k = 1; k <= nb; k++) {
          for (const [idx, bord] of [[debut - k, debut], [fin + k, fin]] as const) {
            if (idx < 0 || idx >= n || signe(idx) !== 0 || cible[idx] !== 0) continue;
            cible[idx] = -sg * (amplitude[idx] as number) * poidsVirage(courbureEchantillon[bord] as number, T);
          }
        }
      }
    }

    // Lissage gaussien (rembourré par des zéros : la cible se prolonge en ligne droite au centre de la chaussée hors de l'étape).
    const demiNoyau = Math.ceil((T.noyauEcartsTypes * sigma) / h);
    const noyau = new Float64Array(2 * demiNoyau + 1);
    let somme = 0;
    for (let k = -demiNoyau; k <= demiNoyau; k++) { const w = Math.exp(-((k * h) ** 2) / (2 * sigma * sigma)); noyau[k + demiNoyau] = w; somme += w; }
    for (let k = 0; k < noyau.length; k++) noyau[k] = (noyau[k] as number) / somme;
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let k = Math.max(-demiNoyau, -i); k <= Math.min(demiNoyau, n - 1 - i); k++) v += (noyau[k + demiNoyau] as number) * (cible[i + k] as number);
      d[i] = v;
    }
  }

  // Pente et courbure du décalage aux échantillons (différences centrées, décentrées aux extrémités).
  const p = new Float64Array(n);
  const dd = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    p[i] = ((d[b] as number) - (d[a] as number)) / ((b - a) * h);
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    dd[i] = ((p[b] as number) - (p[a] as number)) / ((b - a) * h);
  }

  // Interpolation de d entre échantillons : cubique d'Hermite (continue, de pente continue).
  const position = (s_m: number): { i: number; u: number } => {
    const s = clamp(s_m, 0, L);
    const i = Math.min(n - 2, Math.floor(s / h));
    return { i, u: (s - i * h) / h };
  };
  const decalage = (s_m: number): number => {
    if (n < 2) return 0;
    const { i, u } = position(s_m);
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * (d[i] as number) + (u3 - 2 * u2 + u) * h * (p[i] as number)
      + (-2 * u3 + 3 * u2) * (d[i + 1] as number) + (u3 - u2) * h * (p[i + 1] as number);
  };
  const pente = (s_m: number): number => {
    if (n < 2) return 0;
    const { i, u } = position(s_m);
    const u2 = u * u;
    return ((6 * u2 - 6 * u) * (d[i] as number) + (3 * u2 - 4 * u + 1) * h * (p[i] as number)
      + (-6 * u2 + 6 * u) * (d[i + 1] as number) + (3 * u2 - 2 * u) * h * (p[i + 1] as number)) / h;
  };
  const courbureDecalage = (s_m: number): number => {
    if (n < 2) return 0;
    const { i, u } = position(s_m);
    return (1 - u) * (dd[i] as number) + u * (dd[i + 1] as number);
  };
  const courbureAxe = (s_m: number): number => etape.lire(clamp(s_m, 0, L)).courbure_rad_m;
  /** Longueur élémentaire de la ligne par mètre d'abscisse : √((1 − κ·d)² + d′²). */
  const facteur = (s_m: number): number => Math.hypot(1 - courbureAxe(s_m) * decalage(s_m), pente(s_m));

  // Longueur cumulée aux échantillons (trapèzes sur les valeurs aux échantillons ; le décalage est lisse, seule la courbure de l'axe saute entre segments).
  const cumul = new Float64Array(n);
  {
    let prec = Math.hypot(1 - (courbureEchantillon[0] as number) * (d[0] as number), p[0] as number);
    for (let i = 1; i < n; i++) {
      const pas = Math.min(i * h, L) - Math.min((i - 1) * h, L);
      const f = Math.hypot(1 - (courbureEchantillon[i] as number) * (d[i] as number), p[i] as number);
      cumul[i] = (cumul[i - 1] as number) + 0.5 * (prec + f) * pas;
      prec = f;
    }
  }
  const cumulEn = (s_m: number): number => {
    if (n < 2) return clamp(s_m, 0, L);
    const { i } = position(s_m);
    const s = clamp(s_m, 0, L);
    // à l'intérieur d'une cellule : intégrale du facteur, par trapèzes entre le début de la cellule et s
    const f0 = Math.hypot(1 - (courbureEchantillon[i] as number) * (d[i] as number), p[i] as number);
    const fs = facteur(s);
    return (cumul[i] as number) + 0.5 * (f0 + fs) * (s - i * h);
  };

  return {
    ligne, longueur_m: L, echelle_m: sigma,
    decalage, pente, courbureDecalage,
    longueurParcourue: (s0_m, s1_m) => cumulEn(s1_m) - cumulEn(s0_m),
    courbure(s_m) {
      const k = courbureAxe(s_m), dec = decalage(s_m), dp = pente(s_m), ddec = courbureDecalage(s_m);
      const q2 = (1 - k * dec) ** 2 + dp * dp;
      return (k + (ddec * (1 - k * dec) + k * dp * dp) / q2) / Math.sqrt(q2);
    },
  };
}
