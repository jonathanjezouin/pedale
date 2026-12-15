import type { Arbitrage, Balancier, Cadre, Chasse, CoureurId, CroyanceAutre, Croyances, Penchant, PlanEffort, ProfilCoureur, Raison, RelaisCede, RoueTenue, Visee, Volonte } from '../../contrats/index.ts';
import { ABRI, ATTAQUE, BALANCIER, CHASSE, CONDUITE, EFFORT, ENVIES, INTENTION, LIGNE, PLACE, RELAIS, ROUE, RYTHME, PLACEMENT, PROFILS, SPRINT, TEST, VOULOIR } from '../parametres.ts';
import { borner, borneDe, intersecter } from './cadre.ts';
import { besoinDeForce, irregularite, puissanceMaxDevant, puissanceNecessaire, puissancePlanifiee, vitesseEquilibre, vitessePlanifiee } from './planification.ts';
import { choisirLigne, flanerie, planifierFreinage, type PlanFreinage } from './conduite.ts';
import { tracerLigne } from './ligne.ts';
import { SANS_RELAYER, deciderRelais, puissanceDuTour_w } from './relais.ts';
import { deciderBalancier } from './balancier.ts';
import { decrochage, deciderChasse, devantDe, plafondDe, prevoir, situation, type ChoixChasse } from './chasse.ts';
import { aPasser, cibleAChasser, passer, choisirRoue, cotePassage, ecartRoues_m, raisonPassage, type ChoixRoue } from './roue.ts';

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

/** Ce que rend la manœuvre : sa volonté, la roue (ou l'allure) qu'elle demande à Agir de tenir, le relais qu'il cède, son balancier ou sa chasse. */
export interface Manoeuvre {
  readonly volonte: Volonte;
  readonly roue: RoueTenue | null;
  readonly relais: RelaisCede | null;
  readonly relaisRefuse_s?: number;
  readonly balancier: Balancier | null;
  readonly chasse: Chasse | null;
  readonly arbitrage: Arbitrage | null;
}

/**
 * Être bien placé (UF 6.15) : le poids qu'il met à être devant dans son groupe, et pourquoi. Avant une côte qu'il connaît (au moins `cotePente_ratio`
 * de moyenne sur `coteLongueur_m`, dans les `cote_m` qui viennent), d'autant plus qu'elle approche ; dans les `sprint_m` derniers mètres, d'autant
 * plus que l'arrivée approche. Selon son profil (`placeCote`, `placeSprint`) : sans facteur, il n'y pense pas. La plus forte des deux raisons.
 */
export function bienPlace(c: Croyances, profil: ProfilCoureur | undefined): { poids: number; raison: string } | null {
  const E = PROFILS[profil ?? 'polyvalent'].envies, P = PLACEMENT;
  const fCote = E['placeCote'] ?? 0, fSprint = E['placeSprint'] ?? 0;
  if (fCote <= 0 && fSprint <= 0) return null;
  const montee = (d0: number, d1: number, x: number): number => Math.max(0, Math.min(1, (d0 - x) / (d0 - d1)));
  let poids = 0, raison = '';
  const reste_m = c.resteAParcourir.distance_m;
  if (fSprint > 0 && reste_m <= P.sprint_m) { poids = P.poids * fSprint * montee(P.sprint_m, P.sprintPlein_m, reste_m); raison = 'pour le sprint'; }
  const profilRoute = c.resteAParcourir.profil;
  if (fCote > 0 && profilRoute) {
    const ici_m = c.resteAParcourir.position_m, pas_m = profilRoute.pas_m, n = Math.max(1, Math.round(P.coteLongueur_m / pas_m));
    const pente = (k: number): number => (k >= 0 && k < profilRoute.pente_ratio.length ? profilRoute.pente_ratio[k] as number : 0);
    for (let d = 0; d <= P.cote_m; d += pas_m) {
      const k0 = Math.floor((ici_m + d) / pas_m);
      let somme = 0;
      for (let k = k0; k < k0 + n; k++) somme += pente(k);
      if (somme / n < P.cotePente_ratio) continue;
      // (déjà dans la côte : il y est ; sa place se joue avant)
      if (d === 0) break;
      const p = P.poids * fCote * montee(P.cote_m, P.cotePleine_m, d);
      if (p > poids) { poids = p; raison = 'avant la côte'; }
      break;
    }
  }
  return poids > 0 ? { poids, raison } : null;
}

