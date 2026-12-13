import { describe, expect, it } from 'vitest';
import type { Observation } from '../src/contrats/index.ts';
import { EFFORT } from '../src/esprit/parametres.ts';
import { COUREUR_REFERENCE, OBSERVATION } from '../src/monde/parametres.ts';
import { creerMonde, observer, type DepartCoureur } from '../src/monde/index.ts';
import { peineVue } from '../src/monde/observation.ts';
import { creerEtape, creerPartie, creerSimulation, DEPENDANCES, pas } from '../src/moteur/index.ts';
import type { Partie } from '../src/moteur/index.ts';

// UF 4.2 — Deux coureurs dans le monde : départs propres à chacun, perception mutuelle par l'Observation (jamais par le monde), arrivée ;
// pas encore d'aspiration : un coureur roule exactement comme s'il était seul.

const ETAPE = { type: 'vallonne', longueur_m: 20_000 } as const;
const etape = creerEtape(2, ETAPE.type, ETAPE.longueur_m);
const reel = (p: Partie, id: string) => { const c = p.monde.coureurs.find((x) => x.id === id); if (!c) throw new Error(id); return c; };
const vu = (o: Observation, id: string) => o.coureursVisibles.find((c) => c.id === id);

describe('UF 4.2 — départs', () => {
  it('chaque coureur part où on le place, avec sa forme : seuil, force, fond et sprint proportionnels, même masse', () => {
    const m = creerMonde(etape, undefined, true, [{ s_m: 0, d_m: -1 }, { id: 'fort', s_m: 50, d_m: 1.5, forme_ratio: 0.05 }]);
    const [a, b] = m.coureurs;
    expect(a?.id).toBe('coureur');
    expect(a?.position).toEqual({ s_m: 0, d_m: -1, capRelatif_rad: 0 });
    expect(b?.id).toBe('fort');
    expect(b?.position.s_m).toBe(50);
    expect(b?.seuil_w).toBeCloseTo(COUREUR_REFERENCE.seuil_w * 1.05, 9);
    expect(b?.forceMax_j).toBeCloseTo(COUREUR_REFERENCE.force_j * 1.05, 9);
    expect(b?.fondMax_j).toBeCloseTo(COUREUR_REFERENCE.fond_j * 1.05, 9);
    expect(b?.puissanceMax_w).toBeCloseTo(COUREUR_REFERENCE.puissanceMax_w * 1.05, 9);
    expect(b?.masse_kg).toBe(a?.masse_kg);
    expect(a?.parcoursReconnu).toBe(b?.parcoursReconnu); // le même profil reconnu, le même objet
    expect(a?.arrivee_s).toBeNull();
  });

  it('départs invalides refusés : identifiants en double, hors de l’étape, hors de la chaussée, forme hors bornes', () => {
    const essayer = (d: DepartCoureur[]) => () => creerMonde(etape, undefined, true, d);
    expect(essayer([{ id: 'x' }, { id: 'x' }])).toThrow();
    expect(essayer([{ s_m: -1 }])).toThrow();
    expect(essayer([{ s_m: ETAPE.longueur_m }])).toThrow();
    expect(essayer([{ d_m: 10 }])).toThrow();
    expect(essayer([{ forme_ratio: 0.5 }])).toThrow();
    expect(() => creerMonde(etape, undefined, true, [])).toThrow();
  });

  it('il connaît sa forme : ses croyances sur son corps s’y rapportent', () => {
    let p = creerPartie(2, ETAPE, {}, [{}, { forme_ratio: 0.05 }, { forme_ratio: -0.1 }]);
    const r = pas(p, DEPENDANCES);
    p = r.partie;
    const seuilCru = (id: string) => {
      const c = r.traces.find((t) => t.coureurId === id)?.interpreter.produit;
      return c?.etage === 'croyances' ? c.soi.seuilCru_w : NaN;
    };
    expect(seuilCru('coureur')).toBeCloseTo(EFFORT.seuil_w, 9);
    expect(seuilCru('coureur-2')).toBeCloseTo(EFFORT.seuil_w * 1.05, 9);
    expect(seuilCru('coureur-3')).toBeCloseTo(EFFORT.seuil_w * 0.9, 9);
  });
});

