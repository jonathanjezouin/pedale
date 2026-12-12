import { describe, expect, it } from 'vitest';
import type { CoureurVisible } from '../src/contrats/index.ts';
import { abriEstime } from '../src/esprit/interpreter/abri.ts';
import { abris, creerMonde, departsEnPaquet, extensionsMur, PAQUET, reductionSillage, type EtatMonde } from '../src/monde/index.ts';
import { ASPIRATION, COUREUR_REFERENCE } from '../src/monde/parametres.ts';
import { creerEtape, creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';
import { creerMesureGroupe, distanceEmprises, groupePrincipal, groupes, rangs, type BilanGroupe, type CoureurMesure } from './aide/groupe.ts';

// UF 5.1 — Le banc de groupe : départ en paquet, formes tirées de la graine, abri à plusieurs (tous les sillages), mesures lues depuis les positions.

const VELO = 1.75;
const G = 0.5 + VELO; // une file : 0,5 m entre les roues

/** Route droite et plate de 6 m de large : seules les positions comptent. */
function mondeDroit(positions: readonly { s_m: number; d_m?: number }[]): EtatMonde {
  const base = creerEtape(1, 'plaine', 100_000);
  const etape = { ...base, lire: (s: number) => ({ ...base.lire(Math.min(s, base.longueur_m)), pente_ratio: 0, cap_rad: 0, courbure_rad_m: 0 }), demiChaussee: () => 3 };
  return creerMonde(etape, undefined, true, positions.map((p) => ({ s_m: p.s_m + 100, d_m: p.d_m ?? 0 })));
}
const abrisDe = (positions: readonly { s_m: number; d_m?: number }[]): number[] => {
  const m = mondeDroit(positions), a = abris(m);
  return m.coureurs.map((c) => a.get(c.id) ?? NaN);
};

describe('UF 5.1 — le départ en paquet', () => {
  it('des rangs côte à côte, centrés, sans que deux coureurs se touchent ; autant par rang que la chaussée le permet, 4 au plus', () => {
    for (const [n, demi] of [[4, 3], [8, 3], [20, 3], [20, 1.6], [7, 3], [1, 3]] as const) {
      const d = departsEnPaquet(n, demi);
      expect(d).toHaveLength(n);
      const parRang = new Map<number, number>();
      for (const x of d) parRang.set(x.s_m ?? 0, (parRang.get(x.s_m ?? 0) ?? 0) + 1);
      expect(Math.max(...parRang.values())).toBeLessThanOrEqual(Math.min(PAQUET.parRangMax_n, Math.floor((2 * (demi - PAQUET.margeBord_m)) / PAQUET.ecartLateral_m) + 1));
      expect(Math.min(...d.map((x) => x.s_m ?? 0))).toBe(0); // le dernier rang est sur la ligne
      for (const x of d) expect(Math.abs(x.d_m ?? 0)).toBeLessThanOrEqual(demi - PAQUET.margeBord_m + 1e-9);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = d[i]!, b = d[j]!;
        expect(Math.abs((a.s_m ?? 0) - (b.s_m ?? 0)) >= PAQUET.ecartLongitudinal_m - 1e-9 || Math.abs((a.d_m ?? 0) - (b.d_m ?? 0)) >= PAQUET.ecartLateral_m - 1e-9).toBe(true);
      }
    }
    expect(departsEnPaquet(8, 3).map((x) => x.forme_ratio)).toEqual(Array(8).fill(0));
  });
  it('dans une partie : `{ paquet_n }` place les coureurs sur la chaussée de l’étape, chacun avec sa forme', () => {
    const formes = formesTirees(3, 8);
    const p = creerPartie(3, { type: 'plaine', longueur_m: 20_000 }, {}, { paquet_n: 8, formes });
    expect(p.monde.coureurs).toHaveLength(8);
    expect(new Set(p.monde.coureurs.map((c) => c.id)).size).toBe(8);
    p.monde.coureurs.forEach((x, i) => expect(x.seuil_w / COUREUR_REFERENCE.seuil_w).toBeCloseTo(1 + (formes[i] ?? 0), 9));
    for (const x of p.monde.coureurs) expect(Math.abs(x.position.d_m)).toBeLessThan(p.monde.etape.demiChaussee(0));
  });
  it('les formes tirées : reproductibles, dans ±10 %, différentes d’une graine à l’autre ; elles ne touchent pas au hasard de la course', () => {
    expect(formesTirees(5, 20)).toEqual(formesTirees(5, 20));
    expect(formesTirees(5, 20)).not.toEqual(formesTirees(6, 20));
    const f = formesTirees(5, 200);
    expect(Math.max(...f.map(Math.abs))).toBeLessThanOrEqual(0.1);
    expect(Math.max(...f) - Math.min(...f)).toBeGreaterThan(0.15); // tout l'intervalle est couvert
    const a = creerPartie(5, { type: 'plaine', longueur_m: 20_000 }, {}, { paquet_n: 4 });
    formesTirees(5, 4);
    const b = creerPartie(5, { type: 'plaine', longueur_m: 20_000 }, {}, { paquet_n: 4 });
    expect(a.alea.suivant()).toBe(b.alea.suivant());
  });
});

