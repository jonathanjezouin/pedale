// Écran d'essai (2026-12-14) : ce qu'on lit de la course par-dessus la scène, en peu de mots. Pures : les groupes sur la route et leurs écarts,
// le rôle d'un coureur dans son groupe (il mène, il relaie, il ne relaie pas, il est dans les roues…), son Intention en clair, et le zoom qui cadre
// son groupe. Ce sont des lectures : rien n'est renvoyé à la simulation.

import type { Volontes } from '@pedale/sim';

export interface CoureurSurLaRoute {
  readonly id: string;
  readonly s_m: number;
  readonly vitesse_m_s: number;
  readonly arrivee_s: number | null;
}

const VELO_M = 1.75, TROU_S = 1;

export interface GroupeSurLaRoute {
  /** De la tête à la queue. */
  readonly ids: readonly string[];
  readonly tete: string;
  readonly s_m: number;
  /** Position de son dernier (m). */
  readonly queue_m: number;
  /** Retard de sa tête sur la tête de la course (s, à l'allure de ce groupe ; 0 pour le premier). */
  readonly ecart_s: number;
}

/**
 * Les groupes encore en course, du premier au dernier sur la route : la règle des chronométreurs (un trou d'une seconde entre les roues fait un
 * nouveau groupe), comme la lecture « Groupe » du banc (`groupe.ts`). Les arrivés n'y sont pas.
 */
export function groupesSurLaRoute(coureurs: readonly CoureurSurLaRoute[]): GroupeSurLaRoute[] {
  const tries = coureurs.filter((c) => c.arrivee_s === null).sort((a, b) => b.s_m - a.s_m);
  const paquets: CoureurSurLaRoute[][] = [];
  for (const c of tries) {
    const g = paquets[paquets.length - 1], devant = g?.[g.length - 1];
    if (g && devant && (devant.s_m - c.s_m - VELO_M) / Math.max(c.vitesse_m_s, 3) < TROU_S) g.push(c);
    else paquets.push([c]);
  }
  const premier = paquets[0]?.[0];
  return paquets.map((g) => {
    const tete = g[0] as CoureurSurLaRoute, queue = g[g.length - 1] as CoureurSurLaRoute;
    const allure = g.reduce((a, c) => a + c.vitesse_m_s, 0) / g.length;
    return {
      ids: g.map((c) => c.id), tete: tete.id, s_m: tete.s_m, queue_m: queue.s_m,
      ecart_s: premier ? Math.max(0, (premier.s_m - tete.s_m) / Math.max(allure, 3)) : 0,
    };
  });
}

/** Un écart en temps, comme à la télévision : « 12 s », « 1 min 05 ». */
export function ecartLisible(s: number): string {
  const r = Math.round(s);
  if (r < 60) return `${r} s`;
  return `${Math.floor(r / 60)} min ${String(r % 60).padStart(2, '0')}`;
}

/** Le nom d'un groupe d'après sa place et sa taille : « Tête de course », « Peloton » (le plus nombreux, s'il n'est pas en tête), « Groupe 3 »… */
export function nomDuGroupe(groupes: readonly GroupeSurLaRoute[], k: number): string {
  const g = groupes[k];
  if (!g) return '';
  if (groupes.length === 1) return g.ids.length > 1 ? 'Le groupe' : 'Seul en course';
  const plusNombreux = groupes.reduce((m, x) => (x.ids.length > m ? x.ids.length : m), 0);
  if (k === 0) return g.ids.length === 1 ? 'Échappé' : 'Tête de course';
  if (g.ids.length === plusNombreux && g.ids.length >= 5) return 'Peloton';
  if (g.ids.length === 1) return 'Isolé';
  return `Groupe ${k + 1}`;
}

/** Son Intention en clair, d'après le but retenu. */
export const INTENTIONS: Readonly<Record<string, string>> = {
  chasser: 'il chasse ceux de devant',
  mettre_du_rythme: 'il met du rythme',
  collaborer: 'il collabore',
  rester_dans_le_groupe: 'il suit sans relayer',
  ne_plus_rouler: 'il ne roule plus pour les autres',
  laisser_filer: 'il laisse filer le groupe',
  finir_seul: 'il finit seul',
  tester: 'il teste les autres',
  attaquer: 'il attaque',
  contrer: 'il contre',
  suivre_l_attaque: 'il suit l’attaque',
  sprinter: 'il sprinte',
  suivre_mon_plan: 'il roule à son plan',
  tenir_mon_seuil: 'il tient son seuil',
  laisser_rouler: 'il se laisse rouler',
};
/** Son mécontentement (UF 6.5), tiré de la raison « mecontent » de son Intention : « mécontent (62 %) : coureur-4, coureur-7 » ; '' s'il ne l'est pas. */
export function mecontentementCourt(raisons: readonly { readonly code: string; readonly explication: string }[] | undefined): string {
  const r = raisons?.find((x) => x.code === 'mecontent');
  if (!r) return '';
  const taux = /mécontent \((\d+) %\)/.exec(r.explication)?.[1];
  const qui = /permet \(([^)]*)\)/.exec(r.explication)?.[1];
  return `mécontent${taux ? ` (${taux} %)` : ''}${qui ? ` : ${qui}` : ''}`;
}

