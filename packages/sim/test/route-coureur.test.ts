import { describe, expect, it } from 'vitest';
import type { Commandes } from '../src/contrats/index.ts';
import { appliquerPhysique, creerMondeTemoin, observer, type EtatMonde } from '../src/monde/index.ts';
import { OBSERVATION } from '../src/monde/parametres.ts';
import { TYPES_ETAPE, creerEtape, creerPartieTemoin, creerSimulation, pas, DEPENDANCES_TEMOIN } from '../src/moteur/index.ts';

// UF 3.1 — Le coureur sur la route : la route de l'étape remplace la piste droite du chantier 1.

const L = 60_000;
const aS = (monde: EtatMonde, s_m: number, d_m = 0): EtatMonde => ({
  ...monde,
  coureurs: monde.coureurs.map((c) => ({ ...c, position: { ...c.position, s_m, d_m } })),
});
const cmd = (latVisee_m: number, puissance_w = 250): Commandes => ({
  etage: 'commandes', instant_s: 0, puissanceVisee_w: puissance_w, positionLateraleVisee_m: latVisee_m, freinage_ratio: 0,
});

describe('UF 3.1 — le monde du témoin porte une vraie route', () => {
  it('la partie du témoin est construite sur l’étape de sa graine : même graine, même route ; autre graine, autre route', () => {
    const a = creerPartieTemoin(5).monde.etape;
    const b = creerPartieTemoin(5).monde.etape;
    const c = creerPartieTemoin(6).monde.etape;
    expect(b.bilan).toEqual(a.bilan);
    expect(b.lire(40_000)).toEqual(a.lire(40_000));
    expect(c.bilan).not.toEqual(a.bilan);
  });

  it('la simulation expose son étape (en lecture) et accepte un type et une longueur', () => {
    const sim = creerSimulation(3, { parcours: { type: 'montagne', longueur_m: 30_000 } });
    expect(sim.etape.type).toBe('montagne');
    expect(sim.etape.longueur_m).toBe(30_000);
    expect(creerSimulation(3).etape.type).toBe('plaine');
  });

  it('même graine, mêmes traces ; la route entre dans le résultat', () => {
    const decrire = (graine: number, type: 'plaine' | 'montagne') => {
      const sim = creerSimulation(graine, { parcours: { type, longueur_m: 20_000 } });
      sim.avancer(400);
      const traces = Array.from({ length: sim.journal.taille_n('temoin') }, (_, i) => sim.journal.lire('temoin', i));
      return JSON.stringify([sim.instantane(), traces]);
    };
    expect(decrire(9, 'montagne')).toBe(decrire(9, 'montagne'));
    expect(decrire(9, 'montagne')).not.toBe(decrire(10, 'montagne'));
  });
});

