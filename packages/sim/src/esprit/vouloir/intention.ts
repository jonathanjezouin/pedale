// L'Intention (minutes) passe par la brique « décider » (UF 6.1), à comportement égal à celui de la 0.6.0 : des choix, des règles dures qui en écartent
// (les vetos, écrits dans la trace), deux envies pesées. Les chantiers suivants n'auront qu'à y ajouter des choix (collaborer, finir seul…) et des envies.
import type { Arbitrage, Cadre, ChoixEcarte, Croyances, PlanEffort, Raison, Volonte } from '../../contrats/index.ts';
import { ABRI, CONDUITE, EFFORT, ENVIES, INTENTION, ROUE, VOULOIR } from '../parametres.ts';
import { intersecter } from './cadre.ts';
import { trace } from './chasse.ts';
import { decider, type Envie, type Tenue } from './decider.ts';
import { raisonDeCause } from './niveaux.ts';
import { puissanceMaxDevant, puissancePlanifiee, vitessePlanifiee } from './planification.ts';

/** Ce que l'Intention peut vouloir, dans l'ordre où il le préfère à égalité. */
export type ButIntention = 'rester_dans_le_groupe' | 'suivre_mon_plan' | 'laisser_filer' | 'tenir_mon_seuil' | 'laisser_rouler';
const BUTS: readonly ButIntention[] = ['rester_dans_le_groupe', 'suivre_mon_plan', 'laisser_filer', 'tenir_mon_seuil', 'laisser_rouler'];

/** Un choix de l'Intention : un but, et le cadre qu'il donne à la Manœuvre (la puissance qu'il s'accorde, et sur un effort court, celle qu'il se laisse). */
export interface ChoixIntention {
  readonly but: ButIntention;
  readonly plafond_w: number;
  readonly effortCourt_w: number | null;
  /** L'abri sur lequel il compte pour son plan (UF 6.3) : celui qu'il a eu, s'il reste dans le groupe ; 0 sinon. */
  readonly abriCompte_ratio: number;
}

/** Ce qu'il sait de lui pour choisir son intention. */
interface Situation {
  readonly seuil_w: number;
  /** Ce que son plan lui demande au plus, devant lui (0 : pas de plan). */
  readonly plafondPlan_w: number;
  /** Il voit un coureur devant lui (qu'il pourrait chasser, UF 5.6), ou en a un à portée de roue derrière : il roule avec d'autres. */
  readonly enGroupe: boolean;
  /** L'abri qu'il a eu ces dernières minutes (UF 6.3) : ce sur quoi il peut compter en restant dans le groupe. */
  readonly abriVecu_ratio: number;
}

const LISIBLE: Record<ButIntention, string> = {
  rester_dans_le_groupe: 'rester dans le groupe',
  suivre_mon_plan: 'suivre mon plan',
  laisser_filer: 'laisser filer le groupe',
  tenir_mon_seuil: 'm’en tenir à mon seuil',
  laisser_rouler: 'laisser rouler',
};
const lisible = (ch: ChoixIntention): string => LISIBLE[ch.but];

/** Tous ses choix, et le cadre de chacun. */
function choixPossibles(x: Situation): ChoixIntention[] {
  const effortCourt_w = Math.max(x.plafondPlan_w, x.seuil_w * Math.max(...ENVIES.efforts_ratio));
  // rester dans le groupe (UF 6.3) : il compte sur l'abri qu'il y a eu ; l'allure de son plan est plus vive que seul, et quand il mène, il la tient jusqu'à son seuil
  const abri = x.abriVecu_ratio >= INTENTION.abriCompteMin_ratio ? x.abriVecu_ratio : 0;
  const cadre: Record<ButIntention, ChoixIntention> = {
    rester_dans_le_groupe: { but: 'rester_dans_le_groupe', plafond_w: abri > 0 ? Math.max(x.plafondPlan_w, x.seuil_w) : x.plafondPlan_w, effortCourt_w, abriCompte_ratio: abri },
    suivre_mon_plan: { but: 'suivre_mon_plan', plafond_w: x.plafondPlan_w, effortCourt_w: null, abriCompte_ratio: 0 },
    laisser_filer: { but: 'laisser_filer', plafond_w: x.plafondPlan_w, effortCourt_w: null, abriCompte_ratio: 0 },
    tenir_mon_seuil: { but: 'tenir_mon_seuil', plafond_w: x.seuil_w, effortCourt_w: null, abriCompte_ratio: 0 },
    laisser_rouler: { but: 'laisser_rouler', plafond_w: x.seuil_w * VOULOIR.plancherCadreIntention_ratio, effortCourt_w: null, abriCompte_ratio: 0 },
  };
  return BUTS.map((b) => cadre[b]);
}

