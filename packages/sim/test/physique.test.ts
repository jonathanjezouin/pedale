import { describe, expect, it } from 'vitest';
import type { Commandes } from '../src/contrats/index.ts';
import { PHYSIQUE, VENT_CALME, appliquerPhysique, creerMondeTemoin, observer, type EtatMonde, type VentReel } from '../src/monde/index.ts';
import { creerEtape } from '../src/moteur/index.ts';

// UF 3.2 — Physique longitudinale : puissance vers vitesse (pente, résistances, vent, plafond en descente).

const KMH = 3.6;
const L = 100_000;
const MASSE_COUREUR_KG = 70; // les W/kg se comptent sur le coureur seul
const MASSE_TOTALE_KG = 78; // coureur + vélo (COUREUR_TEMOIN)

/** Route fictive à pente et cap constants, ligne droite, chaussée de 6 m : isole la physique de la génération des routes. */
function routeFictive(pente_ratio: number, cap_rad = 0) {
  const base = creerEtape(1, 'plaine', L);
  return { ...base, lire: (s_m: number) => ({ ...base.lire(s_m), pente_ratio, cap_rad, courbure_rad_m: 0 }), demiChaussee: () => 3 };
}

const monde = (pente_ratio: number, vent: VentReel = VENT_CALME, cap_rad = 0, masse_kg = MASSE_TOTALE_KG): EtatMonde => {
  const m = creerMondeTemoin(routeFictive(pente_ratio, cap_rad), vent);
  return { ...m, coureurs: m.coureurs.map((c) => ({ ...c, masse_kg, puissanceMax_w: 2_000, energieLongue_j: 1e12, energieLongueMax_j: 1e12 })) };
};
const cmd = (puissance_w: number, freinage_ratio = 0): Commandes =>
  ({ etage: 'commandes', instant_s: 0, puissanceVisee_w: puissance_w, positionLateraleVisee_m: 0, freinage_ratio });

/** Fait rouler à puissance constante jusqu'à l'équilibre (20 minutes simulées) et rend la vitesse atteinte. */
function vitesseAtteinte(m0: EtatMonde, puissance_w: number, dt_s = 0.25, duree_s = 1_200): number {
  let m = m0;
  const commandes = new Map([['temoin', cmd(puissance_w)]]);
  for (let t = 0; t < duree_s; t += dt_s) m = appliquerPhysique(m, commandes, dt_s);
  return m.coureurs[0]?.vitesse_m_s ?? NaN;
}

/**
 * Solveur INDÉPENDANT de l'intégrateur : la vitesse v telle que la puissance demandée égale la puissance résistante,
 * par bissection, avec les mêmes lois écrites autrement (pente par sin/cos de atan, vent par composantes cartésiennes).
 */
function equilibreAnalytique(pente: number, P_w: number, masse_kg: number, vent: VentReel = VENT_CALME, cap_rad = 0): number {
  const theta = Math.atan(pente);
  const g = PHYSIQUE.gravite_m_s2;
  const kAir = 0.5 * PHYSIQUE.densiteAir_kg_m3 * PHYSIQUE.surfaceAeroEfficace_m2;
  // vecteur vent (vers où il souffle) et direction du coureur
  const wx = -vent.vitesse_m_s * Math.cos(vent.provenance_rad), wy = -vent.vitesse_m_s * Math.sin(vent.provenance_rad);
  const resistante = (v: number): number => {
    const ax = wx - v * Math.cos(cap_rad), ay = wy - v * Math.sin(cap_rad); // air relatif au coureur
    const vAir = Math.hypot(ax, ay);
    const enAvant = -(ax * Math.cos(cap_rad) + ay * Math.sin(cap_rad)); // composante qui s'oppose à l'avancement
    const F = masse_kg * g * Math.sin(theta) + PHYSIQUE.resistanceRoulement_ratio * masse_kg * g * Math.cos(theta) + kAir * vAir * enAvant;
    return F * v;
  };
  let bas = 0.01, haut: number = PHYSIQUE.vitesseMax_m_s;
  for (let i = 0; i < 200; i++) {
    const milieu = (bas + haut) / 2;
    if (resistante(milieu) < P_w) bas = milieu; else haut = milieu;
  }
  return Math.min((bas + haut) / 2, PHYSIQUE.vitesseMax_m_s);
}

