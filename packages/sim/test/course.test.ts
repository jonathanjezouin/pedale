import { describe, expect, it } from 'vitest';
import { creerPartie, DEPENDANCES, formesTirees, pas, profilsMeles } from '../src/moteur/index.ts';
import { creerBancCourse } from './aide/course.ts';
import { creerBancJalon } from './aide/jalon.ts';

// UF 6.16 — Le jalon 2 du chantier 6, version réduite du banc (`tools/banc-course.mjs`) : une course de bout en bout, profils mêlés ; aucune décision
// sans trace complète, pas de comportement absurde, et « pourquoi ? » a une réponse sur chaque attaque, contre, refus de relayer, sprint.

describe('UF 6.16 — la course de bout en bout (version réduite)', () => {
  it('vallonné, 8 coureurs, profils mêlés, 15 km jusqu’à la ligne : traces complètes, rien d’absurde, chaque décision de course dit pourquoi', () => {
    const n = 8, profils = profilsMeles(n);
    let p = creerPartie(2, { type: 'vallonne', longueur_m: 15_000 }, {}, { paquet_n: n, formes: formesTirees(2, n, 0.08), profils });
    const jalon = creerBancJalon(), course = creerBancCourse(profils);
    while (p.monde.coureurs.some((c) => c.arrivee_s === null) && p.monde.instant_s < 3_600) {
      const r = pas(p, DEPENDANCES); p = r.partie;
      jalon.ajouter(p, r.traces); course.ajouter(p, r.traces);
    }
    expect(p.monde.coureurs.every((c) => c.arrivee_s !== null)).toBe(true);
    const j = jalon.bilan(), b = course.bilan(p);
    expect(j.incompletes_n).toBe(0);
    expect(j.arretes_n).toBe(0);
    expect(j.isoles).toEqual([]);
    expect(j.figees).toEqual([]);
    expect(b.rafales).toEqual([]);
    expect(b.lents).toEqual([]);
    // des décisions de course, chacune avec sa raison
    expect(b.decisions.length).toBeGreaterThan(5);
    expect(b.decisions.filter((d) => !d.pourquoi)).toEqual([]);
    expect(b.decisions.some((d) => d.but === 'sprinter')).toBe(true);
    // les profils se distinguent : le sprinteur et l'opportuniste ne collaborent pas, le rouleur oui
    expect(b.profils['sprinteur']?.collabore_ratio).toBeLessThan(0.1);
    expect(b.profils['rouleur']?.collabore_ratio).toBeGreaterThan(0.5);
  }, 300_000);

  it('les détecteurs voient ce qu’ils doivent voir : une décision sans raison, des attaques en rafale', () => {
    const profils = ['rouleur', 'attaquant'];
    const p = creerPartie(1, { type: 'plaine', longueur_m: 10_000 }, {}, { paquet_n: 2, formes: [0, 0], profils: ['rouleur', 'attaquant'] });
    const b = creerBancCourse(profils);
    const trace = (id: string, but: string, raisons: { code: string; explication: string }[]) => ({
      coureurId: id, vouloir: { produit: { intention: { but, raisons } } },
    }) as never;
    // cinq attaques en une minute (cinq coureurs fictifs), la dernière sans raison
    for (let i = 0; i < 5; i++) {
      b.ajouter({ ...p, monde: { ...p.monde, instant_s: 600 + 10 * i } }, [trace(`x${i}`, 'attaquer', i < 4 ? [{ code: 'attaquer', explication: 'J’attaque : …' }] : [])]);
    }
    const r = b.bilan(p);
    expect(r.decisions.length).toBe(5);
    expect(r.decisions.filter((d) => !d.pourquoi).length).toBe(1);
    expect(r.rafales.length).toBe(1);
  });
});
