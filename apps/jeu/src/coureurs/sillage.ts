// Le sillage visible (UF 4.5) : derrière chaque coureur, le cône où l'air est réduit, dessiné d'après la loi même de la physique (`ASPIRATION`, UF 4.3).
// Pur : la géométrie et l'intensité se calculent sans canvas ; le dessin les pose sur la route (repère s, d de l'étape), il suit donc ses virages.
import { ASPIRATION, reductionSillage } from '@pedale/sim';

/** Pas (m) le long du sillage : un trapèze par pas. */
export const PAS_SILLAGE_M = 0.5;
/** Le cône s'arrête à ce facteur de la largeur de la cloche : 1,55 σ(x), là où la réduction tombe à 30 % de celle de l'axe (comme dans l'archive). */
export const LARGEUR_CONE_SIGMA = 1.55;
/** Opacité du dessin, au plus (au ras de la roue, curseur à 100 %). */
export const OPACITE_MAX = 0.55;
export const COULEUR_SILLAGE = '86, 180, 233';

/** Une tranche du sillage : de `x0_m` à `x1_m` derrière la roue arrière, sa demi-largeur à chaque bout et son opacité. */
export interface TrancheSillage {
  readonly x0_m: number;
  readonly x1_m: number;
  readonly demiLargeur0_m: number;
  readonly demiLargeur1_m: number;
  readonly alpha: number;
}

/** Demi-largeur du cône à `x_m` derrière la roue arrière : 1,55 σ(x), σ(x) = σ0 + élargissement · x. */
export const demiLargeurSillage_m = (x_m: number): number => LARGEUR_CONE_SIGMA * (ASPIRATION.sigma0_m + ASPIRATION.elargissement_ratio * x_m);

/** Opacité à `x_m` : √(réduction dans l'axe / base) × opacité du curseur (0 à 1) : 1 au ras de la roue, et nulle au-delà de la portée. */
export const intensiteSillage = (x_m: number, opacite: number): number =>
  OPACITE_MAX * opacite * Math.sqrt(reductionSillage(x_m, 0) / ASPIRATION.base_ratio);

/** Les tranches du sillage d'un coureur, de sa roue arrière jusqu'à la portée de l'aspiration (14 m). Vide si le curseur est à 0. */
export function tranchesSillage(opacite: number): TrancheSillage[] {
  if (!(opacite > 0)) return [];
  const out: TrancheSillage[] = [];
  for (let x0 = 0; x0 < ASPIRATION.portee_m - 1e-9; x0 += PAS_SILLAGE_M) {
    const x1 = Math.min(ASPIRATION.portee_m, x0 + PAS_SILLAGE_M);
    out.push({ x0_m: x0, x1_m: x1, demiLargeur0_m: demiLargeurSillage_m(x0), demiLargeur1_m: demiLargeurSillage_m(x1), alpha: intensiteSillage((x0 + x1) / 2, opacite) });
  }
  return out;
}

/** Ce qu'il faut savoir d'un coureur pour dessiner son sillage : sa place sur la route (milieu du vélo). */
export interface SillageADessiner {
  readonly s_m: number;
  readonly d_m: number;
  /** De combien son sillage dérive sur le côté par mètre derrière lui, sous le vent de côté (UF 5.12 ; + : vers sa gauche) ; 0 par défaut. */
  readonly deriveSillage_ratio?: number;
}

/** L'axe du sillage à `x_m` derrière la roue arrière : décalé de sa dérive, comptée depuis le corps (le milieu du vélo), comme la physique. */
export const axeSillage_m = (c: SillageADessiner, x_m: number): number => c.d_m + (c.deriveSillage_ratio ?? 0) * (x_m + ASPIRATION.longueurVelo_m / 2);

/**
 * Dessine le sillage de chaque coureur sur la route : `versEcran(s, d)` donne le point de l'écran d'un point de la route. Le sillage commence à la roue
 * arrière (une demi-longueur de vélo derrière le milieu) ; il n'est pas dessiné avant la ligne de départ.
 */
export function dessinerSillages(
  ctx: CanvasRenderingContext2D, coureurs: readonly SillageADessiner[], opacite: number, versEcran: (s_m: number, d_m: number) => { x_px: number; y_px: number },
): void {
  const tranches = tranchesSillage(opacite);
  if (tranches.length === 0) return;
  const portee_m = ASPIRATION.portee_m;
  ctx.save();
  for (const c of coureurs) {
    // un seul contour (les deux bords, de la roue à la portée, sans couture entre tranches), et l'opacité en dégradé le long de l'axe
    const roue_m = c.s_m - ASPIRATION.longueurVelo_m / 2;
    const xMax_m = Math.min(portee_m, roue_m); // pas avant la ligne de départ
    if (xMax_m <= 0) continue;
    const xs = [0, ...tranches.map((t) => t.x1_m).filter((x) => x < xMax_m), xMax_m];
    const gauche = xs.map((x) => versEcran(roue_m - x, axeSillage_m(c, x) + demiLargeurSillage_m(x)));
    const droite = xs.map((x) => versEcran(roue_m - x, axeSillage_m(c, x) - demiLargeurSillage_m(x))).reverse();
    const debut = versEcran(roue_m, axeSillage_m(c, 0)), fin = versEcran(roue_m - portee_m, axeSillage_m(c, portee_m));
    const degrade = ctx.createLinearGradient(debut.x_px, debut.y_px, fin.x_px, fin.y_px);
    degrade.addColorStop(0, `rgba(${COULEUR_SILLAGE}, ${intensiteSillage(0, opacite).toFixed(3)})`);
    for (const t of tranches) degrade.addColorStop(t.x1_m / portee_m, `rgba(${COULEUR_SILLAGE}, ${intensiteSillage(t.x1_m, opacite).toFixed(3)})`);
    ctx.beginPath();
    [...gauche, ...droite].forEach((p, k) => (k === 0 ? ctx.moveTo(p.x_px, p.y_px) : ctx.lineTo(p.x_px, p.y_px)));
    ctx.closePath();
    ctx.fillStyle = degrade;
    ctx.fill();
  }
  ctx.restore();
}

/** L'étiquette d'abri d'un coureur : « abri 38 % », ou rien s'il est au vent (moins de 0,5 %). */
export const etiquetteAbri = (abri_ratio: number): string | null => (abri_ratio >= 0.005 ? `abri ${Math.round(abri_ratio * 100)} %` : null);
