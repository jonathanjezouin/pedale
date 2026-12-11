// Dessin des coureurs (UF 4.1) en Canvas 2D. Choix retenu sur mesure (voir chantiers.md, UF 4.1) : **dessin vectoriel direct**, ancré dans le monde
// par la matrice de la caméra composée avec le cap du coureur. Chaque silhouette (tenue, peau, posture, image de pédalage) est convertie une
// fois en chemins `Path2D` regroupés par couleur et gardée en cache ; à chaque image il ne reste qu'une matrice à poser et une vingtaine de
// remplissages. Pas d'image pré-dessinée : rien ne peut « gratter », quel que soit le zoom.
import type { Camera, Matrice } from '../defilement/camera.ts';
import { matriceBloc, versEcran } from '../defilement/camera.ts';
import { OMBRE, PEAUX, TENUES, silhouette, type CoteCoude, type Posture, type Primitive } from './silhouette.ts';

/** Ce que l'affichage sait d'un coureur à dessiner : sa position dans le monde, son cap réel, sa posture et l'image de ses jambes. */
export interface CoureurADessiner {
  readonly x_m: number;
  readonly y_m: number;
  /** Direction du vélo dans le monde (rad, sens trigonométrique, 0 = est). */
  readonly cap_rad: number;
  readonly posture: Posture;
  /** Angle des manivelles (rad), effet visuel. */
  readonly phase_rad: number;
  readonly tenue: number;
  readonly peau: number;
  /** Il lève le coude pour faire signe de passer (UF 5.4) : de quel côté ; absent ou 0 : non. */
  readonly coude?: CoteCoude;
}

/**
 * En dessous de ce zoom (px/m), la silhouette n'est plus lisible (au zoom de base de 6 px/m, le vélo fait 10 px de long et 3 px de large) :
 * on dessine un marqueur simple à la place. La silhouette apparaît au zoom ×2 (12 px/m, vélo de 21 px).
 */
export const ZOOM_MIN_SILHOUETTE_PX_M = 8;
/** Rayon du marqueur (px CSS), indépendant du zoom. */
export const RAYON_MARQUEUR_PX = 5;
/** Images de pédalage par tour de manivelle (la phase est arrondie à l'image la plus proche, pour le cache). */
export const IMAGES_PEDALAGE = 24;

/**
 * Matrice locale du coureur → écran : origine au milieu du vélo, x vers l'avant (le cap), y vers sa gauche, en mètres.
 * C'est la matrice d'un bloc de route d'origine (x, y), composée avec la rotation du cap ; le zoom n'y entre que comme facteur d'échelle :
 * un mètre du coureur fait exactement `zoom` pixels.
 */
export function matriceCoureur(cam: Camera, x_m: number, y_m: number, cap_rad: number): Matrice {
  const m = matriceBloc(cam, x_m, y_m);
  const co = Math.cos(cap_rad), si = Math.sin(cap_rad);
  return { a: m.a * co + m.c * si, b: m.b * co + m.d * si, c: -m.a * si + m.c * co, d: -m.b * si + m.d * co, e: m.e, f: m.f };
}

/** Applique une matrice à un point local. */
export const appliquer = (m: Matrice, x: number, y: number): { x_px: number; y_px: number } => ({ x_px: m.a * x + m.c * y + m.e, y_px: m.b * x + m.d * y + m.f });

// — conversion en chemins, mise en cache —
type Couche =
  | { readonly k: 'plein'; readonly couleur: string; readonly chemin: Path2D }
  | { readonly k: 'trait'; readonly couleur: string; readonly epaisseur: number; readonly chemin: Path2D }
  | { readonly k: 'torse'; readonly couleur: string; readonly chemin: Path2D; readonly details: readonly Couche[] };

function couches(prims: readonly Primitive[]): Couche[] {
  // Les primitives consécutives de même nature et de même couleur partagent un chemin (l'ordre du dessin est gardé).
  const out: Couche[] = [];
  for (const p of prims) {
    if (p.k === 'torse') {
      const ch = new Path2D();
      ch.moveTo(p.depart[0], p.depart[1]);
      for (const [cx, cy, x, y] of p.courbes) ch.quadraticCurveTo(cx, cy, x, y);
      ch.closePath();
      out.push({ k: 'torse', couleur: p.couleur, chemin: ch, details: couches(p.details) });
      continue;
    }
    const der = out[out.length - 1];
    if (p.k === 'ellipse') {
      const ch = der?.k === 'plein' && der.couleur === p.couleur ? der.chemin : new Path2D();
      ch.moveTo(p.x + p.rx, p.y); ch.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, 2 * Math.PI);
      if (ch !== der?.chemin) out.push({ k: 'plein', couleur: p.couleur, chemin: ch });
    } else {
      const meme = der?.k === 'trait' && der.couleur === p.couleur && der.epaisseur === p.epaisseur;
      const ch = meme ? der.chemin : new Path2D();
      ch.moveTo(p.x1, p.y1); ch.lineTo(p.x2, p.y2);
      if (!meme) out.push({ k: 'trait', couleur: p.couleur, epaisseur: p.epaisseur, chemin: ch });
    }
  }
  return out;
}

