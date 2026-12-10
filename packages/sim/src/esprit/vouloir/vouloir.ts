import type { Arbitrage, PlaceChoisie, Raison, RelaisCede, RoueTenue, Volonte, Volontes, Vouloir } from '../../contrats/index.ts';
import { memeCadre } from './cadre.ts';
import { detecterEvenements } from './evenements.ts';
import { evaluerIntention, evaluerManoeuvre, evaluerObjectif } from './niveaux.ts';
import { planifier } from './planification.ts';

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
    plan = planifier(croyances, plan);
    return evaluerObjectif(croyances, cause_, impossibilite, plan, memoire.penchant.decalagePlan_ratio);
  };

  // 1. De haut en bas
  const causeO = cause(prev?.objectif);
  let objectif = causeO || !prev ? objectifEtPlan(causeO ?? 'premiere_evaluation', null) : prev.objectif;

  const cadreIntentionChange = prev ? !memeCadre(prev.objectif.cadre, objectif.cadre) : true;
  const causeI = cause(prev?.intention) ?? (cadreIntentionChange ? 'cadre_modifie' : null);
  let intention = causeI || !prev
    ? evaluerIntention(croyances, objectif.cadre, causeI ?? 'premiere_evaluation', null, plan)
    : prev.intention;

  const cadreManoeuvreChange = prev ? !memeCadre(prev.intention.cadre, intention.cadre) : true;
  const causeM = cause(prev?.manoeuvre) ?? (cadreManoeuvreChange ? 'cadre_modifie' : null);
  // la manœuvre et la roue qu'elle tient (UF 4.4) : il se souvient de la roue qu'il tenait, pour ne pas la lâcher à la première occasion
  // (la roue derrière laquelle il attend pour passer quelqu'un ne compte pas : il ne veut pas la garder)
  // (celle dont il se laissait rejoindre, ou de celui à qui il cédait le relais, compte : quand elle passe devant lui, il la tient)
  const tenue = prev && ['tenir_la_roue', 'prendre_la_roue', 'se_laisser_rejoindre', 'ceder_le_relais'].includes(prev.manoeuvre.but) ? prev.roue?.id ?? null : null;
  let roue: RoueTenue | null = prev?.roue ?? null;
  // le relais qu'il cédait (UF 4.5) : il s'en souvient jusqu'à ce que l'autre l'ait passé
  let relais: RelaisCede | null = prev?.relais ?? null;
  const relaisPrecedent = relais;
  // la place qu'il avait dans le groupe (UF 5.2) : il la garde, sauf pour une nettement meilleure
  const placePrecedente = prev?.place ?? null;
  let place: PlaceChoisie | null = placePrecedente;
  let arbitrage: Arbitrage | null = prev?.arbitrage ?? null;
  const manoeuvrer = (cause_: string): Volonte => {
    const m = evaluerManoeuvre(croyances, intention, cause_, memoire.penchant, plan, tenue, relaisPrecedent, placePrecedente);
    roue = m.roue;
    relais = m.relais;
    place = m.place;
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
      intention = evaluerIntention(croyances, objectif.cadre, 'impossibilite_remontee', manoeuvre.impossibilite, plan);
      manoeuvre = manoeuvrer('cadre_modifie');
    } else if (intention.impossibilite && intention.evalueeA_s === t && !objectifSollicite) {
      objectifSollicite = true;
      objectif = objectifEtPlan('impossibilite_remontee', intention.impossibilite);
      intention = evaluerIntention(croyances, objectif.cadre, 'cadre_modifie', remonteeDeLaManoeuvre, plan);
      manoeuvre = manoeuvrer('cadre_modifie');
    } else {
      break;
    }
  }

  const sortie: Volontes = { etage: 'volontes', instant_s: t, objectif, intention, manoeuvre, plan, roue, relais, place, arbitrage };
  const visee_w = manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur ?? 0;
  const raisons: Raison[] = [objectif, intention, manoeuvre].flatMap((n) =>
    n.raisons.map((r) => ({ code: `${n.niveau}:${r.code}`, explication: `[${n.niveau}] ${r.explication}` })),
  );
  return {
    sortie,
    memoire: { penchant: memoire.penchant, plan, courantes: sortie, evenementsPrecedents: evenements },
    resume: `${[objectif.but, intention.but, manoeuvre.but].map((b) => b.replaceAll('_', ' ')).join(' › ')} (${visee_w.toFixed(0)} W)`,
    raisons,
  };
};
