// L'Intention (minutes) passe par la brique « décider » (UF 6.1), à comportement égal à celui de la 0.6.0 : des choix, des règles dures qui en écartent
// (les vetos, écrits dans la trace), deux envies pesées. Les chantiers suivants n'auront qu'à y ajouter des choix (collaborer, finir seul…) et des envies.
import type { Arbitrage, Cadre, ChoixEcarte, Croyances, MemoireVouloir, PlanEffort, Raison, Volonte } from '../../contrats/index.ts';
import { ABRI, ATTAQUE, CHASSE, CONDUITE, ECHAPPEE, EFFORT, ENVIES, INTENTION, ROUE, RYTHME, SPRINT, TEST, VOULOIR } from '../parametres.ts';
import { intersecter } from './cadre.ts';
import { trace } from './chasse.ts';
import { SANS_RELAYER, abriDansUneRoue, faiblesseCrue, puissanceDuTour_w, relayeurs_n } from './relais.ts';
import { comparaisonLisible, forceCrue, seComparer, type Comparaison } from './comparer.ts';
import { decider, type Envie, type Tenue } from './decider.ts';
import { pointe_w, puissanceSprint_w, raisonDeCause } from './niveaux.ts';
import { puissanceMaxDevant, puissanceNecessaire, puissancePlanifiee, vitessePlanifiee } from './planification.ts';

/** Ce que l'Intention peut vouloir, dans l'ordre où il le préfère à égalité. */
export type ButIntention = 'chasser' | 'mettre_du_rythme' | 'collaborer' | 'rester_dans_le_groupe' | 'ne_plus_rouler' | 'suivre_mon_plan' | 'laisser_filer' | 'finir_seul' | 'tester' | 'attaquer' | 'contrer' | 'suivre_l_attaque' | 'sprinter' | 'tenir_mon_seuil' | 'laisser_rouler';
const BUTS: readonly ButIntention[] = ['chasser', 'mettre_du_rythme', 'collaborer', 'rester_dans_le_groupe', 'ne_plus_rouler', 'suivre_mon_plan', 'laisser_filer', 'finir_seul', 'tester', 'attaquer', 'contrer', 'suivre_l_attaque', 'sprinter', 'tenir_mon_seuil', 'laisser_rouler'];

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
  /** L'abri qu'il attend en se relayant (UF 6.4) : celui d'une roue, le temps qu'il passe derrière les autres de son groupe (0 : seul). */
  readonly abriRelais_ratio: number;
  /** Où il se croit dans son groupe (UF 6.4) : de −1, le plus fort, à 1, le plus faible. */
  readonly faiblesse: number;
  /** Ce qu'il croit qu'il lui reste de sa force (UF 6.4 : relayer se paie sur elle). */
  readonly force_ratio: number;
  /** Ce qu'il donne, comparé à ce que donnent les autres (UF 6.5). */
  readonly comparaison: Comparaison;
  /** Il a cessé de relayer à sa dernière évaluation (UF 6.5). */
  readonly rancunier: boolean;
  /** Le temps qu'il croit mettre jusqu'à l'arrivée seul, à son plan (UF 6.6 ; 0 sans plan). */
  readonly tempsSeul_s: number;
  /** Le temps qu'il croit mettre avec son groupe, à leur allure (UF 6.6 ; null : seul, ou pas encore assez roulé avec eux pour le dire). */
  readonly tempsGroupe_s: number | null;
  /** Ceux de son groupe qu'il croit ne pas pouvoir suivre sa roue, à son plan, ici (UF 6.6), et combien ils sont. */
  readonly lachables_n: number;
  readonly groupe_n: number;
  /** (UF 6.11) Il veut savoir ce que valent les autres (son profil) ; une bosse devant lui ; ceux de son groupe dont il est incertain ; son test. */
  readonly veutSavoir: boolean;
  readonly bosse: boolean;
  readonly incertains_n: number;
  readonly testEnCours: boolean;
  readonly testRecent: boolean;
  readonly devant_n: number;
  /** (UF 6.12) Il a intérêt à garder les rivaux derrière (son profil) ; les rivaux dangereux qu'il voit lâchés derrière son groupe. */
  readonly veutRythme: boolean;
  readonly rivauxLaches: readonly string[];
  /** (UF 6.13) Ses envies d'attaquer et de suivre (son profil) ; ce qu'il croit de son groupe ; l'attaque qu'il voit ; où en sont les siennes. */
  readonly veutAttaquer: boolean;
  readonly veutSuivre: boolean;
  readonly plusFaibles_n: number;
  readonly attaqueVue: { readonly id: string; readonly dangereux: boolean } | null;
  /** (UF 6.13) L'attaque qu'il a vue, reprise à l'instant (UF 6.20 : ou l'échappée qu'il savait devant, par la course) : un contre est possible. */
  readonly reprise: { readonly id: string; readonly echappee: boolean } | null;
  readonly attaqueEnCours: boolean;
  readonly attaqueRecente: boolean;
  readonly suiviEnCours: string | null;
  /** (UF 6.14) Il veut garder leur avance (son profil), et il se croit échappé. */
  readonly veutEchappee: boolean;
  readonly echappe: boolean;
  /** (UF 6.15) Il veut gagner le sprint (son profil) ; la ligne ; il l'a lancé ; ce qu'il y mettrait ici ; sa pointe. */
  readonly veutSprinter: boolean;
  /** (UF 6.18) Il veut reprendre ceux de devant (son profil) ; le groupe de tête, s'il n'y est pas : ce qu'il faudrait pour le reprendre. */
  readonly veutChasser: boolean;
  readonly chasse: Chasse | null;
  readonly reste_m: number;
  readonly sprintLance: boolean;
  readonly puissanceSprint_w: number;
  readonly pointe_w: number;
  /** (UF 6.16) Le coureur qu'il voit devant, hors de son groupe, trop loin pour être repris d'ici la ligne : la victoire n'est plus à sa portée. */
  readonly devantHorsPortee: { readonly id: string; readonly n: number; readonly ecart_m: number } | null;
}

const LISIBLE: Record<ButIntention, string> = {
  chasser: 'rouler pour reprendre ceux de devant',
  mettre_du_rythme: 'mettre du rythme',
  collaborer: 'collaborer',
  rester_dans_le_groupe: 'suivre sans relayer',
  ne_plus_rouler: 'ne plus rouler pour les autres',
  suivre_mon_plan: 'suivre mon plan',
  laisser_filer: 'laisser filer le groupe',
  finir_seul: 'finir seul',
  tester: 'tester les autres',
  attaquer: 'attaquer',
  contrer: 'contrer',
  suivre_l_attaque: 'suivre l’attaque',
  sprinter: 'lancer le sprint',
  tenir_mon_seuil: 'm’en tenir à mon seuil',
  laisser_rouler: 'laisser rouler',
};
const lisible = (ch: ChoixIntention): string => LISIBLE[ch.but];
/** Les choix où il prend ses relais : collaborer, et collaborer plus fort (mettre du rythme, UF 6.12 ; chasser, UF 6.18). */
const COLLABORE: readonly ButIntention[] = ['collaborer', 'mettre_du_rythme', 'chasser'];