/** Sa pointe au sprint (UF 6.15), telle qu'il la croit. */
export const pointe_w = (c: Croyances): number => c.soi.puissanceMaxCrue_w ?? c.soi.seuilCru_w * SPRINT.puissance_ratio;

/**
 * Sa puissance au sprint (UF 6.15) : de quoi vider sa force (`SPRINT.force_ratio` de ce qu'il croit en avoir) sur la ligne, à `SPRINT.vitesse_m_s` ; au
 * plus sa pointe. Plus la ligne approche, plus il appuie.
 */
export function puissanceSprint_w(c: Croyances): number {
  const force_j = c.soi.forceEstimee_ratio * c.soi.forceMaxCru_j * SPRINT.force_ratio;
  return Math.min(pointe_w(c), c.soi.seuilCru_w + force_j * SPRINT.vitesse_m_s / Math.max(1, c.resteAParcourir.distance_m));
}

/** Les efforts au-dessus de son plan que son intention choisit (UF 6.11) : la part de son seuil qu'il y met. */
const EFFORTS_FORTS: Readonly<Record<string, number>> = {
  tester: TEST.puissance_ratio, attaquer: ATTAQUE.puissance_ratio, contrer: ATTAQUE.puissance_ratio, suivre_l_attaque: ATTAQUE.suivre_ratio,
};

/**
 * Niveau 3 : manœuvre (secondes). Donne la puissance de son plan à l'intérieur du cadre de l'intention, choisit sa ligne et prépare ses virages (UF 3.7) :
 * quand il approche de la vitesse qu'il se permet pour ce qu'il voit devant, il cesse de pédaler et demande une décélération (Agir la traduit en freinage).
 * Dans son groupe, son balancier choisit une pression et un décalage (UF 5.11). Hors de son groupe, il prend la roue d'un coureur à portée (UF 4.4) ou
 * chasse celui qu'il voit devant (UF 5.6), si ses envies le disent ; `tenue` est la roue qu'il tenait au pas d'avant (il la lâche plus difficilement qu'il ne la prend).
 */
