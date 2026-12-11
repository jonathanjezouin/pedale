// Le coureur dessiné (UF 4.1) : cycliste vu de dessus, en mètres et aux proportions réelles, repris de l'archive (`archives/v0.1.2/apps/game/src/riders.ts`).
// Ce module est pur : il décrit la silhouette par des primitives (traits, ellipses, torse) dans le repère du coureur, sans rien dessiner.
// Repère du coureur : origine au milieu du vélo (le point (s, d) de la simulation), x vers l'avant, y vers sa gauche, en mètres.
// L'archive dessinait dans le repère d'une texture (y vers la droite du coureur) ; la silhouette est symétrique sauf les jambes, dont le sens n'importe pas.

/** Les dimensions de référence (m). Les postures les respectent (les tests le vérifient). */
export const DIMENSIONS = {
  /** Du bout du pneu arrière au bout du pneu avant. */
  longueurVelo_m: 1.75,
  /** Rayon de la roue, pneu compris (roue de 700 × 25). */
  rayonRoue_m: 0.34,
  /** Largeur aux épaules, sur les cocottes. */
  epaules_m: 0.43,
  /** Longueur du casque, tête droite (sur les cocottes). */
  casque_m: 0.32,
} as const;

/** Centre des roues : à ±(longueur / 2 − rayon) du milieu du vélo. */
export const AXE_ROUE_M = DIMENSIONS.longueurVelo_m / 2 - DIMENSIONS.rayonRoue_m;

/** Une tenue : maillot, accent (bande, détails), cuissard, casque, cadre du vélo. */
export interface Tenue { readonly maillot: string; readonly accent: string; readonly cuissard: string; readonly casque: string; readonly cadre: string }
export const TENUES: readonly Tenue[] = [
  { maillot: '#e63946', accent: '#ffffff', cuissard: '#1b1b1f', casque: '#ffffff', cadre: '#c42d38' },
  { maillot: '#2a6fdb', accent: '#f4c20d', cuissard: '#14202e', casque: '#f4c20d', cadre: '#1d4fa0' },
  { maillot: '#2fa84f', accent: '#ffffff', cuissard: '#1b1b1f', casque: '#ffffff', cadre: '#1f7a37' },
  { maillot: '#f4c20d', accent: '#1b1b1f', cuissard: '#1b1b1f', casque: '#1b1b1f', cadre: '#b89200' },
  { maillot: '#ff6fae', accent: '#ffffff', cuissard: '#4a1f35', casque: '#ffffff', cadre: '#c24885' },
  { maillot: '#ff7a1a', accent: '#1d4fa0', cuissard: '#1b1b1f', casque: '#ffffff', cadre: '#b85200' },
  { maillot: '#f2f2f2', accent: '#e63946', cuissard: '#2a2a30', casque: '#e63946', cadre: '#9a9aa2' },
  { maillot: '#7b4bd6', accent: '#f4c20d', cuissard: '#26143f', casque: '#f4c20d', cadre: '#53309a' },
];
export const PEAUX: readonly string[] = ['#f1c9a5', '#d9a67c', '#a56e49', '#7a4a2e'];

/** Hachage stable d'un identifiant (FNV-1a 32 bits) : la tenue et la peau d'un coureur ne dépendent que de son identifiant. */
function hacher(texte: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i++) { h ^= texte.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}
/** Tenue et peau attribuées à un coureur (indices dans `TENUES` et `PEAUX`). */
export function apparenceDe(id: string): { readonly tenue: number; readonly peau: number } {
  const h = hacher(id);
  return { tenue: h % TENUES.length, peau: (h >>> 8) % PEAUX.length };
}

export const POSTURES = ['cocottes', 'bas_cintre', 'danseuse', 'ecrase'] as const;
export type Posture = (typeof POSTURES)[number];
export const NOMS_POSTURE: Readonly<Record<Posture, string>> = {
  cocottes: 'sur les cocottes', bas_cintre: 'en bas du cintre', danseuse: 'en danseuse', ecrase: 'écrasé de fatigue',
};