/** Tous ses choix, et le cadre de chacun. */
function choixPossibles(x: Situation): ChoixIntention[] {
  const effortCourt_w = Math.max(x.plafondPlan_w, x.seuil_w * Math.max(...ENVIES.efforts_ratio));
  // rester dans le groupe (UF 6.3) : il compte sur l'abri qu'il y a eu ; l'allure de son plan est plus vive que seul, et quand il mène, il la tient jusqu'à son seuil
  const abri = x.abriVecu_ratio >= INTENTION.abriCompteMin_ratio ? x.abriVecu_ratio : 0;
  const cadre: Record<ButIntention, ChoixIntention> = {
    // collaborer (UF 6.4) : la même chose, et quand il mène, son tour, au-dessus de son seuil s'il le faut, jusqu'à l'effort court qu'il se laisse
    // (il compte sur ce que le relais lui rapportera, s'il l'attend meilleur que ce qu'il a eu)
    collaborer: { but: 'collaborer', plafond_w: Math.max(x.plafondPlan_w, x.seuil_w), effortCourt_w, abriCompte_ratio: Math.max(abri, x.abriRelais_ratio) },
    // mettre du rythme (UF 6.12) : collaborer, à plus que son plan
    // chasser (UF 6.18) : collaborer, à plus que son plan, pour reprendre ceux de devant
    chasser: { but: 'chasser', plafond_w: Math.max(x.plafondPlan_w * CHASSE.puissance_ratio, x.seuil_w), effortCourt_w, abriCompte_ratio: Math.max(abri, x.abriRelais_ratio) },
    mettre_du_rythme: { but: 'mettre_du_rythme', plafond_w: Math.max(x.plafondPlan_w * RYTHME.puissance_ratio, x.seuil_w), effortCourt_w, abriCompte_ratio: Math.max(abri, x.abriRelais_ratio) },
    rester_dans_le_groupe: { but: 'rester_dans_le_groupe', plafond_w: abri > 0 ? Math.max(x.plafondPlan_w, x.seuil_w) : x.plafondPlan_w, effortCourt_w, abriCompte_ratio: abri },
    // ne plus rouler pour les autres (UF 6.5) : il reste avec eux, mais ne compte plus sur leur abri : devant, il roule son plan de coureur seul, pas l'allure du groupe
    ne_plus_rouler: { but: 'ne_plus_rouler', plafond_w: x.plafondPlan_w, effortCourt_w, abriCompte_ratio: 0 },
    suivre_mon_plan: { but: 'suivre_mon_plan', plafond_w: x.plafondPlan_w, effortCourt_w: null, abriCompte_ratio: 0 },
    laisser_filer: { but: 'laisser_filer', plafond_w: x.plafondPlan_w, effortCourt_w: null, abriCompte_ratio: 0 },
    // finir seul (UF 6.6) : il roule son plan de coureur seul, sans attendre personne ni prendre une roue plus lente que lui ; sans à-coup (attaquer, UF 6.13)
    finir_seul: { but: 'finir_seul', plafond_w: x.plafondPlan_w, effortCourt_w: null, abriCompte_ratio: 0 },
    // attaquer, contrer, suivre (UF 6.13) : un effort au-dessus de son plan
    attaquer: { but: 'attaquer', plafond_w: Math.max(x.plafondPlan_w, x.seuil_w * ATTAQUE.puissance_ratio), effortCourt_w: Math.max(x.plafondPlan_w, x.seuil_w * ATTAQUE.puissance_ratio), abriCompte_ratio: 0 },
    contrer: { but: 'contrer', plafond_w: Math.max(x.plafondPlan_w, x.seuil_w * ATTAQUE.puissance_ratio), effortCourt_w: Math.max(x.plafondPlan_w, x.seuil_w * ATTAQUE.puissance_ratio), abriCompte_ratio: 0 },
    suivre_l_attaque: { but: 'suivre_l_attaque', plafond_w: Math.max(x.plafondPlan_w, x.seuil_w * ATTAQUE.suivre_ratio), effortCourt_w: Math.max(x.plafondPlan_w, x.seuil_w * ATTAQUE.suivre_ratio), abriCompte_ratio: 0 },
    // tester (UF 6.11) : un effort court au-dessus de son plan, pour voir qui suit
    tester: { but: 'tester', plafond_w: Math.max(x.plafondPlan_w, x.seuil_w * TEST.puissance_ratio), effortCourt_w: Math.max(x.plafondPlan_w, x.seuil_w * TEST.puissance_ratio), abriCompte_ratio: 0 },
    sprinter: { but: 'sprinter', plafond_w: Math.max(x.plafondPlan_w, x.pointe_w), effortCourt_w: Math.max(x.plafondPlan_w, x.pointe_w), abriCompte_ratio: 0 },
    tenir_mon_seuil: { but: 'tenir_mon_seuil', plafond_w: x.seuil_w, effortCourt_w: null, abriCompte_ratio: 0 },
    laisser_rouler: { but: 'laisser_rouler', plafond_w: x.seuil_w * VOULOIR.plancherCadreIntention_ratio, effortCourt_w: null, abriCompte_ratio: 0 },
  };
  return BUTS.filter((b) => (b !== 'tester' || x.veutSavoir) && (b !== 'mettre_du_rythme' || x.veutRythme) && (b !== 'chasser' || x.veutChasser)
    && ((b !== 'attaquer' && b !== 'contrer') || x.veutAttaquer) && (b !== 'suivre_l_attaque' || x.veutSuivre) && (b !== 'sprinter' || x.veutSprinter)).map((b) => cadre[b]);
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
  if (!x.enGroupe && (SANS_RELAYER.includes(ch.but) || ch.but === 'laisser_filer' || ch.but === 'collaborer' || ch.but === 'finir_seul' || ch.but === 'tester' || ch.but === 'mettre_du_rythme' || ch.but === 'chasser' || ch.but === 'contrer' || ch.but === 'suivre_l_attaque' || (ch.but === 'attaquer' && !x.attaqueEnCours))) return { code: 'seul', explication: 'Je ne vois personne avec qui rouler.' };
  // finir seul (UF 6.6) : seulement s'il croit aller plus vite qu'eux, et les lâcher (sinon ils resteraient dans sa roue)
  if (ch.but === 'finir_seul') {
    if (x.tempsGroupe_s === null) return { code: 'pas_encore', explication: 'Je n’ai pas encore assez roulé avec eux pour comparer.' };
    if (x.tempsSeul_s >= x.tempsGroupe_s) return { code: 'groupe_plus_rapide', explication: `Avec eux, j'irais plus vite que seul (${minutes(x.tempsGroupe_s)} contre ${minutes(x.tempsSeul_s)}).` };
    if (x.lachables_n < INTENTION.lacherPart_ratio * x.groupe_n) {
      return { code: 'ils_suivraient', explication: `Je n'en crois que ${x.lachables_n} sur ${x.groupe_n} incapables de tenir ma roue ici : les autres y resteraient.` };
    }
  }
  // mettre du rythme (UF 6.12) : seulement s'il voit un rival dangereux lâché, et s'il lui reste de la force
  if (ch.but === 'mettre_du_rythme') {
    if (x.rivauxLaches.length === 0) return { code: 'personne_a_garder', explication: 'Je ne vois aucun rival dangereux lâché derrière nous.' };
    if (x.force_ratio < RYTHME.forceMin_ratio) return { code: 'force_basse', explication: `Il me reste ${Math.round(100 * x.force_ratio)} % de ma force : je ne peux pas durcir.` };
  }
  // chasser (UF 6.18) : un groupe devant le sien, qu'on peut encore reprendre, et de la force
  if (ch.but === 'chasser') {
    if (x.chasse === null) return { code: 'personne_devant', explication: 'Personne n’est devant notre groupe.' };
    if (x.chasse.besoin_ratio > CHASSE.besoinMax_ratio) {
      return { code: 'trop_loin', explication: `${devantLisible(x.chasse)} : il faudrait aller ${Math.round(100 * x.chasse.besoin_ratio)} % plus vite qu'eux jusqu'à la ligne ; on ne les reprendra pas.` };
    }
    if (x.force_ratio < CHASSE.forceMin_ratio) return { code: 'force_basse', explication: `Il me reste ${Math.round(100 * x.force_ratio)} % de ma force : je ne peux pas chasser.` };
  }
  // attaquer, contrer (UF 6.13) : une fois parti, il va au bout ; sinon, de la force, du temps depuis la dernière, près de la tête ; contrer, juste après une reprise
  if ((ch.but === 'attaquer' || ch.but === 'contrer') && !x.attaqueEnCours) {
    if (x.attaqueRecente) return { code: 'deja_attaque', explication: 'J’ai attaqué il y a peu.' };
    // (UF 6.20 : un contre se tente avec moins : le groupe souffle, c'est le moment)
    if (x.force_ratio < (ch.but === 'contrer' ? ATTAQUE.contreForceMin_ratio : ATTAQUE.forceMin_ratio)) return { code: 'force_basse', explication: `Il me reste ${Math.round(100 * x.force_ratio)} % de ma force : pas de quoi ${ch.but === 'contrer' ? 'contrer' : 'attaquer'}.` };
    if (x.devant_n > ATTAQUE.devantMax_n) return { code: 'pas_devant', explication: `J’ai ${x.devant_n} coureurs devant moi : je suis trop loin pour attaquer.` };
    if (ch.but === 'contrer' && x.reprise === null) return { code: 'rien_a_contrer', explication: 'Aucune attaque ne vient d’être reprise.' };
    if (ch.but === 'attaquer' && x.reprise !== null) return { code: 'contre_possible', explication: `${majuscule(repriseLisible(x.reprise))} : c’est un contre, pas une attaque.` };
  }
  if ((ch.but === 'attaquer' || ch.but === 'contrer') && x.attaqueEnCours && ch.but === 'contrer') return { code: 'attaque_en_cours', explication: 'J’attaque déjà.' };
  // suivre l'attaque (UF 6.13) : seulement s'il en voit une (ou la suit déjà), et s'il lui reste de la force
  if (ch.but === 'suivre_l_attaque' && x.suiviEnCours === null) {
    if (x.attaqueVue === null) return { code: 'pas_d_attaque', explication: 'Personne n’attaque.' };
    if (x.force_ratio < ATTAQUE.suivreForceMin_ratio) return { code: 'force_basse', explication: `Il me reste ${Math.round(100 * x.force_ratio)} % de ma force : je ne peux pas suivre.` };
  }
  // lancer le sprint (UF 6.15) : à `SPRINT.lancement_m` de la ligne
  if (ch.but === 'sprinter' && x.reste_m > SPRINT.lancement_m) {
    return { code: 'trop_loin', explication: `La ligne est à ${Math.round(x.reste_m)} m : trop loin pour lancer le sprint.` };
  }
  if (ch.but === 'sprinter' && !x.sprintLance && x.devantHorsPortee) {
    const h = x.devantHorsPortee;
    return { code: 'hors_de_portee', explication: `${h.n === 1 ? h.id : `Le groupe de ${h.id} (${h.n})`} est ${Math.round(h.ecart_m)} m devant ${h.n === 1 && h.ecart_m >= 0 ? 'moi' : 'nous'}, et la ligne à ${Math.round(x.reste_m)} m : je ne peux plus gagner.` };
  }
  if (ch.but === 'sprinter' && !x.sprintLance && x.force_ratio < SPRINT.forceMin_ratio) {
    return { code: 'force_basse', explication: `Il me reste ${Math.round(100 * x.force_ratio)} % de ma force : pas de quoi sprinter.` };
  }
  // tester (UF 6.11) : une fois parti, il va au bout de ses 20 s ; sinon, il lui faut une bosse, de la force, du temps depuis le dernier, et un doute
  if (ch.but === 'tester' && !x.testEnCours) {
    if (x.testRecent) return { code: 'deja_teste', explication: 'J’ai testé les autres il y a peu.' };
    if (!x.bosse) return { code: 'pas_de_bosse', explication: 'Pas de bosse devant moi : accélérer ici ne dirait rien de ce qu’ils valent.' };
    if (x.force_ratio < TEST.forceMin_ratio) return { code: 'force_basse', explication: `Il me reste ${Math.round(100 * x.force_ratio)} % de ma force : je ne la gaspille pas à tester.` };
    if (x.devant_n > TEST.devantMax_n) return { code: 'pas_devant', explication: `J’ai ${x.devant_n} coureurs devant moi : d’ici, je ne verrais pas qui suit.` };
    if (x.incertains_n === 0) return { code: 'je_sais', explication: 'Je sais déjà ce que valent ceux de mon groupe.' };
  }
  return null;
}

