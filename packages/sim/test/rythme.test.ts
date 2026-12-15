import { describe, expect, it } from 'vitest';
import type { CroyanceAutre, Croyances, EstimationAutre, PlanEffort } from '../src/contrats/index.ts';
import { RYTHME } from '../src/esprit/parametres.ts';
import { evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.12 — Mettre du rythme : quand un rival qu'il croit dangereux est lâché derrière son groupe, celui que son profil y intéresse collabore à plus
// que son plan, pour l'empêcher de revenir.

describe('UF 6.12 — mettre du rythme', () => {
  // un coureur dans un groupe de 6, en plaine, lancé : ses croyances et son plan
  let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000 }, {}, { paquet_n: 6, formes: formesTirees(1, 6) });
  let c0: Croyances | undefined;
  while (p.monde.instant_s < 400) {
    const r = pas(p, DEPENDANCES);
    p = r.partie;
    c0 = r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.produit as unknown as Croyances;
  }
  const c = c0 as Croyances;
  const plan = p.memoires['coureur']?.vouloir.plan as PlanEffort;
  const rival = { ...(c.autres[0] as CroyanceAutre), id: 'rival', ecartDevant_m: -120, ecartLateral_m: 0 };
  const avec = (verdict: EstimationAutre['verdict'], ecart_m = -120): Croyances => ({
    ...c, autres: [...c.autres, { ...rival, ecartDevant_m: ecart_m }],
    lecture: [...(c.lecture ?? []), { ...((c.lecture ?? [])[0] as EstimationAutre), id: 'rival', verdict, confiance_ratio: 1 }],
  });
  const decide = (x: Croyances, ponderations: Record<string, number>) => evaluerIntention(x, [], 'echeance', null, plan, null, null, ponderations);

  it('un rival qu’il croit dangereux, lâché derrière : il met du rythme, et le dit', () => {
    expect(c.groupe?.membres.length).toBeGreaterThan(2);
    const v = decide(avec('plus_fort'), { rythme: 1 });
    expect(v.but).toBe('mettre_du_rythme');
    expect(v.raisons.map((r) => r.explication).join(' ')).toMatch(/Je mets du rythme : rival est lâché derrière nous/);
    expect(v.arbitrage?.retenu.notes.find((n) => n.nom === 'garder les rivaux derrière')?.note_ratio).toBe(1);
    expect(decide(avec('egal'), { rythme: 1 }).but).toBe('mettre_du_rythme');
  });

  it('un plus faible lâché, ou un rival trop loin : personne à garder ; sans intérêt (son profil), il n’y pense pas', () => {
    const faible = decide(avec('plus_faible'), { rythme: 1 });
    expect(faible.but).not.toBe('mettre_du_rythme');
    expect(faible.arbitrage?.ecartes?.find((e) => e.choix === 'mettre du rythme')?.raison.code).toBe('personne_a_garder');
    expect(decide(avec('plus_fort', -RYTHME.porteeArriere_m - 50), { rythme: 1 }).but).not.toBe('mettre_du_rythme');
    const sans = decide(avec('plus_fort'), {});
    expect(sans.but).not.toBe('mettre_du_rythme');
    expect(sans.arbitrage?.ecartes?.some((e) => e.choix === 'mettre du rythme')).toBe(false);
  });
});
