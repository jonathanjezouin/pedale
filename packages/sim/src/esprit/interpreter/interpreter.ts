import type { CoureurVisible, Interpreter, ProfilConnu, Raison } from '../../contrats/index.ts';
import { EFFORT } from '../parametres.ts';
import { abriEstime } from './abri.ts';
import { retenirRoute } from './route.ts';
import { croireVirages } from './virages.ts';

/** Un parcours qu'il ne connaît pas, il le croit plat : de là où il est jusqu'à l'arrivée, par tronçons de son plan. */
function parcoursCruPlat(depart_m: number, reste_m: number): ProfilConnu {
  const longueur_m = depart_m + reste_m;
  return { pas_m: EFFORT.pasTroncon_m, longueur_m, pente_ratio: new Array<number>(Math.ceil(longueur_m / EFFORT.pasTroncon_m)).fill(0) };
}

const distanceLisible = (x_m: number): string => `${Math.round(Math.abs(x_m))} m`;

/** Raison lisible : les coureurs qu'il voit (UF 4.2) ; il ne s'en sert pas encore pour décider. */
function autresVus(autres: readonly CoureurVisible[]): Raison {
  if (autres.length === 0) return { code: 'personne_en_vue', explication: 'Je ne vois aucun autre coureur.' };
  const proche = autres.reduce((a, b) => (Math.abs(b.ecartDevant_m) < Math.abs(a.ecartDevant_m) ? b : a));
  const ou = proche.ecartDevant_m >= 0 ? `${distanceLisible(proche.ecartDevant_m)} devant moi` : `${distanceLisible(proche.ecartDevant_m)} derrière moi`;
  const vitesse = `${(proche.vitesse_m_s * 3.6).toFixed(0)} km/h`;
  return {
    code: 'autres_en_vue',
    explication: autres.length === 1 ? `Je vois un coureur, ${ou}, à ${vitesse}.` : `Je vois ${autres.length} coureurs ; le plus proche est ${ou}, à ${vitesse}.`,
  };
}

/** Étage 2. Le coureur en conclut sa vitesse, sa forme, ce qu'il peut tenir et ce qui reste à faire. */
export const interpreter: Interpreter = (percu, memoire) => {
  const reserve = percu.corps.fond_ratio;
  // Le parcours : celui qu'il a reconnu (il le garde à sa première lecture), ou, s'il ne le connaît pas, plat (il se le figure une fois et le garde).
  const reconnu = memoire.parcours ?? percu.parcoursReconnu;
  const parcours = reconnu ?? memoire.parcoursCru ?? parcoursCruPlat(percu.position.s_m, percu.distanceArrivee_m);
  // Ce qui lui reste, tel qu'il le croit : la vraie distance, déformée par son erreur d'estimation. Il se repère sur le parcours à l'odomètre (juste).
  const resteCru_m = percu.distanceArrivee_m * (1 + memoire.biaisReste_ratio);
  const routeConnue = retenirRoute(memoire.routeConnue, percu);
  // Ce qu'il croit de son corps : son modèle de lui, à sa forme (qu'il connaît), déformé par son appréciation (UF 3.8, 4.2).
  const forme = (1 + memoire.forme_ratio) * (1 + memoire.appreciationForme_ratio);
  const abri = abriEstime(percu.coureursVisibles);
  return {
    sortie: {
      etage: 'croyances',
      instant_s: percu.instant_s,
      soi: {
        vitesse_m_s: percu.corps.vitesse_m_s,
        fondEstime_ratio: reserve,
        explosionEstimee_ratio: percu.corps.explosion_ratio,
        seuilCru_w: EFFORT.seuil_w * forme,
        fondMaxCru_j: EFFORT.fondMax_j * forme,
        explosionMaxCru_j: EFFORT.explosionMax_j * forme,
        abriEstime_ratio: abri.abri_ratio,
        decalage_m: percu.position.d_m,
      },
      resteAParcourir: {
        distance_m: resteCru_m,
        tempsEstime_s: resteCru_m / Math.max(percu.corps.vitesse_m_s, 0.1),
        profil: parcours,
        position_m: percu.position.s_m,
        finCrue_m: percu.position.s_m + resteCru_m,
      },
      routeDevant: percu.routeDevant,
      routeConnue,
      virages: croireVirages(percu.routeDevant),
      autres: percu.coureursVisibles.map((c) => {
        const avant = memoire.autresVus.find((x) => x.id === c.id);
        const dt_s = memoire.dernierInstant_s === null ? 0 : percu.instant_s - memoire.dernierInstant_s;
        return {
          id: c.id,
          ecartDevant_m: c.ecartDevant_m,
          ecartLateral_m: c.ecartLateral_m,
          vitesse_m_s: c.vitesse_m_s,
          acceleration_m_s2: avant && dt_s > 0 ? (c.vitesse_m_s - avant.vitesse_m_s) / dt_s : 0,
          fatigueEstimee_ratio: 0,
        };
      }),
    },
    memoire: {
      ...memoire, dernierInstant_s: percu.instant_s, parcours: reconnu, parcoursCru: reconnu === null ? parcours : null, routeConnue,
      autresVus: percu.coureursVisibles.map((c) => ({ id: c.id, vitesse_m_s: c.vitesse_m_s })),
    },
    resume: 'Je me crois en forme, je compare ma vitesse à ce que je veux tenir et je repère les virages devant moi.',
    raisons: [
      { code: 'croyances_directes', explication: 'Mes croyances reprennent simplement ce que je perçois.' },
      { code: 'lecture_de_la_route', explication: 'Je lis les virages dans la courbure de la route devant moi.' },
      reconnu
        ? { code: 'reste_a_parcourir', explication: `Je connais le parcours : je me crois à ${(percu.position.s_m / 1000).toFixed(1)} km et l'arrivée à ${((percu.position.s_m + resteCru_m) / 1000).toFixed(1)} km.` }
        : { code: 'parcours_cru_plat', explication: `Je ne connais pas le parcours : je le crois plat jusqu'à l'arrivée, à ${((percu.position.s_m + resteCru_m) / 1000).toFixed(1)} km.` },
      autresVus(percu.coureursVisibles),
      abri.roue
        ? { code: 'abri', explication: `Je suis abrité dans la roue de ${abri.roue.id}, ${abri.ecartRoues_m.toFixed(1).replace('.', ',')} m entre nos roues : environ ${Math.round(abri.abri_ratio * 100)} % d'air en moins.` }
        : { code: 'au_vent', explication: 'Je suis au vent : personne ne m\'abrite.' },
    ],
  };
};