/** Les envies de l'Intention (UF 6.1). */
function envies(x: Situation, ponderations: Readonly<Record<string, number>>): Envie<ChoixIntention>[] {
  // (UF 6.9) les poids des envies, pondérés par son Objectif
  const P = Object.fromEntries(Object.entries(INTENTION.poids).map(([k, v]) => [k, v * (ponderations[k] ?? 1)])) as Record<keyof typeof INTENTION.poids, number>;
  return [
    // suivre mon plan : la part de ce que son plan lui demande que le choix lui laisse donner
    { nom: 'suivre mon plan', poids: P.plan, noter: (ch) => (x.plafondPlan_w > 0 ? Math.min(1, ch.plafond_w / x.plafondPlan_w) : 1) },
    // rester dans le groupe : avec d'autres, le choix lui laisse-t-il de quoi pousser un peu, peu de temps, pour ne pas les perdre (seul : rien à perdre)
    // (finir seul, UF 6.6 : il les quitte de son plein gré, il ne craint pas de les perdre)
    { nom: 'rester dans le groupe', poids: P.groupe, noter: (ch) => (!x.enGroupe || ch.effortCourt_w !== null || ch.but === 'finir_seul' ? 1 : 0) },
    // partager l'effort (UF 6.4) : prendre ses relais
    { nom: 'partager l’effort', poids: P.partager, noter: (ch) => (COLLABORE.includes(ch.but) ? 1 : 0) },
    // ménager ma force (UF 6.4) : un relais se paie sur elle ; quand il en a peu, il ne relaie plus
    // (UF 6.11 : un test en coûte `TEST.cout_ratio`, rapporté à ce qu'il en a)
    {
      // (UF 6.18 : chasser lui coûte `CHASSE.cout_ratio` de plus : il ne chasse que si l'urgence le vaut)
      nom: 'ménager ma force', poids: P.force, noter: (ch) => (COLLABORE.includes(ch.but) ? Math.max(0, Math.min(1, x.force_ratio / (INTENTION.forceRelais_ratio + INTENTION.forceRelaisFaible_ratio * Math.max(0, x.faiblesse))) - (ch.but === 'chasser' ? CHASSE.cout_ratio : 0))
        : ch.but === 'tester' && !x.testEnCours ? 1 - TEST.cout_ratio / Math.max(x.force_ratio, TEST.cout_ratio)
          : (ch.but === 'attaquer' || ch.but === 'contrer') && !x.attaqueEnCours ? 1 - ATTAQUE.cout_ratio / Math.max(x.force_ratio, ATTAQUE.cout_ratio)
            : ch.but === 'suivre_l_attaque' && x.suiviEnCours === null ? 1 - ATTAQUE.suivreCout_ratio / Math.max(x.force_ratio, ATTAQUE.suivreCout_ratio) : 1),
      // (UF 6.15 : au sprint, sa force n'a plus d'autre usage : « ménager ma force » ne l'en retient pas)
    },
    // ne pas rouler pour qui ne relaie pas (UF 6.5) : mécontent, il ne collabore plus ; très mécontent, il ne tient même plus l'allure du groupe quand il est devant
    { nom: 'ne pas rouler pour les autres', poids: P.rancoeur, noter: (ch) => noteRancoeur(ch.but, x.comparaison.mecontentement_ratio, x.rancunier) },
    // finir le plus tôt (UF 6.6) : le temps qu'il attend de chaque choix, avec son groupe ou seul, rapporté au meilleur
    { nom: 'finir le plus tôt', poids: P.temps, noter: (ch) => noteTemps(tempsAttendu(ch.but, x), Math.min(x.tempsSeul_s, x.tempsGroupe_s ?? Infinity)) },
    // reprendre ceux de devant (UF 6.18) : d'autant plus que le temps presse pour les reprendre, et qu'il les croit dangereux
    ...(x.veutChasser ? [{ nom: 'reprendre ceux de devant', poids: P.chasse, noter: (ch: ChoixIntention) => (ch.but === 'chasser' && x.chasse ? x.chasse.urgence_ratio : 0) }] : []),
    // garder les rivaux derrière (UF 6.12) : seulement s'il y a intérêt (sinon, rien ne change pour lui)
    ...(x.veutRythme ? [{ nom: 'garder les rivaux derrière', poids: P.rythme, noter: (ch: ChoixIntention) => (ch.but === 'mettre_du_rythme' && x.rivauxLaches.length > 0 ? 1 : 0) }] : []),
    // faire la différence (UF 6.13) : la part de son groupe qu'il croit plus faible, ou leur mésentente ; à moitié sur le plat ; un contre, le groupe souffle
    ...(x.veutAttaquer ? [{ nom: 'faire la différence', poids: P.attaque, noter: (ch: ChoixIntention) => noteAttaque(ch.but, x) }] : []),
    // ne pas laisser partir un rival (UF 6.13) : suivre l'attaque de qui il croit dangereux
    ...(x.veutSuivre ? [{ nom: 'ne pas laisser partir un rival', poids: P.suivre, noter: (ch: ChoixIntention) => (ch.but !== 'suivre_l_attaque' ? 0 : x.suiviEnCours !== null || x.attaqueVue?.dangereux ? 1 : 0) }] : []),
    // garder notre avance (UF 6.14) : échappé, il collabore
    ...(x.veutEchappee ? [{ nom: 'garder notre avance', poids: P.echappee, noter: (ch: ChoixIntention) => (x.echappe && (COLLABORE.includes(ch.but)) ? 1 : 0) }] : []),
    // gagner le sprint (UF 6.15) : la ligne à sa portée, il lance
    ...(x.veutSprinter ? [{ nom: 'gagner le sprint', poids: P.sprint, noter: (ch: ChoixIntention) => (ch.but === 'sprinter' ? 1 : 0) }] : []),
    // savoir ce qu'ils valent (UF 6.11) : la part de son groupe dont il est incertain (seulement s'il le veut : sinon, rien ne change pour lui)
    ...(x.veutSavoir ? [{ nom: 'savoir ce qu’ils valent', poids: P.savoir, noter: (ch: ChoixIntention) => (ch.but !== 'tester' ? 0 : x.testEnCours ? 1 : x.incertains_n / Math.max(1, x.groupe_n)) }] : []),
  ];
}

