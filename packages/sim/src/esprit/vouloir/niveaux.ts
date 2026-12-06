import type { Cadre, Croyances, Penchant, PlanEffort, Raison, Visee, Volonte } from '../../contrats/index.ts';
import { CONDUITE, EFFORT, LIGNE, TEMOIN, VOULOIR } from '../parametres.ts';
import { borner, borneDe, intersecter } from './cadre.ts';
import { irregularite, puissanceMaxDevant, puissancePlanifiee, vitessePlanifiee } from './planification.ts';
import { choisirLigne, decalageDeLaLigne, flanerie, planifierFreinage } from './conduite.ts';

const EXPLICATION_CAUSE: Record<string, string> = {
  premiere_evaluation: 'Première évaluation de ce niveau.',
  echeance: 'Mon échéance est atteinte.',
  cadre_modifie: 'Le cadre reçu du niveau supérieur a changé.',
  impossibilite_remontee: 'Le niveau en dessous ne peut plus tenir son cadre.',
};

/** Première raison de chaque niveau réévalué : POURQUOI il se réévalue maintenant. */
export function raisonDeCause(cause: string): Raison {
  const explication = cause.startsWith('declencheur:')
    ? `L'événement « ${cause.slice('declencheur:'.length)} » vient d'apparaître.`
    : (EXPLICATION_CAUSE[cause] ?? cause);
  return { code: `reevaluation:${cause}`, explication };
}

/** Ce qu'il dit de son plan quand il le refait. */
function explicationPlan(plan: PlanEffort): Raison {
  const min = Math.round(plan.tempsRestant_s / 60);
  return {
    code: 'plan_effort',
    explication: plan.prixDuFond_ratio === 0
      ? `Je connais le parcours : je mets mon effort là où il rapporte, plus fort dans les côtes, je récupère dans les descentes ; mon fond ne me limite pas. Je compte finir en ${min} min.`
      : `Je connais le parcours : je mets mon effort là où il rapporte, plus fort dans les côtes, je récupère dans les descentes, et je dois économiser mon fond. Je compte finir en ${min} min.`,
  };
}

/** Niveau 1 : objectif de l'étape. Rarement réévalué (déclencheur seulement). */
export function evaluerObjectif(c: Croyances, cause: string, impossibilite: Raison | null, plan: PlanEffort | null = null): Volonte {
  const soutenable = c.soi.puissanceSoutenable_w;
  const enForce = c.resteAParcourir.distance_m < VOULOIR.seuilFinProche_m;
  const [but, ratio, raison, declencheurs]: [string, number, Raison, string[]] = impossibilite
    ? ['finir_sans_forcer', VOULOIR.plafondObjectifPrudent_ratio,
       { code: 'survie', explication: `Mon intention ne tient plus (${impossibilite.explication}) : je finis sans forcer.` },
       ['fin_de_piste_proche']]
    : enForce
      ? ['finir_en_force', VOULOIR.plafondObjectifEnForce_ratio,
         { code: 'arrivee_proche', explication: 'L’arrivée est proche : je peux me permettre de forcer.' }, []]
      : plan
        ? ['finir_selon_mon_plan', VOULOIR.plafondObjectifNormal_ratio, explicationPlan(plan), ['fin_de_piste_proche']]
        : ['finir_la_piste', VOULOIR.plafondObjectifNormal_ratio,
           { code: 'consigne_unique', explication: 'Je n’ai qu’une chose à faire : avancer jusqu’au bout.' },
           ['fin_de_piste_proche']];
  // Son plan fait partie de l'objectif : la puissance la plus haute qu'il prévoit n'est jamais interdite par son propre cadre (sauf s'il est à bout : il ne force plus).
  const planMax_w = plan && !impossibilite ? puissanceMaxDevant(plan, c.resteAParcourir.position_m, Infinity) * EFFORT.margePlan_ratio : 0;
  return {
    niveau: 'objectif',
    evalueeA_s: c.instant_s,
    but,
    raisons: [raisonDeCause(cause), raison],
    visees: [],
    cadre: [{ grandeur: 'puissanceVisee_w', min: 0, max: Math.max(soutenable * ratio, planMax_w) }],
    echeance_s: plan ? c.instant_s + EFFORT.cadencePlan_s : null,
    declencheurs,
    impossibilite: null,
  };
}