describe('UF 5.1 — l’abri à plusieurs : tous les sillages comptent', () => {
  it('derrière un seul coureur, dans son axe, rien ne change depuis l’UF 4.3 (38 % à 0,5 m, 32 % à 1 m, 16 % à 3 m, 6 % à 6 m)', () => {
    expect([0.5, 1, 3, 6].map((x) => Math.round(100 * reductionSillage(x, 0)))).toEqual([38, 32, 17, 6]);
  });
  it('une file (0,5 m entre les roues) : 38 / 49 / 54 / 57 % aux rangs 2, 3, 4 et 8 (littérature : ~50 % aux rangs 3 et 4)', () => {
    const a = abrisDe(Array.from({ length: 8 }, (_, i) => ({ s_m: -i * G })));
    expect(a[0]).toBe(0);
    expect([1, 2, 3, 7].map((i) => Math.round(100 * (a[i] ?? 0)))).toEqual([38, 49, 54, 57]);
    for (let i = 2; i < 8; i++) expect(a[i]).toBeGreaterThan(a[i - 1] ?? 1); // plus loin dans la file, mieux abrité
  });
  it('un bloc de 8 (1-2-2-2-1, 0,8 m de côté) : 50 % en moyenne, 75 % au mieux (UF 5.2, le mur ; 45 et 62 % à l’UF 5.1) ; mieux qu’une file de 8 pour le dernier', () => {
    const bloc = [{ s_m: 0 }, ...[1, 2, 3].flatMap((r) => [{ s_m: -r * G, d_m: 0.4 }, { s_m: -r * G, d_m: -0.4 }]), { s_m: -4 * G }];
    const a = abrisDe(bloc).slice(1);
    expect(Math.round(100 * a.reduce((x, y) => x + y, 0) / a.length)).toBe(50);
    expect(Math.round(100 * Math.max(...a))).toBe(75);
    expect(a[a.length - 1]).toBeGreaterThan(abrisDe(Array.from({ length: 8 }, (_, i) => ({ s_m: -i * G })))[7] ?? 1);
  });
  it('le mur (UF 5.2) : derrière deux coureurs côte à côte, 55 % (littérature 55-60) ; derrière un losange, 63 % (≈ 62) ; derrière l’un des deux, mieux que derrière lui seul', () => {
    const tri = abrisDe([{ s_m: 0, d_m: 0.4 }, { s_m: 0, d_m: -0.4 }, { s_m: -G }]);
    expect(Math.round(100 * (tri[2] ?? 0))).toBe(55);
    const los = abrisDe([{ s_m: 0 }, { s_m: -G, d_m: 0.4 }, { s_m: -G, d_m: -0.4 }, { s_m: -2 * G }]);
    expect(Math.round(100 * (los[3] ?? 0))).toBe(63);
    const seul = abrisDe([{ s_m: 0, d_m: 0.4 }, { s_m: -G, d_m: 0.4 }])[1] ?? 0;
    const aDeux = abrisDe([{ s_m: 0, d_m: 0.4 }, { s_m: 0, d_m: -0.4 }, { s_m: -G, d_m: 0.4 }])[2] ?? 0;
    expect(aDeux).toBeGreaterThan(seul + 0.03);
    // le voisin ne compte qu'à côté : à une longueur de vélo devant ou derrière, ou à 1,3 m de côté et plus, pas de mur ; à 0,8 m à la même hauteur, un quart de l'écart
    const ext = (v: { s_m: number; d_m: number }) => extensionsMur([{ s_m: 0, d_m: 0 }, v])[0];
    expect(ext({ s_m: VELO, d_m: 0.6 })).toEqual({ gauche_m: 0, droite_m: 0 });
    expect(ext({ s_m: 0, d_m: -1.3 })).toEqual({ gauche_m: 0, droite_m: 0 });
    expect(ext({ s_m: 0.3, d_m: 0.8 })?.gauche_m).toBeCloseTo(0.2, 12);
    expect(ext({ s_m: 0, d_m: -0.8 })?.droite_m).toBeCloseTo(0.2, 12);
  });
  it('le mur ne fait pas sauter l’abri : quand le voisin s’écarte de 0,8 à 1,5 m, l’abri de celui qui est derrière baisse sans à-coup', () => {
    let prec = NaN;
    for (let e = 0.8; e <= 1.5; e += 0.01) {
      const a = abrisDe([{ s_m: 0, d_m: 0 }, { s_m: 0, d_m: e }, { s_m: -G, d_m: e / 2 }])[2] ?? NaN;
      if (Number.isFinite(prec)) expect(Math.abs(a - prec)).toBeLessThan(0.01);
      prec = a;
    }
  });
  it('décalé de 0,5 m derrière une roue, il garde un peu plus de 40 % de l’abri de l’axe ; à côté (1 m ou plus), presque rien', () => {
    const axe = reductionSillage(0.5, 0);
    expect(reductionSillage(0.5, 0.5) / axe).toBeGreaterThan(0.38);
    expect(reductionSillage(0.5, 0.5) / axe).toBeLessThan(0.46);
    expect(reductionSillage(0.5, 1)).toBeLessThan(0.015);
  });
  it('au plus 85 % : un coureur enveloppé de toutes parts n’est jamais à l’abri de tout l’air', () => {
    const pel = Array.from({ length: 60 }, (_, k) => ({ s_m: -Math.floor(k / 6) * G, d_m: ((k % 6) - 2.5) * 0.5 }));
    expect(Math.max(...abrisDe(pel))).toBeLessThanOrEqual(ASPIRATION.plafond_ratio);
  });
  it('ce qu’il en croit, avec une perception exacte : l’abri du monde, au groupe près (file et bloc)', () => {
    const positions = [{ s_m: 0 }, { s_m: -G, d_m: 0.4 }, { s_m: -G, d_m: -0.4 }, { s_m: -2 * G }, { s_m: -3 * G, d_m: 0.3 }, { s_m: -4 * G }];
    const m = mondeDroit(positions), a = abris(m);
    for (const moi of m.coureurs) {
      const vus: CoureurVisible[] = m.coureurs.filter((c) => c !== moi).map((c) => ({
        id: c.id, ecartDevant_m: c.position.s_m - moi.position.s_m, ecartLateral_m: c.position.d_m - moi.position.d_m, vitesse_m_s: 0, signeDePasser: false,
      }) as CoureurVisible);
      expect(abriEstime(vus).abri_ratio).toBeCloseTo(a.get(moi.id) ?? NaN, 12);
    }
  });
});

