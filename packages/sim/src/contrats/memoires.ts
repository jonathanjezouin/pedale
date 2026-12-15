import type { CoureurId, ProfilConnu, ProfilCoureur } from './commun.ts';
import type { EstimationAutre, PartageRecent, RouteConnue } from './croyances.ts';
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
  /** Ses aptitudes (UF 6.10), qu'il connaît comme sa forme : son fond et sa force, rapportés à ceux du coureur de référence de même forme (absent : 1). */
  readonly aptitudeFond_ratio?: number;
  readonly aptitudeForce_ratio?: number;
  /** Son sprint (UF 6.15), rapporté à celui du coureur de référence de même forme (absent : 1). */
  readonly aptitudeSprint_ratio?: number;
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
  /** Sa mémoire de la course (UF 6.2) : ce qu'il a vu de chaque autre coureur, par dossard (absent : rien encore). */
  readonly course?: readonly MemoireAutre[];
  /** L'instant de sa prochaine lecture de la course (UF 6.2 : il la fait à sa cadence, pas à chaque pas). */
  readonly prochaineLecture_s?: number;
  /** Ce qu'il en a conclu à sa dernière lecture (UF 6.2), gardé jusqu'à la suivante. */
  readonly lecture?: readonly EstimationAutre[];
  /** L'abri qu'il a eu ces dernières minutes, lissé (UF 6.3 ; absent : avant sa première lecture). */
  readonly abriVecu_ratio?: number;
  /** Ce qu'il a donné ces dernières minutes (UF 6.5), à sa dernière lecture de la course (absent : avant la première). */
  readonly partage?: PartageRecent & { readonly instant_s: number };
}

/**
 * Ce qu'il a vu d'un autre coureur depuis le départ (UF 6.2). Tout vient de l'Observation (place, vitesse) et de SON modèle de l'effort (sa masse, son air,
 * l'abri qu'il croit que l'autre a) : jamais des vrais chiffres de l'autre.
 */
export interface MemoireAutre {
  readonly id: string;
  /** Combien de temps il l'a vu, et quand pour la dernière fois. */
  readonly vu_s: number;
  readonly dernierVu_s: number;
  /** Combien de temps il l'a vu mener leur groupe (personne de leur groupe devant lui). */
  readonly tete_s: number;
  /** La puissance qu'il lui prête, lissée comme se lit la peine (W). */
  readonly puissanceLissee_w: number;
  /** Le seuil qu'il lui prête, rapporté au sien, au moins et au plus (null : rien encore de ce côté). */
  readonly bas_ratio: number | null;
  readonly haut_ratio: number | null;
  /** Sa vitesse à la lecture d'avant (pour son accélération). */
  readonly vitesse_m_s: number;
  /** Il était dans son groupe à la lecture d'avant, et la puissance qu'il croit qu'il fallait pour y rester (W). */
  readonly dansMonGroupe: boolean;
  readonly pourRester_w: number;
  /** Un décrochage qu'il attend de voir durer (il est sorti de son groupe à `depuis_s`, quand il fallait `pourRester_w` ; null : aucun). */
  readonly sortie: { readonly depuis_s: number; readonly pourRester_w: number; readonly enCote: boolean; readonly pendantMonEffort?: boolean } | null;
  /** Ses décrochages vus (qui ont duré, le groupe continuant sans lui) : combien, en côte combien, et la plus faible puissance qu'il fallait pour rester (null : aucun). */
  readonly decroches_n: number;
  readonly decrocheEnCote_n: number;
  readonly lache_w: number | null;
  /** Les fois où il l'a vu revenir sur son groupe par l'arrière. */
  readonly recolles_n: number;
  /** Ce qu'il l'a vu donner ces dernières minutes (UF 6.5 ; absent : une mémoire d'avant). */
  readonly partage?: PartageRecent;
  /** La dernière fois qu'il l'a vu en descente (null : jamais) : sa puissance lissée en garde la trace un moment. */
  readonly descente_s?: number | null;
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
  /** Son profil (UF 6.10) : ce qu'il vise et les poids qu'il donne à ses envies (absent : polyvalent, le coureur de référence). */
  readonly profil?: ProfilCoureur;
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
  /** L'allure de son groupe rapportée à celle de son plan seul au même endroit, lissée (UF 6.6) ; depuis quand il la suit (absent : seul). */
  readonly rapportGroupe?: { readonly rapport_ratio: number; readonly depuis_s: number; readonly instant_s: number };
  /** Son dernier test (UF 6.11) : quand il a accéléré pour voir qui suit (absent : jamais). */
  readonly test?: { readonly debut_s: number };
  /** (UF 6.13) Sa dernière attaque (ou son contre), la dernière attaque qu'il a suivie (de qui), et la dernière attaque qu'il a vue (de qui, quand). */
  readonly attaque?: { readonly debut_s: number };
  readonly suivi?: { readonly id: string; readonly debut_s: number };
  /** (UF 6.20 : ou le premier de l'échappée qu'il sait devant son groupe, par la course : `echappee`) */
  readonly attaqueVue?: { readonly id: string; readonly vue_s: number; readonly echappee?: boolean };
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