/**
 * Ce qu'il croit de sa course seul et avec son groupe (UF 6.6) : les deux temps, et combien de son groupe il croit incapables de tenir sa roue s'il roule
 * son plan, ici : dans sa roue, un autre n'a besoin que d'une part de sa puissance (sur le plat, l'abri en épargne beaucoup ; en côte, presque rien) ;
 * il ne lâche que ceux qu'il croit plus faibles que cela (`forceCrue`, UF 6.5), moins une marge.
 */
function tempsEtGroupe(c: Croyances, plan: PlanEffort | null, rapport_ratio: number | null): Pick<Situation, 'tempsSeul_s' | 'tempsGroupe_s' | 'lachables_n' | 'groupe_n'> {
  const tempsSeul_s = plan?.tempsRestant_s ?? 0;
  const membres = c.groupe?.membres ?? [];
  let lachables_n = 0;
  if (plan && membres.length > 0) {
    const ici_m = c.resteAParcourir.position_m, v = vitessePlanifiee(plan, ici_m), pente = c.routeDevant[0]?.pente_ratio ?? 0;
    const devant_w = puissanceNecessaire(v, pente, c.soi.ventDeFace_m_s, c.soi.ventDeTravers_m_s, 0);
    const roue_w = puissanceNecessaire(v, pente, c.soi.ventDeFace_m_s, c.soi.ventDeTravers_m_s, abriDansUneRoue());
    const besoin_ratio = devant_w > 0 ? (roue_w / devant_w) * (puissancePlanifiee(plan, ici_m) / c.soi.seuilCru_w) * (1 - INTENTION.margeLacher_ratio) : 0;
    lachables_n = membres.filter((id) => {
      const e = (c.lecture ?? []).find((x) => x.id === id);
      return e !== undefined && e.verdict === 'plus_faible' && forceCrue(e) < besoin_ratio;
    }).length;
  }
  return {
    tempsSeul_s,
    tempsGroupe_s: plan && rapport_ratio !== null && rapport_ratio > 0 && membres.length > 0 ? tempsSeul_s / rapport_ratio : null,
    lachables_n, groupe_n: membres.length,
  };
}

