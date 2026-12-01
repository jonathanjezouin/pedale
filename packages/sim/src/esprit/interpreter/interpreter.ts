import type { Interpreter } from '../../contrats/index.ts';
import { TEMOIN } from '../parametres.ts';
import { croireVirages } from './virages.ts';

/** Étage 2. Le témoin en conclut sa vitesse, sa forme, ce qu'il peut tenir et ce qui reste à faire. */
export const interpreter: Interpreter = (percu, _memoire) => {
  const reserve = percu.corps.fond_ratio;
  return {
    sortie: {
      etage: 'croyances',
      instant_s: percu.instant_s,
      soi: {
        vitesse_m_s: percu.corps.vitesse_m_s,
        fondEstime_ratio: reserve,
        explosionEstimee_ratio: percu.corps.explosion_ratio,
        puissanceSoutenable_w:
          TEMOIN.puissanceSoutenableBase_w *
          (1 - TEMOIN.partReserveSurSoutenable_ratio + TEMOIN.partReserveSurSoutenable_ratio * reserve),
        abriEstime_ratio: 0,
      },
      resteAParcourir: {
        distance_m: percu.distanceArrivee_m,
        tempsEstime_s: percu.distanceArrivee_m / Math.max(percu.corps.vitesse_m_s, 0.1),
      },
      routeDevant: percu.routeDevant,
      virages: croireVirages(percu.routeDevant),
      autres: percu.coureursVisibles.map((c) => ({
        id: c.id,
        ecartDevant_m: c.ecartDevant_m,
        ecartLateral_m: c.ecartLateral_m,
        vitesse_m_s: c.vitesse_m_s,
        fatigueEstimee_ratio: 0,
      })),
    },
    memoire: { dernierInstant_s: percu.instant_s },
    resume: 'Je me crois en forme, je compare ma vitesse à ce que je veux tenir et je repère les virages devant moi.',
    raisons: [
      { code: 'croyances_directes', explication: 'Mes croyances reprennent simplement ce que je perçois.' },
      { code: 'lecture_de_la_route', explication: 'Je lis les virages dans la courbure de la route devant moi.' },
    ],
  };
};