/** Paramètres de chaque posture (x vers l'avant ; y : demi-écarts latéraux). Valeurs de l'archive ; casque ramené à 0,32 m tête droite. */
interface Pose {
  readonly hanche: number; readonly epaule: number; readonly demiEpaules: number; readonly tete: number; readonly casque: number;
  readonly mainX: number; readonly mainY: number; readonly coudeX: number; readonly coudeY: number; readonly teteBasse: boolean;
}
const POSES: Readonly<Record<Posture, Pose>> = {
  cocottes: { hanche: -0.27, epaule: 0.20, demiEpaules: 0.215, tete: 0.42, casque: 0.32, mainX: 0.43, mainY: 0.19, coudeX: 0.31, coudeY: 0.27, teteBasse: false },
  bas_cintre: { hanche: -0.27, epaule: 0.29, demiEpaules: 0.205, tete: 0.55, casque: 0.36, mainX: 0.47, mainY: 0.20, coudeX: 0.37, coudeY: 0.23, teteBasse: false },
  danseuse: { hanche: -0.06, epaule: 0.22, demiEpaules: 0.225, tete: 0.37, casque: 0.32, mainX: 0.44, mainY: 0.21, coudeX: 0.31, coudeY: 0.34, teteBasse: false },
  ecrase: { hanche: -0.27, epaule: 0.15, demiEpaules: 0.225, tete: 0.30, casque: 0.36, mainX: 0.42, mainY: 0.19, coudeX: 0.29, coudeY: 0.29, teteBasse: true },
};

/** Primitives de la silhouette, en mètres dans le repère du coureur. `couleur` : une couleur CSS. */
export type Primitive =
  | { readonly k: 'trait'; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly epaisseur: number; readonly couleur: string; readonly role?: string }
  | { readonly k: 'ellipse'; readonly x: number; readonly y: number; readonly rx: number; readonly ry: number; readonly couleur: string; readonly role?: string }
  /** Le torse : contour fermé de courbes quadratiques (points de contrôle et d'arrivée alternés), puis les détails du maillot découpés dedans. */
  | { readonly k: 'torse'; readonly depart: readonly [number, number]; readonly courbes: readonly (readonly [number, number, number, number])[]; readonly couleur: string; readonly details: readonly Primitive[] };

/** Rayon du cercle décrit par la pédale (manivelle de 170 mm). */
const MANIVELLE_M = 0.17;

/** Le coude levé (UF 5.4) : le bras décolle du cintre et s'ouvre vers l'extérieur, la main à hauteur du guidon (vu de dessus). */
export const COUDE_LEVE = { coudeX: 0.22, coudeY: 0.40, mainX: 0.33, mainY: 0.33 } as const;
/** De quel côté il lève le coude : 1 à sa gauche, -1 à sa droite, 0 aucun. */
export type CoteCoude = -1 | 0 | 1;

/**
 * La silhouette d'un coureur. `phase_rad` : angle des manivelles (effet purement visuel, voir `phaseJambes`). `coude` : le côté où il lève le coude
 * pour faire signe de passer (UF 5.4), 0 s'il ne fait pas signe. Pure : mêmes arguments, mêmes primitives.
 * L'ordre est celui du dessin (du dessous vers le dessus).
 */