/**
 * L'allure de son groupe rapportée à celle de son plan seul, au même endroit (UF 6.6), lissée sur `rapportGroupe_s` : plus de 1, le groupe l'emmène plus
 * vite qu'il n'irait seul. Au même endroit : en côte, le groupe va lentement, mais lui aussi. Seul (ou sans plan), il l'oublie ; au départ, il attend
 * d'être lancé.
 */
export function rapporterLeGroupe(
  c: Croyances, plan: PlanEffort | null, avant: { readonly rapport_ratio: number; readonly depuis_s: number; readonly instant_s: number } | undefined,
): { readonly rapport_ratio: number; readonly depuis_s: number; readonly instant_s: number } | undefined {
  if (!plan || !c.groupe || c.groupe.membres.length === 0) return undefined;
  const v_m_s = vitessePlanifiee(plan, c.resteAParcourir.position_m);
  if (!(v_m_s > 0) || c.soi.vitesse_m_s < VOULOIR.lanceRapport_ratio * v_m_s && !avant) return avant;
  const r = c.groupe.allure_m_s / v_m_s;
  if (!avant) return { rapport_ratio: r, depuis_s: c.instant_s, instant_s: c.instant_s };
  const a = 1 - Math.exp(-(c.instant_s - avant.instant_s) / INTENTION.rapportGroupe_s);
  return { rapport_ratio: avant.rapport_ratio + (r - avant.rapport_ratio) * a, depuis_s: avant.depuis_s, instant_s: c.instant_s };
}

/** Le rapport qu'il retient pour choisir (UF 6.6) : null s'il n'a pas encore assez roulé avec eux. */
export function rapportRetenu(r: { readonly rapport_ratio: number; readonly depuis_s: number } | undefined, instant_s: number): number | null {
  return r && instant_s - r.depuis_s >= INTENTION.rapportGroupeMin_s ? r.rapport_ratio : null;
}

/**
 * Les rivaux lâchés (UF 6.12) : ceux qu'il voit derrière lui, hors de son groupe, à moins de `RYTHME.porteeArriere_m`, et qu'il croit de sa force ou plus
 * forts (sa lecture, UF 6.2).
 */
function rivauxLaches(c: Croyances): string[] {
  if (!c.groupe) return [];
  const membres = new Set(c.groupe.membres);
  return c.autres.filter((a) => a.ecartDevant_m < 0 && -a.ecartDevant_m <= RYTHME.porteeArriere_m && !membres.has(a.id)
    && ['egal', 'plus_fort'].includes((c.lecture ?? []).find((e) => e.id === a.id)?.verdict ?? 'inconnu'))
    .map((a) => a.id);
}

/** Il se croit échappé (UF 6.14) : personne devant lui hors de son groupe, un petit groupe, et d'autres derrière. */
export function echappe(c: Croyances): boolean {
  // (UF 6.17) il connaît la course : son groupe est en tête, petit, et d'autres sont derrière
  if (c.course) {
    const sien = c.course.groupes[c.course.groupesDevant_n];
    return c.course.groupesDevant_n === 0 && sien !== undefined && sien.membres.length <= ECHAPPEE.groupeMax_n && c.course.derriere_n >= ECHAPPEE.derriereMin_n;
  }
  if (!c.groupe || c.groupe.membres.length + 1 > ECHAPPEE.groupeMax_n) return false;
  const membres = new Set(c.groupe.membres);
  const dehors = c.autres.filter((a) => !membres.has(a.id));
  if (dehors.some((a) => a.ecartDevant_m > 0)) return false;
  // derrière : ceux qu'il voit, et ceux qu'il ne voit plus mais dont il se souvient (sa lecture, vus il y a moins de `oubli_s`) : personne n'est devant
  const vus = new Set(c.autres.map((a) => a.id));
  const derriere = dehors.length + (c.lecture ?? []).filter((e) => !vus.has(e.id) && !membres.has(e.id) && e.nonVuDepuis_s <= ECHAPPEE.oubli_s).length;
  return derriere >= ECHAPPEE.derriereMin_n;
}

/**
 * Ce qu'il faudrait pour reprendre ceux de devant (UF 6.18) : le groupe de tête (s'il n'y est pas), son écart, ce qui leur reste jusqu'à la ligne ; la
 * vitesse de plus qu'il faudrait à son groupe pour les reprendre avant (`besoin_ratio`) ; s'il les croit dangereux (`danger_ratio` : 1 s'il en croit
 * un de sa force ou plus fort, ou qu'il ne sait pas ; moins s'il les croit tous plus faibles) ; et l'urgence qu'il en tire.
 */
interface Chasse {
  readonly membres: readonly string[];
  readonly ecart_m: number;
  readonly ecart_s: number;
  readonly resteTete_m: number;
  readonly besoin_ratio: number;
  readonly danger_ratio: number;
  readonly urgence_ratio: number;
  /** (UF 6.19) Combien ils sont à relayer, lui compris, et la puissance de ses tours. */
  readonly relayeurs_n: number;
  readonly tour_w: number;
}

function aChasser(c: Croyances, ponderations: Readonly<Record<string, number>>): Pick<Situation, 'veutChasser' | 'chasse'> {
  const veutChasser = (ponderations['chasse'] ?? 0) > 0;
  const course = c.course;
  const tete = course?.groupes[0], sien = course?.groupes[course.groupesDevant_n];
  if (!veutChasser || !course || course.groupesDevant_n === 0 || !tete || !sien) return { veutChasser, chasse: null };
  const resteTete_m = Math.max(1, c.resteAParcourir.distance_m - tete.ecart_m);
  const besoin_ratio = (tete.ecart_m / (resteTete_m / Math.max(tete.vitesse_m_s, 1))) / Math.max(sien.vitesse_m_s, 1);
  const verdicts = tete.membres.map((id) => (c.lecture ?? []).find((e) => e.id === id)?.verdict ?? 'inconnu');
  const danger_ratio = verdicts.some((v) => v !== 'plus_faible') ? 1 : CHASSE.dangerFaible_ratio;
  const urgence_ratio = Math.min(1, besoin_ratio / CHASSE.besoinPlein_ratio) * danger_ratio;
  return { veutChasser, chasse: { membres: tete.membres, ecart_m: tete.ecart_m, ecart_s: tete.ecart_s, resteTete_m, besoin_ratio, danger_ratio, urgence_ratio, relayeurs_n: relayeurs_n(c), tour_w: puissanceDuTour_w(c, 'chasser') } };
}

