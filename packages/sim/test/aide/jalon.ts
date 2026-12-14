// Ce que le banc du jalon 1 (UF 6.9) cherche dans une course : les décisions sans trace complète, et les comportements absurdes. Partagé par
// `tools/banc-jalon.mjs` et `test/jalon.test.ts`. Lu depuis le monde (le réel) et les traces, jamais depuis les décisions seules.
import type { TraceDecision, Volontes } from '../../src/contrats/index.ts';
import type { Partie } from '../../src/moteur/index.ts';

/** Une trace est complète : perçu, croyances, les trois niveaux avec leurs raisons, l'arbitrage de l'Objectif et de l'Intention, l'action, l'écart perçu-réel. */
export function traceComplete(t: TraceDecision): boolean {
  const v = t.vouloir.produit as Volontes | undefined;
  if (!t.percevoir.produit || !t.interpreter.produit || !v || !t.agir.produit || !Array.isArray(t.ecartsPercuReel)) return false;
  for (const n of [v.objectif, v.intention, v.manoeuvre]) if (!n || n.raisons.length === 0 || n.raisons.some((r) => !r.explication)) return false;
  for (const n of [v.objectif, v.intention]) {
    const a = n.arbitrage;
    if (!a || !a.retenu || a.retenu.notes.length === 0 || (a.ecartes ?? []).some((e) => !e.raison.explication)) return false;
  }
  return true;
}

const ISOLE_MIN_M = 30, ISOLE_MAX_M = 150, ISOLE_DUREE_S = 300, ISOLE_DERIVE_M = 30, ISOLE_PENTE_RATIO = 0.02;
const FIGEE_DUREE_S = 600, FIGEE_TAILLE_N = 4, PLAT_RATIO = 0.01, GROUPE_ECART_M = 10, ARRET_M_S = 2, ARRET_DUREE_S = 10;

export interface BilanJalon {
  readonly traces_n: number;
  readonly incompletes_n: number;
  readonly arretes_n: number;
  /** Un coureur seul devant un groupe, sur le plat (pente sous 2 %), à un écart qui ne bouge pas pendant 5 min (description de chaque épisode). */
  readonly isoles: readonly string[];
  /** Un groupe de 4 et plus, sur le plat, où quelqu'un collabore, sans changement de tête en 10 min (description de chaque épisode). */
  readonly figees: readonly string[];
}

/** Le banc d'une course : on lui donne chaque pas (la partie après le pas, et ses traces). */
export function creerBancJalon() {
  let traces_n = 0, incompletes_n = 0;
  const arretDepuis = new Map<string, number>();
  const arretes = new Set<string>();
  // seul devant : depuis quand, et l'écart au départ de l'épisode
  let isole: { id: string; depuis_s: number; ecarts_m: number[] } | null = null;
  const isoles: string[] = [];
  // rotation : la tête du groupe de tête, depuis quand elle n'a pas changé (tant que le groupe tient, sur le plat, et que quelqu'un collabore)
  let rotation: { tete: string; depuis_s: number; membres: number } | null = null;
  const figees: string[] = [];
  return {
    ajouter(p: Partie, traces: readonly TraceDecision[]): void {
      const t = p.monde.instant_s;
      for (const tr of traces) { traces_n++; if (!traceComplete(tr)) incompletes_n++; }
      const enCourse = p.monde.coureurs.filter((c) => c.arrivee_s === null).sort((a, b) => b.position.s_m - a.position.s_m);
      if (t < 120 || enCourse.length < 2) return;
      // arrêtés
      for (const c of enCourse) {
        if (c.vitesse_m_s < ARRET_M_S) { const d = arretDepuis.get(c.id) ?? t; arretDepuis.set(c.id, d); if (t - d >= ARRET_DUREE_S) arretes.add(c.id); } else arretDepuis.delete(c.id);
      }
      // les groupes, par écarts
      const groupes: (typeof enCourse)[] = [[enCourse[0] as (typeof enCourse)[number]]];
      for (let i = 1; i < enCourse.length; i++) {
        const a = enCourse[i - 1] as (typeof enCourse)[number], b = enCourse[i] as (typeof enCourse)[number];
        if (a.position.s_m - b.position.s_m > GROUPE_ECART_M) groupes.push([]);
        (groupes[groupes.length - 1] as (typeof enCourse)).push(b);
      }
      // seul devant un groupe (d'au moins deux), à 30 à 150 m
      // (sur le plat seulement : en côte, l'abri ne vaut presque rien, chacun monte à son train, et un grimpeur à 100 m devant n'a rien d'absurde)
      const [g0, g1] = groupes;
      const seul0 = g0 && g1 && g0.length === 1 && g1.length >= 2 ? g0[0] : undefined;
      const seul = seul0 && Math.abs(p.monde.etape.lire(seul0.position.s_m).pente_ratio) <= ISOLE_PENTE_RATIO ? seul0 : undefined;
      const ecart_m = seul && g1 ? seul.position.s_m - (g1[0] as (typeof enCourse)[number]).position.s_m : 0;
      if (seul && ecart_m >= ISOLE_MIN_M && ecart_m <= ISOLE_MAX_M) {
        if (!isole || isole.id !== seul.id) isole = { id: seul.id, depuis_s: t, ecarts_m: [] };
        isole.ecarts_m.push(ecart_m);
        const e = isole.ecarts_m;
        if (Math.max(...e) - Math.min(...e) > ISOLE_DERIVE_M) isole = { id: seul.id, depuis_s: t, ecarts_m: [ecart_m] };
        else if (t - isole.depuis_s >= ISOLE_DUREE_S) {
          const tr = traces.find((x) => x.coureurId === seul.id)?.vouloir.produit as Volontes | undefined;
          isoles.push(`${seul.id} seul devant, à ${Math.round(ecart_m)} m, de ${Math.round(isole.depuis_s)} à ${Math.round(t)} s (${tr?.intention.but ?? '?'})`);
          isole = null;
        }
      } else isole = null;
      // rotation figée dans le groupe de tête
      const g = groupes.find((x) => x.length >= FIGEE_TAILLE_N);
      const pente = g ? Math.abs(p.monde.etape.lire((g[0] as (typeof enCourse)[number]).position.s_m).pente_ratio) : 1;
      const collabore = g ? traces.some((x) => g.some((c) => c.id === x.coureurId) && (x.vouloir.produit as Volontes).intention.but === 'collaborer') : false;
      if (!g || pente > PLAT_RATIO || !collabore) { rotation = null; return; }
      const tete = (g[0] as (typeof enCourse)[number]).id;
      if (!rotation || rotation.tete !== tete || rotation.membres !== g.length) rotation = { tete, depuis_s: t, membres: g.length };
      else if (t - rotation.depuis_s >= FIGEE_DUREE_S) {
        figees.push(`${tete} mène un groupe de ${g.length} de ${Math.round(rotation.depuis_s)} à ${Math.round(t)} s sans être relayé`);
        rotation = null;
      }
    },
    bilan(): BilanJalon {
      return { traces_n, incompletes_n, arretes_n: arretes.size, isoles, figees };
    },
  };
}
