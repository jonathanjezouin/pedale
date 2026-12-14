// Se comparer (UF 6.5) : ce qu'il donne, rapporté à ce que donnent les autres de son groupe, chacun selon la force qu'il lui prête. Un plus faible qui
// relaie peu n'est pas un profiteur : il fait ce qu'il peut. Celui qui travaille plus que les autres devient mécontent ; le mécontentement retombe quand
// les autres reprennent leur part (le travail de tête compté s'efface en quelques minutes, `LECTURE.partage_s`). Aucune règle ne parle de « profiteur » :
// il compare des temps de tête qu'il a vus, avec la force qu'il croit à chacun.
import type { Croyances, EstimationAutre } from '../../contrats/index.ts';
import { COMPARER } from '../parametres.ts';

export interface Comparaison {
  /** De 0 (rien à redire) à 1 (il est seul à travailler). */
  readonly mecontentement_ratio: number;
  /** La part du temps où il a mené son groupe, ces dernières minutes (null : il n'a pas assez roulé en groupe pour le dire). */
  readonly maPart_ratio: number | null;
  /** Ce que les autres ont donné, rapporté à ce qu'ils auraient donné, d'après leur force, s'ils en faisaient autant que lui (1 : leur part ; 0 : rien ; null : personne à juger). */
  readonly leurPart_ratio: number | null;
  /** Ceux qui font le moins leur part (au plus trois, du pire au moins pire). */
  readonly profiteurs: readonly string[];
  /** Combien il en a jugé. */
  readonly juges_n: number;
}

/** Le seuil qu'il prête à un autre, rapporté au sien : le milieu de ses bornes, ou la seule qu'il a ; sans rien, autant que lui. */
export function forceCrue(e: EstimationAutre): number {
  if (e.bas_ratio !== null && e.haut_ratio !== null) return (e.bas_ratio + e.haut_ratio) / 2;
  return e.bas_ratio ?? e.haut_ratio ?? 1;
}

const RIEN: Comparaison = { mecontentement_ratio: 0, maPart_ratio: null, leurPart_ratio: null, profiteurs: [], juges_n: 0 };

/**
 * Il se compare aux autres de son groupe (ceux qu'il voit encore, et qu'il a vus assez longtemps avec lui ces dernières minutes). S'ils en faisaient
 * autant que lui, chacun selon sa force, chacun aurait mené `maPart × sa force` du temps ; il compare ce qu'ils ont mené à cela. Il n'est mécontent
 * que s'il a lui-même pris sa part (une part au moins égale à `partMinimale_ratio` d'un partage égal).
 */
export function seComparer(c: Croyances): Comparaison {
  const p = c.partage;
  if (!p || p.groupe_s < COMPARER.vuMin_s) return RIEN;
  const maPart = p.tete_s / p.groupe_s;
  const juges = (c.lecture ?? []).filter((e) => e.nonVuDepuis_s <= COMPARER.nonVuMax_s && e.partage.groupe_s >= COMPARER.vuMin_s);
  if (juges.length === 0) return { ...RIEN, maPart_ratio: maPart };
  let donne = 0, du = 0;
  const ecarts: { id: string; manque: number }[] = [];
  for (const e of juges) {
    const sa = e.partage.tete_s / e.partage.groupe_s;
    // (un plus faible paie l'allure du groupe plus cher, et ses jambes chargent plus vite : sa part due baisse bien plus vite que sa force, `sensibiliteForce`)
    const due = maPart * forceCrue(e) ** COMPARER.sensibiliteForce;
    donne += e.partage.groupe_s * sa;
    du += e.partage.groupe_s * due;
    if (sa < due * (1 - COMPARER.tolerance_ratio)) ecarts.push({ id: e.id, manque: due - sa });
  }
  const leurPart = du > 0 ? donne / du : null;
  const n = juges.length + 1;
  // il ne se plaint que s'il a pris sa part : en dessous, d'autant moins qu'il en a fait peu
  const assez = Math.min(1, maPart / (COMPARER.partMinimale_ratio / n));
  const desequilibre = leurPart === null ? 0 : 1 - leurPart;
  const m = Math.min(1, Math.max(0, (desequilibre - COMPARER.tolerance_ratio) / (COMPARER.plein_ratio - COMPARER.tolerance_ratio))) * assez;
  return {
    mecontentement_ratio: m,
    maPart_ratio: maPart,
    leurPart_ratio: leurPart,
    profiteurs: ecarts.sort((a, b) => b.manque - a.manque || (a.id < b.id ? -1 : 1)).slice(0, 3).map((x) => x.id),
    juges_n: juges.length,
  };
}

/** Ce qu'il en dit : « J'ai mené 38 % du temps ces dernières minutes ; les autres n'ont fait que 20 % de ce que leur force permet (coureur-4, coureur-7). » */
export function comparaisonLisible(k: Comparaison): string {
  if (k.maPart_ratio === null || k.leurPart_ratio === null) return 'Je n’ai pas encore de quoi comparer ce que je donne à ce que donnent les autres.';
  const qui = k.profiteurs.length > 0 ? ` (${k.profiteurs.join(', ')})` : '';
  return `J'ai mené ${Math.round(100 * k.maPart_ratio)} % du temps ces dernières minutes ; les autres ont fait ${Math.round(100 * k.leurPart_ratio)} % de ce que leur force permet${qui}.`;
}
