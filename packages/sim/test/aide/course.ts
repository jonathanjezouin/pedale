// Ce que le banc du jalon 2 (UF 6.16) regarde dans une course de bout en bout, profils mêlés : les attaques (en rafale ?), les échappées (partent-elles,
// rentrent-elles ?), un groupe qui s'arrête de rouler, ce que fait chaque profil, et si « pourquoi ? » a du sens sur chaque attaque, chaque contre,
// chaque coureur qui cesse de relayer. Partagé par `tools/banc-course.mjs` et `test/course.test.ts`. Lu depuis le monde (le réel) et les traces.
import type { TraceDecision, Volontes } from '../../src/contrats/index.ts';
import type { Partie } from '../../src/moteur/index.ts';

/** Les décisions dont on demande « pourquoi ? » : le but de l'Intention, et la raison qui doit l'expliquer. */
const POURQUOI: Readonly<Record<string, string>> = {
  attaquer: 'attaquer', contrer: 'contrer', suivre_l_attaque: 'suivre_l_attaque', ne_plus_rouler: 'ne_plus_rouler', sprinter: 'sprinter',
  mettre_du_rythme: 'mettre_du_rythme', tester: 'tester', finir_seul: 'finir_seul', chasser: 'chasser',
};
const RAFALE_S = 120, RAFALE_N = 4, GROUPE_ECART_M = 15, ECHAPPEE_MAX_N = 4, ECHAPPEE_ECART_M = 30, DERRIERE_MIN_N = 3;
const LENT_M_S = 25 / 3.6, LENT_DUREE_S = 120, LENT_TAILLE_N = 4, PLAT_RATIO = 0.01;

export interface Echappee { readonly profils: readonly string[]; readonly debut_s: number; readonly fin_s: number; readonly ecartMax_m: number; readonly auBout: boolean }

export interface BilanCourse {
  /** Chaque décision nouvelle dont on demande « pourquoi ? » : qui, quand, le but, et ce qu'il en dit (vide : il ne dit rien qui l'explique). */
  readonly decisions: readonly { readonly id: string; readonly profil: string; readonly t_s: number; readonly but: string; readonly pourquoi: string }[];
  /** Plus de `RAFALE_N` attaques (ou contres) lancées en `RAFALE_S` : description de chaque épisode. */
  readonly rafales: readonly string[];
  readonly echappees: readonly Echappee[];
  /** Un groupe d'au moins 4, sur le plat, sous 25 km/h pendant 2 min (description de chaque épisode). */
  readonly lents: readonly string[];
  /** Par profil : le temps passé à collaborer et en tête de son groupe (part du temps en groupe), et les places à l'arrivée. */
  readonly profils: Readonly<Record<string, { collabore_ratio: number; tete_ratio: number; places: number[] }>>;
}