export const intentionCourte = (but: string | undefined): string => (but ? INTENTIONS[but] ?? but.replace(/_/g, ' ') : '–');

export type Ton = 'mene' | 'relais' | 'refus' | 'abri' | 'seul' | 'lache' | 'arrive';
export interface Role { readonly texte: string; readonly ton: Ton }

/**
 * Son rôle, en deux ou trois mots, d'après sa place dans son groupe et ce qu'il veut : il mène, il cède ou prend le relais, il ne relaie pas,
 * il est dans les roues, il roule seul, il part seul (UF 6.6), il est lâché (il laisse filer), il est arrivé.
 */
export function roleDuCoureur(e: { readonly arrive: boolean; readonly volontes: Volontes | null | undefined; readonly rang_n: number; readonly taille_n: number }): Role {
  if (e.arrive) return { texte: 'Arrivé', ton: 'arrive' };
  const v = e.volontes;
  const but = v?.intention.but;
  if (but === 'laisser_filer') return { texte: 'Lâché', ton: 'lache' };
  if (e.taille_n <= 1) return { texte: v?.chasse ? 'Chasse' : 'Seul', ton: 'seul' };
  if (but === 'ne_plus_rouler') return { texte: 'Ne roule plus pour eux', ton: 'refus' };
  if (but === 'finir_seul') return { texte: 'Part seul', ton: 'seul' };
  if (but === 'mettre_du_rythme' && e.rang_n === 1) return { texte: 'Met du rythme', ton: 'mene' };
  if (but === 'chasser' && e.rang_n === 1) return { texte: 'Chasse', ton: 'mene' };
  if (but === 'attaquer' || but === 'contrer') return { texte: but === 'contrer' ? 'Contre' : 'Attaque', ton: 'seul' };
  if (but === 'suivre_l_attaque') return { texte: 'Suit l’attaque', ton: 'seul' };
  if (but === 'sprinter') return { texte: 'Sprinte', ton: 'seul' };
  if (but === 'tester') return { texte: 'Teste les autres', ton: 'seul' };
  if (v?.relais) return but === 'collaborer' || but === 'mettre_du_rythme' || but === 'chasser' ? { texte: 'Cède le relais', ton: 'relais' } : { texte: 'Ne relaie pas', ton: 'refus' };
  if (v?.manoeuvre.raisons.some((r) => r.code === 'prendre_le_relais')) return { texte: 'Prend le relais', ton: 'relais' };
  if (e.rang_n === 1) return { texte: 'Mène', ton: 'mene' };
  if (but === 'rester_dans_le_groupe') return { texte: 'Dans les roues, sans relayer', ton: 'abri' };
  return { texte: 'Dans les roues', ton: 'abri' };
}

/** Bornes du zoom automatique : en dessous de 9 px/m, un coureur ne fait plus qu'un point ; au-dessus de 16, on ne voit plus la route devant. */
export const ZOOM_AUTO_MIN_PX_M = 9, ZOOM_AUTO_MAX_PX_M = 16;

/**
 * Le zoom qui cadre un groupe de `longueur_m` (px/m) : la caméra visant son milieu, la moitié du groupe tient dans la plus petite marge
 * entre le point visé et le bord de l'écran (`marge_px`), avec un peu d'air. Borné : un long peloton déborde de l'écran plutôt que de n'être
 * plus qu'une traînée de points (on voit alors le coureur suivi et ceux qui l'entourent).
 */
export function zoomAuto(longueur_m: number, marge_px: number): number {
  const z = (0.85 * marge_px) / (Math.max(0, longueur_m) / 2 + 4);
  return Math.min(ZOOM_AUTO_MAX_PX_M, Math.max(ZOOM_AUTO_MIN_PX_M, z));
}
