import { describe, expect, it } from 'vitest';
import type { CroyanceAutre, Croyances, EstimationAutre, PlanEffort } from '../src/contrats/index.ts';
import { echappe, evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.14 — S'entendre dans une échappée : échappé (un petit groupe, personne devant, d'autres derrière), celui que son profil y intéresse collabore
// pour garder leur avance.

describe('UF 6.14 — garder notre avance', () => {
  let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000 }, {}, { paquet_n: 6, formes: formesTirees(1, 6) });
  let c0: Croyances | undefined;
  while (p.monde.instant_s < 400) {
    const r = pas(p, DEPENDANCES);
    p = r.partie;
    c0 = r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.produit as unknown as Croyances;
  }
  const c = c0 as Croyances;
  const plan = p.memoires['coureur']?.vouloir.plan as PlanEffort;
  const modele = c.autres[0] as CroyanceAutre, estime = (c.lecture ?? [])[0] as EstimationAutre;
  // à deux devant : son compagnon dans sa roue, quatre coureurs à 100 m derrière (ou un devant eux)
  const echappes = (devant = false): Croyances => ({
    ...c,
    autres: [
      { ...modele, id: 'a', ecartDevant_m: -2, ecartLateral_m: 0 },
      ...['b', 'c', 'd', 'e'].map((id, i) => ({ ...modele, id, ecartDevant_m: -100 - 3 * i, ecartLateral_m: 0 })),
      ...(devant ? [{ ...modele, id: 'f', ecartDevant_m: 80, ecartLateral_m: 0 }] : []),
    ],
    groupe: { ...(c.groupe as NonNullable<Croyances['groupe']>), membres: ['a'], devant_n: 0, derriere_n: 1 },
    lecture: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ ...estime, id, verdict: 'egal' as const, confiance_ratio: 1, nonVuDepuis_s: 0 })),
    // (UF 6.17) la course en direct : leur groupe de deux, les quatre à 100 m derrière (et celui de devant)
    course: {
      groupes: [
        ...(devant ? [{ membres: ['f'], ecart_m: 80, ecart_s: 7, vitesse_m_s: 12 }] : []),
        { membres: ['coureur', 'a'], ecart_m: 0, ecart_s: 0, vitesse_m_s: 12 },
        { membres: ['b', 'c', 'd', 'e'], ecart_m: -100, ecart_s: -9, vitesse_m_s: 12 },
      ],
      groupesDevant_n: devant ? 1 : 0, devant_n: devant ? 1 : 0, derriere_n: 4,
    },
  });
  /** Ses croyances sans la course en direct : il ne sait que ce qu'il voit, et ce dont il se souvient (UF 6.14). */
  const sansDirect = (x: Croyances): Croyances => { const { course: _course, ...reste } = x; return reste; };

  it('il se croit échappé : petit groupe, personne devant, d’autres derrière (vus, ou dont il se souvient)', () => {
    expect(echappe(sansDirect(echappes()))).toBe(true);
    expect(echappe(sansDirect(echappes(true)))).toBe(false);
    // il ne les voit plus (plus de 150 m) : il se souvient de les avoir laissés derrière
    const loin = sansDirect(echappes());
    expect(echappe({ ...loin, autres: loin.autres.filter((a) => a.id === 'a') })).toBe(true);
  });

  it('(UF 6.17) il connaît la course : son groupe en tête, petit, d’autres derrière, même sans voir personne', () => {
    expect(echappe(echappes())).toBe(true);
    expect(echappe(echappes(true))).toBe(false);
    const seuls = echappes();
    expect(echappe({ ...seuls, autres: [] })).toBe(true);
    // un groupe de 5 en tête n'est pas une échappée ; 2 coureurs derrière non plus
    const course = seuls.course as NonNullable<Croyances['course']>;
    expect(echappe({ ...seuls, course: { ...course, groupes: [{ membres: ['coureur', 'a', 'g', 'h', 'i'], ecart_m: 0, ecart_s: 0, vitesse_m_s: 12 }, ...course.groupes.slice(1)] } })).toBe(false);
    expect(echappe({ ...seuls, course: { ...course, derriere_n: 2 } })).toBe(false);
  });

  it('échappé, il collabore pour garder leur avance, et le dit ; sans intérêt (son profil), rien ne change', () => {
    const v = evaluerIntention(echappes(), [], 'echeance', null, plan, null, null, { echappee: 1, partager: 0 });
    expect(v.but).toBe('collaborer');
    expect(v.arbitrage?.retenu.notes.find((n) => n.nom === 'garder notre avance')?.note_ratio).toBe(1);
    expect(v.raisons.map((r) => r.explication).join(' ')).toMatch(/Nous sommes échappés \(2 devant, d'autres derrière\) : je collabore pour garder notre avance/);
    const sans = evaluerIntention(echappes(), [], 'echeance', null, plan, null, null, { partager: 0 });
    expect(sans.arbitrage?.retenu.notes.some((n) => n.nom === 'garder notre avance')).toBe(false);
  });
});