/** Un écart lisible : « 25 s », « 1 min 40 ». */
function ecartLisible(s: number): string {
  const t = Math.round(Math.abs(s));
  return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min${t % 60 ? ` ${String(t % 60).padStart(2, '0')}` : ''}`;
}

/** Ceux de devant, lisibles : « coureur-3 et coureur-8 sont à 45 s, à 12 km de la ligne ». */
function devantLisible(ch: Chasse): string {
  const qui = ch.membres.length <= 3 ? ch.membres.join(', ').replace(/, ([^,]*)$/, ' et $1') : `un groupe de ${ch.membres.length}`;
  return `${qui} ${ch.membres.length > 1 ? 'sont' : 'est'} à ${ecartLisible(ch.ecart_s)} devant, à ${(ch.resteTete_m / 1000).toFixed(1).replace('.', ',')} km de la ligne`;
}

/** Le sprint (UF 6.15) : veut-il le gagner (son profil), où est la ligne, ce qu'il y mettrait, l'a-t-il lancé. */
function auSprint(c: Croyances, ponderations: Readonly<Record<string, number>>, precedente: Volonte | null): Pick<Situation, 'veutSprinter' | 'reste_m' | 'sprintLance' | 'puissanceSprint_w' | 'pointe_w' | 'devantHorsPortee'> {
  const veutSprinter = (ponderations['sprint'] ?? 0) > 0;
  const reste_m = c.resteAParcourir.distance_m;
  return { veutSprinter, reste_m, sprintLance: veutSprinter && precedente?.but === 'sprinter', puissanceSprint_w: puissanceSprint_w(c), pointe_w: pointe_w(c),
    devantHorsPortee: veutSprinter && reste_m <= SPRINT.finale_m ? horsDePortee(c, reste_m) : null };
}

/**
 * (UF 6.16) Le plus avancé des coureurs devant lui, hors de son groupe, trop loin pour être repris d'ici la ligne ; (UF 6.17) il connaît la course :
 * le groupe de tête, s'il n'y est pas.
 */
function horsDePortee(c: Croyances, reste_m: number): { id: string; n: number; ecart_m: number } | null {
  if (c.course) {
    const tete = c.course.groupes[0];
    return c.course.groupesDevant_n > 0 && tete && tete.ecart_m > reste_m * SPRINT.portee_ratio ? { id: tete.membres[0] as string, n: tete.membres.length, ecart_m: tete.ecart_m } : null;
  }
  const membres = new Set(c.groupe?.membres ?? []);
  let loin: { id: string; n: number; ecart_m: number } | null = null;
  for (const a of c.autres) {
    if (membres.has(a.id) || a.ecartDevant_m <= reste_m * SPRINT.portee_ratio) continue;
    if (!loin || a.ecartDevant_m > loin.ecart_m) loin = { id: a.id, n: 1, ecart_m: a.ecartDevant_m };
  }
  return loin;
}

/** Une reprise en mots (UF 6.20) : « coureur-3 vient d’être repris », « l’échappée de coureur-3 vient d’être reprise ». */
function repriseLisible(r: { readonly id: string; readonly echappee: boolean }): string {
  return r.echappee ? `l’échappée de ${r.id} vient d’être reprise` : `${r.id} vient d’être repris`;
}

const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** La note de « faire la différence » (UF 6.13). */
function noteAttaque(but: ButIntention, x: Situation): number {
  if (but !== 'attaquer' && but !== 'contrer') return 0;
  if (x.attaqueEnCours) return 1;
  const raison = Math.max(x.plusFaibles_n / Math.max(1, x.groupe_n), x.comparaison.mecontentement_ratio, ATTAQUE.envieBase_ratio);
  // (UF 6.20 : un contre, c'est le moment qui compte, pas la pente : le groupe souffle, sur le plat comme sur une bosse)
  if (but === 'contrer') return Math.max(raison, 1 - ATTAQUE.platAttaque_ratio);
  return Math.min(1, raison * (x.bosse ? 1 : ATTAQUE.platAttaque_ratio));
}

/** Une attaque qu'il voit (UF 6.13) : un coureur devant lui, à portée, qui va nettement plus vite que son groupe. */
export function attaqueVue(c: Croyances): string | null {
  const allure_m_s = c.groupe?.allure_m_s ?? c.soi.vitesse_m_s;
  const membres = new Set(c.groupe?.membres ?? []);
  // (le plus en avant de son groupe, lui compris : celui qui attaque en est sorti d'au moins `sortie_m`)
  const tete_m = Math.max(0, ...c.autres.filter((x) => membres.has(x.id)).map((x) => x.ecartDevant_m));
  const a = c.autres.find((x) => x.ecartDevant_m > 0 && x.ecartDevant_m <= ATTAQUE.porteeVue_m && !membres.has(x.id) && x.ecartDevant_m >= tete_m + ATTAQUE.sortie_m
    && x.vitesse_m_s >= Math.max(allure_m_s * ATTAQUE.vitesseVue_ratio, allure_m_s + ATTAQUE.vitesseVueMin_m_s));
  return a?.id ?? null;
}

/** Attaquer, contrer, suivre (UF 6.13) : ce qu'il en veut (son profil), ce qu'il voit, où il en est. */
function attaques(c: Croyances, ponderations: Readonly<Record<string, number>>, m: Pick<MemoireVouloir, 'attaque' | 'suivi' | 'attaqueVue'>): Pick<Situation,
  'veutAttaquer' | 'veutSuivre' | 'plusFaibles_n' | 'attaqueVue' | 'reprise' | 'attaqueEnCours' | 'attaqueRecente' | 'suiviEnCours'> {
  const t = c.instant_s;
  const veutAttaquer = (ponderations['attaque'] ?? 0) > 0, veutSuivre = (ponderations['suivre'] ?? 0) > 0;
  if (!veutAttaquer && !veutSuivre) {
    return { veutAttaquer, veutSuivre, plusFaibles_n: 0, attaqueVue: null, reprise: null, attaqueEnCours: false, attaqueRecente: false, suiviEnCours: null };
  }
  const membres = new Set(c.groupe?.membres ?? []);
  const lu = (id: string): string => (c.lecture ?? []).find((e) => e.id === id)?.verdict ?? 'inconnu';
  const vue = attaqueVue(c);
  // repris : l'attaquant qu'il a vu, revenu dans son groupe, entre `contreApres_s` et `contreAvant_s` après
  // (UF 6.20 : ou l'échappée qu'il savait devant, par la course, et qui est revenue dans son groupe)
  const reprise = m.attaqueVue && t - m.attaqueVue.vue_s >= ATTAQUE.contreApres_s && t - m.attaqueVue.vue_s <= ATTAQUE.contreAvant_s
    && membres.has(m.attaqueVue.id) && vue === null ? { id: m.attaqueVue.id, echappee: m.attaqueVue.echappee === true } : null;
  const suivi = m.suivi && t - m.suivi.debut_s < ATTAQUE.suivreDuree_s && c.autres.some((a) => a.id === m.suivi?.id && a.ecartDevant_m > 0) ? m.suivi.id : null;
  return {
    veutAttaquer, veutSuivre,
    plusFaibles_n: [...membres].filter((id) => lu(id) === 'plus_faible').length,
    attaqueVue: vue === null ? null : { id: vue, dangereux: lu(vue) !== 'plus_faible' },
    reprise,
    attaqueEnCours: m.attaque !== undefined && t - m.attaque.debut_s < ATTAQUE.duree_s,
    attaqueRecente: m.attaque !== undefined && t - m.attaque.debut_s < ATTAQUE.intervalle_s,
    suiviEnCours: suivi,
  };
}

/** Tester (UF 6.11) : veut-il savoir, y a-t-il une bosse, de qui est-il incertain, où en est son test. */
function ceQuIlVeutSavoir(c: Croyances, ponderations: Readonly<Record<string, number>>, dernierTest_s: number | null): Pick<Situation, 'veutSavoir' | 'bosse' | 'incertains_n' | 'testEnCours' | 'testRecent' | 'devant_n'> {
  const devant = c.routeDevant.filter((p) => p.devant_m <= TEST.distance_m);
  const bosse = devant.length > 0 && devant.reduce((s, p) => s + p.pente_ratio, 0) / devant.length >= TEST.pente_ratio;
  const incertains_n = (c.groupe?.membres ?? []).filter((id) => {
    const e = (c.lecture ?? []).find((x) => x.id === id);
    return !e || e.verdict === 'inconnu' || e.confiance_ratio < TEST.confianceSue_ratio;
  }).length;
  const depuis_s = dernierTest_s === null ? Infinity : c.instant_s - dernierTest_s;
  return { veutSavoir: (ponderations['savoir'] ?? 0) > 0, bosse, incertains_n, testEnCours: depuis_s < TEST.duree_s, testRecent: depuis_s < TEST.intervalle_s, devant_n: c.groupe?.devant_n ?? 0 };
}

/** Le temps qu'il attend d'un choix (UF 6.6) : avec son groupe, à leur allure ; sinon, à son plan. */
function tempsAttendu(but: ButIntention, x: Situation): number {
  // (UF 6.15 : au sprint, il va plus vite que seul comme qu'avec eux)
  if (but === 'sprinter') return Math.min(x.tempsSeul_s, x.tempsGroupe_s ?? Infinity);
  return x.tempsGroupe_s !== null && (COLLABORE.includes(but) || but === 'tester' || but === 'attaquer' || but === 'contrer' || but === 'suivre_l_attaque' || SANS_RELAYER.includes(but)) ? x.tempsGroupe_s : x.tempsSeul_s;
}

/** La note de « finir le plus tôt » (UF 6.6) : 1 pour le meilleur temps, 0 à `ecartTemps_ratio` de plus. */
export function noteTemps(t_s: number, meilleur_s: number): number {
  if (!(meilleur_s > 0) || !Number.isFinite(meilleur_s)) return 1;
  return Math.max(0, 1 - (t_s - meilleur_s) / (INTENTION.ecartTemps_ratio * meilleur_s));
}

const minutes = (t_s: number): string => `${Math.round(t_s / 60)} min`;

/** La note de « ne pas rouler pour les autres » (UF 6.5) : sans mécontentement, 1 pour tous les choix (rien ne change). */
export function noteRancoeur(but: ButIntention, mecontentement: number, rancunier = false): number {
  // (rancunier : il a déjà cessé de relayer ; il ne s'y remet que bien moins mécontent, `INTENTION.rancune_ratio` : sinon il reprendrait et cesserait à chaque tour)
  // (la rancune ne joue que sur la reprise des relais : elle ne le rend pas plus mécontent qu'il n'est)
  const m = mecontentement;
  if (COLLABORE.includes(but)) return 1 - (rancunier && m > 0 ? Math.min(1, m + INTENTION.rancune_ratio) : m);
  if (but === 'rester_dans_le_groupe') return 1 - Math.max(0, (m - INTENTION.nePlusRouler_ratio) / (1 - INTENTION.nePlusRouler_ratio));
  return 1;
}

/** Ce qu'il dit de son choix : lequel, ce qu'il en attend, et ce qu'il y sacrifie. */
function raisonsDuChoix(ch: ChoixIntention, c: Croyances, plan: PlanEffort | null, remontee: Raison | null, x: Situation): Raison[] {
  const k = x.comparaison;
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
      if (x.echappe && (COLLABORE.includes(ch.but))) {
        raisons.push({ code: 'garder_l_avance', explication: `Nous sommes échappés (${x.groupe_n + 1} devant, d'autres derrière) : je collabore pour garder notre avance.` });
      }
      if (ch.but === 'collaborer') {
        raisons.push({ code: 'collaborer', explication: `Je collabore : quand je mène, je tiens l'allure du groupe, au-dessus de mon seuil s'il le faut (jusqu'à ${(ch.effortCourt_w as number).toFixed(0)} W), le temps de mon tour ; puis je cède le relais.` });
      }
      if (ch.but === 'ne_plus_rouler') {
        raisons.push({ code: 'ne_plus_rouler', explication: `Je ne roule plus pour les autres : ils ne relaient pas. Devant, je roule mon plan, pas l'allure du groupe ; je leur fais signe de passer.` });
      }
      if (x.attaqueVue && ch.but !== 'suivre_l_attaque' && x.suiviEnCours === null) {
        raisons.push({ code: 'laisser_partir', explication: `${x.attaqueVue.id} attaque : ${x.attaqueVue.dangereux ? 'je ne le suis pas' : 'je le crois plus faible que moi, je le laisse partir'}.` });
      }
      if (k.mecontentement_ratio > 0) {
        raisons.push({ code: 'mecontent', explication: `${comparaisonLisible(k)} Je suis mécontent (${Math.round(100 * k.mecontentement_ratio)} %).` });
      }
      if (ch.but === 'chasser' && x.chasse) {
        raisons.push({ code: 'chasser', explication: `Je roule pour reprendre ceux de devant : ${devantLisible(x.chasse)} ; pour les reprendre avant la ligne, il nous faut ${(100 * x.chasse.besoin_ratio).toFixed(1).replace('.', ',')} % de vitesse de plus qu'eux${x.chasse.danger_ratio < 1 ? ` (je les crois ${x.chasse.danger_ratio <= CHASSE.dangerFaible_ratio ? 'plus faibles que moi' : 'peut-être dangereux'})` : ''}. Je collabore à ${Math.round(100 * CHASSE.puissance_ratio)} % de mon plan ; ${x.chasse.relayeurs_n > 1 ? `nous sommes ${x.chasse.relayeurs_n} à relayer` : 'je suis seul à relayer'} : je mène mes tours à ${Math.round(x.chasse.tour_w)} W.` });
      }
      if (ch.but === 'mettre_du_rythme') {
        raisons.push({ code: 'mettre_du_rythme', explication: `Je mets du rythme : ${x.rivauxLaches.join(', ')} ${x.rivauxLaches.length > 1 ? 'sont lâchés' : 'est lâché'} derrière nous, et je ${x.rivauxLaches.length > 1 ? 'les' : 'le'} crois dangereux ; je collabore à ${Math.round(100 * RYTHME.puissance_ratio)} % de mon plan pour l'empêcher de revenir.` });
      }
      if (SANS_RELAYER.includes(ch.but) || COLLABORE.includes(ch.but)) {
        raisons.push({ code: 'marge_en_groupe', explication: `Je roule avec d'autres : sur un effort court, je me laisse jusqu'à ${(ch.effortCourt_w as number).toFixed(0)} W pour ne pas perdre le groupe.` });
        if (ch.abriCompte_ratio > 0) {
          raisons.push({
            code: 'plan_abrite',
            explication: `J'ai eu ${Math.round(100 * ch.abriCompte_ratio)} % d'abri ces dernières minutes : je compte dessus : à la puissance de mon plan, j'irais plus vite que seul ; quand je mène, j'en tiens l'allure${ch.but === 'collaborer' ? '' : ` jusqu'à mon seuil (${ch.plafond_w.toFixed(0)} W)`}.`,
          });
        }
      } else if (ch.but === 'finir_seul') {
        raisons.push({ code: 'finir_seul', explication: `Je finis seul : à mon plan, je finirais en ${minutes(x.tempsSeul_s)}, avec eux en ${minutes(x.tempsGroupe_s ?? x.tempsSeul_s)} ; j'en crois ${x.lachables_n} sur ${x.groupe_n} incapables de tenir ma roue ici. Je roule mon plan, sans les attendre ni prendre une roue plus lente que moi.` });
      } else if (ch.but === 'attaquer' || ch.but === 'contrer') {
        const pourquoi = ch.but === 'contrer' ? `${x.reprise ? repriseLisible(x.reprise) : 'l’attaquant vient d’être repris'}, le groupe souffle`
          : x.comparaison.mecontentement_ratio > x.plusFaibles_n / Math.max(1, x.groupe_n) ? 'ils ne s’entendent pas' : `j’en crois ${x.plusFaibles_n} sur ${x.groupe_n} plus faibles que moi`;
        raisons.push({ code: ch.but, explication: `${ch.but === 'contrer' ? 'Je contre' : 'J’attaque'} : ${pourquoi}. Je force à ${ch.plafond_w.toFixed(0)} W pendant ${ATTAQUE.duree_s} s pour creuser un écart.` });
      } else if (ch.but === 'suivre_l_attaque') {
        raisons.push({ code: 'suivre_l_attaque', explication: `Je suis l’attaque de ${x.suiviEnCours ?? x.attaqueVue?.id} : je le crois dangereux, je ne le laisse pas partir (jusqu’à ${ch.plafond_w.toFixed(0)} W, ${ATTAQUE.suivreDuree_s} s au plus).` });
      } else if (ch.but === 'sprinter') {
        raisons.push({ code: 'sprinter', explication: `${x.sprintLance ? 'Je sprinte' : 'Je lance le sprint'} : la ligne est à ${Math.round(x.reste_m)} m ; il me reste ${Math.round(100 * x.force_ratio)} % de ma force, de quoi y mettre ${x.puissanceSprint_w.toFixed(0)} W (ma pointe : ${x.pointe_w.toFixed(0)} W), et j'appuie de plus en plus jusqu'à la ligne.` });
      } else if (ch.but === 'tester') {
        raisons.push({ code: 'tester', explication: `Je teste les autres : sur cette bosse, j'accélère à ${(ch.plafond_w).toFixed(0)} W pendant ${TEST.duree_s} s pour voir qui suit ; je suis incertain de ${x.incertains_n} sur ${x.groupe_n}.` });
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
  rapportGroupe_ratio: number | null = null, ponderations: Readonly<Record<string, number>> = {}, dernierTest_s: number | null = null,
  memoire: Pick<MemoireVouloir, 'attaque' | 'suivi' | 'attaqueVue'> = {},
): Volonte {
  const seuil_w = c.soi.seuilCru_w;
  const ici_m = c.resteAParcourir.position_m;
  const plafondPlan_w = plan
    ? Math.max(seuil_w * VOULOIR.plancherCadreIntention_ratio, puissanceMaxDevant(plan, ici_m, EFFORT.horizonCadre_m) * EFFORT.margePlan_ratio) : 0;
  // un coureur en vue devant lui (qu'il pourrait chasser, UF 5.6), ou à portée de roue derrière
  const enGroupe = c.autres.some((a) => a.ecartDevant_m > 0 || Math.abs(a.ecartDevant_m) - ABRI.longueurVelo_m <= ROUE.porteePrise_m);
  // ce qu'il attend des relais (UF 6.4) : l'abri d'une roue, tout le temps où d'autres de son groupe mènent à sa place
  const n = c.groupe ? c.groupe.devant_n + c.groupe.derriere_n + 1 : 1;
  const abriRelais_ratio = n > 1 ? ABRI.base_ratio * Math.exp(-ROUE.ecartVise_m / ABRI.longueur_m) * (n - 1) / n : 0;
  const x: Situation = {
    seuil_w, plafondPlan_w, enGroupe, abriVecu_ratio: c.soi.abriVecu_ratio ?? 0, abriRelais_ratio, force_ratio: c.soi.forceEstimee_ratio, faiblesse: faiblesseCrue(c),
    comparaison: seComparer(c), rancunier: precedente !== null && (SANS_RELAYER as readonly string[]).includes(precedente.but),
    ...tempsEtGroupe(c, plan, rapportGroupe_ratio),
    ...ceQuIlVeutSavoir(c, ponderations, dernierTest_s),
    veutRythme: (ponderations['rythme'] ?? 0) > 0,
    rivauxLaches: (ponderations['rythme'] ?? 0) > 0 ? rivauxLaches(c) : [],
    ...attaques(c, ponderations, memoire),
    ...aChasser(c, ponderations),
    veutEchappee: (ponderations['echappee'] ?? 0) > 0,
    echappe: (ponderations['echappee'] ?? 0) > 0 && echappe(c),
    ...auSprint(c, ponderations, precedente),
  };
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
  const d = decider(permis, envies(x, ponderations), c.instant_s, tenue, (a, b) => a.but === b.but, INTENTION.stabilite);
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
    raisons: [raisonDeCause(cause), ...raisonsDuChoix(ch, c, plan, remontee, x), raisonDeLArbitrage(arbitrage)],
    visees: [{ grandeur: 'vitesseVisee_m_s', valeur: cible_m_s }, ...(ch.abriCompte_ratio > 0 ? [{ grandeur: 'abriCompte_ratio' as const, valeur: ch.abriCompte_ratio }] : [])],
    cadre: intersecter(cadreRecu, propre),
    // (UF 6.15 : dans son dernier kilomètre, celui qui veut gagner le sprint se demande chaque seconde s'il lance)
    echeance_s: c.instant_s + (x.veutSprinter && x.reste_m <= SPRINT.finale_m ? SPRINT.reevaluation_s : VOULOIR.cadenceIntention_s),
    declencheurs: ['reserve_basse'],
    impossibilite: vide
      ? { code: 'reserve_vide', explication: 'Ma réserve est vide : je ne peux plus tenir de vitesse.' }
      : null,
    arbitrage,
  };
}