export function silhouette(tenue: Tenue, peau: string, posture: Posture, phase_rad: number, coude: CoteCoude = 0): Primitive[] {
  const P = POSES[posture];
  const out: Primitive[] = [];
  const trait = (x1: number, y1: number, x2: number, y2: number, epaisseur: number, couleur: string, role?: string): void => {
    out.push(role ? { k: 'trait', x1, y1, x2, y2, epaisseur, couleur, role } : { k: 'trait', x1, y1, x2, y2, epaisseur, couleur });
  };
  const ellipse = (x: number, y: number, rx: number, ry: number, couleur: string, role?: string): void => {
    out.push(role ? { k: 'ellipse', x, y, rx, ry, couleur, role } : { k: 'ellipse', x, y, rx, ry, couleur });
  };
  const R = DIMENSIONS.rayonRoue_m, W = AXE_ROUE_M;
  // — vélo : roues (pneu fin, jante), cadre, potence, cintre
  for (const wx of [-W, W]) { ellipse(wx, 0, R, 0.036, '#131317', 'roue'); ellipse(wx, 0, R - 0.05, 0.012, '#7c8090'); }
  trait(-W, 0, -0.06, 0, 0.045, tenue.cadre); trait(-0.06, 0, 0.36, 0, 0.04, tenue.cadre); trait(0.36, 0, W, 0, 0.03, '#2a2a30');
  trait(0.40, -0.215, 0.40, 0.215, 0.028, '#18181c', 'cintre');
  trait(0.36, 0, 0.40, 0, 0.04, '#18181c');
  // — jambes (pédalage alterné) : hanche → genou → pied
  const pedalier = -0.02;
  for (const cote of [-1, 1]) {
    const ph = phase_rad + (cote > 0 ? Math.PI : 0), pied = pedalier + MANIVELLE_M * Math.cos(ph);
    const hx = P.hanche, hy = cote * 0.10, py = cote * 0.115;
    const gx = (hx + pied) / 2 + 0.13 + 0.05 * Math.sin(ph), gy = cote * (0.155 + 0.02 * Math.sin(ph));
    trait(hx, hy, gx, gy, 0.165, tenue.cuissard);
    trait(gx, gy, pied, py, 0.105, peau);
    trait(gx + (pied - gx) * 0.55, gy + (py - gy) * 0.55, pied, py, 0.11, '#f2f2f0');
    ellipse(pied + 0.045, py, 0.085, 0.045, '#1d1d22', 'chaussure');
  }
  // — torse (maillot) : bassin étroit → épaules
  const h = P.hanche, e = P.epaule, d = P.demiEpaules;
  out.push({
    k: 'torse', couleur: tenue.maillot,
    depart: [h - 0.05, -0.14],
    courbes: [
      [h + 0.18, -0.17, e - 0.04, -d], [e + 0.10, -d * 0.8, e + 0.09, 0], [e + 0.10, d * 0.8, e - 0.04, d],
      [h + 0.18, 0.17, h - 0.05, 0.14], [h - 0.12, 0, h - 0.05, -0.14],
    ],
    details: [
      { k: 'trait', x1: h + (e - h) * 0.5 + 0.035, y1: -0.3, x2: h + (e - h) * 0.5 + 0.035, y2: 0.3, epaisseur: 0.07, couleur: tenue.accent },
      { k: 'trait', x1: h - 0.04, y1: -0.3, x2: h - 0.04, y2: 0.3, epaisseur: 0.12, couleur: 'rgba(0,0,0,.13)' },
      { k: 'trait', x1: h + 0.1, y1: 0, x2: e + 0.05, y2: 0, epaisseur: 0.04, couleur: 'rgba(255,255,255,.18)' },
    ],
  });
  for (const y of [-0.07, 0, 0.07]) ellipse(h + 0.04, y, 0.035, 0.028, 'rgba(0,0,0,.22)');
  // — bras : épaule → coude → main (manches courtes)
  for (const cote of [-1, 1]) {
    const leve = cote === coude, B = leve ? COUDE_LEVE : P;
    trait(e, cote * (d - 0.02), B.coudeX, cote * B.coudeY, 0.095, tenue.maillot, leve ? 'coude_leve' : undefined);
    trait(B.coudeX, cote * B.coudeY, B.mainX, cote * B.mainY, 0.075, peau);
    ellipse(B.mainX + 0.01, cote * B.mainY, 0.05, 0.04, '#1d1d22');
  }
  // — tête : casque allongé, aérations, lunettes
  ellipse(P.tete, 0, P.casque / 2, 0.11, tenue.casque, 'casque');
  for (const v of [-0.05, 0, 0.05]) trait(P.tete - P.casque * 0.35, v, P.tete + P.casque * 0.3, v * 1.2, 0.012, 'rgba(0,0,0,.22)');
  ellipse(P.tete + P.casque / 2 - 0.035, 0, 0.04, 0.075, 'rgba(20,20,25,.8)');
  if (P.teteBasse) ellipse(P.tete - 0.02, 0, P.casque / 2 + 0.01, 0.115, 'rgba(0,0,0,.10)'); // tête basse : le casque « s'écrase »
  return out;
}

/** Ombre portée : ellipse sous le coureur. Le soleil est fixe dans le monde (au nord-ouest) : l'ombre est décalée vers le sud-est, quel que soit le cap. */
export const OMBRE = { rx_m: 0.88, ry_m: 0.3, decalageEst_m: 0.17, decalageNord_m: -0.22, couleur: 'rgba(20,20,25,.27)' } as const;

/**
 * Phase des jambes : **effet purement visuel**, sans effet sur la simulation (qui ne simule pas la cadence). Elle se déduit de la distance parcourue :
 * un tour de manivelle tous les `DEVELOPPEMENT_M` (braquet moyen d'environ 53 × 16), ce qui donne ~90 tours par minute à 38 km/h.
 */
export const DEVELOPPEMENT_M = 7;
export const phaseJambes = (s_m: number): number => ((s_m / DEVELOPPEMENT_M) % 1) * 2 * Math.PI;