describe('UF 3.1 — l’Observation lit la route devant le coureur', () => {
  for (const type of TYPES_ETAPE) {
    it(`${type} : pente, courbure et demi-largeurs de routeDevant sont ceux de l’étape à s + devant, en 7 positions`, () => {
      const etape = creerEtape(21, type, L);
      const monde = creerMondeTemoin(etape);
      for (const s of [0, 3_333, 14_000, 29_999, 41_234, 55_000, L - 150]) {
        const obs = observer(aS(monde, s), 'temoin');
        expect(obs.routeDevant.map((e) => e.devant_m)).toEqual(OBSERVATION.distancesRoute_m.filter((x) => x <= L - s));
        for (const e of obs.routeDevant) {
          const lu = etape.lire(s + e.devant_m);
          expect(e.pente_ratio).toBe(lu.pente_ratio);
          expect(e.courbure_rad_m).toBe(lu.courbure_rad_m);
          expect(e.demiLargeurGauche_m).toBe(lu.largeurChaussee_m / 2);
          expect(e.demiLargeurDroite_m).toBe(lu.largeurChaussee_m / 2);
        }
      }
    });
  }

  it('la route n’est pas triviale : en montagne, la pente et la courbure lues varient et dépassent 0 (un test qui lirait 0 ne passerait pas)', () => {
    const etape = creerEtape(21, 'montagne', L);
    const monde = creerMondeTemoin(etape);
    const pentes: number[] = [], courbures: number[] = [];
    for (let s = 0; s < L - 200; s += 100) {
      for (const e of observer(aS(monde, s), 'temoin').routeDevant) { pentes.push(e.pente_ratio); courbures.push(e.courbure_rad_m); }
    }
    expect(Math.max(...pentes)).toBeGreaterThan(0.05);
    expect(Math.min(...pentes)).toBeLessThan(0);
    expect(Math.max(...courbures)).toBeGreaterThan(0);
    expect(Math.min(...courbures)).toBeLessThan(0);
  });

  it('la distance à l’arrivée est celle de l’étape ; à l’arrivée (et au-delà), seul l’échantillon « ici » reste', () => {
    const etape = creerEtape(2, 'vallonne', 25_000);
    const monde = creerMondeTemoin(etape);
    expect(observer(aS(monde, 10_000), 'temoin').distanceArrivee_m).toBe(15_000);
    for (const s of [25_000, 25_003]) {
      const obs = observer(aS(monde, s), 'temoin');
      expect(obs.distanceArrivee_m).toBe(0);
      expect(obs.routeDevant.map((e) => e.devant_m)).toEqual([0]);
    }
  });

  it('l’Observation n’expose ni altitude, ni tracé, ni objet d’étape : seulement les champs du contrat', () => {
    const obs = observer(creerMondeTemoin(creerEtape(1, 'montagne', L)), 'temoin');
    expect(Object.keys(obs).sort()).toEqual(['coureursVisibles', 'corps', 'distanceArrivee_m', 'etage', 'instant_s', 'position', 'routeDevant', 'vent'].sort());
    for (const e of obs.routeDevant) {
      expect(Object.keys(e).sort()).toEqual(['courbure_rad_m', 'demiLargeurDroite_m', 'demiLargeurGauche_m', 'devant_m', 'lignes', 'pente_ratio']);
    }
  });
});

