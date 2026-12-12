import { describe, expect, it } from 'vitest';
import { ASPIRATION, creerSimulation, reductionSillage } from '@pedale/sim';
import {
  axeSillage_m,
  LARGEUR_CONE_SIGMA, OPACITE_MAX, PAS_SILLAGE_M, demiLargeurSillage_m, dessinerSillages, etiquetteAbri, intensiteSillage, tranchesSillage,
} from '../src/coureurs/sillage.ts';

// UF 4.5 — Le sillage visible : le cône dessiné derrière chaque coureur suit la loi de l'aspiration de la physique (UF 4.3), et l'abri affiché est celui qu'elle compte.

describe('UF 4.5 — le sillage dessiné suit la loi de l’aspiration', () => {
  it('le cône va de la roue arrière à la portée de l’aspiration (14 m), en tranches de 0,5 m ; à 0, rien', () => {
    const t = tranchesSillage(1);
    expect(t.length).toBe(Math.round(ASPIRATION.portee_m / PAS_SILLAGE_M));
    expect(t[0]?.x0_m).toBe(0);
    expect(t.at(-1)?.x1_m).toBe(ASPIRATION.portee_m);
    expect(tranchesSillage(0)).toEqual([]);
  });
  it('sa demi-largeur est 1,55 σ(x) : 0,54 m au ras de la roue, 1,84 m à 14 m (1,19 m jusqu’à l’UF 5.1) ; là, la physique compte 30 % de la réduction de l’axe', () => {
    expect(demiLargeurSillage_m(0)).toBeCloseTo(LARGEUR_CONE_SIGMA * ASPIRATION.sigma0_m, 9);
    expect(demiLargeurSillage_m(0)).toBeCloseTo(0.5425, 4);
    expect(demiLargeurSillage_m(14)).toBeCloseTo(1.55 * (0.35 + 0.84), 9);
    for (const x of [0.5, 3, 8]) {
      const bord = reductionSillage(x, demiLargeurSillage_m(x)) / reductionSillage(x, 0);
      expect(bord).toBeCloseTo(Math.exp(-(LARGEUR_CONE_SIGMA ** 2) / 2), 9); // 0,30
    }
  });
  it('son opacité est √(réduction dans l’axe / base) × curseur : pleine au ras de la roue, elle décroît avec la réduction et s’annule au-delà de la portée', () => {
    expect(intensiteSillage(0, 1)).toBeCloseTo(OPACITE_MAX, 9);
    expect(intensiteSillage(0, 0.5)).toBeCloseTo(OPACITE_MAX / 2, 9);
    expect(intensiteSillage(3, 1)).toBeCloseTo(OPACITE_MAX * Math.sqrt(reductionSillage(3, 0) / ASPIRATION.base_ratio), 9);
    expect(intensiteSillage(3, 1) / intensiteSillage(0, 1)).toBeCloseTo(Math.exp(-3 / ASPIRATION.longueur_m / 2), 9);
    expect(intensiteSillage(15, 1)).toBe(0);
    const t = tranchesSillage(1);
    for (let k = 1; k < t.length; k++) expect(t[k]?.alpha ?? 1).toBeLessThan(t[k - 1]?.alpha ?? 0);
  });
  it('l’étiquette d’abri : « abri 38 % », rien au vent', () => {
    expect(etiquetteAbri(0.3812)).toBe('abri 38 %');
    expect(etiquetteAbri(0.004)).toBeNull();
  });
  it('dessin : un contour par coureur, posé sur la route derrière la roue arrière (les points passent par la route) ; rien à 0 ni avant la ligne', () => {
    const appels: { s: number; d: number }[] = [];
    let remplis = 0;
    const ctx = {
      save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, fill() { remplis++; },
      createLinearGradient: () => ({ addColorStop() {} }), fillStyle: '',
    } as unknown as CanvasRenderingContext2D;
    const vers = (s: number, d: number) => { appels.push({ s, d }); return { x_px: s, y_px: d }; };
    dessinerSillages(ctx, [{ s_m: 100, d_m: 1 }, { s_m: 50, d_m: -1 }], 0.6, vers);
    expect(remplis).toBe(2);
    const roue = 100 - ASPIRATION.longueurVelo_m / 2;
    const premiers = appels.filter((a) => a.s <= roue && a.s >= roue - ASPIRATION.portee_m - 1e-9 && a.d > 0);
    expect(premiers.length).toBeGreaterThan(20);
    expect(Math.max(...premiers.map((a) => a.s))).toBeCloseTo(roue, 9);
    remplis = 0;
    dessinerSillages(ctx, [{ s_m: 100, d_m: 0 }], 0, vers);
    dessinerSillages(ctx, [{ s_m: 0.5, d_m: 0 }], 1, vers);
    expect(remplis).toBe(0);
  });
  it('cohérent avec les chiffres : l’abri que la physique compte au suiveur est la réduction du sillage dessiné, là où il est', () => {
    const sim = creerSimulation(4, { parcours: { type: 'plaine', longueur_m: 20_000 }, coureurs: [{ s_m: 0, d_m: 0 }, { s_m: ASPIRATION.longueurVelo_m + 0.6, d_m: 0 }], capaciteJournal_n: 4 });
    sim.avancer(60);
    const [suiveur, meneur] = sim.instantane().coureurs;
    if (!suiveur || !meneur) throw new Error('deux coureurs attendus');
    const x = meneur.s_m - suiveur.s_m - ASPIRATION.longueurVelo_m;
    // (la physique compte l'abri au début du pas, l'instantané donne les positions à sa fin : au pas près)
    expect(suiveur.abri_ratio).toBeCloseTo(reductionSillage(x, suiveur.d_m - meneur.d_m), 2);
    expect(suiveur.abri_ratio).toBeGreaterThan(0.3);
    expect(Math.abs(suiveur.d_m - meneur.d_m)).toBeLessThan(demiLargeurSillage_m(x)); // il est dans le cône dessiné
    expect(meneur.abri_ratio).toBe(0);
  });
});

describe('UF 5.12 — le sillage dessiné dérive sous le vent, comme la physique', () => {
  it('sans dérive, dans l’axe du coureur ; avec une dérive, décalé d’autant par mètre depuis son corps', () => {
    expect(axeSillage_m({ s_m: 100, d_m: 0.5 }, 3)).toBe(0.5);
    expect(axeSillage_m({ s_m: 100, d_m: 0.5, deriveSillage_ratio: -0.5 }, 3)).toBeCloseTo(0.5 - 0.5 * (3 + ASPIRATION.longueurVelo_m / 2), 12);
  });
  it('l’instantané donne la dérive : nulle sans vent ; sous un vent venu de la gauche (du nord, la route va vers l’est), vers la droite', () => {
    const calme = creerSimulation(1, { coureurs: 2 });
    calme.avancer(400);
    expect(calme.instantane().coureurs.every((c) => c.deriveSillage_ratio === 0)).toBe(true);
    const cote = creerSimulation(1, { coureurs: 2, parcours: { type: 'plaine', longueur_m: 20_000, vent: { vitesse_m_s: 20 / 3.6, provenance_rad: Math.PI / 2 } } });
    cote.avancer(400);
    expect(cote.instantane().coureurs.every((c) => c.deriveSillage_ratio < -0.2)).toBe(true);
  });
});