const cache = new Map<string, Couche[]>();
function silhouetteEnCache(tenue: number, peau: number, posture: Posture, image: number, coude: CoteCoude = 0): Couche[] {
  const cle = `${tenue}|${peau}|${posture}|${image}|${coude}`;
  let c = cache.get(cle);
  if (!c) {
    c = couches(silhouette(TENUES[tenue % TENUES.length] as (typeof TENUES)[number], PEAUX[peau % PEAUX.length] as string, posture, (image / IMAGES_PEDALAGE) * 2 * Math.PI, coude));
    cache.set(cle, c);
  }
  return c;
}
/** Nombre de silhouettes en cache (au plus 8 tenues × 4 peaux × 4 postures × 24 images × 3 coudes). */
export const tailleCacheSilhouettes = (): number => cache.size;

function peindre(ctx: CanvasRenderingContext2D, cs: readonly Couche[]): void {
  for (const c of cs) {
    if (c.k === 'plein') { ctx.fillStyle = c.couleur; ctx.fill(c.chemin); }
    else if (c.k === 'trait') { ctx.strokeStyle = c.couleur; ctx.lineWidth = c.epaisseur; ctx.stroke(c.chemin); }
    else {
      ctx.fillStyle = c.couleur; ctx.fill(c.chemin);
      ctx.save(); ctx.clip(c.chemin); ctx.lineCap = 'butt'; peindre(ctx, c.details); ctx.restore();
    }
  }
}

const imageDe = (phase_rad: number): number => {
  const n = Math.round((phase_rad / (2 * Math.PI)) * IMAGES_PEDALAGE) % IMAGES_PEDALAGE;
  return n < 0 ? n + IMAGES_PEDALAGE : n;
};

/**
 * Dessine les coureurs. `dpr` : densité de l'écran (les matrices de la caméra sont en pixels CSS). Les ombres d'abord (aucun coureur
 * ne fait d'ombre sur un autre), puis les silhouettes. Laisse le contexte en pixels CSS × dpr.
 */
export function dessinerCoureurs(ctx: CanvasRenderingContext2D, cam: Camera, coureurs: readonly CoureurADessiner[], dpr: number): void {
  if (coureurs.length === 0) return;
  ctx.save();
  if (cam.zoom_px_m < ZOOM_MIN_SILHOUETTE_PX_M) {
    // vue éloignée : un disque à la couleur du maillot, cerclé, avec un trait dans le sens de la marche
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const c of coureurs) {
      const p = versEcran(cam, c.x_m, c.y_m);
      const t = TENUES[c.tenue % TENUES.length] as (typeof TENUES)[number];
      const m = matriceCoureur(cam, c.x_m, c.y_m, c.cap_rad);
      const n = Math.hypot(m.a, m.b) || 1;
      const ux = m.a / n, uy = m.b / n;
      ctx.beginPath(); ctx.arc(p.x_px, p.y_px, RAYON_MARQUEUR_PX, 0, 2 * Math.PI);
      ctx.fillStyle = t.maillot; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#1b1b1f'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x_px + ux * RAYON_MARQUEUR_PX, p.y_px + uy * RAYON_MARQUEUR_PX); ctx.lineTo(p.x_px + ux * (RAYON_MARQUEUR_PX + 4), p.y_px + uy * (RAYON_MARQUEUR_PX + 4));
      ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke();
    }
    ctx.restore();
    return;
  }
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // ombres : décalées dans le repère du monde (soleil fixe), orientées comme le vélo
  ctx.fillStyle = OMBRE.couleur;
  for (const c of coureurs) {
    const m = matriceCoureur(cam, c.x_m + OMBRE.decalageEst_m, c.y_m + OMBRE.decalageNord_m, c.cap_rad);
    ctx.setTransform(dpr * m.a, dpr * m.b, dpr * m.c, dpr * m.d, dpr * m.e, dpr * m.f);
    ctx.beginPath(); ctx.ellipse(0, 0, OMBRE.rx_m, OMBRE.ry_m, 0, 0, 2 * Math.PI); ctx.fill();
  }
  for (const c of coureurs) {
    const m = matriceCoureur(cam, c.x_m, c.y_m, c.cap_rad);
    ctx.setTransform(dpr * m.a, dpr * m.b, dpr * m.c, dpr * m.d, dpr * m.e, dpr * m.f);
    peindre(ctx, silhouetteEnCache(c.tenue, c.peau, c.posture, imageDe(c.phase_rad), c.coude ?? 0));
  }
  ctx.restore();
}
