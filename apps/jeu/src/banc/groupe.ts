// Lecture « Groupe » du banc d'essai (UF 5.1), pure : les groupes tels qu'on les voit depuis les positions de l'instantané (la règle des chronométreurs :
// un trou d'une seconde entre les roues fait un nouveau groupe), le principal (le plus nombreux), qui le mène, sa longueur et l'abri de ceux qui y sont abrités.
// Mêmes définitions que le banc de groupe sans affichage (`packages/sim/test/aide/groupe.ts`) ; c'est un diagnostic, il ne renvoie rien à la simulation.

import type { Arbitrage, ChoixArbitre, CroyancesGroupe, EstimationAutre, Volonte } from '@pedale/sim';

export interface CoureurVuDuBanc {
  readonly id: string;
  readonly s_m: number;
  readonly vitesse_m_s: number;
  readonly abri_ratio: number;
  readonly arrivee_s: number | null;
}

const VELO_M = 1.75, TROU_S = 1;

export interface LectureGroupe {
  readonly groupes_n: number;
  /** Le groupe principal, de sa tête à sa queue. */
  readonly principal: readonly CoureurVuDuBanc[];
  readonly longueur_m: number;
  /** Abri moyen dans le principal, hors celui qui le mène (null : il est seul). */
  readonly abriMoyen_ratio: number | null;
  /** Où est le coureur suivi : son groupe (1 = le premier sur la route) et son rang dans ce groupe (1 = en tête). */
  readonly suivi: { readonly groupe_n: number; readonly rang_n: number; readonly taille_n: number } | null;
}

export function lireGroupe(coureurs: readonly CoureurVuDuBanc[], suiviId: string): LectureGroupe {
  const tries = coureurs.filter((c) => c.arrivee_s === null).sort((a, b) => b.s_m - a.s_m);
  const groupes: CoureurVuDuBanc[][] = [];
  for (const c of tries) {
    const g = groupes[groupes.length - 1], devant = g?.[g.length - 1];
    if (g && devant && (devant.s_m - c.s_m - VELO_M) / Math.max(c.vitesse_m_s, 3) < TROU_S) g.push(c);
    else groupes.push([c]);
  }
  let principal: CoureurVuDuBanc[] = [];
  for (const g of groupes) if (g.length > principal.length) principal = g;
  const abrites = principal.slice(1);
  const k = groupes.findIndex((g) => g.some((c) => c.id === suiviId));
  const g = groupes[k];
  return {
    groupes_n: groupes.length,
    principal,
    longueur_m: principal.length ? (principal[0] as CoureurVuDuBanc).s_m - (principal[principal.length - 1] as CoureurVuDuBanc).s_m + VELO_M : 0,
    abriMoyen_ratio: abrites.length ? abrites.reduce((a, c) => a + c.abri_ratio, 0) / abrites.length : null,
    suivi: g ? { groupe_n: k + 1, rang_n: g.findIndex((c) => c.id === suiviId) + 1, taille_n: g.length } : null,
  };
}

/** La lecture en une phrase : « 2 groupes · le principal : 17 coureurs sur 26 m, mené par coureur-5, abri moyen 41 % · coureur : 6e sur 17 du 1er groupe ». */
export function groupeLisible(l: LectureGroupe, suiviId: string): string {
  const pc = (x: number): string => `${Math.round(100 * x)} %`;
  const tete = l.principal[0];
  if (!tete) return '–';
  const principal = l.principal.length > 1
    ? `le principal : ${l.principal.length} coureurs sur ${Math.round(l.longueur_m)} m, mené par ${tete.id}, abri moyen ${pc(l.abriMoyen_ratio ?? 0)}`
    : 'tous seuls';
  const ordinal = (n: number): string => (n === 1 ? '1er' : `${n}e`);
  const suivi = !l.suivi ? ''
    : l.suivi.taille_n === 1 ? ` · ${suiviId} : seul, ${ordinal(l.suivi.groupe_n)} groupe sur la route`
      : ` · ${suiviId} : ${ordinal(l.suivi.rang_n)} sur ${l.suivi.taille_n} du ${ordinal(l.suivi.groupe_n)} groupe`;
  return `${l.groupes_n} groupe${l.groupes_n > 1 ? 's' : ''} · ${principal}${suivi}`;
}

const deux = (x: number): string => x.toFixed(2).replace('.', ',');
const poidsLisible = (p: number): string => (Number.isInteger(p) ? String(p) : deux(p));

/** Un choix arbitré en mots : le choix, chaque envie avec sa note et son poids, le total. */
function choixLisible(c: ChoixArbitre): string {
  const notes = c.notes.map((n) => `${n.nom} ${deux(n.note_ratio)} × ${poidsLisible(n.poids_ratio)}`).join(' + ');
  return `${c.choix} (${notes} = ${deux(c.total_ratio)})`;
}

/**
 * Ce que « décider » a arbitré (UF 5.3) : le choix retenu et, pour chaque envie, sa note et son poids ; le meilleur autre choix, et ce qui les sépare ;
 * s'il a gardé son choix d'avant (la stabilité). `raison` : ce qu'il en dit lui-même (le compromis).
 */