describe('UF 3.2 — vitesses d’équilibre (ordres de grandeur réels)', () => {
  it('250 W sur le plat, sans vent : 38 à 42 km/h', () => {
    const v = vitesseAtteinte(monde(0), 250) * KMH;
    expect(v).toBeGreaterThanOrEqual(38);
    expect(v).toBeLessThanOrEqual(42);
  });

  it('6 W/kg dans une pente de 8 % : 15 à 22 km/h (voir la note de l’UF sur la borne haute)', () => {
    const v = vitesseAtteinte(monde(0.08), 6 * MASSE_COUREUR_KG) * KMH;
    expect(v).toBeGreaterThanOrEqual(15);
    expect(v).toBeLessThanOrEqual(22);
  });

  it('l’intégrateur retrouve la vitesse du solveur indépendant à 0,2 % près, sur 24 cas (pentes, puissances, masses, vents, caps)', () => {
    const cas: [number, number, number, VentReel, number][] = [];
    for (const pente of [-0.06, -0.02, 0, 0.03, 0.08, 0.12]) {
      for (const P of [150, 300, 450]) {
        cas.push([pente, P, MASSE_TOTALE_KG, VENT_CALME, 0]);
      }
    }
    cas.push([0, 250, 90, VENT_CALME, 0], [0.05, 300, 62, VENT_CALME, 0]);
    cas.push([0, 250, MASSE_TOTALE_KG, { vitesse_m_s: 6, provenance_rad: 0 }, 0]);
    cas.push([0, 250, MASSE_TOTALE_KG, { vitesse_m_s: 6, provenance_rad: Math.PI / 2 }, 0]);
    cas.push([0, 250, MASSE_TOTALE_KG, { vitesse_m_s: 6, provenance_rad: 0 }, Math.PI]);
    cas.push([0.04, 250, MASSE_TOTALE_KG, { vitesse_m_s: 8, provenance_rad: 1 }, 0.4]);
    expect(cas).toHaveLength(24);
    for (const [pente, P, masse, vent, cap] of cas) {
      const obtenu = vitesseAtteinte(monde(pente, vent, cap, masse), P);
      const attendu = equilibreAnalytique(pente, P, masse, vent, cap);
      expect(Math.abs(obtenu - attendu) / attendu, `pente ${pente}, ${P} W, ${masse} kg, vent ${JSON.stringify(vent)}, cap ${cap}`).toBeLessThan(0.002);
    }
  });

  it('à puissance égale, plus la pente est forte, plus on va lentement (strictement, de −10 % à +12 %)', () => {
    const pentes = [-0.1, -0.05, -0.02, 0, 0.02, 0.05, 0.08, 0.12];
    const v = pentes.map((p) => vitesseAtteinte(monde(p), 300));
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThan(v[i - 1] ?? 0);
  });

  it('à puissance égale, un coureur plus lourd monte moins vite et descend plus vite', () => {
    expect(vitesseAtteinte(monde(0.08, VENT_CALME, 0, 90), 300)).toBeLessThan(vitesseAtteinte(monde(0.08, VENT_CALME, 0, 65), 300));
    expect(vitesseAtteinte(monde(-0.05, VENT_CALME, 0, 90), 0)).toBeGreaterThan(vitesseAtteinte(monde(-0.05, VENT_CALME, 0, 65), 0));
  });

  it('indépendant du pas de temps : l’équilibre est le même à 0,25 s et à 0,05 s (0,1 %)', () => {
    const a = vitesseAtteinte(monde(0.04), 280, 0.25);
    const b = vitesseAtteinte(monde(0.04), 280, 0.05);
    expect(Math.abs(a - b) / b).toBeLessThan(0.001);
  });
});

