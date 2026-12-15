import { describe, expect, it } from 'vitest';
import type { Croyances, ProfilCoureur, Volontes } from '../src/contrats/index.ts';
import { PROFILS } from '../src/esprit/parametres.ts';
import { APTITUDES, COUREUR_REFERENCE } from '../src/monde/parametres.ts';
import { creerPartie, DEPENDANCES, pas, PROFILS_COUREUR, profilsMeles } from '../src/moteur/index.ts';

// UF 6.10 — Les profils : des poids différents sur les mêmes envies, l'ambition qui va avec (gagner au sprint, gagner seul), des aptitudes (fond,
// force, sprint ; le seuil ne change pas) et des erreurs de jugement. À forme égale, des comportements différents.

const PLAINE = { type: 'plaine' as const, longueur_m: 15_000 };

describe('UF 6.10 — le profil au départ', () => {
  it('un peloton de polyvalents est le peloton d’avant, au bit près', () => {
    let a = creerPartie(5, PLAINE, {}, { paquet_n: 6 });
    let b = creerPartie(5, PLAINE, {}, { paquet_n: 6, profils: Array<ProfilCoureur>(6).fill('polyvalent') });
    for (let i = 0; i < 400; i++) { a = pas(a, DEPENDANCES).partie; b = pas(b, DEPENDANCES).partie; }
    expect(b.monde.coureurs).toEqual(a.monde.coureurs);
  });

  it('ses aptitudes : le monde les donne à son corps, il les connaît (son fond et sa force, comme sa forme)', () => {
    const p = creerPartie(5, PLAINE, {}, { paquet_n: 2, formes: [0.05, 0.05], profils: ['sprinteur', 'rouleur'] });
    const [s, r] = p.monde.coureurs;
    expect(s?.puissanceMax_w).toBeCloseTo(COUREUR_REFERENCE.puissanceMax_w * 1.05 * APTITUDES.sprinteur.sprint_ratio, 6);
    expect(s?.forceMax_j).toBeCloseTo(COUREUR_REFERENCE.force_j * 1.05 * APTITUDES.sprinteur.force_ratio, 6);
    expect(r?.fondMax_j).toBeCloseTo(COUREUR_REFERENCE.fond_j * 1.05 * APTITUDES.rouleur.fond_ratio, 6);
    expect(s?.seuil_w).toBe(r?.seuil_w); // à forme égale, même seuil
    const q = pas(p, DEPENDANCES).partie;
    const croit = (id: string): Croyances => (pas(q, DEPENDANCES).traces.find((t) => t.coureurId === id)?.interpreter.produit as unknown as Croyances);
    expect(croit(s?.id as string).soi.forceMaxCru_j / croit(r?.id as string).soi.forceMaxCru_j).toBeCloseTo(APTITUDES.sprinteur.force_ratio / APTITUDES.rouleur.force_ratio, 9);
    // ses erreurs de jugement viennent de son profil : l'attaquant se croit plus fort qu'il n'est
    const at = creerPartie(5, PLAINE, {}, { paquet_n: 2, profils: ['attaquant', 'polyvalent'] });
    expect(at.memoires['coureur']?.interpreter.appreciationForme_ratio).toBe(PROFILS.attaquant.jugement.appreciationForme_ratio);
    expect(at.memoires['coureur-2']?.interpreter.appreciationForme_ratio).toBe(0);
    // (celles données pour tous les remplacent)
    const juste = creerPartie(5, PLAINE, { appreciationForme_ratio: 0 }, { paquet_n: 2, profils: ['attaquant', 'polyvalent'] });
    expect(juste.memoires['coureur']?.interpreter.appreciationForme_ratio).toBe(0);
  });

  it('des profils mêlés : chacun à son tour', () => {
    expect(profilsMeles(8)).toEqual([...PROFILS_COUREUR, PROFILS_COUREUR[0], PROFILS_COUREUR[1]]);
  });
});

describe('UF 6.10 — l’ambition de son profil', () => {
  it('le sprinteur vise le sprint, l’attaquant de gagner seul ; le polyvalent n’y pense pas (mais il sprinte, UF 6.16)', () => {
    let p = creerPartie(5, PLAINE, {}, { paquet_n: 3, profils: ['sprinteur', 'attaquant', 'polyvalent'] });
    p = pas(p, DEPENDANCES).partie;
    const v = (id: string): Volontes => p.memoires[id]?.vouloir.courantes as Volontes;
    expect(v('coureur').objectif.but).toBe('gagner_au_sprint');
    expect(v('coureur').objectif.arbitrage?.retenu.notes.map((n) => n.nom)).toContain('jouer ma carte');
    expect(v('coureur').objectif.raisons.map((r) => r.explication).join(' ')).toMatch(/Je suis sprinteur : je vise le sprint/);
    // ses envies de l'Intention : il ne veut pas partager l'effort
    expect(v('coureur').objectif.ponderations?.['partager']).toBeLessThan(0);
    expect(v('coureur-2').objectif.but).toBe('gagner_seul');
    expect(v('coureur-3').objectif.but).toBe('finir_selon_mon_plan');
    expect(v('coureur-3').objectif.arbitrage?.ecartes?.map((e) => e.choix)).not.toContain('gagner au sprint');
    expect(v('coureur-3').objectif.ponderations).toEqual({ sprint: 1, chasse: 1 });
  });
});

describe('UF 6.10 — à forme égale, des comportements différents', () => {
  it('en plaine : le sprinteur et l’opportuniste suivent sans relayer, le rouleur collabore ; l’attaquant mène', { timeout: 120_000 }, () => {
    const profils = PROFILS_COUREUR.flatMap((x) => [x, x]);
    let p = creerPartie(1, PLAINE, {}, { paquet_n: profils.length, formes: profils.map(() => 0), profils });
    const collab: Record<string, number> = {}, tete: Record<string, number> = {}, n: Record<string, number> = {};
    while (p.monde.instant_s < 1200) {
      p = pas(p, DEPENDANCES).partie;
      if (p.monde.instant_s < 300) continue;
      p.monde.coureurs.forEach((c, i) => {
        const pr = profils[i] as string, m = p.memoires[c.id];
        n[pr] = (n[pr] ?? 0) + 1;
        if (m?.vouloir.courantes?.intention.but === 'collaborer') collab[pr] = (collab[pr] ?? 0) + 1;
        if (m?.interpreter.enTeteDepuis_s !== null) tete[pr] = (tete[pr] ?? 0) + 1;
      });
    }
    const part = (x: Record<string, number>, pr: string): number => (x[pr] ?? 0) / (n[pr] as number);
    expect(part(collab, 'sprinteur')).toBeLessThan(0.05);
    expect(part(collab, 'opportuniste')).toBeLessThan(0.05);
    expect(part(collab, 'rouleur')).toBeGreaterThan(0.75);
    expect(part(collab, 'polyvalent')).toBeGreaterThan(0.75);
    expect(part(tete, 'sprinteur')).toBeLessThan(0.05);
    expect(part(tete, 'attaquant')).toBeGreaterThan(0.1);
  });
});
