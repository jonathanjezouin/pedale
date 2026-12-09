// Posture du coureur dessiné (UF 4.1) : les signes visibles de l'effort, déduits de ce que l'instantané expose déjà (pente, vitesse, puissance,
// seuil, explosion, fond). L'affichage ne fait que lire la simulation : rien ici n'est renvoyé au coureur.
// Pure et déterministe : mêmes entrées, même posture. La posture précédente est une entrée (hystérésis), pour qu'un coureur qui roule
// à la limite d'un seuil ne change pas de posture à chaque image.
import type { Posture } from './silhouette.ts';

export interface EntreePosture {
  readonly pente_ratio: number;
  readonly vitesse_m_s: number;
  readonly puissance_w: number;
  readonly seuil_w: number;
  readonly explosion_ratio: number;
  readonly fond_ratio: number;
}

/** Seuils d'entrée (et de sortie, plus tolérants) de chaque posture. */
export const SEUILS_POSTURE = {
  /** Écrasé de fatigue : fond presque vide, ou explosion vidée (fin d'étape, après un effort). */
  fondEcrase: 0.2, fondEcraseSortie: 0.25,
  explosionEcrase: 0.08, explosionEcraseSortie: 0.15,
  /** En danseuse : en côte raide, au seuil ou au-dessus. */
  penteDanseuse: 0.06, penteDanseuseSortie: 0.05,
  puissanceDanseuse_ratio: 1.0, puissanceDanseuseSortie_ratio: 0.95,
  /** En bas du cintre : vite (descente, plat rapide). */
  vitesseBasCintre_m_s: 13.9, vitesseBasCintreSortie_m_s: 12.5,
} as const;

/**
 * Posture du moment, par ordre de priorité : écrasé de fatigue, en danseuse, en bas du cintre, sur les cocottes (par défaut).
 * `precedente` : la posture de l'image précédente (aucune : `undefined`) ; elle ne sert qu'à choisir entre seuil d'entrée et de sortie.
 */
export function posture(e: EntreePosture, precedente?: Posture): Posture {
  const S = SEUILS_POSTURE;
  const deja = (p: Posture): boolean => precedente === p;
  const fond = deja('ecrase') ? S.fondEcraseSortie : S.fondEcrase;
  const explo = deja('ecrase') ? S.explosionEcraseSortie : S.explosionEcrase;
  if (e.fond_ratio < fond || e.explosion_ratio < explo) return 'ecrase';
  const pente = deja('danseuse') ? S.penteDanseuseSortie : S.penteDanseuse;
  const puiss = deja('danseuse') ? S.puissanceDanseuseSortie_ratio : S.puissanceDanseuse_ratio;
  if (e.pente_ratio >= pente && e.seuil_w > 0 && e.puissance_w >= puiss * e.seuil_w) return 'danseuse';
  const vite = deja('bas_cintre') ? S.vitesseBasCintreSortie_m_s : S.vitesseBasCintre_m_s;
  if (e.vitesse_m_s >= vite) return 'bas_cintre';
  return 'cocottes';
}
