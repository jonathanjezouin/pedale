import type { Volontes } from './volontes.ts';

// Un bloc de mémoire par étage (décision Q5, architecture.md §8). Passé en entrée, rendu en sortie.
// Ces blocs grandiront avec les chantiers ; pour l'instant ils ne contiennent que le strict utile.

export interface MemoirePercevoir {
  readonly dernierInstant_s: number | null;
}

export interface MemoireInterpreter {
  readonly dernierInstant_s: number | null;
}

/** Ce qui fait qu'un coureur ne roule pas tout droit au centre quand rien ne l'y oblige : deux lentes oscillations, de phases à lui (UF 3.7). */
export interface Penchant {
  readonly phaseLente_rad: number;
  readonly phaseRapide_rad: number;
}

export interface MemoireVouloir {
  /** Sa façon propre de flâner sur la chaussée ; fixée au départ, jamais modifiée. */
  readonly penchant: Penchant;
  /** Dernières volontés retenues : base de la cadence de réévaluation de chaque niveau. */
  readonly courantes: Volontes | null;
  /** Événements présents au pas précédent : sert à détecter ceux qui viennent d'apparaître. */
  readonly evenementsPrecedents: readonly string[];
}

export interface MemoireAgir {
  readonly dernierInstant_s: number | null;
}

/** Toute la mémoire d'un coureur. */
export interface MemoireCoureur {
  readonly percevoir: MemoirePercevoir;
  readonly interpreter: MemoireInterpreter;
  readonly vouloir: MemoireVouloir;
  readonly agir: MemoireAgir;
}
