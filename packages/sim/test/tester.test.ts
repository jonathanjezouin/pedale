import { describe, expect, it } from 'vitest';
import type { CroyanceAutre, MemoireAutre } from '../src/contrats/index.ts';
import { LECTURE, TEST } from '../src/esprit/parametres.ts';
import { relireLaCourse, type Vue } from '../src/esprit/interpreter/lecture.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, PROFILS_COUREUR } from '../src/moteur/index.ts';

// UF 6.11 — Tester : sur une bosse, celui qui veut savoir ce que valent les autres (son profil) accélère un moment pour voir qui suit, sans se mettre
// dans le rouge ; qui coince alors qu'il force, il le croit moins fort que lui.

describe('UF 6.11 — tester les autres', () => {
  it('en vallonné : seuls les profils qui veulent savoir testent, sur une bosse, à 125 % de leur seuil, pas plus d’une fois en 10 min, sans se vider', { timeout: 180_000 }, () => {
    const profils = PROFILS_COUREUR.flatMap((x) => [x, x]);
    let p = creerPartie(2, { type: 'vallonne', longueur_m: 40_000 }, {}, { paquet_n: profils.length, formes: formesTirees(2, profils.length, 0.08), profils });
    const debuts = new Map<string, number[]>();
    let forceMin = 1, bosseVue = true, puissanceVue = 0, raisonVue = '';
    while (p.monde.instant_s < 3000) {
      p = pas(p, DEPENDANCES).partie;
      p.monde.coureurs.forEach((c, i) => {
        const m = p.memoires[c.id], v = m?.vouloir.courantes;
        if (v?.intention.but !== 'tester') return;
        const d = m?.vouloir.test?.debut_s as number;
        const liste = debuts.get(c.id) ?? [];
        if (!liste.includes(d)) {
          liste.push(d); debuts.set(c.id, liste);
          expect(['attaquant', 'grimpeur', 'opportuniste']).toContain(profils[i]);
          bosseVue &&= !v.intention.arbitrage?.ecartes?.some((e) => e.choix === 'tester les autres');
          raisonVue = v.intention.raisons.map((r) => r.explication).join(' ');
        }
        forceMin = Math.min(forceMin, c.force_j / c.forceMax_j);
        if (p.monde.instant_s - d > 8) puissanceVue = Math.max(puissanceVue, c.puissanceDelivree_w / c.seuil_w);
      });
    }
    const tous = [...debuts.values()];
    expect(tous.flat().length).toBeGreaterThan(0);
    expect(bosseVue).toBe(true);
    expect(raisonVue).toMatch(/Je teste les autres : sur cette bosse, j'accélère à \d+ W pendant 20 s/);
    expect(puissanceVue).toBeGreaterThan(1.15);
    expect(forceMin).toBeGreaterThan(0.3);
    for (const l of tous) for (let k = 1; k < l.length; k++) expect((l[k] as number) - (l[k - 1] as number)).toBeGreaterThanOrEqual(TEST.intervalle_s);
  });
});

describe('UF 6.11 — qui coince quand il force', () => {
  const vue = (instant_s: number, ecart_m: number, jeForce: boolean): Vue => ({
    instant_s, autres: [
      { id: 'x', ecartDevant_m: ecart_m, ecartLateral_m: 0, vitesse_m_s: 6, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0 } as CroyanceAutre,
      { id: 'y', ecartDevant_m: -2, ecartLateral_m: 0.3, vitesse_m_s: 7, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0 } as CroyanceAutre,
    ],
    membres: ecart_m > -10 ? ['x', 'y'] : ['y'], allureGroupe_m_s: 7, seuil_w: 280, routeDevant: [{ devant_m: 0, pente_ratio: 0.05, courbure_rad_m: 0, demiLargeurGauche_m: 3, demiLargeurDroite_m: 3 }],
    ventDeFace_m_s: -7, ventDeTravers_m_s: 0, derive_ratio: 0, jeForce,
  });
  const lire = (jeForce: boolean): MemoireAutre | undefined => {
    let m: MemoireAutre[] = [];
    m = relireLaCourse(m, vue(0, -3, jeForce)); // dans ma roue
    m = relireLaCourse(m, vue(4, -25, jeForce)); // il sort du groupe, derrière, moins vite
    for (let t = 8; t <= 8 + LECTURE.confirme_s; t += 4) m = relireLaCourse(m, vue(t, -25 - t, false));
    return m.find((x) => x.id === 'x');
  };
  it('il décroche pendant que je force : il n’est pas plus fort que moi ; sinon, rien ne le dit', () => {
    expect(lire(true)?.haut_ratio).toBeLessThanOrEqual(LECTURE.coinceHaut_ratio);
    expect(lire(true)?.decroches_n).toBe(1);
    expect(lire(false)?.haut_ratio ?? Infinity).toBeGreaterThan(LECTURE.coinceHaut_ratio);
  });
});