/** Niveau 2 : intention (minutes). Reçoit le cadre de l'objectif, donne celui de la manœuvre. */
export function evaluerIntention(
  c: Croyances, cadreRecu: Cadre, cause: string, remontee: Raison | null, plan: PlanEffort | null = null,
): Volonte {
  const raisons: Raison[] = [raisonDeCause(cause)];
  let cible_m_s: number = TEMOIN.vitesseCible_m_s;
  let but = 'tenir_la_vitesse_cible';
  if (remontee?.code === 'cadre_puissance_atteint') {
    cible_m_s = c.soi.vitesse_m_s;
    but = 'tenir_la_vitesse_acceptee';
    raisons.push({
      code: 'impossibilite_remontee',
      explication: `La manœuvre ne tient plus (${remontee.explication}) : j’accepte de rouler à ${(cible_m_s * 3.6).toFixed(0)} km/h.`,
    });
  } else if (plan) {
    cible_m_s = vitessePlanifiee(plan, c.resteAParcourir.position_m);
    but = 'suivre_mon_plan';
    raisons.push({
      code: 'suivre_le_plan',
      explication: `Je suis mon plan : ici je compte donner ${puissancePlanifiee(plan, c.resteAParcourir.position_m).toFixed(0)} W et rouler vers ${(cible_m_s * 3.6).toFixed(0)} km/h.`,
    });
  } else {
    raisons.push({
      code: 'vitesse_cible',
      explication: `Je veux rouler autour de ${(cible_m_s * 3.6).toFixed(0)} km/h sans dépasser ma puissance soutenable de plus de 15 %.`,
    });
  }
  // Il ne sort jamais de la chaussée utile : la plus étroite de celles qu'il voit devant, moins sa marge au bord.
  const utile_m = c.routeDevant.length > 0
    ? Math.max(0, Math.min(...c.routeDevant.map((p) => Math.min(p.demiLargeurGauche_m, p.demiLargeurDroite_m))) - CONDUITE.margeBordVoulue_m)
    : null;
  const propre: Cadre = [
    { grandeur: 'puissanceVisee_w', min: 0, max: Math.max(c.soi.puissanceSoutenable_w * TEMOIN.margeCadrePuissance_ratio, plan && !remontee ? puissanceMaxDevant(plan, c.resteAParcourir.position_m, EFFORT.horizonCadre_m) * EFFORT.margePlan_ratio : 0) },
    ...(utile_m === null ? [] : [{ grandeur: 'positionLateraleVisee_m' as const, min: -utile_m, max: utile_m }]),
  ];
  const vide = c.soi.fondEstime_ratio <= VOULOIR.seuilReserveVide_ratio;
  return {
    niveau: 'intention',
    evalueeA_s: c.instant_s,
    but,
    raisons,
    visees: [{ grandeur: 'vitesseVisee_m_s', valeur: cible_m_s }],
    cadre: intersecter(cadreRecu, propre),
    echeance_s: c.instant_s + VOULOIR.cadenceIntention_s,
    declencheurs: ['reserve_basse'],
    impossibilite: vide
      ? { code: 'reserve_vide', explication: 'Ma réserve est vide : je ne peux plus tenir de vitesse.' }
      : null,
  };
}

/**
 * Niveau 3 : manœuvre (secondes). Cherche la bonne puissance à l'intérieur du cadre de l'intention, choisit sa ligne et prépare ses virages (UF 3.7) :
 * quand il approche de la vitesse qu'il se permet pour ce qu'il voit devant, il cesse de pédaler et demande une décélération (Agir la traduit en freinage).
 */