/** Les règles dures : elles écartent des choix avant la notation, et disent pourquoi (les vetos de la trace). */
function veto(ch: ChoixIntention, x: Situation, plan: PlanEffort | null, remontee: Raison | null): Raison | null {
  if (!plan) {
    return ch.but === 'laisser_rouler' ? null : { code: 'sans_plan', explication: 'Il ne me reste rien à parcourir : je n’ai plus d’effort à prévoir.' };
  }
  if (ch.but === 'laisser_rouler') return { code: 'route_devant', explication: 'Il me reste de la route : je ne m’arrête pas de pédaler.' };
  if (remontee?.code === 'force_vide' && ch.but !== 'tenir_mon_seuil') {
    return { code: 'force_vide', explication: `Ma force est vide (${remontee.explication}) : je ne peux rien tenir au-dessus de mon seuil.` };
  }
  if (remontee?.code === 'force_vide') return null;
  // avec d'autres, il ne « suit pas son plan » sans eux : il reste avec eux, ou les laisse filer ; seul, il n'a personne à garder ni à laisser filer
  if (x.enGroupe && ch.but === 'suivre_mon_plan') return { code: 'pas_seul', explication: 'Je roule avec d’autres : je reste avec eux ou je les laisse filer.' };
  if (!x.enGroupe && (ch.but === 'rester_dans_le_groupe' || ch.but === 'laisser_filer')) return { code: 'seul', explication: 'Je ne vois personne avec qui rouler.' };
  return null;
}

/** Les envies de l'Intention (UF 6.1). */
function envies(x: Situation): Envie<ChoixIntention>[] {
  return [
    // suivre mon plan : la part de ce que son plan lui demande que le choix lui laisse donner
    { nom: 'suivre mon plan', poids: INTENTION.poids.plan, noter: (ch) => (x.plafondPlan_w > 0 ? Math.min(1, ch.plafond_w / x.plafondPlan_w) : 1) },
    // rester dans le groupe : avec d'autres, le choix lui laisse-t-il de quoi pousser un peu, peu de temps, pour ne pas les perdre (seul : rien à perdre)
    { nom: 'rester dans le groupe', poids: INTENTION.poids.groupe, noter: (ch) => (!x.enGroupe || ch.effortCourt_w !== null ? 1 : 0) },
  ];
}

/** Ce qu'il dit de son choix : lequel, ce qu'il en attend, et ce qu'il y sacrifie. */
function raisonsDuChoix(ch: ChoixIntention, c: Croyances, plan: PlanEffort | null, remontee: Raison | null): Raison[] {
  const ici_m = c.resteAParcourir.position_m;
  switch (ch.but) {
    case 'tenir_mon_seuil':
      return [{ code: 'impossibilite_remontee', explication: `La manœuvre ne tient plus (${remontee?.explication ?? 'ma force est vide'}) : je m’en tiens à mon seuil (${ch.plafond_w.toFixed(0)} W) le temps de récupérer.` }];
    case 'laisser_rouler':
      return [{ code: 'sans_plan', explication: 'Je n’ai pas de plan d’effort (il ne me reste rien à parcourir) : je laisse rouler.' }];
    default: {
      const p = plan as PlanEffort;
      const raisons: Raison[] = [{
        code: 'suivre_le_plan',
        explication: `Je suis mon plan : ici je compte donner ${puissancePlanifiee(p, ici_m).toFixed(0)} W et rouler vers ${(vitessePlanifiee(p, ici_m) * 3.6).toFixed(0)} km/h.`,
      }];
      if (ch.but === 'rester_dans_le_groupe') {
        raisons.push({ code: 'marge_en_groupe', explication: `Je roule avec d'autres : sur un effort court, je me laisse jusqu'à ${(ch.effortCourt_w as number).toFixed(0)} W pour ne pas perdre le groupe.` });
        if (ch.abriCompte_ratio > 0) {
          raisons.push({
            code: 'plan_abrite',
            explication: `J'ai eu ${Math.round(100 * ch.abriCompte_ratio)} % d'abri ces dernières minutes : je compte dessus : à la puissance de mon plan, j'irais plus vite que seul ; quand je mène, j'en tiens l'allure jusqu'à mon seuil (${ch.plafond_w.toFixed(0)} W).`,
          });
        }
      } else if (ch.but === 'laisser_filer') {
        raisons.push({ code: 'laisser_filer', explication: 'Je roule avec d’autres, mais je ne m’accorde rien au-dessus de mon plan pour les garder.' });
      }
      return raisons;
    }
  }
}

/** La décision en mots : « je reste dans le groupe plutôt que de le laisser filer (rester dans le groupe 1 contre 0) ». */
function raisonDeLArbitrage(a: Arbitrage): Raison {
  const notes = (n: Arbitrage['retenu']): string => n.notes.map((x) => `${x.nom} ${x.note_ratio.toFixed(2).replace('.', ',')}`).join(', ');
  const autre = a.autre ? ` plutôt que ${a.autre.choix} (${notes(a.autre)})` : '';
  const ecartes = a.ecartes && a.ecartes.length > 0 ? ` ; écarté : ${a.ecartes.map((e) => `${e.choix} (${e.raison.explication.replace(/\.$/, '')})`).join(' ; ')}` : '';
  return { code: 'arbitrage_intention', explication: `Je choisis de ${a.retenu.choix} (${notes(a.retenu)})${autre}${ecartes}.` };
}

