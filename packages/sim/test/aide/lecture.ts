// Mesure de « lire la course » (UF 6.2) : ce que chaque coureur croit des autres (`croyances.lecture`, gardé dans sa mémoire), contre la vérité (leurs formes).
import { LECTURE } from '../../src/esprit/parametres.ts';
import type { Partie } from '../../src/moteur/index.ts';

export interface BilanLecture {
  paires: number; avis: number; justes: number; envers: number;
  ditFort: number; ditEgal: number; ditFaible: number; vraiFort: number; vraiEgal: number; vraiFaible: number;
}

/** Le verdict vrai : le seuil de l'autre rapporté au sien, avec la marge qu'il prend lui-même. */
export function verdictVrai(formeAutre: number, formeSoi: number): 'plus_fort' | 'egal' | 'plus_faible' {
  const r = (1 + formeAutre) / (1 + formeSoi);
  return r >= 1 + LECTURE.marge_ratio ? 'plus_fort' : r <= 1 - LECTURE.marge_ratio ? 'plus_faible' : 'egal';
}

/** Pour chaque coureur et chaque autre qu'il a vu : son verdict contre la vérité (`formes` : dans l'ordre des coureurs du départ). */
export function bilanLecture(p: Partie, formes: readonly number[]): BilanLecture {
  const forme = new Map(p.monde.coureurs.map((c, i) => [c.id, formes[i] ?? 0]));
  const b: BilanLecture = { paires: 0, avis: 0, justes: 0, envers: 0, ditFort: 0, ditEgal: 0, ditFaible: 0, vraiFort: 0, vraiEgal: 0, vraiFaible: 0 };
  for (const c of p.monde.coureurs) {
    const lecture = p.memoires[c.id]?.interpreter.lecture ?? [];
    for (const e of lecture) {
      b.paires++;
      const vrai = verdictVrai(forme.get(e.id) ?? 0, forme.get(c.id) ?? 0);
      if (vrai === 'plus_fort') b.vraiFort++; else if (vrai === 'egal') b.vraiEgal++; else b.vraiFaible++;
      if (e.verdict === 'inconnu') continue;
      b.avis++;
      if (e.verdict === 'plus_fort') b.ditFort++; else if (e.verdict === 'egal') b.ditEgal++; else b.ditFaible++;
      if (e.verdict === vrai) b.justes++;
      if ((e.verdict === 'plus_fort' && vrai === 'plus_faible') || (e.verdict === 'plus_faible' && vrai === 'plus_fort')) b.envers++;
    }
  }
  return b;
}