describe('UF 3.2 — vent de face, de côté et de dos', () => {
  const v250 = (vent: VentReel, cap = 0): number => vitesseAtteinte(monde(0, vent, cap), 250) * KMH;
  const calme = v250(VENT_CALME);

  it('vent de face de 5 m/s : −20 à −35 % de vitesse ; vent arrière de 5 m/s : +15 à +40 %', () => {
    expect(v250({ vitesse_m_s: 5, provenance_rad: 0 }) / calme).toBeGreaterThan(0.65);
    expect(v250({ vitesse_m_s: 5, provenance_rad: 0 }) / calme).toBeLessThan(0.8);
    expect(v250({ vitesse_m_s: 5, provenance_rad: Math.PI }) / calme).toBeGreaterThan(1.15);
    expect(v250({ vitesse_m_s: 5, provenance_rad: Math.PI }) / calme).toBeLessThan(1.4);
  });

  it('vent de côté de 5 m/s (des deux côtés) : un peu plus lent que sans vent, bien plus rapide que de face, bien plus lent que de dos', () => {
    const gauche = v250({ vitesse_m_s: 5, provenance_rad: Math.PI / 2 });
    const droite = v250({ vitesse_m_s: 5, provenance_rad: -Math.PI / 2 });
    expect(gauche).toBeLessThan(calme);
    expect(gauche).toBeGreaterThan(calme * 0.9);
    expect(droite).toBeCloseTo(gauche, 6); // symétrie gauche/droite
    expect(gauche).toBeGreaterThan(v250({ vitesse_m_s: 5, provenance_rad: 0 }));
    expect(gauche).toBeLessThan(v250({ vitesse_m_s: 5, provenance_rad: Math.PI }));
  });

  it('la vitesse décroît de façon monotone de la pleine face (0°) au plein dos (180°), par pas de 30°', () => {
    const v = [0, 30, 60, 90, 120, 150, 180].map((deg) => v250({ vitesse_m_s: 5, provenance_rad: (deg * Math.PI) / 180 }));
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeGreaterThan(v[i - 1] ?? 0);
  });

  it('le vent s’exprime dans le repère du plan : le même vent est de face pour un coureur qui va vers l’est et de dos pour celui qui va vers l’ouest', () => {
    const vent = { vitesse_m_s: 5, provenance_rad: 0 }; // vient de l'est
    expect(v250(vent, 0)).toBeLessThan(calme); // cap est : de face
    expect(v250(vent, Math.PI)).toBeGreaterThan(calme); // cap ouest : de dos
    expect(v250(vent, Math.PI)).toBeCloseTo(v250({ vitesse_m_s: 5, provenance_rad: Math.PI }, 0), 6);
  });

  it('un vent arrière plus rapide que le coureur le pousse : sans pédaler, il atteint la vitesse d’équilibre du solveur indépendant, bien au-dessus de 0', () => {
    const vent = { vitesse_m_s: 12, provenance_rad: Math.PI };
    const obtenu = vitesseAtteinte(monde(0, vent), 0);
    const attendu = equilibreAnalytique(0, 0, MASSE_TOTALE_KG, vent);
    expect(attendu).toBeGreaterThan(6);
    expect(attendu).toBeLessThan(12);
    expect(Math.abs(obtenu - attendu) / attendu).toBeLessThan(0.002);
  });
});

describe('UF 3.2 — descente et plafond', () => {
  it('sans pédaler, la vitesse en descente augmente avec la pente, se stabilise, et dépasse la vitesse du plat à 250 W dès −6 %', () => {
    const v = [-0.02, -0.04, -0.06, -0.08, -0.1].map((p) => vitesseAtteinte(monde(p), 0));
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeGreaterThan(v[i - 1] ?? 0);
    expect(v[2]).toBeGreaterThan(vitesseAtteinte(monde(0), 250));
    // stabilisée : plus rien ne change après 20 minutes de plus
    const m = monde(-0.08);
    expect(vitesseAtteinte(m, 0, 0.25, 1_200)).toBeCloseTo(vitesseAtteinte(m, 0, 0.25, 2_400), 3);
  });

  it('plafond : jamais au-dessus de 90 km/h, même sur −15 % et en pédalant à fond', () => {
    for (const pente of [-0.1, -0.15, -0.3]) {
      const v = vitesseAtteinte(monde(pente), 1_000);
      expect(v).toBeLessThanOrEqual(PHYSIQUE.vitesseMax_m_s);
    }
    expect(vitesseAtteinte(monde(-0.3), 1_000)).toBe(PHYSIQUE.vitesseMax_m_s); // le plafond est bien atteint : la borne n'est pas trivialement respectée
  });

  it('la vitesse naturelle en descente reste raisonnable : 55 à 85 km/h sur −8 % à −10 %, sans pédaler', () => {
    for (const pente of [-0.08, -0.1]) {
      const v = vitesseAtteinte(monde(pente), 0) * KMH;
      expect(v).toBeGreaterThan(55);
      expect(v).toBeLessThan(85);
    }
  });

  it('le freinage ralentit et amène à l’arrêt ; la vitesse ne devient jamais négative, même à l’arrêt en côte sans pédaler', () => {
    let m = monde(0);
    m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, vitesse_m_s: 12 })) };
    for (let i = 0; i < 100; i++) m = appliquerPhysique(m, new Map([['temoin', cmd(0, 1)]]), 0.25);
    expect(m.coureurs[0]?.vitesse_m_s).toBe(0);
    let c = monde(0.1);
    for (let i = 0; i < 100; i++) c = appliquerPhysique(c, new Map([['temoin', cmd(0)]]), 0.25);
    expect(c.coureurs[0]?.vitesse_m_s).toBe(0);
    expect(c.coureurs[0]?.position.s_m).toBe(0);
  });
});

