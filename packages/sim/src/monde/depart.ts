import type { EtatMonde } from './etat.ts';
import type { Etape } from './etape.ts';
import { COUREUR_REFERENCE, PHYSIQUE, VENT_CALME } from './parametres.ts';
import { reconnaitreProfil } from './reconnaissance.ts';
import type { VentReel } from './vent.ts';

/**
 * Monde de départ : le coureur de référence à l'arrêt, au départ de l'étape donnée ; `reconnue` : il a reconnu le profil de l'étape (cas normal).
 * `nombre` : autant de coureurs de référence identiques, côte à côte sur la ligne (« coureur », « coureur-2 »…), le même profil reconnu pour tous (UF 3b.5 :
 * mesure du coût d'un peloton ; ils ne se voient pas encore les uns les autres).
 */
export function creerMonde(etape: Etape, vent: VentReel = VENT_CALME, reconnue = true, nombre = 1): EtatMonde {
  const profil = reconnue ? reconnaitreProfil(etape) : null;
  return {
    instant_s: 0,
    etape,
    vent,
    coureurs: Array.from({ length: nombre }, (_, i) => ({
      id: i === 0 ? 'coureur' : `coureur-${i + 1}`,
      position: { s_m: 0, d_m: 0, capRelatif_rad: 0 },
      vitesse_m_s: 0,
      puissanceDelivree_w: 0,
      vitesseLaterale_m_s: 0,
      limiteVirage_m_s: PHYSIQUE.vitesseMax_m_s,
      ralentiParSecurite_m_s: 0,
      fond_j: COUREUR_REFERENCE.fond_j,
      fondMax_j: COUREUR_REFERENCE.fond_j,
      explosion_j: COUREUR_REFERENCE.explosion_j,
      explosionMax_j: COUREUR_REFERENCE.explosion_j,
      travail_j: 0,
      parcoursReconnu: profil,
      masse_kg: COUREUR_REFERENCE.masseAvecVelo_kg,
      puissanceMax_w: COUREUR_REFERENCE.puissanceMax_w,
      seuil_w: COUREUR_REFERENCE.seuil_w,
      sensibiliteFond_ratio: COUREUR_REFERENCE.sensibiliteFond_ratio,
    })),
  };
}
