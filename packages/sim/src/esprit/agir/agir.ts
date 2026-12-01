import type { Agir, GrandeurCadree, Volontes } from '../../contrats/index.ts';
import { CONDUITE } from '../parametres.ts';

const viseeDe = (v: Volontes, grandeur: GrandeurCadree, parDefaut: number): number =>
  v.manoeuvre.visees.find((x) => x.grandeur === grandeur)?.valeur ?? parDefaut;

/** Étage 4 : traduit la Manœuvre en Commandes. Ne décide rien de nouveau. Une décélération voulue devient un freinage, d'après ce qu'il croit que ses freins donnent. */
export const agir: Agir = (volontes, _memoire) => {
  const puissanceVisee_w = viseeDe(volontes, 'puissanceVisee_w', 0);
  const decelerationVisee_m_s2 = viseeDe(volontes, 'decelerationVisee_m_s2', 0);
  const freinage_ratio = Math.min(1, Math.max(0, decelerationVisee_m_s2 / CONDUITE.freinageMaxCorps_m_s2));
  return {
    sortie: {
      etage: 'commandes',
      instant_s: volontes.instant_s,
      puissanceVisee_w,
      positionLateraleVisee_m: viseeDe(volontes, 'positionLateraleVisee_m', 0),
      freinage_ratio,
    },
    memoire: { dernierInstant_s: volontes.instant_s },
    resume: freinage_ratio > 0 ? `Je freine à ${(freinage_ratio * 100).toFixed(0)} %.` : `Je pédale à ${puissanceVisee_w.toFixed(0)} W.`,
    raisons: [
      { code: 'traduction_manoeuvre', explication: freinage_ratio > 0 ? 'Je traduis ma manœuvre en freinage (et je ne pédale pas).' : 'Je traduis ma manœuvre en effort sur les pédales.' },
    ],
  };
};
