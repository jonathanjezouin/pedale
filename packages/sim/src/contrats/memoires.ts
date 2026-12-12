import type { CoureurId, ProfilConnu } from './commun.ts';
import type { RouteConnue } from './croyances.ts';
import type { PlanEffort, Volontes } from './volontes.ts';

// Un bloc de mémoire par étage (décision Q5, architecture.md §8). Passé en entrée, rendu en sortie.
// Ces blocs grandiront avec les chantiers ; pour l'instant ils ne contiennent que le strict utile.

export interface MemoirePercevoir {
  readonly dernierInstant_s: number | null;
}

export interface MemoireInterpreter {
  readonly dernierInstant_s: number | null;
  /** Le parcours qu'il a reconnu, gardé à sa première lecture dans le Perçu, jamais modifié ensuite ; null tant qu'il n'en a rien lu ou s'il ne l'a pas reconnu. */
  readonly parcours: ProfilConnu | null;
  /** S'il ne connaît pas le parcours : celui qu'il se figure (plat jusqu'à l'arrivée), fixé à sa première lecture ; null s'il connaît le parcours ou avant sa première lecture. */
  readonly parcoursCru: ProfilConnu | null;
  /** La route qu'il a en tête autour de lui, mise à jour à chaque lecture (null avant la première). */
  readonly routeConnue: RouteConnue | null;
  /** Erreur qu'il commet sur ce qui lui reste à faire : −0,1 = il croit qu'il lui reste 10 % de distance de moins. */
  readonly biaisReste_ratio: number;
  /** Comment il s'estime : +0,05 = il se croit 5 % plus fort que son modèle de lui (seuil, fond, force) ; −0,05 = il s'estime 5 % moins. Fixé au départ. */
  readonly appreciationForme_ratio: number;
  /** Sa forme, qu'il connaît (trait propre, UF 4.2) : +0,05 = il est 5 % plus fort que le coureur de référence ; ses croyances sur son corps s'y rapportent. */
  readonly forme_ratio: number;
  /** La vitesse des coureurs qu'il voyait à sa lecture précédente (UF 4.4) : d'une lecture à l'autre, il voit s'ils accélèrent. */
  readonly autresVus: readonly { readonly id: string; readonly vitesse_m_s: number }[];
  /** Ce que ses jambes ont pris de l'effort récent (UF 4.5), d'une lecture à l'autre. */
  readonly chargeJambes_ratio: number;
  /** L'instant où il s'est retrouvé à mener (null : il a quelqu'un devant lui, ou ne s'est pas encore lu). */
  readonly enTeteDepuis_s: number | null;
  /** Sa vitesse à la lecture précédente (UF 5.9) : d'une lecture à l'autre, il sent ses propres accélérations (null : avant sa première lecture). */
  readonly vitessePrecedente_m_s: number | null;
  /** Les à-coups qu'il ressent (UF 5.9), d'une lecture à l'autre (m/s²). */
  readonly acoups_m_s2: number;
}

/** Ce qui fait qu'un coureur ne roule pas tout droit au centre quand rien ne l'y oblige : deux lentes oscillations, de phases à lui (UF 3.7). */
export interface Penchant {
  readonly phaseLente_rad: number;
  readonly phaseRapide_rad: number;
  /** Son effort n'est pas parfaitement régulier : il s'écarte de son plan d'au plus `irregularite_ratio`, par oscillations lentes de phases à lui. */
  readonly irregularite_ratio: number;
  readonly phaseEffortLente_rad: number;
  readonly phaseEffortRapide_rad: number;
  /**
   * Son rythme à lui pour refaire son plan, en part de la cadence (0 ≤ x < 1) : son premier plan est refait après (1 + x) cadences, puis à chaque cadence.
   * Dans un peloton, les coureurs ne refont pas tous leur plan au même pas (UF 3b.5). 0 pour un coureur seul.
   */
  readonly decalagePlan_ratio: number;
}

export interface MemoireVouloir {
  /** Sa façon propre de flâner sur la chaussée ; fixée au départ, jamais modifiée. */
  readonly penchant: Penchant;
  /** Son plan d'effort le plus récent (null : il n'en a pas encore fait, ou il n'a plus rien à parcourir). */
  readonly plan: PlanEffort | null;
  /** Dernières volontés retenues : base de la cadence de réévaluation de chaque niveau. */
  readonly courantes: Volontes | null;
  /** Événements présents au pas précédent : sert à détecter ceux qui viennent d'apparaître. */
  readonly evenementsPrecedents: readonly string[];
}

/**
 * Ce qu'Agir retient quand il tient une roue (UF 4.4) : sa vitesse au pas d'avant et l'accélération que son effort devait lui donner ; l'écart entre
 * les deux lui apprend peu à peu l'erreur de son idée de l'effort (vent, modèle) : une décélération en plus ou en moins (une force ramenée à sa masse) qu'il intègre à son calcul.
 */
export interface TenueDeRoue {
  readonly instant_s: number;
  readonly vitesse_m_s: number;
  /** La vitesse qu'il voyait à la roue : d'un pas à l'autre, il voit si elle accélère. */
  readonly vitesseRoue_m_s: number;
  /** La roue qu'il tenait (UF 5.7 : s'il en change, il ne prend pas l'écart de vitesse entre l'ancienne et la nouvelle pour une accélération ; absent : inconnue). */
  readonly roue?: CoureurId;
  readonly accelerationPrevue_m_s2: number;
  readonly ecartAcceleration_m_s2: number;
}

export interface MemoireAgir {
  readonly dernierInstant_s: number | null;
  /** null : il ne tenait pas de roue au pas d'avant. */
  readonly tenue: TenueDeRoue | null;
}

/** Toute la mémoire d'un coureur. */
export interface MemoireCoureur {
  readonly percevoir: MemoirePercevoir;
  readonly interpreter: MemoireInterpreter;
  readonly vouloir: MemoireVouloir;
  readonly agir: MemoireAgir;
}