describe('UF 4.2 — ils se voient par l’Observation', () => {
  it('chacun voit l’autre à sa position relative exacte et à sa vitesse, de façon symétrique', () => {
    let p = creerPartie(2, ETAPE, {}, [{ s_m: 0, d_m: -1 }, { s_m: 30, d_m: 1 }]);
    for (let k = 0; k < 400; k++) p = pas(p, DEPENDANCES).partie;
    const a = reel(p, 'coureur'), b = reel(p, 'coureur-2');
    const oa = observer(p.monde, 'coureur'), ob = observer(p.monde, 'coureur-2');
    expect(vu(oa, 'coureur-2')).toEqual({ id: 'coureur-2', ecartDevant_m: b.position.s_m - a.position.s_m, ecartLateral_m: b.position.d_m - a.position.d_m, vitesse_m_s: b.vitesse_m_s, signeDePasser: b.signeDePasser, peine: peineVue(b.effortLisse_ratio) });
    expect(vu(ob, 'coureur')?.ecartDevant_m).toBe(-(vu(oa, 'coureur-2')?.ecartDevant_m ?? NaN));
    expect(vu(ob, 'coureur')?.ecartLateral_m).toBe(-(vu(oa, 'coureur-2')?.ecartLateral_m ?? NaN));
    expect(oa.coureursVisibles.some((c) => c.id === 'coureur')).toBe(false); // il ne se voit pas lui-même
  });

  it('au-delà de la portée de vue (150 m, devant comme derrière), on ne voit plus l’autre', () => {
    const portee = OBSERVATION.visibilite_m;
    const m = creerMonde(etape, undefined, true, [{ s_m: 1000 }, { s_m: 1000 + portee - 1 }, { s_m: 1000 + portee + 1 }, { s_m: 1000 - portee - 1 }, { s_m: 1000 - portee + 1 }]);
    expect(observer(m, 'coureur').coureursVisibles.map((c) => c.id).sort()).toEqual(['coureur-2', 'coureur-5']);
  });

  it('ses croyances sur les autres viennent de ce qu’il perçoit : si l’Observation ment, il croit le mensonge (jamais le monde)', () => {
    const p0 = creerPartie(2, ETAPE, {}, [{ s_m: 0 }, { s_m: 40 }]);
    const menteur = (monde: Parameters<typeof observer>[0], id: string): Observation => {
      const o = observer(monde, id);
      return { ...o, coureursVisibles: o.coureursVisibles.map((c) => ({ ...c, ecartDevant_m: c.ecartDevant_m + 7, vitesse_m_s: 99 })) };
    };
    const r = pas(p0, { ...DEPENDANCES, observer: menteur });
    const croyances = r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.produit;
    if (croyances?.etage !== 'croyances') throw new Error('pas de croyances');
    expect(croyances.autres).toEqual([{ id: 'coureur-2', ecartDevant_m: 47, ecartLateral_m: 0, vitesse_m_s: 99, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0, peine: 'aise' }]);
    expect(r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.raisons.find((x) => x.code === 'autres_en_vue')?.explication).toMatch(/47 m devant moi/);
  });

  it('dans la façade : la trace de chaque décision dit qui il voit, et l’instantané donne tous les coureurs', () => {
    const sim = creerSimulation(2, { parcours: ETAPE, coureurs: [{ s_m: 0 }, { s_m: 25 }], capaciteJournal_n: 10 });
    sim.avancer(40);
    const i = sim.instantane();
    expect(i.coureurs.map((c) => c.id)).toEqual(['coureur', 'coureur-2']);
    for (const id of ['coureur', 'coureur-2']) {
      const t = sim.journal.derniere(id);
      expect(t?.interpreter.raisons.some((x) => x.code === 'autres_en_vue')).toBe(true);
    }
    const seul = creerSimulation(2, { parcours: ETAPE, capaciteJournal_n: 10 });
    seul.avancer(1);
    expect(seul.journal.derniere('coureur')?.interpreter.raisons.find((x) => x.code === 'personne_en_vue')).toBeDefined();
  });
});

