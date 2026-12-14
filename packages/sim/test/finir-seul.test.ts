import { describe, expect, it } from 'vitest';
import type { Croyances, PlanEffort, Volontes } from '../src/contrats/index.ts';
import { noteTemps, rapporterLeGroupe, rapportRetenu } from '../src/esprit/vouloir/intention.ts';
import { INTENTION, VOULOIR } from '../src/esprit/parametres.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.6 — Rester ou finir seul : il compare le temps qu'il ferait seul (son plan) à celui qu'il ferait avec son groupe, et ne part seul que s'il croit
// aller plus vite et lâcher la plupart d'entre eux.

/** Un plan à allure constante : 10 m/s sur 10 km. */
const plan = { pas_m: 10_000, premierTroncon_n: 0, puissance_w: [250], vitesse_m_s: [10], tempsRestant_s: 1000 } as unknown as PlanEffort;
const croyances = (instant_s: number, vitesse_m_s: number, allureGroupe_m_s: number | null): Croyances => ({
  instant_s, soi: { vitesse_m_s }, resteAParcourir: { position_m: 1000 },
  groupe: allureGroupe_m_s === null ? null : { membres: ['a', 'b'], allure_m_s: allureGroupe_m_s },
}) as unknown as Croyances;

describe('UF 6.6 — finir le plus tôt', () => {
  it('la note : 1 pour le meilleur temps, 0 à 2 % de plus, et rien à départager sans temps', () => {
    expect(noteTemps(1000, 1000)).toBe(1);
    expect(noteTemps(1010, 1000)).toBeCloseTo(0.5, 9);
    expect(noteTemps(1000 * (1 + INTENTION.ecartTemps_ratio), 1000)).toBeCloseTo(0, 9);
    expect(noteTemps(1100, 1000)).toBe(0);
    expect(noteTemps(1000, Infinity)).toBe(1);
  });
});

describe('UF 6.6 — l’allure de son groupe, rapportée à son plan', () => {
  it('il attend d’être lancé, puis lisse le rapport ; seul ou sans plan, il l’oublie ; il ne le retient qu’après 5 min avec eux', () => {
    // au départ, sous 80 % de son allure : rien encore
    expect(rapporterLeGroupe(croyances(10, 0.5 * 10, 5), plan, undefined)).toBeUndefined();
    // lancé : le premier rapport est l'allure du groupe sur la sienne
    const r0 = rapporterLeGroupe(croyances(20, VOULOIR.lanceRapport_ratio * 10, 9), plan, undefined);
    expect(r0).toEqual({ rapport_ratio: 0.9, depuis_s: 20, instant_s: 20 });
    // puis il se lisse sur `rapportGroupe_s`
    const r1 = rapporterLeGroupe(croyances(20 + INTENTION.rapportGroupe_s, 10, 11), plan, r0);
    expect(r1?.rapport_ratio).toBeCloseTo(0.9 + 0.2 * (1 - 1 / Math.E), 9);
    expect(r1?.depuis_s).toBe(20);
    // seul, ou sans plan : il oublie
    expect(rapporterLeGroupe(croyances(500, 10, null), plan, r1)).toBeUndefined();
    expect(rapporterLeGroupe(croyances(500, 10, 10), null, r1)).toBeUndefined();
    // retenu après `rapportGroupeMin_s` avec eux seulement
    expect(rapportRetenu(r0, 20 + INTENTION.rapportGroupeMin_s - 1)).toBeNull();
    expect(rapportRetenu(r0, 20 + INTENTION.rapportGroupeMin_s)).toBe(0.9);
    expect(rapportRetenu(undefined, 10_000)).toBeNull();
  });
});

/** Une course à 8 : pour chaque départ en solitaire, le groupe qu'il quitte ; et l'arrivée de chacun. */
function departsSeul(type: 'plaine' | 'vallonne' | 'montagne', graine: number) {
  const formes = formesTirees(graine, 8);
  let p = creerPartie(graine, { type, longueur_m: 40_000 }, {}, { paquet_n: 8, formes });
  const forme = new Map(p.monde.coureurs.map((c, i) => [c.id, formes[i] ?? 0]));
  const avant = new Map<string, string>();
  const departs: { id: string; groupe: string[]; explication: string }[] = [];
  const ecartes = new Set<string>();
  while (p.monde.coureurs.some((c) => c.arrivee_s === null) && p.monde.instant_s < 4 * 3600) {
    const r = pas(p, DEPENDANCES); p = r.partie;
    for (const t of r.traces) {
      const i = (t.vouloir.produit as Volontes).intention;
      for (const e of i.arbitrage?.ecartes ?? []) if (e.choix === 'finir seul') ecartes.add(e.raison.code);
      if (i.but === 'finir_seul' && avant.get(t.coureurId) !== 'finir_seul') {
        departs.push({ id: t.coureurId, groupe: [...((t.interpreter.produit as Croyances).groupe?.membres ?? [])], explication: i.raisons.map((x) => x.explication).join(' ') });
      }
      avant.set(t.coureurId, i.but);
    }
  }
  const arrivee = new Map(p.monde.coureurs.map((c) => [c.id, c.arrivee_s ?? Infinity]));
  return { departs, forme, arrivee, ecartes };
}

describe('UF 6.6 — en course', () => {
  it.each([['montagne', 4], ['montagne', 5]] as const)(
    'en %s (graine %i) : celui qui part seul est le plus fort de son groupe, et arrive avant tous ceux qu’il a quittés', (type, graine) => {
      const { departs, forme, arrivee } = departsSeul(type, graine);
      expect(departs.length).toBeGreaterThan(0);
      for (const d of departs) {
        expect(d.explication).toMatch(/Je finis seul : à mon plan, je finirais en \d+ min, avec eux en \d+ min/);
        for (const autre of d.groupe) {
          expect(forme.get(autre) ?? 0).toBeLessThanOrEqual(forme.get(d.id) ?? 0);
          expect(arrivee.get(autre) ?? 0).toBeGreaterThan(arrivee.get(d.id) ?? 0);
        }
      }
    }, 120_000);

  it('en plaine, il reste : ceux qu’il voudrait lâcher tiendraient sa roue à l’abri (ou le groupe va plus vite que lui seul)', () => {
    const { departs, ecartes } = departsSeul('plaine', 1);
    expect(departs).toEqual([]);
    expect([...ecartes]).toEqual(expect.arrayContaining(['pas_encore', 'groupe_plus_rapide']));
  }, 120_000);
});