describe('UF 3.1 — la position (s, d) vit sur la chaussée', () => {
  for (const type of TYPES_ETAPE) {
    it(`${type} : en visant le bord de la route de chaque côté, le décalage latéral reste dans la demi-chaussée locale (3 000 pas, 2 seeds)`, () => {
      for (const graine of [4, 15]) {
        let monde = creerMondeTemoin(creerEtape(graine, type, 40_000));
        let maxAtteint = 0;
        for (let i = 0; i < 3_000; i++) {
          const cote = Math.floor(i / 250) % 2 === 0 ? 100 : -100; // vise bien au-delà du bord
          monde = appliquerPhysique(monde, new Map([['temoin', cmd(cote)]]), 0.25);
          const c = monde.coureurs[0];
          if (!c) throw new Error('pas de coureur');
          const demi = monde.etape.demiChaussee(c.position.s_m);
          expect(Math.abs(c.position.d_m)).toBeLessThanOrEqual(demi + 1e-9);
          maxAtteint = Math.max(maxAtteint, Math.abs(c.position.d_m) / demi);
        }
        // le bord est vraiment atteint : la borne n'est pas trivialement respectée
        expect(maxAtteint).toBeGreaterThan(0.999);
      }
    });
  }

  it('le déplacement latéral a de l’inertie (UF 3.7) : la vitesse latérale part de 0, ne change jamais de plus de 1,2 m/s², ne dépasse pas 1 m/s, atteint la cible sans la dépasser, et s avance avec la vitesse', () => {
    let monde = creerMondeTemoin(creerEtape(1, 'plaine', L));
    monde = appliquerPhysique(monde, new Map([['temoin', cmd(2)]]), 0.25);
    expect(monde.coureurs[0]?.vitesseLaterale_m_s).toBeCloseTo(0.3, 9); // 1,2 m/s² pendant 0,25 s
    expect(monde.coureurs[0]?.position.d_m).toBeCloseTo(0.075, 9);
    let vPrec = monde.coureurs[0]?.vitesseLaterale_m_s ?? 0, dMax = 0, vMax = 0, accMax = 0;
    for (let i = 0; i < 80; i++) {
      monde = appliquerPhysique(monde, new Map([['temoin', cmd(2)]]), 0.25);
      const c = monde.coureurs[0];
      if (!c) throw new Error('pas de coureur');
      accMax = Math.max(accMax, Math.abs(c.vitesseLaterale_m_s - vPrec) / 0.25);
      vMax = Math.max(vMax, Math.abs(c.vitesseLaterale_m_s)); dMax = Math.max(dMax, c.position.d_m); vPrec = c.vitesseLaterale_m_s;
    }
    expect(accMax).toBeLessThanOrEqual(1.2 + 1e-9);
    expect(vMax).toBeLessThanOrEqual(1 + 1e-9);
    expect(vMax).toBeGreaterThan(0.9); // la vitesse maximale est bien atteinte : la borne n'est pas trivialement respectée
    expect(dMax).toBeLessThanOrEqual(2 + 1e-9); // pas de dépassement de la cible
    expect(monde.coureurs[0]?.position.d_m).toBeCloseTo(2, 6);
    expect(monde.coureurs[0]?.vitesseLaterale_m_s).toBeCloseTo(0, 6); // arrivé : à l'arrêt
    expect(monde.coureurs[0]?.position.s_m).toBeGreaterThan(0);
  });

  it('une cible qui change d’un coup ne fait pas de coude : de +2 m à −2 m, l’accélération latérale reste sous 1,2 m/s² à chaque pas', () => {
    let monde = creerMondeTemoin(creerEtape(1, 'plaine', L));
    let cible = 2, vPrec = 0, accMax = 0;
    for (let i = 0; i < 200; i++) {
      if (i % 25 === 24) cible = -cible; // la cible saute de 4 m toutes les 6 s
      monde = appliquerPhysique(monde, new Map([['temoin', cmd(cible)]]), 0.25);
      const c = monde.coureurs[0];
      if (!c) throw new Error('pas de coureur');
      accMax = Math.max(accMax, Math.abs(c.vitesseLaterale_m_s - vPrec) / 0.25); vPrec = c.vitesseLaterale_m_s;
    }
    expect(accMax).toBeLessThanOrEqual(1.2 + 1e-9);
    expect(accMax).toBeGreaterThan(1.1); // et la borne est bien utilisée
  });

  it('au bord de la chaussée le mouvement latéral s’arrête (vitesse latérale annulée) : viser 100 m sur le côté n’y fait pas tourner en rond', () => {
    let monde = creerMondeTemoin(creerEtape(1, 'plaine', L));
    for (let i = 0; i < 60; i++) monde = appliquerPhysique(monde, new Map([['temoin', cmd(100)]]), 0.25);
    const c = monde.coureurs[0];
    expect(c?.position.d_m).toBeCloseTo(monde.etape.demiChaussee(c?.position.s_m ?? 0), 6);
    expect(c?.vitesseLaterale_m_s).toBe(0);
  });

  it('la route reste lue en lecture seule : l’étape du monde est la même après 1 000 pas complets', () => {
    let partie = creerPartieTemoin(8, { type: 'montagne', longueur_m: 30_000 });
    const etape = partie.monde.etape;
    const avant = JSON.stringify([etape.bilan, etape.lire(12_345), etape.demiChaussee(12_345)]);
    for (let i = 0; i < 1_000; i++) partie = pas(partie, DEPENDANCES_TEMOIN).partie;
    expect(partie.monde.etape).toBe(etape);
    expect(JSON.stringify([etape.bilan, etape.lire(12_345), etape.demiChaussee(12_345)])).toBe(avant);
  });
});