const c = (id: string, s_m: number, d_m = 0, v = 10, abri = 0): CoureurMesure => ({ id, s_m, d_m, vitesse_m_s: v, abri_ratio: abri, travail_j: 0, arrivee_s: null });

describe('UF 5.1 — les mesures, depuis les positions seulement', () => {
  it('les groupes : un trou d’une seconde entre les roues en fait un nouveau ; le principal est le plus nombreux', () => {
    const cs = [c('a', 100), c('b', 100 - VELO - 9), c('c', 100 - 2 * VELO - 9 - 11), c('d', 50), c('e', 50 - VELO - 0.5)];
    expect(groupes(cs).map((g) => g.map((x) => x.id))).toEqual([['a', 'b'], ['c'], ['d', 'e']]);
    expect(groupePrincipal([...cs, c('f', 50 - 2 * G)]).map((x) => x.id)).toEqual(['d', 'e', 'f']);
  });
  it('en file ou en paquet (UF 5.7) : une file fait un coureur par rang ; un quinconce de 3 et 2, 2,5 ; un coureur à mi-roue est du rang de celui qu’il longe', () => {
    const c = (s_m: number, d_m = 0): CoureurMesure => ({ id: `${s_m}|${d_m}`, s_m, d_m, vitesse_m_s: 11, abri_ratio: 0, travail_j: 0, arrivee_s: null });
    expect(rangs(Array.from({ length: 20 }, (_, i) => c(-i * G)))).toBe(20);
    const q: CoureurMesure[] = [];
    for (let r = 0; r < 8; r++) for (let j = 0; j < (r % 2 ? 2 : 3); j++) q.push(c(-r * 2.05, (j - (r % 2 ? 0.5 : 1)) * 0.6));
    expect(q.length / rangs(q)).toBe(2.5);
    expect(rangs([c(0), c(-G), c(-G - 0.9, 0.45)])).toBe(2);
  });
  it('les emprises : 1,75 m de long, 0,5 m de large ; négatif quand elles se chevauchent', () => {
    expect(distanceEmprises(c('a', 0), c('b', VELO + 0.3))).toBeCloseTo(0.3, 12);
    expect(distanceEmprises(c('a', 0), c('b', 1, 0.8))).toBeCloseTo(0.3, 12);
    expect(distanceEmprises(c('a', 0), c('b', 1, 0.2))).toBeLessThan(0);
    expect(distanceEmprises(c('a', 0), c('b', VELO + 0.3, 0.9))).toBeCloseTo(0.5, 12);
  });
  it('un meneur qui change, une roue tenue puis perdue, un chevauchement et un frôlement : chacun compté une fois', () => {
    const m = creerMesureGroupe(0);
    for (let k = 0; k <= 400; k++) {
      const t = k * 0.25;
      // a mène 0-40 s, puis b le passe (b devant à partir de 40 s) ; c tient la roue de a puis la perd à 80 s ; d chevauche e de 20 à 21 s
      const sa = 10 * t, sb = t < 40 ? sa - G : sa + 3, sc = t < 80 ? sa - G - 0.01 : sa - 10;
      m.ajouter(t, [c('a', sa), c('b', sb, 1.2), c('c', sc), c('d', sa - 30, 0, 10, 0.3), c('e', t >= 20 && t < 21 ? sa - 30.5 : t >= 30 && t < 31 ? sa - 30 - VELO - 0.1 : sa - 33, 0)]);
    }
    const b = m.bilan();
    expect(b.changementsDeTete_n).toBe(1);
    expect(b.meneursDistincts_n).toBe(2);
    expect(b.pertesDeRoue_n).toBe(1);
    expect(b.chevauchements_n).toBe(1);
    expect(b.pasChevauches_n).toBe(4);
    expect(b.frolements_n).toBe(1);
  });
});

