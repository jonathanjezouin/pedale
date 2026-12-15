import { describe, expect, it } from 'vitest';
import type { Croyances } from '../src/contrats/index.ts';
import { croireLaCourse, ecartLisible } from '../src/esprit/interpreter/course.ts';
import { OBSERVATION } from '../src/monde/parametres.ts';
import { observer } from '../src/monde/index.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.17 — Connaître la course : la télé et l'oreillette donnent à chaque coureur, exacts et immédiats (décision du propriétaire du 2026-12-15),
// tous les groupes de la course et leurs écarts. Sa vue (150 m) reste pour les trajectoires et les roues.

describe('UF 6.17 — la course en direct', () => {
  it('en course, chaque coureur connaît tous les groupes, de la tête à la queue, exactement ; il sait lequel est le sien, et le dit', () => {
    const n = 8;
    let p = creerPartie(2, { type: 'vallonne', longueur_m: 15_000 }, {}, { paquet_n: n, formes: formesTirees(2, n, 0.08) });
    let vues = 0, plusieurs = 0;
    while (p.monde.instant_s < 1_500) {
      const r = pas(p, DEPENDANCES);
      p = r.partie;
      if (Math.round(p.monde.instant_s * 10) % 100 !== 0) continue; // toutes les 10 s
      const enCourse = p.monde.coureurs.filter((x) => x.arrivee_s === null);
      for (const moi of enCourse) {
        const o = observer(p.monde, moi.id);
        const groupes = o.course ?? [];
        // tous les coureurs en course, chacun une fois, de la tête à la queue
        expect(groupes.flatMap((g) => g.membres).sort()).toEqual(enCourse.map((x) => x.id).sort());
        const position = (id: string): number => (p.monde.coureurs.find((x) => x.id === id) as (typeof enCourse)[number]).position.s_m;
        for (let i = 0; i < groupes.length; i++) {
          const g = groupes[i] as NonNullable<typeof groupes[number]>;
          expect(g.teteDevant_m).toBeCloseTo(position(g.membres[0] as string) - moi.position.s_m, 9);
          // dans un groupe, jamais plus de 3 s entre deux qui se suivent ; entre deux groupes, plus
          for (let k = 1; k < g.membres.length; k++) {
            const derriere = p.monde.coureurs.find((x) => x.id === g.membres[k]) as (typeof enCourse)[number];
            expect((position(g.membres[k - 1] as string) - derriere.position.s_m) / Math.max(derriere.vitesse_m_s, 1)).toBeLessThanOrEqual(OBSERVATION.ecartGroupes_s);
          }
          const suivant = groupes[i + 1];
          if (suivant) {
            const tete = p.monde.coureurs.find((x) => x.id === suivant.membres[0]) as (typeof enCourse)[number];
            expect((position(g.membres[g.membres.length - 1] as string) - tete.position.s_m) / Math.max(tete.vitesse_m_s, 1)).toBeGreaterThan(OBSERVATION.ecartGroupes_s);
          }
        }
        // ses croyances : son groupe, et les écarts à la tête du sien
        const c = croireLaCourse(groupes);
        expect(c?.groupes[c.groupesDevant_n]?.membres).toContain(moi.id);
        expect(c?.groupes[c.groupesDevant_n]?.ecart_m).toBe(0);
        expect((c?.devant_n ?? 0) + (c?.derriere_n ?? 0) + (c?.groupes[c.groupesDevant_n]?.membres.length ?? 0)).toBe(enCourse.length);
        vues++;
        if (groupes.length > 1) plusieurs++;
      }
      // il le dit
      const t = r.traces.find((x) => x.coureurId === 'coureur');
      const cr = t?.interpreter.produit as unknown as Croyances | undefined;
      if (cr?.course) expect(t?.interpreter.raisons.find((x) => x.code === 'course_en_direct')?.explication).toMatch(/^La course/);
    }
    expect(vues).toBeGreaterThan(500);
    expect(plusieurs).toBeGreaterThan(50); // la course se coupe en plusieurs groupes
  }, 120_000);

  it('les écarts : devant, le temps qu’il faudrait à son groupe pour y arriver ; derrière, celui qu’il leur faudrait ; lisibles', () => {
    const c = croireLaCourse([
      { membres: ['a'], teteDevant_m: 300, queueDevant_m: 300, vitesse_m_s: 12 },
      { membres: ['moi', 'b'], teteDevant_m: 2, queueDevant_m: 0, vitesse_m_s: 10 },
      { membres: ['c', 'd', 'e'], teteDevant_m: -598, queueDevant_m: -605, vitesse_m_s: 6 },
    ]);
    expect(c?.groupesDevant_n).toBe(1);
    expect(c?.groupes[0]?.ecart_s).toBeCloseTo(298 / 10, 9);
    expect(c?.groupes[2]?.ecart_s).toBeCloseTo(-600 / 6, 9);
    expect([c?.devant_n, c?.derriere_n]).toEqual([1, 3]);
    expect([ecartLisible(29.8), ecartLisible(-100), ecartLisible(120)]).toEqual(['30 s', '1 min 40', '2 min']);
    // arrivé, il n'est dans aucun groupe
    expect(croireLaCourse([{ membres: ['a'], teteDevant_m: 300, queueDevant_m: 300, vitesse_m_s: 12 }])).toBeNull();
  });
});
