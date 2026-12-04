import type {
  Agir, Alea, Commandes, Croyances, CoureurId, EcartPercuReel, EntreeTrace, Interpreter, MemoireCoureur, Observation, Penchant, ProfilConnu,
  Percevoir, Percu, Pilote, Resultat, SourceDecision, TraceDecision, Volontes, Vouloir,
} from '../contrats/index.ts';
import { ALEAS } from '../esprit/parametres.ts';
import type { CoureurReel, EtatMonde } from '../monde/index.ts';

/** Tout ce que le moteur appelle : injecté pour pouvoir substituer, espionner ou piloter chaque morceau. */
export interface Dependances {
  readonly observer: (monde: EtatMonde, id: CoureurId) => Observation;
  readonly percevoir: Percevoir;
  readonly interpreter: Interpreter;
  readonly vouloir: Vouloir;
  readonly agir: Agir;
  readonly physique: (monde: EtatMonde, commandes: ReadonlyMap<CoureurId, Commandes>, dt_s: number) => EtatMonde;
  /** Coureurs dont la décision est prise par une source externe (le reste est décidé par l'IA). */
  readonly pilotes?: ReadonlyMap<CoureurId, Pilote>;
  /**
   * Coureurs dont la PUISSANCE est imposée de l'extérieur (watts) : l'IA garde tout le reste (ligne, freinage, décisions) et la trace le dit.
   * Un coureur qui freine ne pédale pas : la puissance imposée n'est appliquée que s'il ne freine pas.
   */
  readonly puissancesImposees?: ReadonlyMap<CoureurId, number>;
}

/** État complet d'une partie. `alea` est la seule partie mutable (générateur seedé). */
export interface Partie {
  readonly monde: EtatMonde;
  readonly memoires: Readonly<Record<CoureurId, MemoireCoureur>>;
  readonly alea: Alea;
  readonly pas_s: number;
}

