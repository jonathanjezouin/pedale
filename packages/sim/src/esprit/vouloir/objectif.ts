// L'Objectif (l'étape) passe par la brique « décider » (UF 6.9), à comportement égal à celui de la 0.6.8 : des choix, des règles dures qui en écartent
// (écrites dans la trace), une envie pesée ; et les poids qu'il donne aux envies de l'Intention. Un seul objectif pour tous, finir le plus tôt possible,
// et sa retombée quand l'intention ne tient plus (décision du propriétaire, 2026-12-13) ; les profils (UF 6.10) y ajouteront des choix et des poids.
import type { Arbitrage, ChoixEcarte, Croyances, PlanEffort, ProfilCoureur, Raison, Volonte } from '../../contrats/index.ts';
import { EFFORT, OBJECTIF, PROFILS, VOULOIR } from '../parametres.ts';
import { trace } from './chasse.ts';
import { decider, type Envie } from './decider.ts';
import { pointe_w, raisonDeCause } from './niveaux.ts';
import { puissanceMaxDevant } from './planification.ts';

/** Ce que l'Objectif peut vouloir, dans l'ordre où il le préfère à égalité. */
export type ButObjectif = 'finir_en_force' | 'finir_selon_mon_plan' | 'gagner_au_sprint' | 'gagner_seul' | 'finir' | 'finir_sans_forcer';
const BUTS: readonly ButObjectif[] = ['finir_en_force', 'finir_selon_mon_plan', 'gagner_au_sprint', 'gagner_seul', 'finir', 'finir_sans_forcer'];
/** Les buts d'un profil (UF 6.10) : il ne pense à gagner au sprint ou seul que si son profil l'y porte. */
const AMBITIEUX: Partial<Record<ButObjectif, 'sprint' | 'seul'>> = { gagner_au_sprint: 'sprint', gagner_seul: 'seul' };

/** Un choix de l'Objectif : un but, et la part de son seuil qu'il s'y accorde au plus (les poids qu'il donne aux envies de l'Intention : `OBJECTIF.ponderations`). */
interface ChoixObjectif {
  readonly but: ButObjectif;
  readonly plafond_ratio: number;
}

const LISIBLE: Record<ButObjectif, string> = {
  finir_en_force: 'finir en force',
  finir_selon_mon_plan: 'finir selon mon plan',
  gagner_au_sprint: 'gagner au sprint',
  gagner_seul: 'gagner seul',
  finir: 'finir',
  finir_sans_forcer: 'finir sans forcer',
};
const lisible = (ch: ChoixObjectif): string => LISIBLE[ch.but];

const PLAFOND: Record<ButObjectif, number> = {
  finir_en_force: VOULOIR.plafondObjectifEnForce_ratio,
  finir_selon_mon_plan: VOULOIR.plafondObjectifNormal_ratio,
  gagner_au_sprint: VOULOIR.plafondObjectifNormal_ratio, // en finale : en force (voir `evaluerObjectif`)
  gagner_seul: VOULOIR.plafondObjectifNormal_ratio,
  finir: VOULOIR.plafondObjectifNormal_ratio,
  finir_sans_forcer: VOULOIR.plafondObjectifPrudent_ratio,
};

/** Ce qu'il sait de lui pour choisir son objectif. */
interface Situation {
  readonly arriveeProche: boolean;
  readonly plan: PlanEffort | null;
  readonly impossibilite: Raison | null;
}

/** Les règles dures : elles écartent des choix avant la notation, et disent pourquoi. */
function veto(ch: ChoixObjectif, x: Situation): Raison | null {
  if (x.impossibilite) {
    return ch.but === 'finir_sans_forcer' ? null
      : { code: 'intention_ne_tient_plus', explication: `Mon intention ne tient plus (${x.impossibilite.explication.replace(/\.$/, '')}) : je ne peux plus que finir sans forcer.` };
  }
  if (ch.but === 'finir_sans_forcer') return { code: 'intention_tient', explication: 'Mon intention tient : je n’ai pas à m’économiser.' };
  if (ch.but === 'finir_en_force' && !x.arriveeProche) return { code: 'arrivee_loin', explication: 'L’arrivée est encore loin : je ne force pas encore.' };
  if ((ch.but === 'finir_selon_mon_plan' || AMBITIEUX[ch.but]) && !x.plan) return { code: 'sans_plan', explication: 'Il ne me reste rien à parcourir : je n’ai pas de plan.' };
  if (ch.but === 'finir' && x.plan) return { code: 'un_plan', explication: 'J’ai un plan : je le suis.' };
  return null;
}