export function evaluerManoeuvre(
  c: Croyances, intention: Volonte, cause: string, penchant: Penchant, plan: PlanEffort | null = null, tenue: CoureurId | null = null,
  balancierPrecedent: Balancier | null = null, chassePrecedente: Chasse | null = null, relaisPrecedent: RelaisCede | null = null, relaisRefuse_s?: number,
  neVeutPasMener = false,
): Manoeuvre {
  const conduite = conduire(c, penchant);
  const freine = conduite.frein.decelerationVisee_m_s2 > 0;
  const bornerD = (d: number): number => borner(d, 'positionLateraleVisee_m', intention.cadre);
  // (UF 6.11 : un effort au-dessus de son plan, choisi par son intention : tester les autres ; il le tient, borné par son cadre)
  // (UF 6.15 : au sprint, sa pointe)
  const fort_ratio = intention.but === 'sprinter' ? puissanceSprint_w(c) / c.soi.seuilCru_w : EFFORTS_FORTS[intention.but];
  // (UF 6.12 : mettre du rythme, c'est collaborer à plus que son plan)
  const rythme_ratio = intention.but === 'mettre_du_rythme' ? RYTHME.puissance_ratio : intention.but === 'chasser' ? CHASSE.puissance_ratio : 1;
  const demandee_w = freine || !plan ? 0 : Math.max(puissanceDuPlan(c, plan, penchant) * rythme_ratio, fort_ratio === undefined ? 0 : fort_ratio * c.soi.seuilCru_w);
  const visee_w = borner(demandee_w, 'puissanceVisee_w', intention.cadre);
  // l'allure qu'il aurait seul ici : la vitesse que son idée de lui donne à la puissance de son plan, sur la pente où il est, dans le vent qu'il sent (UF 5.2),
  // et pas plus vite que ce qu'il se permet pour les virages qu'il voit
  const vent = [c.soi.ventDeFace_m_s, c.soi.ventDeTravers_m_s] as const;
  const allureSeul_m_s = plan
    ? Math.min(vitesseEquilibre(fort_ratio === undefined ? puissancePlanifiee(plan, c.resteAParcourir.position_m) * rythme_ratio : demandee_w, c.routeDevant[0]?.pente_ratio ?? 0, ...vent), conduite.frein.vitessePermise_m_s)
    : null;
  // l'allure de son plan (UF 6.3) : s'il compte sur l'abri du groupe (une décision de son intention), plus vite que seul, à la même puissance
  // (UF 6.4 : celui qui collabore compte sur les relais là où l'on en prend, sur le plat ; en montée (sous `vitesseMinRelais` d'air) et en descente, chacun
  // roule à son train : il n'y compte que sur l'abri qu'il a eu, comme celui qui ne relaie pas ; sinon, le groupe lui semble trop lent et il remonte)
  const collabore = intention.but === 'collaborer' || intention.but === 'mettre_du_rythme' || intention.but === 'chasser';
  const tourIci = collabore && c.soi.vitesse_m_s + c.soi.ventDeFace_m_s >= RELAIS.vitesseMinRelais_m_s
    && (c.routeDevant[0]?.pente_ratio ?? 0) >= RELAIS.penteTourMin_ratio;
  const abriVecu_ratio = (c.soi.abriVecu_ratio ?? 0) >= INTENTION.abriCompteMin_ratio ? c.soi.abriVecu_ratio ?? 0 : 0;
  const abriPlan_ratio = collabore && !tourIci ? abriVecu_ratio : intention.visees.find((v) => v.grandeur === 'abriCompte_ratio')?.valeur ?? 0;
  const allurePlan_m_s = plan && abriPlan_ratio > 0
    ? Math.min(vitesseEquilibre(puissancePlanifiee(plan, c.resteAParcourir.position_m) * rythme_ratio, c.routeDevant[0]?.pente_ratio ?? 0, ...vent, abriPlan_ratio), conduite.frein.vitessePermise_m_s)
    : allureSeul_m_s;
  // (UF 6.4 : son tour au-dessus de son seuil se paie sur sa force : il ne s'en accorde qu'une part par tour, `forceParTour_ratio` ; dans le groupe, il
  // n'attend pas plus de l'allure que ce qu'il tiendrait lui-même en tête à cette puissance : sinon le groupe lui semble trop lent, il remonte par le côté)
  // (UF 6.19 : l'intensité de son tour dépend de ce qu'il veut : en chasse, de combien ils sont à relayer)
  const tour_w = puissanceDuTour_w(c, intention.but);
  const allureGroupe_m_s = tourIci && allurePlan_m_s !== null
    ? Math.min(allurePlan_m_s, Math.max(allureSeul_m_s as number, vitesseEquilibre(tour_w, c.routeDevant[0]?.pente_ratio ?? 0, ...vent))) : allurePlan_m_s;
  const puissanceMax_w = borner(Math.max(ROUE.surpuissance_ratio * c.soi.seuilCru_w, demandee_w), 'puissanceVisee_w', intention.cadre);
  // ce qu'il sait de lui pour choisir (UF 5.3) : la puissance de son plan, ce que son cadre lui permet sur un effort court, le besoin de force de son plan (UF 5.10)
  // (UF 6.15 : au sprint, sa puissance du moment est celle du sprint)
  const sprint = intention.but === 'sprinter';
  const planIci_w = plan ? (sprint ? demandee_w : puissanceDuPlan(c, plan, penchant) * rythme_ratio) : 0;
  const cadreMax_w = borneDe(intention.cadre, 'puissanceEffortCourt_w')?.max ?? borneDe(intention.cadre, 'puissanceVisee_w')?.max ?? Infinity;
  const besoin_ratio = plan ? besoinDeForce(plan, c.resteAParcourir.position_m, c.soi.seuilCru_w, c.soi.forceMaxCru_j) : 0;
  const sit = situation(c, Math.min(planIci_w, cadreMax_w), cadreMax_w, besoin_ratio);
  // il laisse de la place avant un virage où il devra freiner
  const ecartVise_m = conduite.frein.vitessePermise_m_s < c.soi.vitesse_m_s + ROUE.margeVirage_m_s ? ROUE.ecartViseVirage_m : ROUE.ecartVise_m;

  // hors de son groupe : la roue d'un coureur à portée devant lui (UF 4.4), ou celui qu'il voit plus loin et qu'il pourrait chasser (UF 5.6)
  // (celui qui suit sans relayer, UF 6.4, ne passe pas celui qui lui fait signe : il reste dans sa roue)
  // (celui qui finit seul, ou fait un effort fort, ne prend que la roue d'un coureur qui va au moins à son allure)
  const sonAllure = intention.but === 'finir_seul' || fort_ratio !== undefined;
  const prendRelais = !SANS_RELAYER.includes(intention.but) && !sonAllure;
  // (UF 6.15 : au sprint, dans les `SPRINT.deboite_m` derniers mètres, il ne reste dans aucune roue : il déboîte et va chercher la ligne)
  const deboite = sprint && c.resteAParcourir.distance_m <= SPRINT.deboite_m;
  const roueDevant = deboite ? { roue: null, raison: { code: 'deboiter', explication: 'Je déboîte : je ne reste dans aucune roue, je vais chercher la ligne.' } }
    : allureSeul_m_s !== null ? choisirRoue(c, allureSeul_m_s, tenue, prendRelais, sonAllure) : { roue: null, raison: null };
  const groupe = c.groupe;
  // il revient encore sur la roue devant lui (loin, et nettement plus vite qu'elle) : il la prend d'abord (UF 4.4), le balancier viendra au contact
  const approchee = roueDevant.roue;
  const enApproche = approchee !== null && ecartRoues_m(approchee) > BALANCIER.contact.ecart_m && c.soi.vitesse_m_s - approchee.vitesse_m_s > BALANCIER.contact.rapprochement_m_s;
  // dans son groupe (UF 5.11) : au moins deux coureurs de son groupe devant lui
  // (en tête, il roule son plan, comme seul ; derrière un seul coureur, il en tient la roue, UF 4.4 ; le balancier, c'est choisir sa zone dans un groupe
  // devant lui — prendre un relais est une décision du chantier 6)
  // (lancé seulement : au départ arrêté, chacun prend la roue devant lui, UF 4.4)
  const lance = allureSeul_m_s !== null && c.soi.vitesse_m_s >= BALANCIER.lance_ratio * allureSeul_m_s;
  const dansLeGroupe = plan !== null && allureSeul_m_s !== null && c.soi.vitesse_m_s >= ROUE.vitesseMiniTenue_m_s && groupe !== null && !enApproche
    && lance && groupe.devant_n >= 2 && !sonAllure; // (UF 6.6 : celui qui finit seul ne se place plus dans le groupe : il roule son plan)
  const placement = dansLeGroupe ? bienPlace(c, penchant.profil) : null;
  const decisionB = dansLeGroupe
    ? deciderBalancier(c, balancierPrecedent, { s: sit, allureSeul_m_s: allureGroupe_m_s as number, bornerD, ...(placement ? { placement } : {}) }, ecartVise_m) : null;

  if (decisionB) {
    const visees: Visee[] = [
      { grandeur: 'puissanceVisee_w', valeur: visee_w },
      { grandeur: 'positionLateraleVisee_m', valeur: eviterLesVoisins(c, borner(decisionB.positionVisee_m, 'positionLateraleVisee_m', intention.cadre)) },
      { grandeur: 'decelerationVisee_m_s2', valeur: conduite.frein.decelerationVisee_m_s2 },
      { grandeur: 'ecartRoueProche_m', valeur: decisionB.roue?.ecartVise_m ?? ecartVise_m },
    ];
    const raisons: Raison[] = [raisonDeCause(cause)];
    if (freine && conduite.frein.contrainte) raisons.push(raisonsDeLaManoeuvre(cause, conduite, plan, visee_w, false, { roue: null, raison: null }, null)[1] as Raison);
    raisons.push(decisionB.raison);
    raisons.push(!decisionB.roue || decisionB.roue.allure ? conduite.raisonLigne : { code: 'ligne_roue', explication: `Je me mets dans l'axe de la roue de ${decisionB.roue.id}.` });
    const volonte: Volonte = {
      niveau: 'manoeuvre',
      evalueeA_s: c.instant_s,
      but: freine ? 'freiner_avant_le_virage' : `balancier_${decisionB.balancier.pression}`,
      raisons,
      visees,
      cadre: [],
      echeance_s: c.instant_s,
      declencheurs: [],
      impossibilite: impossibiliteDeLaManoeuvre(c, intention, demandee_w, freine, plan),
    };
    return { volonte, roue: decisionB.roue, relais: null, ...(relaisRefuse_s === undefined ? {} : { relaisRefuse_s }), balancier: decisionB.balancier, chasse: null, arbitrage: decisionB.arbitrage };
  }

  // la roue qu'il prendrait décroche de ceux qu'elle suit (UF 5.5) : c'est eux qu'il vise, et il la passe
  const r0 = roueDevant.roue;
  const auDela = r0 && decrochage(c.autres, r0) ? devantDe(c.autres, r0) : null;
  const decisionRoue = r0 ? deciderChasse(c, chassePrecedente, auDela ?? r0, sit) : null;
  // personne à portée de roue, mais un coureur en vue devant (UF 5.6) : il pèse aussi de le recoller, contre rouler à son plan ; il ne chasse que si
  // ses envies le disent (un effort au-dessus de son plan) ; sinon, rien ne change
  const cible = !roueDevant.roue && !freine && plan ? cibleAChasser(c) : null;
  const decisionChasse = cible ? deciderChasse(c, chassePrecedente, cible, sit) : null;
  // il ne chasse pas si son plan le ramène de toute façon : il reviendra à son allure (UF 4.4)
  const ramene = (ch: ChoixChasse): boolean =>
    prevoir({ ...ch, pousse_ratio: null }, sit, c.autres, c.soi.abriEstime_ratio, c.soi.vitesse_m_s).ecartRoues_m - ROUE.ecartVise_m <= ENVIES.contactPlein_m;
  const chasse = decisionChasse?.choix && decisionChasse.choix.pousse_ratio !== null && plafondDe(decisionChasse.choix, sit) > sit.plan_w + 1
    && !ramene(decisionChasse.choix) ? decisionChasse : null;
  const decision = decisionRoue ?? chasse;
  const enRoue = decision?.choix?.devant ?? null;
  const raisonChasse: Raison | null = chasse?.choix ? {
    code: 'chasser_le_groupe',
    explication: `${chasse.choix.devant.id} est à ${Math.round(ecartRoues_m(chasse.choix.devant))} m devant moi : je force jusqu'à ${Math.round((chasse.choix.pousse_ratio ?? 1) * 100)} % de mon seuil pour recoller, plutôt que de rouler seul à mon plan.`,
  } : null;
  const choix: ChoixRoue = !enRoue || !decision ? roueDevant : { roue: enRoue, raison: raisonChasse ?? decision.raison };
  // un coureur tout près devant, dont il ne prend pas la roue : il se décale pour le passer ; tant qu'il n'est pas dégagé de côté, il reste derrière lui
  // la roue qu'il tient décroche (UF 5.5) : il la passe, comme un coureur trop lent
  const decroche = auDela && choix.roue === auDela && r0 && r0.ecartDevant_m > -ABRI.longueurVelo_m ? r0 : null;
  const passage = choix.roue ? (decroche ? passer(c, decroche) : null) : aPasser(c, prendRelais);
  const decalagePassage_m = passage ? cotePassage(passage, bornerD) : 0;
  const attend = passage !== null && Math.abs(passage.autre.ecartLateral_m) < ROUE.ecartLateralLibre_m && ecartRoues_m(passage.autre) < ROUE.attentePassage_m;
  const raisonPasse = passage ? raisonPassage(passage, decalagePassage_m, c.soi.decalage_m, attend) : null;
  // quoi qu'il fasse, il ne rentre pas dans le coureur juste devant lui, dans son couloir (UF 5.2) : il en tient l'écart, s'il est plus près que la roue qu'il vise
  const bouchon = c.autres
    .filter((a) => a.ecartDevant_m > 0 && ecartRoues_m(a) >= 0 && Math.abs(a.ecartLateral_m) < PLACE.emprise_m && ecartRoues_m(a) < ROUE.attentePassage_m)
    .sort((a, b) => a.ecartDevant_m - b.ecartDevant_m)[0] ?? null;
  const voulue = choix.roue ?? (attend ? passage?.autre ?? null : null);
  const autre = !bouchon ? voulue
    : !voulue || bouchon.ecartDevant_m < voulue.ecartDevant_m || (voulue !== bouchon && ecartRoues_m(voulue) < 0) ? bouchon : voulue;
  // dans la roue, il se met dans l'axe de l'autre ; tant que leurs vélos se chevauchent encore (il vient de se faire passer), il reste où il est
  // (derrière sa roue, il se met dans son sillage : sous un vent de côté, il dérive sous le vent, UF 5.12)
  const sillage_m = (r: CroyanceAutre): number => r.ecartLateral_m + c.soi.deriveSillage_ratio * Math.max(r.ecartDevant_m, ABRI.longueurVelo_m + ROUE.ecartVise_m);
  // (UF 6.7 : celui qui mène, sous un vent de côté, et veut rester avec son groupe (qu'il collabore ou non), se met au vent : son sillage dérive sous le
  // vent, il y laisse la place aux autres ; celui qui ne roule plus pour les autres, ou qui finit seul, n'y pense pas)
  const auVent_m = (collabore || intention.but === 'rester_dans_le_groupe') && !choix.roue && !passage && Math.abs(c.soi.deriveSillage_ratio) >= RELAIS.deriveAuVent_ratio
    ? bornerD(-Math.sign(c.soi.deriveSillage_ratio) * 1e3) : null;
  const positionVisee_m = choix.roue ? (passage ? decalagePassage_m : ecartRoues_m(choix.roue) < 0 ? c.soi.decalage_m : c.soi.decalage_m + sillage_m(choix.roue))
    : passage ? decalagePassage_m : auVent_m ?? conduite.positionVisee_m;
  const roue: RoueTenue | null = autre && {
    id: autre.id,
    ecartVise_m,
    ecartRoues_m: ecartRoues_m(autre),
    ecartLateral_m: autre.ecartLateral_m,
    vitesseRoue_m_s: autre.vitesse_m_s,
    vitesse_m_s: c.soi.vitesse_m_s,
    pente_ratio: c.routeDevant[0]?.pente_ratio ?? 0,
    abri_ratio: c.soi.abriEstime_ratio,
    puissanceMax_w: enRoue && autre === enRoue && decision ? decision.puissanceMax_w : puissanceMax_w,
  };
  // prendre un relais (UF 6.4) : en tête de son groupe, celui qui collabore mène son tour, puis le cède ; celui qui suit sans relayer le cède tout de suite
  const dansSonGroupe = collabore || SANS_RELAYER.includes(intention.but);
  const enTete = groupe !== null && groupe.devant_n === 0 && groupe.derriere_n > 0 && !choix.roue && !passage;
  const relais = plan !== null && dansSonGroupe ? deciderRelais(c, collabore, enTete, relaisPrecedent, bornerD, relaisRefuse_s, intention.but === 'ne_plus_rouler', neVeutPasMener)
    : { relais: null, raison: null, ecarte: false, ...(relaisRefuse_s === undefined ? {} : { refuse_s: relaisRefuse_s }) };
  const cede = relais.relais !== null;
  // en tête de son groupe (UF 6.3), s'il compte sur l'abri : il en tient l'allure de son plan, plus vite que seul, jusqu'à ce que son cadre lui permet
  // (en collaborant, UF 6.4 : au-dessus de son seuil s'il le faut, jusqu'à l'effort court qu'il se laisse ; et jusqu'à ce qu'il se soit écarté, s'il cède)
  // (lancé seulement : au départ arrêté, il se lance à son plan ; sinon il lâche la queue du groupe avant qu'elle soit lancée)
  // (en montée, sous `vitesseMinRelais`, personne ne cède de relais, l'abri ne vaut presque rien : chacun monte à son train ; en descente, forcer ne rapporte
  // presque rien et ouvre des trous derrière : là, celui qui collabore ne compte pas sur les relais (`tourIci`), il roule son plan)
  // (UF 6.4 : celui qui passe un coureur qui lui fait signe prend le relais : il mène déjà)
  const prendLeRelais = collabore && passage !== null && passage.autre.signeDePasser;
  const meneAbrite = !freine && plan !== null && lance && (abriPlan_ratio > 0 || collabore) && !(collabore && !tourIci) && (enTete || prendLeRelais || (cede && !relais.ecarte));
  // (UF 6.4 : en tour, il garde l'allure du groupe, celle qu'il a, si son plan donne moins, jusqu'à `allureFile_ratio` de son plan : relayer ne casse pas
  // le train ; le plus faible paie le surcroît sur sa force, et ses jambes chargent plus vite : son tour est plus court)
  // (UF 6.19 : en chasse, il mène son tour à sa puissance de tour : l'allure du groupe, c'est celle qu'ils tiennent en tête)
  const allureFile_m_s = tourIci
    ? Math.min(Math.max(c.soi.vitesse_m_s, allurePlan_m_s as number), RELAIS.allureFile_ratio * (allurePlan_m_s as number)) : allurePlan_m_s as number;
  const allureMenee_m_s = tourIci && intention.but === 'chasser'
    ? Math.max(allureFile_m_s, Math.min(vitesseEquilibre(tour_w, c.routeDevant[0]?.pente_ratio ?? 0, ...vent), conduite.frein.vitessePermise_m_s)) : allureFile_m_s;
  const allureTenue_w = meneAbrite
    ? borner(Math.min(Math.max(demandee_w, puissanceNecessaire(allureMenee_m_s, c.routeDevant[0]?.pente_ratio ?? 0, ...vent, c.soi.abriEstime_ratio)), tourIci ? Math.max(demandee_w, tour_w) : Infinity),
      tourIci ? 'puissanceEffortCourt_w' : 'puissanceVisee_w', intention.cadre)
    : visee_w;
  // il s'est écarté : il se laisse passer par celui à qui il cède (Agir règle sa vitesse sur la sienne, un peu en dessous)
  // (UF 6.5 : celui qui ne roule plus pour les autres ne lève pas le pied : il s'écarte et continue à son plan ; qui veut passe)
  const cedeA = cede && relais.ecarte && intention.but !== 'ne_plus_rouler' ? c.autres.find((a) => a.id === relais.relais?.id) ?? null : null;
  // (UF 6.19 : en chasse, le relais est serré : il se laisse glisser le long de la file sans la freiner ; si celui qu'il a invité reste dans sa roue au
  // lieu de passer, il ne descend pas plus de `RELAIS.leveLePied_m_s` sous l'allure qu'avait la file quand il a fait signe ; sinon, l'un suivant l'autre,
  // ils ralentiraient tous les deux. Au train, il lève le pied comme avant)
  const allureCede_m_s = intention.but === 'chasser' ? relais.relais?.allure_m_s : undefined;
  const roueTenue: RoueTenue | null = cedeA ? {
    id: cedeA.id, ecartVise_m, ecartRoues_m: ecartRoues_m(cedeA), ecartLateral_m: cedeA.ecartLateral_m,
    vitesseRoue_m_s: allureCede_m_s === undefined ? cedeA.vitesse_m_s : Math.max(cedeA.vitesse_m_s, allureCede_m_s - RELAIS.leveLePied_m_s), vitesse_m_s: c.soi.vitesse_m_s,
    pente_ratio: c.routeDevant[0]?.pente_ratio ?? 0, abri_ratio: c.soi.abriEstime_ratio, puissanceMax_w,
  } : cede ? null : roue;
  const visees: Visee[] = [
    { grandeur: 'puissanceVisee_w', valeur: allureTenue_w },
    { grandeur: 'positionLateraleVisee_m', valeur: cede ? (relais.relais as RelaisCede).decalage_m : eviterLesVoisins(c, borner(positionVisee_m, 'positionLateraleVisee_m', intention.cadre)) },
    { grandeur: 'decelerationVisee_m_s2', valeur: conduite.frein.decelerationVisee_m_s2 },
    ...(roueTenue ? [{ grandeur: 'ecartRoueProche_m' as const, valeur: roueTenue.ecartVise_m }] : []),
  ];
  const volonte: Volonte = {
    niveau: 'manoeuvre',
    evalueeA_s: c.instant_s,
    but: freine ? 'freiner_avant_le_virage' : cede ? 'ceder_le_relais' : choix.roue ? (choix.roue.id === tenue ? 'tenir_la_roue' : 'prendre_la_roue') : passage ? (attend ? 'attendre_pour_passer' : 'depasser') : plan ? (meneAbrite && collabore ? 'mener_mon_relais' : 'tenir_mon_plan') : 'laisser_rouler',
    raisons: [
      ...raisonsDeLaManoeuvre(cause, conduite, plan, visee_w, demandee_w > visee_w, choix, raisonPasse),
      ...(relais.raison ? [relais.raison] : []),
      ...(allureTenue_w > visee_w + 0.5 ? [{
        code: 'mener_abrite',
        explication: `Je mène${collabore ? ' mon relais' : ''} : je compte sur ${Math.round(100 * abriPlan_ratio)} % d'abri dans le groupe, je tiens ${allureMenee_m_s > (allurePlan_m_s as number) + 0.05 ? "l'allure du groupe" : "l'allure de mon plan"} (${Math.round(allureMenee_m_s * 3.6)} km/h) à ${allureTenue_w.toFixed(0)} W, plus que les ${visee_w.toFixed(0)} W qu'il me faudrait seul.`,
      }] : []),
    ],
    visees,
    cadre: [],
    echeance_s: c.instant_s, // réévaluée à chaque pas
    declencheurs: [],
    impossibilite: impossibiliteDeLaManoeuvre(c, intention, demandee_w, freine, plan),
  };
  const tient = enRoue !== null && choix.roue === enRoue;
  return { volonte, roue: roueTenue, relais: relais.relais, ...(relais.refuse_s === undefined ? {} : { relaisRefuse_s: relais.refuse_s }), balancier: null, chasse: tient ? decision?.chasse ?? null : null, arbitrage: tient ? decision?.arbitrage ?? null : null };
}
