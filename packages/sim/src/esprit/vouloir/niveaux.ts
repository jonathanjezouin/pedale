import type { Cadre, Croyances, Penchant, PlanEffort, Raison, Visee, Volonte } from '../../contrats/index.ts';
import { CONDUITE, EFFORT, LIGNE, VOULOIR } from '../parametres.ts';
import { borner, borneDe, intersecter } from './cadre.ts';
import { irregularite, puissanceMaxDevant, puissancePlanifiee, vitessePlanifiee } from './planification.ts';
import { choisirLigne, flanerie, planifierFreinage, type PlanFreinage } from './conduite.ts';
import { tracerLigne } from './ligne.ts';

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

/** Niveau 1 : objectif de l'étape. Réévalué avec son plan (toutes les 30 s), sur déclencheur ou sur impossibilité remontée. */
export function evaluerObjectif(c: Croyances, cause: string, impossibilite: Raison | null, plan: PlanEffort | null = null, decalagePlan_ratio = 0): Volonte {
  const seuil_w = c.soi.seuilCru_w;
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
        : ['finir', VOULOIR.plafondObjectifNormal_ratio,
           { code: 'rien_a_planifier', explication: 'Il ne me reste rien à parcourir : je n’ai plus d’effort à prévoir.' }, []];
  // Son plan fait partie de l'objectif : la puissance la plus haute qu'il prévoit n'est jamais interdite par son propre cadre (sauf s'il est à bout : il ne force plus).
  const planMax_w = plan && !impossibilite ? puissanceMaxDevant(plan, c.resteAParcourir.position_m, Infinity) * EFFORT.margePlan_ratio : 0;
  return {
    niveau: 'objectif',
    evalueeA_s: c.instant_s,
    but,
    raisons: [raisonDeCause(cause), raison],
    visees: [],
    cadre: [{ grandeur: 'puissanceVisee_w', min: 0, max: Math.max(seuil_w * ratio, planMax_w) }],
    // son premier plan est refait après (1 + décalage) cadences : dans un peloton, chacun à son rythme (UF 3b.5)
    echeance_s: plan ? c.instant_s + EFFORT.cadencePlan_s * (cause === 'premiere_evaluation' ? 1 + decalagePlan_ratio : 1) : null,
    declencheurs,
    impossibilite: null,
  };
}

/**
 * Niveau 2 : intention (minutes). Reçoit le cadre de l'objectif, donne celui de la manœuvre. Normalement : suivre son plan.
 * Si la manœuvre remonte que son explosion est vide alors que son plan veut sortir du seuil, il s'en tient à son seuil jusqu'à sa prochaine réévaluation.
 */