/** Le banc de groupe, réduit (`tools/mesure-groupe.mjs` en court 20 par colonne, de 1 500 s). */
function courir(graine: number, n: number, duree_s: number): BilanGroupe {
  let p = creerPartie(graine, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: n, formes: formesTirees(graine, n) });
  const m = creerMesureGroupe(60);
  while (p.monde.instant_s < duree_s) {
    p = pas(p, DEPENDANCES).partie;
    m.ajouter(p.monde.instant_s, p.monde.coureurs.map((x) => ({
      id: x.id, s_m: x.position.s_m, d_m: x.position.d_m, vitesse_m_s: x.vitesse_m_s, abri_ratio: x.abri_ratio, travail_j: x.travail_j, arrivee_s: x.arrivee_s,
    })));
  }
  return m.bilan();
}

describe('UF 5.1 — le banc de groupe (version réduite)', () => {
  it('8 coureurs en paquet, sur le plat sans vent, 10 min : même graine, même bilan ; ils roulent ensemble, abrités', () => {
    const a = courir(2, 8, 600);
    expect(courir(2, 8, 600)).toEqual(a);
    for (const v of Object.values(a)) if (typeof v === 'number') expect(Number.isFinite(v) || Number.isNaN(v)).toBe(true);
    expect(a.coureurs_n).toBe(8);
    expect(a.principalFin_n).toBeGreaterThanOrEqual(7);
    expect(a.abriHorsTete_ratio).toBeGreaterThan(0.35);
    expect(a.vitesseMoyenne_kmh).toBeGreaterThan(30);
    expect(a.vitesseMoyenne_kmh).toBeLessThan(50);
  }, 60_000); // (deux courses de 10 min à 8 : le balancier de l'UF 5.11 coûte plus que les places, il passe les 5 s par défaut)
});