/** Le banc d'une course : `profils` dans l'ordre des coureurs ; on lui donne chaque pas (la partie après le pas, et ses traces). */
export function creerBancCourse(profils: readonly string[]) {
  const decisions: { id: string; profil: string; t_s: number; but: string; pourquoi: string }[] = [];
  const butAvant = new Map<string, string>();
  const lancees: number[] = [];
  const rafales: string[] = [];
  const echappees: Echappee[] = [];
  let ep: { ids: string[]; profils: string[]; debut_s: number; ecartMax_m: number } | null = null;
  const lents: string[] = [];
  let lent: { depuis_s: number } | null = null;
  const stats = new Map<string, { groupe: number; collabore: number; tete: number; places: number[] }>();
  const profilDe = (p: Partie, id: string): string => profils[p.monde.coureurs.findIndex((c) => c.id === id)] ?? 'polyvalent';
  const st = (profil: string) => { let s = stats.get(profil); if (!s) { s = { groupe: 0, collabore: 0, tete: 0, places: [] }; stats.set(profil, s); } return s; };
  return {
    ajouter(p: Partie, traces: readonly TraceDecision[]): void {
      const t = p.monde.instant_s;
      // « pourquoi ? » : chaque décision nouvelle, et la raison qui l'explique
      for (const tr of traces) {
        const v = tr.vouloir.produit as Volontes | undefined;
        if (!v) continue;
        const but = v.intention.but, avant = butAvant.get(tr.coureurId);
        butAvant.set(tr.coureurId, but);
        if (but === avant || !(but in POURQUOI)) continue;
        const r = v.intention.raisons.find((x) => x.code === POURQUOI[but]);
        decisions.push({ id: tr.coureurId, profil: profilDe(p, tr.coureurId), t_s: t, but, pourquoi: r?.explication ?? '' });
        if (but === 'attaquer' || but === 'contrer') {
          lancees.push(t);
          const recentes = lancees.filter((x) => t - x <= RAFALE_S);
          if (recentes.length > RAFALE_N) rafales.push(`${recentes.length} attaques en ${RAFALE_S} s, jusqu'à ${Math.round(t)} s`);
        }
      }
      const enCourse = p.monde.coureurs.filter((c) => c.arrivee_s === null).sort((a, b) => b.position.s_m - a.position.s_m);
      if (enCourse.length === 0) return;
      const groupes: (typeof enCourse)[] = [];
      for (const c of enCourse) {
        const g = groupes[groupes.length - 1];
        const dernier = g?.[g.length - 1];
        if (!g || !dernier || dernier.position.s_m - c.position.s_m > GROUPE_ECART_M) groupes.push([c]); else g.push(c);
      }
      // ce que fait chaque profil, en groupe
      const parId = new Map(traces.map((x) => [x.coureurId, x.vouloir.produit as Volontes | undefined]));
      for (const g of groupes) {
        if (g.length < 2) continue;
        g.forEach((c, i) => {
          const s = st(profilDe(p, c.id));
          s.groupe++;
          if (i === 0) s.tete++;
          const but = parId.get(c.id)?.intention.but;
          if (but === 'collaborer' || but === 'mettre_du_rythme' || but === 'chasser') s.collabore++;
        });
      }
      // les échappées : le groupe de tête, de 1 à 4, à au moins 30 m du suivant, qui en compte au moins 3
      const [tete, suivant] = groupes;
      const dernierTete = tete?.[tete.length - 1], premierSuivant = suivant?.[0];
      const echappee = t > 300 && tete && suivant && dernierTete && premierSuivant && tete.length <= ECHAPPEE_MAX_N && suivant.length >= DERRIERE_MIN_N
        && dernierTete.position.s_m - premierSuivant.position.s_m >= ECHAPPEE_ECART_M ? tete : null;
      const ids = echappee ? echappee.map((c) => c.id) : [];
      if (ep && (!echappee || ids.filter((id) => ep?.ids.includes(id)).length < Math.min(ep.ids.length, ids.length) - 1)) {
        // (au bout : ses coureurs ont passé la ligne, échappés)
        const ids0 = ep.ids;
        const auBout = p.monde.coureurs.some((c) => ids0.includes(c.id) && c.arrivee_s !== null);
        echappees.push({ profils: ep.profils, debut_s: ep.debut_s, fin_s: t, ecartMax_m: ep.ecartMax_m, auBout });
        ep = null;
      }
      if (echappee && !ep) ep = { ids, profils: ids.map((id) => profilDe(p, id)), debut_s: t, ecartMax_m: 0 };
      if (ep && dernierTete && premierSuivant && echappee) ep.ecartMax_m = Math.max(ep.ecartMax_m, dernierTete.position.s_m - premierSuivant.position.s_m);
      // un groupe qui s'arrête de rouler : 4 et plus, sur le plat, sous 25 km/h, 2 min
      const g = groupes.find((x) => x.length >= LENT_TAILLE_N);
      const g0 = g?.[0];
      const plat = g0 ? Math.abs(p.monde.etape.lire(g0.position.s_m).pente_ratio) <= PLAT_RATIO : false;
      const v_m_s = g ? g.reduce((s, c) => s + c.vitesse_m_s, 0) / g.length : Infinity;
      if (t > 120 && g && plat && v_m_s < LENT_M_S) {
        lent ??= { depuis_s: t };
        if (t - lent.depuis_s >= LENT_DUREE_S) { lents.push(`un groupe de ${g.length} sous 25 km/h sur le plat, de ${Math.round(lent.depuis_s)} à ${Math.round(t)} s`); lent = null; }
      } else lent = null;
    },
    bilan(p: Partie): BilanCourse {
      if (ep) { const ids0 = ep.ids; echappees.push({ profils: ep.profils, debut_s: ep.debut_s, fin_s: p.monde.instant_s, ecartMax_m: ep.ecartMax_m, auBout: p.monde.coureurs.some((c) => ids0.includes(c.id) && c.arrivee_s !== null) }); }
      ep = null;
      const arrives = p.monde.coureurs.filter((c) => c.arrivee_s !== null).sort((a, b) => (a.arrivee_s as number) - (b.arrivee_s as number));
      arrives.forEach((c, i) => st(profilDe(p, c.id)).places.push(i + 1));
      const parProfil: Record<string, { collabore_ratio: number; tete_ratio: number; places: number[] }> = {};
      for (const [k, s] of stats) parProfil[k] = { collabore_ratio: s.groupe ? s.collabore / s.groupe : 0, tete_ratio: s.groupe ? s.tete / s.groupe : 0, places: s.places };
      return { decisions, rafales, echappees, lents, profils: parProfil };
    },
  };
}