/** L'envie de l'Objectif : finir le plus tôt, c'est-à-dire s'accorder le plus de puissance que son état permet (rapportée au cadre de la finale). */
function envies(profil: ProfilCoureur): Envie<ChoixObjectif>[] {
  const ambition = PROFILS[profil].ambition;
  return [
    { nom: 'finir le plus tôt', poids: OBJECTIF.poids.temps, noter: (ch) => Math.min(1, ch.plafond_ratio / VOULOIR.plafondObjectifEnForce_ratio) },
    // jouer ma carte (UF 6.10) : l'ambition de son profil ; seulement s'il en a une (sinon, rien ne change pour lui)
    ...(ambition.sprint > 0 || ambition.seul > 0
      ? [{ nom: 'jouer ma carte', poids: OBJECTIF.poids.ambition, noter: (ch: ChoixObjectif) => { const a = AMBITIEUX[ch.but]; return a ? ambition[a] : 0; } }]
      : []),
  ];
}

const NOM_PROFIL: Record<ProfilCoureur, string> = {
  polyvalent: 'polyvalent', rouleur: 'rouleur', sprinteur: 'sprinteur', grimpeur: 'grimpeur', attaquant: 'attaquant', opportuniste: 'opportuniste',
};

function raisonDeLArbitrage(a: Arbitrage): Raison {
  const notes = (n: Arbitrage['retenu']): string => n.notes.map((x) => `${x.nom} ${x.note_ratio.toFixed(2).replace('.', ',')}`).join(', ');
  const autre = a.autre ? ` plutôt que ${a.autre.choix} (${notes(a.autre)})` : '';
  const ecartes = a.ecartes && a.ecartes.length > 0 ? ` ; écarté : ${a.ecartes.map((e) => `${e.choix} (${e.raison.explication.replace(/\.$/, '')})`).join(' ; ')}` : '';
  return { code: 'arbitrage_objectif', explication: `Je choisis de ${a.retenu.choix} (${notes(a.retenu)})${autre}${ecartes}.` };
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

/** Ce qu'il dit du choix retenu. */
function raisonDuChoix(but: ButObjectif, x: Situation, profil: ProfilCoureur): Raison {
  switch (but) {
    case 'gagner_au_sprint': return { code: 'gagner_au_sprint', explication: `Je suis ${NOM_PROFIL[profil]} : je vise le sprint ; d'ici là, je me ménage et je reste avec les autres. ${explicationPlan(x.plan as PlanEffort).explication}` };
    case 'gagner_seul': return { code: 'gagner_seul', explication: `Je suis ${NOM_PROFIL[profil]} : je veux arriver seul, avant les autres. ${explicationPlan(x.plan as PlanEffort).explication}` };
    case 'finir_sans_forcer': return { code: 'survie', explication: `Mon intention ne tient plus (${(x.impossibilite as Raison).explication}) : je finis sans forcer.` };
    case 'finir_en_force': return { code: 'arrivee_proche', explication: 'L’arrivée est proche : je peux me permettre de forcer.' };
    case 'finir_selon_mon_plan': return explicationPlan(x.plan as PlanEffort);
    case 'finir': return { code: 'rien_a_planifier', explication: 'Il ne me reste rien à parcourir : je n’ai plus d’effort à prévoir.' };
  }
}

/**
 * Niveau 1 : objectif de l'étape. Réévalué avec son plan (toutes les 30 s), sur déclencheur ou sur impossibilité remontée. Ses choix passent par
 * « décider » (UF 6.9) ; il donne à l'Intention son cadre (la puissance qu'il s'accorde) et les poids de ses envies (`ponderations`).
 */
export function evaluerObjectif(
  c: Croyances, cause: string, impossibilite: Raison | null, plan: PlanEffort | null = null, decalagePlan_ratio = 0, profil: ProfilCoureur = 'polyvalent',
): Volonte {
  const ambition = PROFILS[profil].ambition;
  const seuil_w = c.soi.seuilCru_w;
  const x: Situation = { arriveeProche: c.resteAParcourir.distance_m < VOULOIR.seuilFinProche_m, plan, impossibilite };
  const ecartes: ChoixEcarte[] = [];
  const permis: ChoixObjectif[] = [];
  const sprinte = (PROFILS[profil].envies['sprint'] ?? 0) > 0;
  for (const but of BUTS) {
    const a = AMBITIEUX[but];
    if (a && !(ambition[a] > 0)) continue; // (il n'y pense pas)
    // en finale, celui qui joue sa carte force comme les autres
    // (UF 6.15 : en finale, celui qui veut gagner le sprint s'accorde sa pointe ; UF 6.16 : s'il force, pas s'il suit son plan)
    const base_ratio = a && x.arriveeProche ? VOULOIR.plafondObjectifEnForce_ratio : PLAFOND[but];
    const ch: ChoixObjectif = { but, plafond_ratio: sprinte && x.arriveeProche && but !== 'finir_sans_forcer' && but !== 'finir_selon_mon_plan' ? Math.max(base_ratio, pointe_w(c) / seuil_w) : base_ratio };
    const r = veto(ch, x);
    if (r) ecartes.push({ choix: lisible(ch), raison: r });
    else permis.push(ch);
  }
  const d = decider(permis, envies(profil), c.instant_s, null, (a, b) => a.but === b.but, OBJECTIF.stabilite);
  if (!d) throw new Error('objectif : aucun choix permis'); // (les règles dures en laissent toujours un)
  const ch = d.retenu.choix;
  const arbitrage: Arbitrage = { niveau: 'objectif', retenu: trace(d.retenu, lisible), autre: d.autre ? trace(d.autre, lisible) : null, garde: d.garde, ecartes };
  // Son plan fait partie de l'objectif : la puissance la plus haute qu'il prévoit n'est jamais interdite par son propre cadre (sauf s'il est à bout : il ne force plus).
  const planMax_w = plan && !impossibilite ? puissanceMaxDevant(plan, c.resteAParcourir.position_m, Infinity) * EFFORT.margePlan_ratio : 0;
  // les poids de son objectif, et ceux de son profil (UF 6.10)
  const duBut = OBJECTIF.ponderations[ch.but] ?? {}, duProfil = PROFILS[profil].envies;
  const ponderations: Record<string, number> = { ...duBut };
  for (const [k, v] of Object.entries(duProfil)) ponderations[k] = v * (duBut[k] ?? 1);
  return {
    niveau: 'objectif',
    evalueeA_s: c.instant_s,
    but: ch.but,
    raisons: [raisonDeCause(cause), raisonDuChoix(ch.but, x, profil), raisonDeLArbitrage(arbitrage)],
    visees: [],
    cadre: [{ grandeur: 'puissanceVisee_w', min: 0, max: Math.max(seuil_w * ch.plafond_ratio, planMax_w) }],
    // son premier plan est refait après (1 + décalage) cadences : dans un peloton, chacun à son rythme (UF 3b.5)
    echeance_s: plan ? c.instant_s + EFFORT.cadencePlan_s * (cause === 'premiere_evaluation' ? 1 + decalagePlan_ratio : 1) : null,
    declencheurs: ch.but === 'finir_selon_mon_plan' || ch.but === 'finir_sans_forcer' || AMBITIEUX[ch.but] ? ['fin_de_piste_proche'] : [],
    impossibilite: null,
    arbitrage,
    ...(Object.keys(ponderations).length > 0 ? { ponderations } : {}),
  };
}
