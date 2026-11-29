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