export function evaluerManoeuvre(c: Croyances, intention: Volonte, cause: string, penchant: Penchant, plan: PlanEffort | null = null): Volonte {
  const cible_m_s = intention.visees.find((x) => x.grandeur === 'vitesseVisee_m_s')?.valeur ?? TEMOIN.vitesseCible_m_s;
  const v = c.soi.vitesse_m_s;
  const { ligne, raison: raisonLigne } = choisirLigne(c);
  const frein = planifierFreinage(c, ligne);
  const freine = frein.decelerationVisee_m_s2 > 0;
  const suitLePlan = plan !== null && intention.but === 'suivre_mon_plan';
  const demandee_w = freine ? 0 : suitLePlan ? puissancePlanifiee(plan, c.resteAParcourir.position_m + EFFORT.anticipationPuissance_s * v) * irregularite(c.instant_s, penchant) + TEMOIN.gainPuissance_w_par_m_s * Math.max(0, Math.min(EFFORT.vitesseMiniPlan_m_s, EFFORT.partVitessePlan_ratio * vitessePlanifiee(plan, c.resteAParcourir.position_m)) - v) : TEMOIN.puissanceEntretien_w + TEMOIN.gainPuissance_w_par_m_s * (cible_m_s - v);
  const visee_w = borner(demandee_w, 'puissanceVisee_w', intention.cadre);
  const tropLent = !freine && !suitLePlan && v < cible_m_s - TEMOIN.toleranceVitesse_m_s;
  const plafonne = demandee_w > visee_w;

  const raisons: Raison[] = [raisonDeCause(cause)];
  if (freine && frein.contrainte) {
    raisons.push({
      code: 'freinage_virage',
      explication: `Je freine à ${frein.decelerationVisee_m_s2.toFixed(1)} m/s² sans pédaler : je ne dois pas dépasser ${(frein.vitessePermise_m_s * 3.6).toFixed(0)} km/h `
        + `pour aborder, à ${frein.contrainte.devant_m.toFixed(0)} m, un virage où je tiendrai ${(frein.contrainte.vitesseSure_m_s * 3.6).toFixed(0)} km/h (rayon ${frein.contrainte.rayonEffectif_m.toFixed(0)} m sur ma ligne).`,
    });
  } else {
    raisons.push(suitLePlan
      ? { code: 'puissance_du_plan', explication: `Je donne la puissance de mon plan : ${visee_w.toFixed(0)} W.` }
      : tropLent
        ? { code: 'trop_lent', explication: 'Je suis plus lent que ma vitesse visée : j’augmente ma puissance.' }
        : { code: 'vitesse_ok', explication: 'Ma vitesse est proche de la vitesse visée : j’entretiens.' });
  }
  raisons.push(raisonLigne);
  if (plafonne) raisons.push({ code: 'plafond_du_cadre', explication: 'Ma puissance est bornée par le cadre de mon intention.' });

  const devant_m = Math.max(LIGNE.anticipationLateraleMini_m, LIGNE.anticipationLaterale_s * v);
  const visees: Visee[] = [
    { grandeur: 'puissanceVisee_w', valeur: visee_w },
    { grandeur: 'positionLateraleVisee_m', valeur: borner(ligne === 'mediane' ? flanerie(c, penchant) : decalageDeLaLigne(c.routeDevant, ligne, devant_m), 'positionLateraleVisee_m', intention.cadre) },
    { grandeur: 'decelerationVisee_m_s2', valeur: frein.decelerationVisee_m_s2 },
  ];
  // Impossibilité réelle : le cadre ne laisse pas même la puissance qui TIENT la vitesse visée.
  // (Demander plus que le plafond pour accélérer, c'est normal : on est simplement plafonné. Et freiner volontairement n'est pas une impossibilité.)
  const plafond_w = borneDe(intention.cadre, 'puissanceVisee_w')?.max ?? Infinity;
  const impossible = tropLent && plafond_w < TEMOIN.puissanceEntretien_w;
  return {
    niveau: 'manoeuvre',
    evalueeA_s: c.instant_s,
    but: freine ? 'freiner_avant_le_virage' : tropLent ? 'accelerer' : suitLePlan ? 'tenir_mon_plan' : 'entretenir',
    raisons,
    visees,
    cadre: [],
    echeance_s: c.instant_s, // réévaluée à chaque pas
    declencheurs: [],
    impossibilite: impossible
      ? {
          code: 'cadre_puissance_atteint',
          explication: `Mon cadre (${plafond_w.toFixed(0)} W) ne suffit pas à tenir ${(cible_m_s * 3.6).toFixed(0)} km/h (${TEMOIN.puissanceEntretien_w} W).`,
        }
      : null,
  };
}
