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
  });

  it('il se croit échappé : petit groupe, personne devant, d’autres derrière (vus, ou dont il se souvient)', () => {
    expect(echappe(echappes())).toBe(true);
    expect(echappe(echappes(true))).toBe(false);
    // il ne les voit plus (plus de 150 m) : il se souvient de les avoir laissés derrière
    const loin = echappes();
    expect(echappe({ ...loin, autres: loin.autres.filter((a) => a.id === 'a') })).toBe(true);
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
