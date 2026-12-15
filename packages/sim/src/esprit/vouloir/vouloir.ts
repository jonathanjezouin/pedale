import type { Arbitrage, Balancier, Chasse, Raison, RelaisCede, RoueTenue, Volonte, Volontes, Vouloir } from '../../contrats/index.ts';
import { memeCadre } from './cadre.ts';
import { detecterEvenements } from './evenements.ts';
import { attaqueVue, evaluerIntention, rapporterLeGroupe, rapportRetenu } from './intention.ts';
import { evaluerManoeuvre } from './niveaux.ts';
import { evaluerObjectif } from './objectif.ts';
import { planifier } from './planification.ts';
import { ATTAQUE, ECHAPPEE, ECONOMIE, TEST } from '../parametres.ts';

/**
 * Étage 3 : pile à trois niveaux.
 * - Chaque niveau garde sa volonté jusqu'à sa réévaluation : première fois, échéance, déclencheur qui
 *   vient d'apparaître, ou cadre reçu modifié.
 * - Quand un niveau constate une impossibilité, le niveau JUSTE au-dessus se réévalue tout de suite
 *   (au plus une fois par pas), puis les niveaux en dessous, dont le cadre a pu changer.
 */
export const vouloir: Vouloir = (croyances, memoire) => {
  const t = croyances.instant_s;
  const evenements = detecterEvenements(croyances);
  const nouveaux = evenements.filter((e) => !memoire.evenementsPrecedents.includes(e));
  const prev = memoire.courantes;

  const cause = (v: Volonte | undefined): string | null => {
    if (v === undefined) return 'premiere_evaluation';
    if (v.echeance_s !== null && t >= v.echeance_s) return 'echeance';
    const d = v.declencheurs.find((x) => nouveaux.includes(x));
    return d !== undefined ? `declencheur:${d}` : null;
  };

  // Son plan d'effort est refait avec son objectif : à chaque réévaluation de celui-ci (toutes les 30 s, ou sur déclencheur), et gardé entre-temps.
  let plan = memoire.plan;
  const objectifEtPlan = (cause_: string, impossibilite: Raison | null): Volonte => {
    // (UF 6.20 : celui qui vise la victoire, un profil, garde une part de sa force pour ce qui compte : attaquer, contrer, chasser, sprinter)
    plan = planifier(croyances, plan, memoire.penchant.profil ? ECONOMIE.forceGardee_ratio : 0);
    return evaluerObjectif(croyances, cause_, impossibilite, plan, memoire.penchant.decalagePlan_ratio, memoire.penchant.profil);
  };

  // 1. De haut en bas
  const causeO = cause(prev?.objectif);
  let objectif = causeO || !prev ? objectifEtPlan(causeO ?? 'premiere_evaluation', null) : prev.objectif;

  // l'allure de son groupe, rapportée à celle de son plan (UF 6.6)
  const rapportGroupe = rapporterLeGroupe(croyances, plan, memoire.rapportGroupe);
  const rapport_ratio = rapportRetenu(rapportGroupe, t);

  const cadreIntentionChange = prev ? !memeCadre(prev.objectif.cadre, objectif.cadre) : true;
  const causeI = cause(prev?.intention) ?? (cadreIntentionChange ? 'cadre_modifie' : null);
  let intention = causeI || !prev
    ? evaluerIntention(croyances, objectif.cadre, causeI ?? 'premiere_evaluation', null, plan, prev?.intention ?? null, rapport_ratio, objectif.ponderations, memoire.test?.debut_s ?? null, memoire)
    : prev.intention;

  const cadreManoeuvreChange = prev ? !memeCadre(prev.intention.cadre, intention.cadre) : true;
  const causeM = cause(prev?.manoeuvre) ?? (cadreManoeuvreChange ? 'cadre_modifie' : null);
  // la manœuvre et la roue qu'elle tient (UF 4.4) : il se souvient de la roue qu'il tenait, pour ne pas la lâcher à la première occasion
  // (la roue derrière laquelle il attend pour passer quelqu'un ne compte pas : il ne veut pas la garder ; une allure n'est pas une roue)
  const tenue = prev && (['tenir_la_roue', 'prendre_la_roue'].includes(prev.manoeuvre.but) || prev.manoeuvre.but.startsWith('balancier_')) && !prev.roue?.allure
    ? prev.roue?.id ?? null : null;
  let roue: RoueTenue | null = prev?.roue ?? null;
  let relais: RelaisCede | null = prev?.relais ?? null;
  let relaisRefuse_s: number | undefined = prev?.relaisRefuse_s;
  // son balancier dans le groupe (UF 5.11) et la roue qu'il chasse hors de son groupe (UF 5.6) : il les garde, sauf pour nettement mieux
  const balancierPrecedent = prev?.balancier ?? null;
  const chassePrecedente = prev?.chasse ?? null;
  let balancier: Balancier | null = balancierPrecedent;
  let chasse: Chasse | null = chassePrecedente;
  let arbitrage: Arbitrage | null = prev?.arbitrage ?? null;
  const manoeuvrer = (cause_: string): Volonte => {
    const m = evaluerManoeuvre(croyances, intention, cause_, memoire.penchant, plan, tenue, balancierPrecedent, chassePrecedente, prev?.relais ?? null, prev?.relaisRefuse_s,
      (objectif.ponderations?.['partager'] ?? 1) < 0);
    roue = m.roue;
    relais = m.relais;
    relaisRefuse_s = m.relaisRefuse_s;
    balancier = m.balancier;
    chasse = m.chasse;
    arbitrage = m.arbitrage;
    return m.volonte;
  };
  let manoeuvre = causeM || !prev ? manoeuvrer(causeM ?? 'premiere_evaluation') : prev.manoeuvre;

  // 2. De bas en haut : remontée d'impossibilité, immédiate, un seul niveau à la fois.
  //    Seule une impossibilité NOUVELLE (constatée à ce pas) remonte ; celle qui dure a déjà été traitée.
  let intentionSollicitee = false;
  let objectifSollicite = false;
  let remonteeDeLaManoeuvre: Raison | null = null; // gardée : l'intention doit s'en souvenir si elle est réévaluée à nouveau
  for (let tour = 0; tour < 2; tour++) {
    if (manoeuvre.impossibilite && !intentionSollicitee) {
      intentionSollicitee = true;
      remonteeDeLaManoeuvre = manoeuvre.impossibilite;
      intention = evaluerIntention(croyances, objectif.cadre, 'impossibilite_remontee', manoeuvre.impossibilite, plan, intention, rapport_ratio, objectif.ponderations, memoire.test?.debut_s ?? null, memoire);
      manoeuvre = manoeuvrer('cadre_modifie');
    } else if (intention.impossibilite && intention.evalueeA_s === t && !objectifSollicite) {
      objectifSollicite = true;
      objectif = objectifEtPlan('impossibilite_remontee', intention.impossibilite);
      intention = evaluerIntention(croyances, objectif.cadre, 'cadre_modifie', remonteeDeLaManoeuvre, plan, intention, rapport_ratio, objectif.ponderations, memoire.test?.debut_s ?? null, memoire);
      manoeuvre = manoeuvrer('cadre_modifie');
    } else {
      break;
    }
  }

  // son test (UF 6.11) : quand il l'a commencé
  const test = intention.but === 'tester' && !(memoire.test && t - memoire.test.debut_s < TEST.intervalle_s) ? { debut_s: t } : memoire.test;
  // ses attaques, celle qu'il suit, la dernière qu'il a vue (UF 6.13)
  const attaque = (intention.but === 'attaquer' || intention.but === 'contrer') && !(memoire.attaque && t - memoire.attaque.debut_s < ATTAQUE.intervalle_s)
    ? { debut_s: t } : memoire.attaque;
  const vue = attaqueVue(croyances);
  // (UF 6.20 : une échappée devant son groupe, qu'il connaît par la course : il s'en souvient de même ; reprise, c'est le moment de contrer)
  const course = croyances.course;
  const tete = course && course.groupesDevant_n > 0 ? course.groupes[0] : undefined;
  const echappe = tete && tete.membres.length <= ECHAPPEE.groupeMax_n ? tete.membres[0] : undefined;
  const attaqueVue_ = vue !== null ? { id: vue, vue_s: t } : echappe !== undefined ? { id: echappe, vue_s: t, echappee: true } : memoire.attaqueVue;
  const suiviId = intention.raisons.find((r) => r.code === 'suivre_l_attaque') ? (memoire.suivi && t - memoire.suivi.debut_s < ATTAQUE.suivreDuree_s ? memoire.suivi.id : vue) : null;
  const suivi = intention.but === 'suivre_l_attaque' && suiviId !== null && !(memoire.suivi && memoire.suivi.id === suiviId && t - memoire.suivi.debut_s < ATTAQUE.suivreDuree_s)
    ? { id: suiviId, debut_s: t } : memoire.suivi;
  const sortie: Volontes = { etage: 'volontes', instant_s: t, objectif, intention, manoeuvre, plan, roue, relais, ...(relaisRefuse_s === undefined ? {} : { relaisRefuse_s }), balancier, chasse, arbitrage };
  const visee_w = manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur ?? 0;
  const raisons: Raison[] = [objectif, intention, manoeuvre].flatMap((n) =>
    n.raisons.map((r) => ({ code: `${n.niveau}:${r.code}`, explication: `[${n.niveau}] ${r.explication}` })),
  );
  return {
    sortie,
    memoire: { penchant: memoire.penchant, plan, courantes: sortie, evenementsPrecedents: evenements, ...(rapportGroupe ? { rapportGroupe } : {}), ...(test ? { test } : {}),
      ...(attaque ? { attaque } : {}), ...(suivi ? { suivi } : {}), ...(attaqueVue_ ? { attaqueVue: attaqueVue_ } : {}) },
    resume: `${[objectif.but, intention.but, manoeuvre.but].map((b) => b.replaceAll('_', ' ')).join(' › ')} (${visee_w.toFixed(0)} W)`,
    raisons,
  };
};
