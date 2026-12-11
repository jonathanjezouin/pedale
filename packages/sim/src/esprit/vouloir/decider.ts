// Décider (UF 5.3) : la brique qui arbitre les envies. Générale : chaque niveau de Vouloir peut s'en servir, avec ses choix et ses envies, à son échelle de
// temps (branchée d'abord sur la Manœuvre). Voir architecture.md §4, « Décider ».

/** Une envie : elle note chaque choix de 0 (elle n'y trouve rien) à 1 (elle est pleinement satisfaite), avec son poids. */
export interface Envie<C> {
  readonly nom: string;
  readonly poids: number;
  noter(choix: C): number;
}

/** La note d'une envie pour un choix. */
export interface NoteEnvie {
  readonly nom: string;
  readonly poids: number;
  readonly note: number;
}

/** Un choix noté : la note de chaque envie et la somme pondérée. */
export interface ChoixNote<C> {
  readonly choix: C;
  readonly notes: readonly NoteEnvie[];
  readonly total: number;
}

/** Ce que décider rend : le choix retenu, et le meilleur autre (pour dire ce qu'il a sacrifié) ; `garde` : il a gardé son choix d'avant. */
export interface Decision<C> {
  readonly retenu: ChoixNote<C>;
  readonly autre: ChoixNote<C> | null;
  readonly garde: boolean;
}

/** Ce qu'il retient de sa décision d'avant pour ne pas basculer : le choix, et depuis quand il le tient. */
export interface Tenue<C> {
  readonly choix: C;
  readonly depuis_s: number;
}

/**
 * Comment il tient ses choix : au moins `tenueMini_s`, et il n'en change que pour `gainChangement` de plus (en somme pondérée). `rompre` (UF 5.5) : une envie
 * pour laquelle il ne tient pas son choix le temps voulu ; si un autre choix la satisfait de `ecart` de plus, il en change dès qu'il vaut mieux.
 */
export interface Stabilite {
  readonly tenueMini_s: number;
  readonly gainChangement: number;
  readonly rompre?: { readonly envie: string; readonly ecart: number };
}

export function noter<C>(choix: C, envies: readonly Envie<C>[]): ChoixNote<C> {
  const notes = envies.map((e) => ({ nom: e.nom, poids: e.poids, note: Math.min(1, Math.max(0, e.noter(choix))) }));
  return { choix, notes, total: notes.reduce((a, n) => a + n.poids * n.note, 0) };
}

/**
 * Décider : les choix interdits par une règle dure ont déjà été retirés (`choix`) ; chaque envie note chaque choix ; il retient la plus haute somme
 * pondérée (à égalité, le premier : les choix viennent dans l'ordre où il les préfère). Son choix d'avant (`precedent`, retrouvé parmi les choix par
 * `meme`), il le garde tant qu'il ne l'a pas tenu `tenueMini_s` (sauf si un autre satisfait nettement mieux l'envie `rompre`), ou qu'aucun autre ne vaut
 * `gainChangement` de plus. Null : aucun choix.
 */
export function decider<C>(
  choix: readonly C[], envies: readonly Envie<C>[], instant_s: number, precedent: Tenue<C> | null, meme: (a: C, b: C) => boolean, stabilite: Stabilite,
): Decision<C> | null {
  if (choix.length === 0) return null;
  const notes = choix.map((c) => noter(c, envies));
  let meilleur = notes[0] as ChoixNote<C>;
  for (const n of notes) if (n.total > meilleur.total) meilleur = n;
  const ancien = precedent ? notes.find((n) => meme(n.choix, precedent.choix)) ?? null : null;
  const note = (n: ChoixNote<C>, nom: string): number => n.notes.find((x) => x.nom === nom)?.note ?? 0;
  const rompt = ancien !== null && stabilite.rompre !== undefined
    && note(meilleur, stabilite.rompre.envie) >= note(ancien, stabilite.rompre.envie) + stabilite.rompre.ecart;
  const garde = ancien !== null && precedent !== null && ancien !== meilleur
    && ((instant_s - precedent.depuis_s < stabilite.tenueMini_s && !rompt) || meilleur.total < ancien.total + stabilite.gainChangement);
  const retenu = garde && ancien ? ancien : meilleur;
  let autre: ChoixNote<C> | null = null;
  for (const n of notes) if (n !== retenu && (!autre || n.total > autre.total)) autre = n;
  return { retenu, autre, garde: ancien !== null && retenu === ancien };
}
