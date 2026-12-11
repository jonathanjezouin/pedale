import { describe, expect, it } from 'vitest';
import { ENVIES } from '../src/esprit/parametres.ts';
import type { DepartCoureur } from '../src/monde/index.ts';
import { creerPartie, DEPENDANCES, pas, type Partie } from '../src/moteur/index.ts';
import { groupes, type CoureurMesure } from './aide/groupe.ts';

// UF 5.6 — Rejoindre un groupe : on cherche toujours à recoller le groupe devant, sans portée fixe ; c'est le coût (au-dessus de son plan, sur son
// explosion, jusqu'à être de nouveau à l'abri) qui fait renoncer.

const VELO = 1.75;
const mesures = (p: Partie): CoureurMesure[] => p.monde.coureurs.map((c) => ({
  id: c.id, s_m: c.position.s_m, d_m: c.position.d_m, vitesse_m_s: c.vitesse_m_s, abri_ratio: c.abri_ratio, travail_j: c.travail_j, arrivee_s: c.arrivee_s,
}));
/** Un groupe de 4 en file, roue dans roue, dont le dernier part à `s_m`. */
const file = (s_m: number, forme_ratio = 0): DepartCoureur[] => [0, 1, 2, 3].map((i) => ({ s_m: s_m + 2.5 * i, d_m: 0, forme_ratio }));

interface Bilan {
  /** Le nombre de groupes, à chaque seconde. */
  readonly groupes: { t: number; n: number }[];
  /** Les raisons de la Manœuvre de chacun, sur toute la course. */
  readonly codes: Map<string, Set<string>>;
  /** L'explosion la plus basse de chacun (part de son maximum). */
  readonly explosionMin: Map<string, number>;
  /** Le trou le plus petit entre deux roues qui se suivent, dans l'axe, une fois recollés. */
  readonly ecartMinEnsemble_m: number;
  readonly fin: Partie;
}

function courir(departs: readonly DepartCoureur[], duree_s: number): Bilan {
  let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000 }, {}, departs);
  const bilan: Bilan = { groupes: [], codes: new Map(), explosionMin: new Map(), ecartMinEnsemble_m: Infinity, fin: p };
  let ecartMin = Infinity;
  while (p.monde.instant_s < duree_s) {
    const r = pas(p, DEPENDANCES);
    p = r.partie;
    for (const c of p.monde.coureurs) {
      const s = bilan.codes.get(c.id) ?? new Set<string>();
      for (const x of p.memoires[c.id]?.vouloir.courantes?.manoeuvre.raisons ?? []) s.add(x.code);
      bilan.codes.set(c.id, s);
    }
    for (const c of p.monde.coureurs) bilan.explosionMin.set(c.id, Math.min(bilan.explosionMin.get(c.id) ?? 1, c.explosion_j / c.explosionMax_j));
    const gs = groupes(mesures(p));
    if (Number.isInteger(p.monde.instant_s)) bilan.groupes.push({ t: p.monde.instant_s, n: gs.length });
    if (gs.length === 1) {
      const cs = [...p.monde.coureurs].sort((a, b) => b.position.s_m - a.position.s_m);
      for (let i = 1; i < cs.length; i++) {
        const a = cs[i - 1], b = cs[i];
        if (a && b && Math.abs(a.position.d_m - b.position.d_m) < 0.3) ecartMin = Math.min(ecartMin, a.position.s_m - b.position.s_m - VELO);
      }
    }
  }
  return { ...bilan, ecartMinEnsemble_m: ecartMin, fin: p };
}

const recolle = (b: Bilan): number => b.groupes.find((x) => x.n === 1)?.t ?? Infinity;
const resteEnsemble = (b: Bilan, depuis_s: number): boolean => b.groupes.filter((x) => x.t >= depuis_s).every((x) => x.n === 1);

describe('UF 5.6 — rejoindre un groupe', () => {
  it('un isolé parti 100 m derrière un groupe de 4 (même forme) le chasse, le recolle et y reste, sans lui rentrer dedans ; il le dit', () => {
    const b = courir([{ s_m: 0, d_m: 0 }, ...file(100)], 360);
    const t = recolle(b);
    expect(t).toBeLessThan(240);
    expect(resteEnsemble(b, t + 30)).toBe(true);
    expect(b.codes.get('coureur')?.has('chasser_le_groupe')).toBe(true);
    expect(b.ecartMinEnsemble_m).toBeGreaterThan(0.3); // il arrive dans la roue sans la percuter
    expect(b.explosionMin.get('coureur') ?? 0).toBeGreaterThan(0.3); // sans se cramer
  }, 60_000);

  it('un groupe plus fort rattrape un isolé plus faible : l’isolé s’y glisse et y reste', () => {
    const b = courir([...file(0, 0.1), { s_m: 80, d_m: 0, forme_ratio: -0.1 }], 360);
    const t = recolle(b);
    expect(t).toBeLessThan(120);
    expect(resteEnsemble(b, t + 30)).toBe(true);
  }, 60_000);

  it('deux groupes de 4 à 20 m l’un de l’autre se rejoignent et restent ensemble', () => {
    const b = courir([...file(0), ...file(30)], 300);
    const t = recolle(b);
    expect(t).toBeLessThan(120);
    expect(resteEnsemble(b, t + 30)).toBe(true);
  }, 60_000);

  it('le coût fait renoncer : un isolé 20 % moins en forme, 100 m derrière, ne recolle pas et garde de son explosion', () => {
    const b = courir([{ s_m: 0, d_m: 0, forme_ratio: -0.2 }, ...file(100)], 360);
    expect(b.groupes.at(-1)?.n).toBe(2);
    expect(b.explosionMin.get('coureur') ?? 0).toBeGreaterThan(0.5);
  }, 60_000);

  it('retrait des causes : s’il ne juge plus une chasse que sur 20 s (sans le temps de refermer), l’isolé de 100 m ne recolle plus', () => {
    const E = ENVIES as { horizonMax_s: number };
    const avant = E.horizonMax_s;
    E.horizonMax_s = ENVIES.horizon_s;
    try {
      const b = courir([{ s_m: 0, d_m: 0 }, ...file(100)], 360);
      expect(b.groupes.at(-1)?.n).toBe(2);
      expect(b.codes.get('coureur')?.has('chasser_le_groupe')).toBe(false);
    } finally { E.horizonMax_s = avant; }
  }, 60_000);
});
