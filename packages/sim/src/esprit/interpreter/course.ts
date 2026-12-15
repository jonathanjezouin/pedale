import type { CroyancesCourse, GroupeConnu, GroupeEnCourse, Raison } from '../../contrats/index.ts';

/**
 * La course, telle que la télé et l'oreillette la lui donnent (UF 6.17) : chaque groupe, et son écart à la tête du sien, en mètres et en secondes.
 * Devant : le temps qu'il faudrait à son groupe, à son allure, pour arriver où ils sont ; derrière : le temps qu'il leur faudrait, à la leur.
 * Null s'il n'est dans aucun groupe (il est arrivé).
 */
export function croireLaCourse(groupes: readonly GroupeEnCourse[] | undefined): CroyancesCourse | null {
  if (!groupes) return null;
  const sien = groupes.findIndex((g) => g.teteDevant_m >= 0 && g.queueDevant_m <= 0);
  const moi = groupes[sien];
  if (!moi) return null;
  const connus = groupes.map((g): GroupeConnu => {
    const ecart_m = g.teteDevant_m - moi.teteDevant_m;
    return { membres: g.membres, vitesse_m_s: g.vitesse_m_s, ecart_m, ecart_s: ecart_m / Math.max(ecart_m >= 0 ? moi.vitesse_m_s : g.vitesse_m_s, 1) };
  });
  let devant_n = 0, derriere_n = 0;
  connus.forEach((g, i) => { if (i < sien) devant_n += g.membres.length; else if (i > sien) derriere_n += g.membres.length; });
  return { groupes: connus, groupesDevant_n: sien, devant_n, derriere_n };
}

/** Un écart lisible : « 25 s », « 1 min 40 ». */
export function ecartLisible(s: number): string {
  const t = Math.round(Math.abs(s));
  return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min${t % 60 ? ` ${String(t % 60).padStart(2, '0')}` : ''}`;
}

/** Ce qu'il sait de la course, en une phrase (UF 6.17) : les groupes de la tête à la queue, le sien compris. */
export function raisonDeLaCourse(c: CroyancesCourse): Raison {
  const morceaux = c.groupes.map((g, i) => {
    const qui = g.membres.length === 1 ? `${g.membres[0]} seul` : `un groupe de ${g.membres.length}`;
    if (i === c.groupesDevant_n) return g.membres.length === 1 ? 'moi, seul' : `le mien (${g.membres.length})`;
    return `${qui} à ${ecartLisible(g.ecart_s)} ${g.ecart_m > 0 ? 'devant' : 'derrière'}`;
  });
  const explication = c.groupes.length === 1
    ? `La course : tout le monde est dans mon groupe (${c.groupes[0]?.membres.length ?? 0}).`
    : `La course, de la tête à la queue : ${morceaux.join(' ; ')}.`;
  return { code: 'course_en_direct', explication };
}
