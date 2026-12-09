// Banc d'essai : fluidité du mouvement. La simulation avance par pas fixes (0,25 s simulée) ; une image dure ~17 ms. À ×1, il n'y a donc
// un nouveau pas que toutes les 15 images environ, et un coureur dessiné « tel qu'au dernier pas » saute quatre fois par seconde.
// L'affichage interpole entre le pas précédent et le pas courant (architecture.md §5) ; la simulation, elle, n'est pas touchée.

/**
 * Position à dessiner : entre `precedent_m` (avant le dernier pas) et `courant_m` (après), selon la part du pas suivant déjà écoulée
 * (`accumule_s` secondes simulées sur `pas_s`). L'image montre donc l'état un peu en retard (au plus un pas), mais continu :
 * elle ne dépasse jamais l'état simulé et ne prédit rien. À l'arrêt (pause, arrivée) on montre l'état exact.
 */
export function positionAffichee(precedent_m: number, courant_m: number, accumule_s: number, pas_s: number, fige: boolean): number {
  if (fige || !(pas_s > 0)) return courant_m;
  const alpha = Math.min(1, Math.max(0, accumule_s / pas_s));
  return precedent_m + (courant_m - precedent_m) * alpha;
}

/** Au-delà de cet angle entre le vélo et la route (rad, ~23°), on borne : un pas très court ou un écart brusque ne doit pas faire tourner le dessin. */
export const ANGLE_MAX_VELO_RAD = 0.4;

/**
 * Cap du vélo dans le monde (UF 4.1) : celui de la route au point du coureur, plus l'angle de sa trajectoire sur la chaussée, déduit des deux derniers
 * pas (`Δd / Δs`). Ne lit que l'instantané ; ne change rien à la simulation. Sans avance (arrêt, départ) : le cap de la route.
 */
export function capDuVelo(capRoute_rad: number, sPrecedent_m: number, sCourant_m: number, dPrecedent_m: number, dCourant_m: number): number {
  const ds = sCourant_m - sPrecedent_m;
  if (!(ds > 0.05)) return capRoute_rad;
  const angle = Math.atan2(dCourant_m - dPrecedent_m, ds);
  return capRoute_rad + Math.max(-ANGLE_MAX_VELO_RAD, Math.min(ANGLE_MAX_VELO_RAD, angle));
}