describe('UF 4.2 — pas de contact ; et, depuis l’UF 4.3, l’aspiration n’agit que derrière', () => {
  it('un coureur que personne ne précède à portée roule exactement comme s’il était seul (position, vitesse, puissance identiques à chaque pas)', () => {
    const trajet = (departs: DepartCoureur[]) => {
      const sim = creerSimulation(7, { parcours: ETAPE, coureurs: departs, capaciteJournal_n: 4 });
      const out: number[] = [];
      for (let k = 0; k < 2400; k++) { sim.avancer(1); const c = sim.instantane().coureurs[0]; out.push(c?.s_m ?? NaN, c?.d_m ?? NaN, c?.puissance_w ?? NaN); }
      return out;
    };
    // UF 5.6 (décision du propriétaire) : il n'y a plus de portée fixe ; un coureur en vue (à 60 m devant, ou 40 m derrière), on le chasse et on le recolle.
    // L'autre est donc mis hors de vue : un plus fort 500 m devant, qui s'en va (à 200 m, une côte le ramène à 150 m, en vue) ; un plus faible 200 m derrière (un plus fort qui le dépasse l'abriterait : UF 4.3)
    const seul = trajet([{ s_m: 300 }]);
    expect(trajet([{ s_m: 300 }, { s_m: 800, forme_ratio: 0.1 }])).toEqual(seul);
    expect(trajet([{ s_m: 300 }, { s_m: 100, forme_ratio: -0.1 }])).toEqual(seul);
  }, 60_000);

  // UF 5.11 (décision du propriétaire, 2026-12-12) : prendre un relais est une décision du chantier 6. À deux, sans relais, chacun roule son plan ou suit
  // l'autre tant qu'il roule à plus de 90 % de son allure seul (UF 4.4) : ils arrivent ensemble, et celui qui a suivi a travaillé nettement moins (ici, le
  // plus fort mène, le plus faible suit ; vers la fin, le plan du suiveur, refait dans la roue, le fait passer dans une côte : la limite de l'UF 4.4).
  // Avant, les relais faisaient arriver le plus fort 1 % plus tôt.
  // (UF 6.4 : ils se relaient ; le plus faible fait des tours plus courts, et ne travaille plus que 10 % de moins que le fort (23 % quand il restait dans sa
  // roue) ; ils roulent ensemble 80 % de la course, et le plus fort part dans la dernière côte : 28 s à l'arrivée. Avant les relais déjà, sur trois autres
  // graines, ils finissaient à 54 à 70 s l'un de l'autre : arriver ensemble tenait à cette graine)
  it('deux coureurs de formes différentes : ils roulent ensemble l’essentiel de la course, le plus faible travaille moins ; même graine, même course', () => {
    let ensemble = 0, vus = 0;
    const course = () => {
      const sim = creerSimulation(3, { parcours: ETAPE, coureurs: [{ s_m: 0, d_m: -1 }, { s_m: 0, d_m: 1, forme_ratio: 0.08 }], capaciteJournal_n: 4 });
      for (let k = 0; k < 20_000 && sim.instantane().coureurs.some((c) => c.arrivee_s === null); k++) {
        sim.avancer(4);
        const [x, y] = sim.instantane().coureurs;
        if (x && y && x.arrivee_s === null && y.arrivee_s === null) { vus++; if (Math.abs(x.s_m - y.s_m) < 10) ensemble++; }
      }
      return sim.instantane();
    };
    const a = course();
    const part = ensemble / vus;
    expect(course()).toEqual(a);
    const [lent, fort] = a.coureurs;
    expect(lent?.arrivee_s).not.toBeNull();
    expect(part).toBeGreaterThan(0.75);
    expect(Math.abs((fort?.arrivee_s ?? Infinity) - (lent?.arrivee_s ?? 0))).toBeLessThan(60);
    expect(lent?.travail_j ?? Infinity).toBeLessThan(0.95 * (fort?.travail_j ?? 0));
  }, 60_000);
});

describe('UF 4.2 — arrivée', () => {
  it('à la ligne : instant d’arrivée interpolé dans le pas ; ensuite il ne court plus, ne décide plus, et les autres ne le voient plus', () => {
    let p = creerPartie(2, ETAPE, {}, [{ s_m: ETAPE.longueur_m - 300 }, { s_m: ETAPE.longueur_m - 400 }]);
    let avant = reel(p, 'coureur');
    let r = pas(p, DEPENDANCES);
    while (reel(r.partie, 'coureur').arrivee_s === null) { p = r.partie; avant = reel(p, 'coureur'); r = pas(p, DEPENDANCES); }
    const apres = reel(r.partie, 'coureur');
    const t = apres.arrivee_s ?? NaN;
    expect(t).toBeGreaterThanOrEqual(p.monde.instant_s);
    expect(t).toBeLessThanOrEqual(p.monde.instant_s + p.pas_s);
    // interpolation linéaire sur l'avancée du pas
    expect(t).toBeCloseTo(p.monde.instant_s + p.pas_s * (ETAPE.longueur_m - avant.position.s_m) / (apres.position.s_m - avant.position.s_m), 9);
    p = r.partie;
    for (let k = 0; k < 40; k++) {
      r = pas(p, DEPENDANCES);
      expect(r.traces.map((x) => x.coureurId)).toEqual(reel(p, 'coureur-2').arrivee_s === null ? ['coureur-2'] : []); // décide s'il courait au début du pas
      p = r.partie;
    }
    expect(reel(p, 'coureur').position).toEqual(apres.position);
    expect(reel(p, 'coureur').vitesse_m_s).toBe(0);
    expect(reel(p, 'coureur').arrivee_s).toBe(t);
    expect(observer(p.monde, 'coureur-2').coureursVisibles).toEqual([]);
  });
});
