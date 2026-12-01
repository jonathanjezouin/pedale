import type { EtatMonde } from './etat.ts';
import type { Etape } from './etape.ts';
import { COUREUR_TEMOIN, PHYSIQUE, VENT_CALME } from './parametres.ts';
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
        vitesseLaterale_m_s: 0,
        limiteVirage_m_s: PHYSIQUE.vitesseMax_m_s,
        ralentiParSecurite_m_s: 0,
        fond_j: COUREUR_TEMOIN.fond_j,
        fondMax_j: COUREUR_TEMOIN.fond_j,
        explosion_j: COUREUR_TEMOIN.explosion_j,
        explosionMax_j: COUREUR_TEMOIN.explosion_j,
        travail_j: 0,
        masse_kg: COUREUR_TEMOIN.masseAvecVelo_kg,
        puissanceMax_w: COUREUR_TEMOIN.puissanceMax_w,
        seuil_w: COUREUR_TEMOIN.seuil_w,
        sensibiliteFond_ratio: COUREUR_TEMOIN.sensibiliteFond_ratio,
      },
    ],
  };
}
