import type { EtatMonde } from './etat.ts';
import type { Etape } from './etape.ts';
import { COUREUR_TEMOIN, VENT_CALME } from './parametres.ts';
import type { VentReel } from './vent.ts';

/** Monde de départ : le coureur témoin à l'arrêt, au départ de l'étape donnée. */
export function creerMondeTemoin(etape: Etape, vent: VentReel = VENT_CALME): EtatMonde {
  return {
    instant_s: 0,
    etape,
    vent,
    coureurs: [
      {
        id: 'temoin',
        position: { s_m: 0, d_m: 0, capRelatif_rad: 0 },
        vitesse_m_s: 0,
        puissanceDelivree_w: 0,
        energieLongue_j: COUREUR_TEMOIN.energieLongue_j,
        energieLongueMax_j: COUREUR_TEMOIN.energieLongue_j,
        energieCourte_j: COUREUR_TEMOIN.energieCourte_j,
        energieCourteMax_j: COUREUR_TEMOIN.energieCourte_j,
        masse_kg: COUREUR_TEMOIN.masseAvecVelo_kg,
        puissanceMax_w: COUREUR_TEMOIN.puissanceMax_w,
      },
    ],
  };
}