/**
 * Niveau 2 : intention (minutes). Reçoit le cadre de l'objectif, donne celui de la manœuvre. Ses choix (rester dans le groupe, suivre mon plan, laisser filer,
 * tenir mon seuil, laisser rouler) passent par « décider » (UF 6.1) ; les règles dures en écartent : sans plan, il laisse rouler ; quand la manœuvre remonte
 * que sa force est vide alors que son plan veut sortir du seuil, il s'en tient à son seuil jusqu'à sa prochaine réévaluation. `precedente` : son intention
 * d'avant (le choix qu'il tenait, et depuis quand).
 */
export function evaluerIntention(
  c: Croyances, cadreRecu: Cadre, cause: string, remontee: Raison | null, plan: PlanEffort | null = null, precedente: Volonte | null = null,
): Volonte {
  const seuil_w = c.soi.seuilCru_w;
  const ici_m = c.resteAParcourir.position_m;
  const plafondPlan_w = plan
    ? Math.max(seuil_w * VOULOIR.plancherCadreIntention_ratio, puissanceMaxDevant(plan, ici_m, EFFORT.horizonCadre_m) * EFFORT.margePlan_ratio) : 0;
  // un coureur en vue devant lui (qu'il pourrait chasser, UF 5.6), ou à portée de roue derrière
  const enGroupe = c.autres.some((a) => a.ecartDevant_m > 0 || Math.abs(a.ecartDevant_m) - ABRI.longueurVelo_m <= ROUE.porteePrise_m);
  const x: Situation = { seuil_w, plafondPlan_w, enGroupe, abriVecu_ratio: c.soi.abriVecu_ratio ?? 0 };
  const tous = choixPossibles(x);
  const ecartes: ChoixEcarte[] = [];
  const permis: ChoixIntention[] = [];
  for (const ch of tous) {
    const r = veto(ch, x, plan, remontee);
    if (r) ecartes.push({ choix: lisible(ch), raison: r });
    else permis.push(ch);
  }
  const avant = precedente ? permis.find((ch) => ch.but === precedente.but) : undefined;
  // (il le tient au moins depuis sa dernière évaluation ; sans tenue, `INTENTION.stabilite`, cela ne change rien : seul `garde` le dit dans la trace)
  const tenue: Tenue<ChoixIntention> | null = avant && precedente ? { choix: avant, depuis_s: precedente.evalueeA_s } : null;
  const d = decider(permis, envies(x), c.instant_s, tenue, (a, b) => a.but === b.but, INTENTION.stabilite);
  if (!d) throw new Error('intention : aucun choix permis'); // (les règles dures en laissent toujours un : laisser rouler sans plan, tenir son seuil avec)
  const ch = d.retenu.choix;
  const arbitrage: Arbitrage = { niveau: 'intention', retenu: trace(d.retenu, lisible), autre: d.autre ? trace(d.autre, lisible) : null, garde: d.garde, ecartes };
  const cible_m_s = plan ? vitessePlanifiee(plan, ici_m) : c.soi.vitesse_m_s;
  // Il ne sort jamais de la chaussée utile : la plus étroite de celles qu'il voit devant, moins sa marge au bord.
  const utile_m = c.routeDevant.length > 0
    ? Math.max(0, Math.min(...c.routeDevant.map((p) => Math.min(p.demiLargeurGauche_m, p.demiLargeurDroite_m))) - CONDUITE.margeBordVoulue_m)
    : null;
  const propre: Cadre = [
    { grandeur: 'puissanceVisee_w', min: 0, max: ch.plafond_w },
    // rester dans le groupe (UF 5.3) : il se laisse de quoi pousser un peu, peu de temps, pour ne pas le perdre ; sa Manœuvre en décide, contre son envie de suivre son plan
    ...(ch.effortCourt_w !== null ? [{ grandeur: 'puissanceEffortCourt_w' as const, min: 0, max: ch.effortCourt_w }] : []),
    ...(utile_m === null ? [] : [{ grandeur: 'positionLateraleVisee_m' as const, min: -utile_m, max: utile_m }]),
  ];
  const vide = c.soi.fondEstime_ratio <= VOULOIR.seuilReserveVide_ratio;
  return {
    niveau: 'intention',
    evalueeA_s: c.instant_s,
    but: ch.but,
    raisons: [raisonDeCause(cause), ...raisonsDuChoix(ch, c, plan, remontee), raisonDeLArbitrage(arbitrage)],
    visees: [{ grandeur: 'vitesseVisee_m_s', valeur: cible_m_s }, ...(ch.abriCompte_ratio > 0 ? [{ grandeur: 'abriCompte_ratio' as const, valeur: ch.abriCompte_ratio }] : [])],
    cadre: intersecter(cadreRecu, propre),
    echeance_s: c.instant_s + VOULOIR.cadenceIntention_s,
    declencheurs: ['reserve_basse'],
    impossibilite: vide
      ? { code: 'reserve_vide', explication: 'Ma réserve est vide : je ne peux plus tenir de vitesse.' }
      : null,
    arbitrage,
  };
}