describe('UF 3.2 — le vent ressenti (Observation) est l’air apparent', () => {
  const avecVitesse = (m: EtatMonde, v: number): EtatMonde => ({ ...m, coureurs: m.coureurs.map((c) => ({ ...c, vitesse_m_s: v })) });

  it('air immobile : le vent ressenti a la vitesse du coureur et vient de face', () => {
    const o = observer(avecVitesse(monde(0), 10), 'temoin');
    expect(o.vent.vitesse_m_s).toBeCloseTo(10, 9);
    expect(o.vent.provenance_rad).toBeCloseTo(0, 9);
  });

  it('vent de face, de dos et de côté : vitesse apparente et provenance dans le bon sens', () => {
    const face = observer(avecVitesse(monde(0, { vitesse_m_s: 5, provenance_rad: 0 }), 10), 'temoin').vent;
    expect(face.vitesse_m_s).toBeCloseTo(15, 9);
    expect(face.provenance_rad).toBeCloseTo(0, 9);
    const dos = observer(avecVitesse(monde(0, { vitesse_m_s: 5, provenance_rad: Math.PI }), 10), 'temoin').vent;
    expect(dos.vitesse_m_s).toBeCloseTo(5, 9);
    expect(dos.provenance_rad).toBeCloseTo(0, 9);
    const gauche = observer(avecVitesse(monde(0, { vitesse_m_s: 5, provenance_rad: Math.PI / 2 }), 10), 'temoin').vent;
    expect(gauche.vitesse_m_s).toBeCloseTo(Math.hypot(10, 5), 9);
    expect(gauche.provenance_rad).toBeCloseTo(Math.atan2(5, 10), 9);
    const droite = observer(avecVitesse(monde(0, { vitesse_m_s: 5, provenance_rad: -Math.PI / 2 }), 10), 'temoin').vent;
    expect(droite.provenance_rad).toBeCloseTo(-Math.atan2(5, 10), 9);
  });

  it('le vent réel lui-même n’est pas exposé : l’Observation n’a que la vitesse et la direction ressenties', () => {
    const o = observer(avecVitesse(monde(0, { vitesse_m_s: 5, provenance_rad: 1 }), 10), 'temoin');
    expect(Object.keys(o.vent).sort()).toEqual(['provenance_rad', 'vitesse_m_s']);
  });
});

describe('UF 3.2 — sur la vraie route', () => {
  it('sur une étape de montagne, la vitesse suit la pente de la route lue : plus lente dans les pentes fortes, plus rapide en descente, à puissance constante', () => {
    const etape = creerEtape(21, 'montagne', 60_000);
    let m: EtatMonde = { ...creerMondeTemoin(etape), coureurs: creerMondeTemoin(etape).coureurs.map((c) => ({ ...c, puissanceMax_w: 2_000, energieLongue_j: 1e12, energieLongueMax_j: 1e12 })) };
    const vitesses: { pente: number; v: number }[] = [];
    while ((m.coureurs[0]?.position.s_m ?? 0) < 59_000) {
      m = appliquerPhysique(m, new Map([['temoin', cmd(250)]]), 0.25);
      const c = m.coureurs[0];
      if (c) vitesses.push({ pente: etape.lire(c.position.s_m).pente_ratio, v: c.vitesse_m_s });
    }
    const moy = (f: (x: { pente: number }) => boolean) => {
      const xs = vitesses.filter(f);
      return { n: xs.length, v: xs.reduce((a, x) => a + x.v, 0) / Math.max(1, xs.length) };
    };
    const montee = moy((x) => x.pente > 0.05), plat = moy((x) => Math.abs(x.pente) < 0.01), descente = moy((x) => x.pente < -0.04);
    expect(montee.n).toBeGreaterThan(200);
    expect(descente.n).toBeGreaterThan(200);
    expect(montee.v).toBeLessThan(plat.v);
    expect(descente.v).toBeGreaterThan(plat.v);
    expect(Math.max(...vitesses.map((x) => x.v))).toBeLessThanOrEqual(PHYSIQUE.vitesseMax_m_s);
  });
});