export function arbitrageLisible(a: Arbitrage | null | undefined, raison: string | null): string {
  if (!a) return 'Rien à arbitrer : il ne se cale derrière personne.';
  const parties = [`Retenu : ${choixLisible(a.retenu)}.`];
  if (a.autre) parties.push(`Meilleur autre : ${choixLisible(a.autre)}.`);
  if (a.garde) parties.push('Il garde son choix.');
  if (raison) parties.push(`« ${raison} »`);
  return parties.join(' ');
}

/**
 * Ce que son Intention a décidé (UF 6.1) : le choix retenu, chaque envie avec sa note et son poids, le meilleur autre, les choix écartés par une règle dure
 * et pourquoi, et quand il l'a évaluée. « Retenu : rester dans le groupe (…). Meilleur autre : laisser filer le groupe (…). Écartés : suivre mon plan (…). »
 */
export function intentionLisible(v: Volonte | null | undefined, instant_s: number): string {
  const a = v?.arbitrage;
  if (!v || !a) return '–';
  const parties = [`Retenu : ${choixLisible(a.retenu)}.`];
  if (a.autre) parties.push(`Meilleur autre : ${choixLisible(a.autre)}.`);
  if (a.ecartes && a.ecartes.length > 0) parties.push(`Écarté${a.ecartes.length > 1 ? 's' : ''} : ${a.ecartes.map((e) => `${e.choix} (${e.raison.explication.replace(/\.$/, '')})`).join(' ; ')}.`);
  parties.push(`Évaluée il y a ${Math.max(0, Math.round(instant_s - v.evalueeA_s))} s.`);
  return parties.join(' ');
}

/**
 * Ce qu'il croit des autres (UF 6.2) : combien il en juge plus forts, égaux, plus faibles que lui, combien il ne sait pas encore juger, et les plus nets
 * de chaque côté (au plus trois), avec la borne qu'il a de leur seuil par rapport au sien.
 * « 3 plus forts, 5 égaux, 2 plus faibles, 4 pas encore jugés · plus forts : coureur-7 (au moins +9 %), coureur-2 (au moins +6 %) · plus faibles : coureur-4 (au plus −8 %) ».
 */
export function lectureLisible(lecture: readonly EstimationAutre[] | null | undefined): string {
  if (!lecture || lecture.length === 0) return 'Il n\'a encore lu personne.';
  const de = (v: EstimationAutre['verdict']) => lecture.filter((e) => e.verdict === v);
  const fort = de('plus_fort'), egal = de('egal'), faible = de('plus_faible'), inconnu = de('inconnu');
  const pc = (r: number): string => `${r >= 1 ? '+' : '−'}${Math.round(Math.abs(r - 1) * 100)} %`;
  const parties = [`${fort.length} plus fort${fort.length > 1 ? 's' : ''}, ${egal.length} éga${egal.length > 1 ? 'ux' : 'l'}, ${faible.length} plus faible${faible.length > 1 ? 's' : ''}, `
    + `${inconnu.length} pas encore jugé${inconnu.length > 1 ? 's' : ''}`];
  if (fort.length > 0) {
    parties.push(`plus forts : ${[...fort].sort((a, b) => (b.bas_ratio ?? 0) - (a.bas_ratio ?? 0)).slice(0, 3).map((e) => `${e.id} (au moins ${pc(e.bas_ratio ?? 1)})`).join(', ')}`);
  }
  if (faible.length > 0) {
    parties.push(`plus faibles : ${[...faible].sort((a, b) => (a.haut_ratio ?? 0) - (b.haut_ratio ?? 0)).slice(0, 3).map((e) => `${e.id} (au plus ${pc(e.haut_ratio ?? 1)})`).join(', ')}`);
  }
  return parties.join(' · ');
}

/**
 * Ce qu'il croit de son groupe (UF 5.9) : combien devant et derrière lui, son avance, l'allure du groupe et les à-coups qu'il y subit.
 * « 3 devant, 12 derrière (avance 80 %) · allure 38 km/h · à-coups 0,04 m/s² ».
 */
export function groupeCruLisible(g: CroyancesGroupe | null | undefined): string {
  if (!g) return 'Il se croit seul : personne à moins d\'une seconde devant ou derrière lui.';
  const acoups = g.acoups_m_s2.toFixed(2).replace('.', ',');
  return `${g.devant_n} devant, ${g.derriere_n} derrière (avance ${Math.round(100 * g.avance_ratio)} %) · allure ${Math.round(g.allure_m_s * 3.6)} km/h · à-coups subis ${acoups} m/s²`;
}

/** La couleur d'un point de la carte de chaleur (UF 5.9) : d'autant plus chaude et opaque qu'il s'y croit abrité ; un point qui n'est pas libre est gris. */
export function couleurChaleur(abri_ratio: number, libre: boolean): string {
  if (!libre) return 'rgba(90, 90, 90, 0.35)';
  const a = Math.max(0, Math.min(1, abri_ratio));
  return `rgba(${Math.round(255)}, ${Math.round(200 - 160 * a)}, ${Math.round(60 - 60 * a)}, ${(0.2 + 0.6 * a).toFixed(2)})`;
}
