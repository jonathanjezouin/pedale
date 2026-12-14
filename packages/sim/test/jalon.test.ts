import { describe, expect, it } from 'vitest';
import type { TraceDecision, Volontes } from '../src/contrats/index.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, type Partie } from '../src/moteur/index.ts';
import { creerBancJalon, traceComplete, type BilanJalon } from './aide/jalon.ts';

// UF 6.9 — Le jalon 1 du chantier 6, version réduite du banc (`tools/banc-jalon.mjs`) : aucune décision sans trace complète, pas de comportement absurde.

function courir(type: 'plaine' | 'vallonne', graine: number, n: number, duree_s: number): BilanJalon {
  let p = creerPartie(graine, { type, longueur_m: 60_000 }, {}, { paquet_n: n, formes: formesTirees(graine, n) });
  const banc = creerBancJalon();
  while (p.monde.instant_s < duree_s) {
    const r = pas(p, DEPENDANCES); p = r.partie;
    banc.ajouter(p, r.traces);
  }
  return banc.bilan();
}

describe('UF 6.9 — le jalon 1 (version réduite)', () => {
  it('une trace incomplète se voit : sans l’arbitrage de l’Objectif, ou sans raison à l’Intention', () => {
    const p = creerPartie(1, { type: 'plaine', longueur_m: 30_000 }, {}, { paquet_n: 2, formes: [0, 0] });
    const t = pas(p, DEPENDANCES).traces[0] as TraceDecision;
    expect(traceComplete(t)).toBe(true);
    const v = t.vouloir.produit as Volontes;
    expect(traceComplete({ ...t, vouloir: { ...t.vouloir, produit: { ...v, objectif: { ...v.objectif, arbitrage: null } } } })).toBe(false);
    expect(traceComplete({ ...t, vouloir: { ...t.vouloir, produit: { ...v, intention: { ...v.intention, raisons: [] } } } })).toBe(false);
  });

  it.each([['plaine', 1], ['vallonne', 2]] as const)('%s, graine %i, 8 coureurs, 20 min : toutes les traces complètes, personne d’arrêté, ni d’isolé à écart figé, ni de rotation figée', (type, graine) => {
    const b = courir(type, graine, 8, 1200);
    expect(b.traces_n).toBe(8 * 4800);
    expect(b.incompletes_n).toBe(0);
    expect(b.arretes_n).toBe(0);
    expect(b.isoles).toEqual([]);
    expect(b.figees).toEqual([]);
  }, 120_000);

  it('les détecteurs voient ce qu’ils doivent voir, sur une course fabriquée : un coureur arrêté, un isolé à écart figé, une rotation figée', () => {
    // 5 coureurs sur le plat : « seul » 60 m devant quatre autres, qui roulent à la file, toujours le même devant, et collaborent tous ; « arrete » à l'arrêt
    const banc = creerBancJalon();
    const trace = (id: string): TraceDecision => ({
      coureurId: id, percevoir: {}, interpreter: {}, agir: {}, vouloir: { produit: { intention: { but: 'collaborer' } } },
    }) as unknown as TraceDecision;
    for (let t = 0; t <= 800; t += 1) {
      const s = 10 * t;
      const c = (id: string, s_m: number, v = 10) => ({ id, position: { s_m }, vitesse_m_s: v, arrivee_s: null });
      const coureurs = [c('seul', s + 60), c('a', s), c('b', s - 2), c('c', s - 4), c('d', s - 6), c('arrete', 5, 0)];
      const partie = { monde: { instant_s: t, coureurs, etape: { lire: () => ({ pente_ratio: 0 }) } } } as unknown as Partie;
      banc.ajouter(partie, coureurs.map((x) => trace(x.id)));
    }
    const b = banc.bilan();
    expect(b.arretes_n).toBe(1);
    expect(b.isoles.length).toBeGreaterThan(0);
    expect(b.isoles[0]).toMatch(/^seul seul devant, à 60 m/);
    expect(b.figees.length).toBe(1);
    expect(b.figees[0]).toMatch(/^a mène un groupe de 4/);
  });
});
