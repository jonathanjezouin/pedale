import type { CoureurVisible, Interpreter, ProfilConnu, Raison } from '../../contrats/index.ts';
import { CONDUITE, EFFORT, INTERPRETATION, LECTURE, RELAIS } from '../parametres.ts';
import { abriEstime, deriveCrue } from './abri.ts';
import { croireGroupe } from './carte.ts';
import { croireLaCourse, raisonDeLaCourse } from './course.ts';
import { estimerLesAutres, partagePlusTard, relireLaCourse } from './lecture.ts';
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

/** La charge de ses jambes après `dt_s` à l'intensité `intensite_ratio` (puissance sur son seuil cru) : jamais sous 0 ni au-dessus de 1,5. */
export function chargerJambes(charge_ratio: number, intensite_ratio: number, dt_s: number): number {
  const exces = intensite_ratio - RELAIS.seuilCharge_ratio;
  const variation = exces > 0 ? exces / (1 - RELAIS.seuilCharge_ratio) / RELAIS.tempsCharge_s : -1 / RELAIS.tempsRecuperation_s;
  return Math.min(1.5, Math.max(0, charge_ratio + variation * dt_s));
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
  // le sillage des autres dérive sous le vent de côté (UF 5.12) : il en juge par l'air qu'il sent (sa direction, par rapport à son avancement)
  const derive_ratio = deriveCrue(percu.vent.vitesse_m_s * Math.sin(percu.vent.provenance_rad), percu.vent.vitesse_m_s * Math.cos(percu.vent.provenance_rad));
  const abri = abriEstime(percu.coureursVisibles, derive_ratio);
  // La charge de ses jambes (UF 4.5) : elle monte quand il pédale fort au-dessus d'une part de son seuil, redescend sinon.
  const seuilCru_w = EFFORT.seuil_w * forme;
  const dtLecture_s = memoire.dernierInstant_s === null ? 0 : percu.instant_s - memoire.dernierInstant_s;
  // il mène quand il ne voit personne devant lui à portée (UF 4.5) : depuis quand ?
  const quelqunDevant = percu.coureursVisibles.some((c) => c.ecartDevant_m > 0 && c.ecartDevant_m <= RELAIS.porteeEnTete_m);
  const enTeteDepuis_s = quelqunDevant ? null : memoire.enTeteDepuis_s ?? percu.instant_s;
  const chargeJambes_ratio = chargerJambes(memoire.chargeJambes_ratio, percu.corps.puissanceDelivree_w / seuilCru_w, dtLecture_s);
  // la chaussée qu'il s'autorise là où il est (UF 5.2 : il ne cherche pas de place au bord)
  const ici = percu.routeDevant[0];
  const utile_m = ici ? Math.max(0, Math.min(ici.demiLargeurGauche_m, ici.demiLargeurDroite_m) - CONDUITE.margeBordVoulue_m) : Infinity;
  const autres = percu.coureursVisibles.map((c) => {
    const avant = memoire.autresVus.find((x) => x.id === c.id);
    return {
      id: c.id,
      ecartDevant_m: c.ecartDevant_m,
      ecartLateral_m: c.ecartLateral_m,
      vitesse_m_s: c.vitesse_m_s,
      acceleration_m_s2: avant && dtLecture_s > 0 ? (c.vitesse_m_s - avant.vitesse_m_s) / dtLecture_s : 0,
      signeDePasser: c.signeDePasser ?? false,
      fatigueEstimee_ratio: 0,
      ...(c.peine !== undefined && { peine: c.peine }),
    };
  });
  // son groupe, la carte de chaleur autour de lui et les à-coups qu'il ressent (UF 5.9)
  const accelerationSoi_m_s2 = memoire.vitessePrecedente_m_s !== null && dtLecture_s > 0 ? (percu.corps.vitesse_m_s - memoire.vitessePrecedente_m_s) / dtLecture_s : 0;
  const { groupe, acoups_m_s2 } = croireGroupe(autres, percu.corps.vitesse_m_s, accelerationSoi_m_s2, memoire.acoups_m_s2, dtLecture_s, percu.position.d_m, utile_m, derive_ratio);
  // il relit la course à sa cadence (UF 6.2) : ce qu'il retient de chacun, et ce qu'il en conclut ; entre deux lectures, il garde ce qu'il en a conclu
  const ventDeFace_m_s = percu.vent.vitesse_m_s * Math.cos(percu.vent.provenance_rad) - percu.corps.vitesse_m_s;
  const ventDeTravers_m_s = percu.vent.vitesse_m_s * Math.sin(percu.vent.provenance_rad);
  const relire = memoire.prochaineLecture_s === undefined || percu.instant_s >= memoire.prochaineLecture_s - 1e-9;
  const course = relire
    ? relireLaCourse(memoire.course ?? [], {
      instant_s: percu.instant_s, autres, membres: groupe?.membres ?? [], allureGroupe_m_s: groupe?.allure_m_s ?? percu.corps.vitesse_m_s, seuil_w: seuilCru_w,
      routeDevant: percu.routeDevant, ventDeFace_m_s, ventDeTravers_m_s, derive_ratio,
      // (UF 6.11) il force : en tête de son groupe, en côte, au-dessus de son seuil
      jeForce: percu.corps.puissanceDelivree_w >= LECTURE.forceVue_ratio * seuilCru_w && (percu.routeDevant[0]?.pente_ratio ?? 0) >= LECTURE.cote_ratio
        && groupe !== null && groupe.devant_n === 0,
    })
    : memoire.course ?? [];
  const lecture = relire ? estimerLesAutres(course, percu.instant_s) : memoire.lecture ?? [];
  // ce qu'il a donné ces dernières minutes (UF 6.5), relu avec la course : en tête de son groupe (personne de son groupe devant lui), ou dans son groupe
  const dtPartage_s = memoire.partage ? percu.instant_s - memoire.partage.instant_s : 0;
  const partage = relire
    ? { ...partagePlusTard(memoire.partage, dtPartage_s, groupe !== null && groupe.devant_n === 0, groupe !== null), instant_s: percu.instant_s }
    : memoire.partage;
  // la course en direct (UF 6.17) : tous les groupes, et leurs écarts au sien
  const enDirect = croireLaCourse(percu.course);
  // l'abri qu'il a eu ces dernières minutes (UF 6.3), lissé ; à sa première lecture, celui qu'il a
  const abriVecu_ratio = memoire.abriVecu_ratio === undefined ? abri.abri_ratio
    : memoire.abriVecu_ratio + (abri.abri_ratio - memoire.abriVecu_ratio) * (1 - Math.exp(-dtLecture_s / INTERPRETATION.abriVecu_s));
  return {
    sortie: {
      etage: 'croyances',
      instant_s: percu.instant_s,
      soi: {
        vitesse_m_s: percu.corps.vitesse_m_s,
        fondEstime_ratio: reserve,
        forceEstimee_ratio: percu.corps.force_ratio,
        seuilCru_w,
        fondMaxCru_j: EFFORT.fondMax_j * forme * (memoire.aptitudeFond_ratio ?? 1),
        forceMaxCru_j: EFFORT.forceMax_j * forme * (memoire.aptitudeForce_ratio ?? 1),
        puissanceMaxCrue_w: EFFORT.puissanceMax_w * forme * (memoire.aptitudeSprint_ratio ?? 1),
        abriEstime_ratio: abri.abri_ratio,
        abriVecu_ratio,
        decalage_m: percu.position.d_m,
        chargeJambes_ratio,
        enTeteDepuis_s: enTeteDepuis_s === null ? 0 : percu.instant_s - enTeteDepuis_s,
        // l'air qu'il sent, c'est le vent composé avec son avancement : le vent lui-même, c'est ce qu'il sent moins sa vitesse (UF 5.2)
        ventDeFace_m_s,
        ventDeTravers_m_s,
        deriveSillage_ratio: derive_ratio,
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
      autres,
      groupe,
      lecture,
      ...(partage ? { partage: { tete_s: partage.tete_s, groupe_s: partage.groupe_s } } : {}),
      ...(enDirect ? { course: enDirect } : {}),
    },
    memoire: {
      ...memoire, dernierInstant_s: percu.instant_s, parcours: reconnu, parcoursCru: reconnu === null ? parcours : null, routeConnue,
      autresVus: percu.coureursVisibles.map((c) => ({ id: c.id, vitesse_m_s: c.vitesse_m_s })),
      chargeJambes_ratio,
      enTeteDepuis_s,
      vitessePrecedente_m_s: percu.corps.vitesse_m_s,
      acoups_m_s2,
      course,
      prochaineLecture_s: relire ? percu.instant_s + LECTURE.cadence_s : memoire.prochaineLecture_s,
      lecture,
      abriVecu_ratio,
      ...(partage ? { partage } : {}),
    },
    resume: 'Je me crois en forme, je compare ma vitesse à ce que je veux tenir et je repère les virages devant moi.',
    raisons: [
      { code: 'croyances_directes', explication: 'Mes croyances reprennent simplement ce que je perçois.' },
      { code: 'lecture_de_la_route', explication: 'Je lis les virages dans la courbure de la route devant moi.' },
      reconnu
        ? { code: 'reste_a_parcourir', explication: `Je connais le parcours : je me crois à ${(percu.position.s_m / 1000).toFixed(1)} km et l'arrivée à ${((percu.position.s_m + resteCru_m) / 1000).toFixed(1)} km.` }
        : { code: 'parcours_cru_plat', explication: `Je ne connais pas le parcours : je le crois plat jusqu'à l'arrivée, à ${((percu.position.s_m + resteCru_m) / 1000).toFixed(1)} km.` },
      autresVus(percu.coureursVisibles),
      ...(enDirect ? [raisonDeLaCourse(enDirect)] : []),
      abri.roue
        ? { code: 'abri', explication: abri.ecartRoues_m < 0
          ? `Je suis abrité à la hanche de ${abri.roue.id}, décalé, nos roues se chevauchent : environ ${Math.round(abri.abri_ratio * 100)} % d'air en moins.`
          : `Je suis abrité dans la roue de ${abri.roue.id}, ${abri.ecartRoues_m.toFixed(1).replace('.', ',')} m entre nos roues : environ ${Math.round(abri.abri_ratio * 100)} % d'air en moins.` }
        : { code: 'au_vent', explication: 'Je suis au vent : personne ne m\'abrite.' },
    ],
  };
};