/** Un tirage déterministe de la graine du coureur, dans [0, 1[ ; `k` distingue les tirages. */
function tirage(graine: number, k: number): number {
  const x = Math.sin((graine + 1) * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Un tirage signé en forme de cloche (somme de trois uniformes) dans [−1, 1] : la plupart des coureurs se trompent peu, quelques-uns beaucoup. */
function tirageSigne(graine: number, k: number): number {
  return ((tirage(graine, k) + tirage(graine, k + 100) + tirage(graine, k + 200)) * 2) / 3 - 1;
}

/** Sa façon propre de flâner sur la chaussée et d'être irrégulier dans l'effort : déterministe en fonction de `graine` (0 par défaut). */
function penchantDe(graine: number, irregularite_ratio?: number): Penchant {
  return {
    phaseLente_rad: 2 * Math.PI * tirage(graine, 1),
    phaseRapide_rad: 2 * Math.PI * tirage(graine, 2),
    irregularite_ratio: irregularite_ratio ?? ALEAS.irregulariteMax_ratio * Math.abs(tirageSigne(graine, 6)),
    phaseEffortLente_rad: 2 * Math.PI * tirage(graine, 4),
    phaseEffortRapide_rad: 2 * Math.PI * tirage(graine, 5),
  };
}

/**
 * Ce que le coureur sait de lui et du parcours au départ : le profil de l'étape qu'il a reconnu (null : il ne le connaît pas) et ses erreurs propres.
 * Tout ce qui n'est pas donné est tiré au sort d'après sa graine (UF 3.8) : un coureur ne règle pas ses propres erreurs.
 */
export interface Connaissance {
  readonly parcours: ProfilConnu | null;
  readonly biaisReste_ratio?: number;
  readonly appreciationForme_ratio?: number;
  readonly irregularite_ratio?: number;
}

export function memoireInitiale(graine = 0, connaissance: Connaissance = { parcours: null }): MemoireCoureur {
  return {
    percevoir: { dernierInstant_s: null },
    interpreter: {
      dernierInstant_s: null,
      parcours: connaissance.parcours,
      biaisReste_ratio: connaissance.biaisReste_ratio ?? ALEAS.biaisResteMax_ratio * tirageSigne(graine, 7),
      appreciationForme_ratio: connaissance.appreciationForme_ratio ?? ALEAS.appreciationFormeMax_ratio * tirageSigne(graine, 8),
    },
    vouloir: { penchant: penchantDe(graine, connaissance.irregularite_ratio), plan: null, courantes: null, evenementsPrecedents: [] },
    agir: { dernierInstant_s: null },
  };
}

function ecartsPercuReel(reel: CoureurReel, percu: { corps: { vitesse_m_s: number; fond_ratio: number } }): EcartPercuReel[] {
  return [
    { grandeur: 'vitesse', unite: 'm/s', percu: percu.corps.vitesse_m_s, reel: reel.vitesse_m_s },
    { grandeur: 'fond', unite: 'ratio', percu: percu.corps.fond_ratio, reel: reel.fond_j / reel.fondMax_j },
  ];
}

interface Decision {
  readonly source: SourceDecision;
  readonly commandes: Commandes;
  readonly vouloir: EntreeTrace;
  readonly agir: EntreeTrace;
  readonly memoireVouloir: MemoireCoureur['vouloir'];
  readonly memoireAgir: MemoireCoureur['agir'];
}

const RAISON_PUISSANCE_IMPOSEE = { code: 'puissance_imposee', explication: 'La puissance est imposée de l’extérieur (le joueur la règle) ; la ligne et le freinage restent mes décisions.' };

const RAISON_PILOTE = { code: 'pilote_externe', explication: 'Cette décision vient d’une source externe (script ou joueur), pas de l’IA.' };

/** Remplace la puissance visée de la manœuvre par celle qu'impose l'extérieur, sauf quand le coureur freine (il ne pédale pas en freinant). */
function imposerLaPuissance(v: Resultat<Volontes, MemoireCoureur['vouloir']>, puissance_w: number): Resultat<Volontes, MemoireCoureur['vouloir']> {
  const freine = (v.sortie.manoeuvre.visees.find((x) => x.grandeur === 'decelerationVisee_m_s2')?.valeur ?? 0) > 0;
  const manoeuvre = {
    ...v.sortie.manoeuvre,
    visees: v.sortie.manoeuvre.visees.map((x) => (x.grandeur === 'puissanceVisee_w' ? { ...x, valeur: freine ? 0 : puissance_w } : x)),
    raisons: [...v.sortie.manoeuvre.raisons, RAISON_PUISSANCE_IMPOSEE],
  };
  return {
    ...v,
    sortie: { ...v.sortie, manoeuvre },
    resume: `${v.resume} — puissance imposée : ${freine ? 'suspendue (je freine)' : `${puissance_w.toFixed(0)} W`}`,
    raisons: [...v.raisons, { code: `manoeuvre:${RAISON_PUISSANCE_IMPOSEE.code}`, explication: `[manoeuvre] ${RAISON_PUISSANCE_IMPOSEE.explication}` }],
  };
}

/**
 * Vouloir + Agir, ou la source externe qui les remplace. Le pilote ne reçoit que { percu, croyances } :
 * aucun accès au monde. S'il rend des Volontés, Agir les traduit ; s'il rend des Commandes, elles sont
 * appliquées telles quelles.
 */
function decider(
  dep: Dependances, id: CoureurId, croyances: Croyances, percu: Percu, m: MemoireCoureur,
): Decision {
  const pilote = dep.pilotes?.get(id);
  if (!pilote) {
    const v0 = dep.vouloir(croyances, m.vouloir);
    const imposee_w = dep.puissancesImposees?.get(id);
    const v = imposee_w === undefined ? v0 : imposerLaPuissance(v0, imposee_w);
    const a = dep.agir(v.sortie, m.agir);
    return {
      source: imposee_w === undefined ? 'ia' : 'ia_puissance_imposee',
      commandes: a.sortie,
      vouloir: { etage: 'vouloir', recu: croyances, produit: v.sortie, resume: v.resume, raisons: v.raisons },
      agir: { etage: 'agir', recu: v.sortie, produit: a.sortie, resume: a.resume, raisons: a.raisons },
      memoireVouloir: v.memoire,
      memoireAgir: a.memoire,
    };
  }

  const reponse = pilote({ percu, croyances });
  if (reponse.etage === 'volontes') {
    const a = dep.agir(reponse, m.agir);
    return {
      source: 'pilote_volontes',
      commandes: a.sortie,
      vouloir: { etage: 'vouloir', recu: croyances, produit: reponse, resume: 'Volontés fournies par la source externe.', raisons: [RAISON_PILOTE] },
      agir: { etage: 'agir', recu: reponse, produit: a.sortie, resume: a.resume, raisons: a.raisons },
      memoireVouloir: m.vouloir,
      memoireAgir: a.memoire,
    };
  }
  if (reponse.etage === 'commandes') {
    return {
      source: 'pilote_commandes',
      commandes: reponse,
      vouloir: { etage: 'vouloir', recu: croyances, produit: reponse, resume: 'Vouloir contourné : la source externe fournit directement des commandes.', raisons: [RAISON_PILOTE] },
      agir: { etage: 'agir', recu: reponse, produit: reponse, resume: 'Commandes de la source externe appliquées telles quelles.', raisons: [RAISON_PILOTE] },
      memoireVouloir: m.vouloir,
      memoireAgir: m.agir,
    };
  }
  throw new Error(`Réponse de pilote invalide pour « ${id} » : attendu des Volontés ou des Commandes`);
}

/**
 * Un pas du moteur : pour chaque coureur, observer puis percevoir > interpréter > vouloir > agir ;
 * ensuite, une seule fois, la physique applique toutes les commandes.
 */
export function pas(partie: Partie, dep: Dependances): { readonly partie: Partie; readonly traces: readonly TraceDecision[] } {
  const commandes = new Map<CoureurId, Commandes>();
  const memoires: Record<CoureurId, MemoireCoureur> = {};
  const traces: TraceDecision[] = [];

  for (const reel of partie.monde.coureurs) {
    const m = partie.memoires[reel.id] ?? memoireInitiale();

    const observation = dep.observer(partie.monde, reel.id);
    const p = dep.percevoir(observation, m.percevoir, partie.alea);
    const i = dep.interpreter(p.sortie, m.interpreter);
    const decision = decider(dep, reel.id, i.sortie, p.sortie, m);

    commandes.set(reel.id, decision.commandes);
    memoires[reel.id] = {
      percevoir: p.memoire,
      interpreter: i.memoire,
      vouloir: decision.memoireVouloir,
      agir: decision.memoireAgir,
    };
    traces.push({
      coureurId: reel.id,
      source: decision.source,
      instant_s: partie.monde.instant_s,
      percevoir: { etage: 'percevoir', recu: observation, produit: p.sortie, resume: p.resume, raisons: p.raisons },
      interpreter: { etage: 'interpreter', recu: p.sortie, produit: i.sortie, resume: i.resume, raisons: i.raisons },
      vouloir: decision.vouloir,
      agir: decision.agir,
      ecartsPercuReel: ecartsPercuReel(reel, p.sortie),
    });
  }

  const monde = dep.physique(partie.monde, commandes, partie.pas_s);
  return { partie: { ...partie, monde, memoires }, traces };
}
