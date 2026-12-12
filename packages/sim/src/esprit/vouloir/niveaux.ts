import type { Arbitrage, Cadre, CoureurId, Croyances, Penchant, PlaceChoisie, PlanEffort, Raison, RelaisCede, RoueTenue, Visee, Volonte } from '../../contrats/index.ts';
import { ABRI, CONDUITE, EFFORT, ENVIES, LIGNE, PLACE, RELAIS, ROUE, VOULOIR } from '../parametres.ts';
import { borner, borneDe, intersecter } from './cadre.ts';
import { besoinDeForce, irregularite, puissanceMaxDevant, puissanceNecessaire, puissancePlanifiee, vitesseEquilibre, vitessePlanifiee } from './planification.ts';
import { choisirLigne, flanerie, planifierFreinage, type PlanFreinage } from './conduite.ts';
import { tracerLigne } from './ligne.ts';
import { deciderManoeuvre, plafondDe, prevoir, situation, type ChoixManoeuvre } from './place.ts';
import { aPasser, cederLeRelais, cibleAChasser, passer, choisirRoue, cotePassage, decalageLeLongDeLaFile, ecartRoues_m, raisonPassage, seLaisserRejoindre, suiveurDansLaRoue, type ChoixRoue } from './roue.ts';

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
 * Si la manœuvre remonte que sa force est vide alors que son plan veut sortir du seuil, il s'en tient à son seuil jusqu'à sa prochaine réévaluation.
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
  let enGroupe = false;
  let effortCourt_w = 0;
  if (remontee?.code === 'force_vide') {
    but = 'tenir_mon_seuil';
    plafond_w = seuil_w;
    raisons.push({ code: 'impossibilite_remontee', explication: `La manœuvre ne tient plus (${remontee.explication}) : je m’en tiens à mon seuil (${seuil_w.toFixed(0)} W) le temps de récupérer.` });
  } else if (plan) {
    but = 'suivre_mon_plan';
    plafond_w = Math.max(seuil_w * VOULOIR.plancherCadreIntention_ratio, puissanceMaxDevant(plan, ici_m, EFFORT.horizonCadre_m) * EFFORT.margePlan_ratio);
    // un coureur en vue devant lui (qu'il pourrait chasser, UF 5.6), ou à portée de roue derrière
    enGroupe = c.autres.some((a) => a.ecartDevant_m > 0 || Math.abs(a.ecartDevant_m) - ABRI.longueurVelo_m <= ROUE.porteePrise_m);
    effortCourt_w = Math.max(plafond_w, seuil_w * Math.max(...ENVIES.efforts_ratio));
    raisons.push({
      code: 'suivre_le_plan',
      explication: `Je suis mon plan : ici je compte donner ${puissancePlanifiee(plan, ici_m).toFixed(0)} W et rouler vers ${(cible_m_s * 3.6).toFixed(0)} km/h.`,
    });
    if (enGroupe) raisons.push({ code: 'marge_en_groupe', explication: `Je roule avec d'autres : sur un effort court, je me laisse jusqu'à ${effortCourt_w.toFixed(0)} W pour ne pas perdre le groupe.` });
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
    // en groupe (UF 5.3), il se laisse de quoi pousser un peu, peu de temps, pour ne pas le perdre : sa Manœuvre en décide, contre son envie de suivre son plan
    ...(enGroupe ? [{ grandeur: 'puissanceEffortCourt_w' as const, min: 0, max: effortCourt_w }] : []),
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

/** Pourquoi il pédale (ou non) ainsi : la cause de la réévaluation, le freinage ou la puissance (ou la roue qu'il tient), la ligne, le cadre qui le borne. */
function raisonsDeLaManoeuvre(cause: string, conduite: Conduite, plan: PlanEffort | null, visee_w: number, plafonne: boolean, choix: ChoixRoue, passe: Raison | null): Raison[] {
  const { frein } = conduite;
  const raisons: Raison[] = [raisonDeCause(cause)];
  if (frein.decelerationVisee_m_s2 > 0 && frein.contrainte) {
    raisons.push({
      code: 'freinage_virage',
      explication: `Je freine à ${frein.decelerationVisee_m_s2.toFixed(1)} m/s² sans pédaler : je ne dois pas dépasser ${(frein.vitessePermise_m_s * 3.6).toFixed(0)} km/h `
        + `pour aborder, à ${frein.contrainte.devant_m.toFixed(0)} m, un virage où je tiendrai ${(frein.contrainte.vitesseSure_m_s * 3.6).toFixed(0)} km/h (rayon ${frein.contrainte.rayonEffectif_m.toFixed(0)} m sur ma ligne).`,
    });
  } else if (!choix.roue) {
    raisons.push(plan
      ? { code: 'puissance_du_plan', explication: `Je donne la puissance de mon plan : ${visee_w.toFixed(0)} W.` }
      : { code: 'roue_libre', explication: 'Je n’ai plus d’effort à faire : je laisse rouler.' });
  }
  if (choix.raison) raisons.push(choix.raison);
  raisons.push(passe ?? (choix.roue ? { code: 'ligne_roue', explication: 'Je me mets dans l’axe de sa roue.' } : conduite.raisonLigne));
  if (plafonne && !choix.roue) raisons.push({ code: 'plafond_du_cadre', explication: 'Ma puissance est bornée par le cadre de mon intention.' });
  return raisons;
}

/**
 * Il ne se rabat jamais sur un coureur à sa hauteur (UF 5.2) : vers un côté où un vélo est à côté du sien (à moins d'une longueur et d'une marge,
 * devant ou derrière), il ne va pas à moins d'une emprise de lui ; s'il en est déjà plus près, il ne s'en approche pas davantage.
 */
export function eviterLesVoisins(c: Croyances, cible_m: number): number {
  const soi_m = c.soi.decalage_m;
  let min = -Infinity, max = Infinity;
  for (const a of c.autres) {
    if (Math.abs(a.ecartDevant_m) >= ABRI.longueurVelo_m + PLACE.marge_m) continue;
    if (a.ecartLateral_m > 0) max = Math.min(max, soi_m + Math.max(0, a.ecartLateral_m - PLACE.emprise_m));
    else if (a.ecartLateral_m < 0) min = Math.max(min, soi_m + Math.min(0, a.ecartLateral_m + PLACE.emprise_m));
  }
  return min > max ? soi_m : Math.min(max, Math.max(min, cible_m));
}

/**
 * Impossibilité réelle : son plan veut sortir du seuil, son cadre le lui permet, mais il croit sa force vide (à son plancher) : il ne peut pas tenir
 * ce qu'il veut. Être simplement plafonné par le cadre n'est pas une impossibilité, ni freiner volontairement.
 */
function impossibiliteDeLaManoeuvre(c: Croyances, intention: Volonte, demandee_w: number, freine: boolean, plan: PlanEffort | null): Raison | null {
  const seuil_w = c.soi.seuilCru_w;
  const plafond_w = borneDe(intention.cadre, 'puissanceVisee_w')?.max ?? Infinity;
  const impossible = !freine && plan !== null && demandee_w > seuil_w && plafond_w > seuil_w && c.soi.forceEstimee_ratio <= EFFORT.plancherForce_ratio;
  return impossible
    ? { code: 'force_vide', explication: `Mon plan demande ${demandee_w.toFixed(0)} W, au-dessus de mon seuil (${seuil_w.toFixed(0)} W), et ma force est vide.` }
    : null;
}

/** Ce que rend la manœuvre : sa volonté, et la roue qu'elle tient (null : il roule à son plan). */
export interface Manoeuvre {
  readonly volonte: Volonte;
  readonly roue: RoueTenue | null;
  readonly relais: RelaisCede | null;
  readonly place: PlaceChoisie | null;
  readonly arbitrage: Arbitrage | null;
}

/**
 * Niveau 3 : manœuvre (secondes). Donne la puissance de son plan à l'intérieur du cadre de l'intention, choisit sa ligne et prépare ses virages (UF 3.7) :
 * quand il approche de la vitesse qu'il se permet pour ce qu'il voit devant, il cesse de pédaler et demande une décélération (Agir la traduit en freinage).
 * Quand un coureur roule devant lui, à portée et à son allure, il prend sa roue (UF 4.4) : il se met dans son axe et demande à Agir de tenir l'écart voulu,
 * avec un effort borné ; `tenue` est la roue qu'il tenait au pas d'avant (il la lâche plus difficilement qu'il ne la prend).
 */
export function evaluerManoeuvre(
  c: Croyances, intention: Volonte, cause: string, penchant: Penchant, plan: PlanEffort | null = null, tenue: CoureurId | null = null,
  relaisPrecedent: RelaisCede | null = null, placePrecedente: PlaceChoisie | null = null,
): Manoeuvre {
  const conduite = conduire(c, penchant);
  const freine = conduite.frein.decelerationVisee_m_s2 > 0;
  const bornerD = (d: number): number => borner(d, 'positionLateraleVisee_m', intention.cadre);
  // il a fait son tour et quelqu'un est dans sa roue : il cède le relais (UF 4.5) : il s'écarte et se laisse rejoindre par lui (plus bas)
  const cede = cederLeRelais(c, relaisPrecedent, bornerD);
  const relais = cede.relais;
  const demandee_w = freine || !plan ? 0 : puissanceDuPlan(c, plan, penchant);
  const visee_w = borner(demandee_w, 'puissanceVisee_w', intention.cadre);
  // l'allure qu'il aurait seul ici : la vitesse que son idée de lui donne à la puissance de son plan, sur la pente où il est, et pas plus vite que ce qu'il
  // se permet pour les virages qu'il voit (un coureur qui freine devant un virage ne roule pas trop lentement)
  // et dans le vent qu'il sent (UF 5.2 : avant, il l'oubliait ; face au vent, il se croyait bien plus rapide seul, et toutes les roues lui semblaient trop lentes)
  const vent = [c.soi.ventDeFace_m_s, c.soi.ventDeTravers_m_s] as const;
  const allureSeul_m_s = plan
    ? Math.min(vitesseEquilibre(puissancePlanifiee(plan, c.resteAParcourir.position_m), c.routeDevant[0]?.pente_ratio ?? 0, ...vent), conduite.frein.vitessePermise_m_s)
    : null;
  // la roue qu'il vise : celle de devant qu'il rattrape ou tient (UF 4.4) ; sinon, celle d'un coureur qui le passe, ou de celui à qui il cède le relais,
  // dont il se laisse rejoindre (UF 4.5) ; la même tenue de roue dans les deux sens
  const roueDevant = relais ? { roue: null, raison: null } : choisirRoue(c, allureSeul_m_s, tenue);
  // dans un groupe, il ne prend pas seulement la roue droit devant : il choisit sa place, la plus abritée qu'il peut prendre (UF 5.2), et tient
  // l'écart au coureur qu'il y a devant lui
  const pente_ratio = c.routeDevant[0]?.pente_ratio ?? 0;
  const puissanceMax_w = borner(Math.max(ROUE.surpuissance_ratio * c.soi.seuilCru_w, demandee_w), 'puissanceVisee_w', intention.cadre);
  // la brique « décider » arbitre ses envies (UF 5.3) : m'abriter, rester dans le groupe, suivre mon plan ; elle choisit sa place et l'effort qu'il
  // s'accorde pour la tenir, dans le cadre de son intention
  const planIci_w = plan ? puissanceDuPlan(c, plan, penchant) : 0;
  const cadreMax_w = borneDe(intention.cadre, 'puissanceEffortCourt_w')?.max ?? borneDe(intention.cadre, 'puissanceVisee_w')?.max ?? Infinity;
  // le besoin de force de son plan devant lui (UF 5.10) : il rend la force d'aujourd'hui plus chère
  const besoin_ratio = plan ? besoinDeForce(plan, c.resteAParcourir.position_m, c.soi.seuilCru_w, c.soi.forceMaxCru_j) : 0;
  const sit = situation(c, Math.min(planIci_w, cadreMax_w), cadreMax_w, besoin_ratio);
  const decisionRoue = roueDevant.roue ? deciderManoeuvre(c, placePrecedente, roueDevant.roue, sit) : null;
  // personne à portée de roue, mais un coureur en vue devant (UF 5.6) : il pèse aussi de le recoller, contre rouler à son plan ; il ne chasse que si
  // ses envies le disent (un effort au-dessus de son plan) ; sinon, rien ne change
  const cible = !roueDevant.roue && !relais && !freine && plan ? cibleAChasser(c) : null;
  const decisionChasse = cible ? deciderManoeuvre({ ...c, places: [] }, placePrecedente, cible, sit) : null;
  // il ne chasse pas si son plan le ramène de toute façon : il reviendra à son allure (UF 4.4)
  const ramene = (ch: ChoixManoeuvre): boolean =>
    prevoir({ ...ch, pousse_ratio: null }, sit, c.soi.abriEstime_ratio, c.soi.vitesse_m_s).ecartRoues_m - ROUE.ecartVise_m <= ENVIES.contactPlein_m;
  const chasse = decisionChasse?.choix && decisionChasse.choix.pousse_ratio !== null && plafondDe(decisionChasse.choix, sit) > sit.plan_w + 1
    && !ramene(decisionChasse.choix) ? decisionChasse : null;
  const decision = decisionRoue ?? chasse;
  const enPlace = decision?.choix?.devant ?? null;
  const raisonChasse: Raison | null = chasse?.choix ? {
    code: 'chasser_le_groupe',
    explication: `${chasse.choix.devant.id} est à ${Math.round(ecartRoues_m(chasse.choix.devant))} m devant moi : je force jusqu'à ${Math.round((chasse.choix.pousse_ratio ?? 1) * 100)} % de mon seuil pour recoller, plutôt que de rouler seul à mon plan.`,
  } : null;
  const devant: ChoixRoue = !enPlace || !decision ? roueDevant : { roue: enPlace, raison: raisonChasse ?? decision.raison };
  // il cède le relais (UF 5.4) : tant qu'il s'écarte, il roule comme en tête, sans viser personne ; puis il glisse jusqu'à sa dernière roue
  const rejoint = devant.roue || (relais && !relais.glisse) ? null
    : seLaisserRejoindre(c, allureSeul_m_s, tenue, relais ? relais.derniere ?? null : null, vitesseEquilibre(puissanceMax_w, pente_ratio, ...vent));
  const choix: ChoixRoue = rejoint?.roue ? rejoint : devant;
  // un coureur tout près devant, dont il ne prend pas la roue : il se décale pour le passer ; tant qu'il n'est pas dégagé de côté, il reste derrière lui
  // sa place est derrière le groupe, au-delà d'un coureur qui décroche (UF 5.5) : il le passe, comme un coureur trop lent
  const decroche = enPlace && choix.roue === enPlace && decision?.choix?.place.passe ? c.autres.find((a) => a.id === decision.choix?.place.passe) ?? null : null;
  const passage = relais ? null : choix.roue ? (decroche ? passer(c, decroche) : null) : aPasser(c);
  const decalagePassage_m = passage ? cotePassage(passage, bornerD) : 0;
  const attend = passage !== null && Math.abs(passage.autre.ecartLateral_m) < ROUE.ecartLateralLibre_m && ecartRoues_m(passage.autre) < ROUE.attentePassage_m;
  const raisonPasse = passage ? raisonPassage(passage, decalagePassage_m, c.soi.decalage_m, attend) : null;
  // quoi qu'il fasse, il ne rentre pas dans le coureur juste devant lui, dans son couloir (UF 5.2) : il en tient l'écart, s'il est plus près que la roue qu'il vise
  const bouchon = c.autres
    // celui qui a fait signe de passer et glisse le long de la file (UF 5.4), on le longe : il ne bouche que s'il est vraiment dans sa trajectoire
    // (un coureur à sa hauteur, dont la roue chevauche la sienne, ne le bouche pas : il est à côté de lui, pas devant, UF 5.7)
    .filter((a) => a.ecartDevant_m > 0 && ecartRoues_m(a) >= 0 && Math.abs(a.ecartLateral_m) < (a.signeDePasser ? PLACE.longer_m : PLACE.emprise_m) && ecartRoues_m(a) < ROUE.attentePassage_m)
    .sort((a, b) => a.ecartDevant_m - b.ecartDevant_m)[0] ?? null;
  const voulue = choix.roue ?? (attend ? passage?.autre ?? null : null);
  // (une roue visée en diagonale, pas encore devant lui, dans une autre colonne, UF 5.7 : c'est le coureur de son couloir qui le borne)
  const autre = relais || !bouchon ? voulue
    : !voulue || bouchon.ecartDevant_m < voulue.ecartDevant_m || (voulue !== bouchon && ecartRoues_m(voulue) < 0) ? bouchon : voulue;
  // en tête, tant qu'un coureur qui a fait son tour glisse le long de la file derrière lui (UF 5.4), il garde sa ligne : la file ne se rabat pas sur lui
  const glisseurDerriere = c.autres.some((a) => a.signeDePasser && a.ecartDevant_m < 0 && a.ecartDevant_m > -RELAIS.porteeGlisse_m);
  // dans la roue, il se met dans l'axe de l'autre ; tant que leurs vélos se chevauchent encore (il vient de se faire passer), il reste où il est
  const positionVisee_m = relais ? (relais.glisse ? decalageLeLongDeLaFile(c, relais) : relais.decalage_m)
    : choix.roue ? (passage ? decalagePassage_m : ecartRoues_m(choix.roue) < 0 ? c.soi.decalage_m
      : enPlace && choix.roue === enPlace && decision?.choix ? decision.choix.place.decalage_m : c.soi.decalage_m + choix.roue.ecartLateral_m)
      : passage ? decalagePassage_m : glisseurDerriere ? c.soi.decalage_m : conduite.positionVisee_m;
  const roue: RoueTenue | null = autre && {
    id: autre.id,
    // il laisse de la place avant un virage où il devra freiner
    ecartVise_m: conduite.frein.vitessePermise_m_s < c.soi.vitesse_m_s + ROUE.margeVirage_m_s ? ROUE.ecartViseVirage_m : ROUE.ecartVise_m,
    ecartRoues_m: ecartRoues_m(autre),
    ecartLateral_m: autre.ecartLateral_m,
    vitesseRoue_m_s: autre.vitesse_m_s,
    vitesse_m_s: c.soi.vitesse_m_s,
    pente_ratio: c.routeDevant[0]?.pente_ratio ?? 0,
    abri_ratio: c.soi.abriEstime_ratio,
    puissanceMax_w: enPlace && autre === enPlace && decision ? decision.puissanceMax_w : puissanceMax_w,
    // il glisse le long d'une file (UF 5.4) ; si sa dernière roue est celle à qui il a cédé (à deux), il la laisse venir comme à l'UF 4.5
    ...(relais?.glisse && autre.id === relais.derniere && relais.derniere !== relais.id ? { margeRejoindre_m_s: RELAIS.glisse_m_s } : {}),
  };
  // il vient de prendre le relais en tête d'une file (UF 5.4) : tant que celui qui le lui a cédé glisse le long de la file, il garde l'allure du groupe ; il
  // donne ce qu'il faut pour rouler à la vitesse où il est, si son plan donne moins, jusqu'à `allureFile_ratio` fois son plan. Un coureur moins en forme y est plus près de son seuil : ses jambes chargent plus vite, son tour est plus court
  const meneLaFile = !freine && plan !== null && !choix.roue && !relais && !passage && glisseurDerriere && suiveurDansLaRoue(c) !== null;
  const allureFile_w = meneLaFile ? Math.min(puissanceNecessaire(c.soi.vitesse_m_s, pente_ratio, ...vent), RELAIS.allureFile_ratio * demandee_w) : 0;
  const gardeAllure = allureFile_w > visee_w;
  const puissance_w = gardeAllure ? borner(allureFile_w, 'puissanceVisee_w', intention.cadre) : visee_w;
  const visees: Visee[] = [
    { grandeur: 'puissanceVisee_w', valeur: puissance_w },
    { grandeur: 'positionLateraleVisee_m', valeur: eviterLesVoisins(c, borner(positionVisee_m, 'positionLateraleVisee_m', intention.cadre)) },
    { grandeur: 'decelerationVisee_m_s2', valeur: conduite.frein.decelerationVisee_m_s2 },
    ...(roue ? [{ grandeur: 'ecartRoueProche_m' as const, valeur: roue.ecartVise_m }] : []),
  ];
  const volonte: Volonte = {
    niveau: 'manoeuvre',
    evalueeA_s: c.instant_s,
    but: freine ? 'freiner_avant_le_virage' : relais ? 'ceder_le_relais' : choix.raison?.code === 'se_laisser_rejoindre' ? 'se_laisser_rejoindre' : choix.roue ? (choix.roue.id === tenue ? 'tenir_la_roue' : 'prendre_la_roue') : passage ? (attend ? 'attendre_pour_passer' : 'depasser') : plan ? 'tenir_mon_plan' : 'laisser_rouler',
    raisons: raisonsDeLaManoeuvre(cause, conduite, plan, puissance_w, demandee_w > visee_w, choix, (relais ? cede.raison : null) ?? raisonPasse
      ?? (choix.raison?.code === 'se_laisser_rejoindre' ? { code: 'ligne_rejoindre', explication: 'Je garde ma ligne le temps qu’il passe.' } : null) ?? (choix.roue ? null : cede.raison)),
    visees,
    cadre: [],
    echeance_s: c.instant_s, // réévaluée à chaque pas
    declencheurs: [],
    impossibilite: impossibiliteDeLaManoeuvre(c, intention, demandee_w, freine, plan),
  };
  const tient = enPlace !== null && choix.roue === enPlace;
  return { volonte, roue, relais, place: tient ? decision?.place ?? null : null, arbitrage: tient ? decision?.arbitrage ?? null : null };
}