export function evaluerIntention(
  c: Croyances, cadreRecu: Cadre, cause: string, remontee: Raison | null, plan: PlanEffort | null = null,
): Volonte {
  const raisons: Raison[] = [raisonDeCause(cause)];
  const seuil_w = c.soi.seuilCru_w;
  const ici_m = c.resteAParcourir.position_m;
  const cible_m_s = plan ? vitessePlanifiee(plan, ici_m) : c.soi.vitesse_m_s;
  let but: string;
  let plafond_w: number;
  if (remontee?.code === 'explosion_vide') {
    but = 'tenir_mon_seuil';
    plafond_w = seuil_w;
    raisons.push({ code: 'impossibilite_remontee', explication: `La manœuvre ne tient plus (${remontee.explication}) : je m’en tiens à mon seuil (${seuil_w.toFixed(0)} W) le temps de récupérer.` });
  } else if (plan) {
    but = 'suivre_mon_plan';
    plafond_w = Math.max(seuil_w * VOULOIR.plancherCadreIntention_ratio, puissanceMaxDevant(plan, ici_m, EFFORT.horizonCadre_m) * EFFORT.margePlan_ratio);
    raisons.push({
      code: 'suivre_le_plan',
      explication: `Je suis mon plan : ici je compte donner ${puissancePlanifiee(plan, ici_m).toFixed(0)} W et rouler vers ${(cible_m_s * 3.6).toFixed(0)} km/h.`,
    });
  } else {
    but = 'laisser_rouler';
    plafond_w = seuil_w * VOULOIR.plancherCadreIntention_ratio;
    raisons.push({ code: 'sans_plan', explication: 'Je n’ai pas de plan d’effort (il ne me reste rien à parcourir) : je laisse rouler.' });
  }
  // Il ne sort jamais de la chaussée utile : la plus étroite de celles qu'il voit devant, moins sa marge au bord.
  const utile_m = c.routeDevant.length > 0
    ? Math.max(0, Math.min(...c.routeDevant.map((p) => Math.min(p.demiLargeurGauche_m, p.demiLargeurDroite_m))) - CONDUITE.margeBordVoulue_m)
    : null;
  const propre: Cadre = [
    { grandeur: 'puissanceVisee_w', min: 0, max: plafond_w },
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
 * La puissance qu'il demande en suivant son plan : celle du plan un peu devant lui (le temps que la jambe réponde), avec l'irrégularité de son effort,
 * plus une relance s'il roule bien moins vite que son plan ne le prévoit ici et sous la vitesse où il ne veut pas rester planté.
 */
function puissanceDuPlan(c: Croyances, plan: PlanEffort, penchant: Penchant): number {
  const v = c.soi.vitesse_m_s, ici_m = c.resteAParcourir.position_m;
  const prevue_w = puissancePlanifiee(plan, ici_m + EFFORT.anticipationPuissance_s * v) * irregularite(c.instant_s, penchant);
  const vitesseMini_m_s = Math.min(EFFORT.vitesseMiniPlan_m_s, EFFORT.partVitessePlan_ratio * vitessePlanifiee(plan, ici_m));
  return prevue_w + EFFORT.gainRelance_w_par_m_s * Math.max(0, vitesseMini_m_s - v);
}

/** Sa conduite : la ligne qu'il choisit, tracée sur la route qu'il a en tête (UF 3b.3), le freinage qu'elle demande et la position latérale qu'il vise. */
interface Conduite {
  readonly raisonLigne: Raison;
  readonly frein: PlanFreinage;
  readonly positionVisee_m: number;
}
function conduire(c: Croyances, penchant: Penchant): Conduite {
  const { ligne, raison: raisonLigne } = choisirLigne(c);
  const ici_m = c.resteAParcourir.position_m;
  const surLaLigne = tracerLigne(c.routeConnue, ligne); // la médiane est l'axe
  const frein = planifierFreinage(c, (devant_m) => surLaLigne(ici_m + devant_m));
  const devant_m = Math.max(LIGNE.anticipationLateraleMini_m, LIGNE.anticipationLaterale_s * c.soi.vitesse_m_s);
  return { raisonLigne, frein, positionVisee_m: ligne === 'mediane' ? flanerie(c, penchant) : surLaLigne(ici_m + devant_m) };
}

/** Pourquoi il pédale (ou non) ainsi : la cause de la réévaluation, le freinage ou la puissance, la ligne, le cadre qui le borne. */
function raisonsDeLaManoeuvre(cause: string, conduite: Conduite, plan: PlanEffort | null, visee_w: number, plafonne: boolean): Raison[] {
  const { frein } = conduite;
  const raisons: Raison[] = [raisonDeCause(cause)];
  if (frein.decelerationVisee_m_s2 > 0 && frein.contrainte) {
    raisons.push({
      code: 'freinage_virage',
      explication: `Je freine à ${frein.decelerationVisee_m_s2.toFixed(1)} m/s² sans pédaler : je ne dois pas dépasser ${(frein.vitessePermise_m_s * 3.6).toFixed(0)} km/h `
        + `pour aborder, à ${frein.contrainte.devant_m.toFixed(0)} m, un virage où je tiendrai ${(frein.contrainte.vitesseSure_m_s * 3.6).toFixed(0)} km/h (rayon ${frein.contrainte.rayonEffectif_m.toFixed(0)} m sur ma ligne).`,
    });
  } else {
    raisons.push(plan
      ? { code: 'puissance_du_plan', explication: `Je donne la puissance de mon plan : ${visee_w.toFixed(0)} W.` }
      : { code: 'roue_libre', explication: 'Je n’ai plus d’effort à faire : je laisse rouler.' });
  }
  raisons.push(conduite.raisonLigne);
  if (plafonne) raisons.push({ code: 'plafond_du_cadre', explication: 'Ma puissance est bornée par le cadre de mon intention.' });
  return raisons;
}

/**
 * Impossibilité réelle : son plan veut sortir du seuil, son cadre le lui permet, mais il croit son explosion vide (à son plancher) : il ne peut pas tenir
 * ce qu'il veut. Être simplement plafonné par le cadre n'est pas une impossibilité, ni freiner volontairement.
 */
function impossibiliteDeLaManoeuvre(c: Croyances, intention: Volonte, demandee_w: number, freine: boolean, plan: PlanEffort | null): Raison | null {
  const seuil_w = c.soi.seuilCru_w;
  const plafond_w = borneDe(intention.cadre, 'puissanceVisee_w')?.max ?? Infinity;
  const impossible = !freine && plan !== null && demandee_w > seuil_w && plafond_w > seuil_w && c.soi.explosionEstimee_ratio <= EFFORT.plancherExplosion_ratio;
  return impossible
    ? { code: 'explosion_vide', explication: `Mon plan demande ${demandee_w.toFixed(0)} W, au-dessus de mon seuil (${seuil_w.toFixed(0)} W), et mon explosion est vide.` }
    : null;
}

/**
 * Niveau 3 : manœuvre (secondes). Donne la puissance de son plan à l'intérieur du cadre de l'intention, choisit sa ligne et prépare ses virages (UF 3.7) :
 * quand il approche de la vitesse qu'il se permet pour ce qu'il voit devant, il cesse de pédaler et demande une décélération (Agir la traduit en freinage).
 */
export function evaluerManoeuvre(c: Croyances, intention: Volonte, cause: string, penchant: Penchant, plan: PlanEffort | null = null): Volonte {
  const conduite = conduire(c, penchant);
  const freine = conduite.frein.decelerationVisee_m_s2 > 0;
  const demandee_w = freine || !plan ? 0 : puissanceDuPlan(c, plan, penchant);
  const visee_w = borner(demandee_w, 'puissanceVisee_w', intention.cadre);
  const visees: Visee[] = [
    { grandeur: 'puissanceVisee_w', valeur: visee_w },
    { grandeur: 'positionLateraleVisee_m', valeur: borner(conduite.positionVisee_m, 'positionLateraleVisee_m', intention.cadre) },
    { grandeur: 'decelerationVisee_m_s2', valeur: conduite.frein.decelerationVisee_m_s2 },
  ];
  return {
    niveau: 'manoeuvre',
    evalueeA_s: c.instant_s,
    but: freine ? 'freiner_avant_le_virage' : plan ? 'tenir_mon_plan' : 'laisser_rouler',
    raisons: raisonsDeLaManoeuvre(cause, conduite, plan, visee_w, demandee_w > visee_w),
    visees,
    cadre: [],
    echeance_s: c.instant_s, // réévaluée à chaque pas
    declencheurs: [],
    impossibilite: impossibiliteDeLaManoeuvre(c, intention, demandee_w, freine, plan),
  };
}
