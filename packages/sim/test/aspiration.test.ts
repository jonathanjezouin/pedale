import { describe, expect, it } from 'vitest';
import type { Commandes, Observation } from '../src/contrats/index.ts';
import { ABRI } from '../src/esprit/parametres.ts';
import { ASPIRATION, PHYSIQUE, COUREUR_REFERENCE } from '../src/monde/parametres.ts';
import { abris, appliquerPhysique, creerMonde, cumulSillages, observer, reductionSillage, type CoureurReel, type EtatMonde } from '../src/monde/index.ts';
import { creerEtape, creerPartie, creerSimulation, DEPENDANCES, pas } from '../src/moteur/index.ts';

// UF 4.3 — L'aspiration dans la physique : loi en cloche de l'archive (v0.0.3a), portée, cumul ; le suiveur tient la roue à moindre puissance,
// le meneur garde la sienne ; le coureur en a une croyance tirée de ce qu'il perçoit.

/** La loi, réécrite ici indépendamment du code (archive, `v0.0.2-aspiration.md` ; élargissement en aval 0,06 m par m depuis l'UF 5.1, v0.1.2a de l'archive). */
const loi = (x: number, y: number): number => {
  if (x < 0 || x > 14) return 0;
  const sigma = 0.35 + 0.06 * x;
  return 0.45 * Math.exp(-x / 3) * Math.exp(-(y * y) / (2 * sigma * sigma));
};
const VELO = 1.75;

/** Route droite, plate, sans fin et sans virage : seule l'aspiration change d'un coureur à l'autre. */
function mondeDroit(positions: readonly { s_m: number; d_m?: number; v?: number }[]): EtatMonde {
  const base = creerEtape(1, 'plaine', 100_000);
  const etape = { ...base, lire: (s: number) => ({ ...base.lire(Math.min(s, base.longueur_m)), pente_ratio: 0, cap_rad: 0, courbure_rad_m: 0 }), demiChaussee: () => 3 };
  const m = creerMonde(etape, undefined, true, positions.map((p) => ({ s_m: p.s_m, d_m: p.d_m ?? 0 })));
  return {
    ...m, etape: { ...m.etape, longueur_m: Infinity },
    coureurs: m.coureurs.map((c, i) => ({ ...c, vitesse_m_s: positions[i]?.v ?? 0 })),
  };
}
const cmd = (P_w: number, d_m = 0): Commandes => ({ etage: 'commandes', instant_s: 0, puissanceVisee_w: P_w, positionLateraleVisee_m: d_m, freinage_ratio: 0 });
const coureur = (m: EtatMonde, i: number): CoureurReel => { const c = m.coureurs[i]; if (!c) throw new Error(`coureur ${i}`); return c; };
/** Puissance qui tient la vitesse v sur le plat sans vent, avec un abri r (même physique que le monde). */
const puissanceTenue = (v: number, r: number): number => {
  const m = COUREUR_REFERENCE.masseAvecVelo_kg, g = PHYSIQUE.gravite_m_s2;
  return v * (PHYSIQUE.resistanceRoulement_ratio * m * g + (1 - r) * 0.5 * PHYSIQUE.densiteAir_kg_m3 * PHYSIQUE.surfaceAeroEfficace_m2 * v * v);
};

describe('UF 4.3 — la loi du sillage', () => {
  it('au centre du sillage : 38 % à 0,5 m entre les roues, 32 % à 1 m, 16 % à 3 m, 6 % à 6 m ; décroissante ; nulle au-delà de 14 m', () => {
    expect(reductionSillage(0.5, 0)).toBeCloseTo(0.381, 3);
    expect(reductionSillage(1, 0)).toBeCloseTo(0.322, 3);
    expect(reductionSillage(3, 0)).toBeCloseTo(0.166, 3);
    expect(reductionSillage(6, 0)).toBeCloseTo(0.061, 3);
    for (let x = 0; x < 14; x += 0.25) expect(reductionSillage(x + 0.25, 0)).toBeLessThan(reductionSillage(x, 0));
    expect(reductionSillage(14.01, 0)).toBe(0);
    expect(reductionSillage(-0.01, 0)).toBeCloseTo(reductionSillage(0, 0), 12); // UF 5.5 : le sillage part du corps, il ne s'arrête pas où les roues se chevauchent
    for (const x of [0, 0.5, 1, 2.3, 5, 9, 13.9]) for (const y of [0, 0.2, 0.5, 0.9, -0.4]) expect(reductionSillage(x, y)).toBeCloseTo(loi(x, y), 12);
  });

  it('sommet plat sur le côté : à 1 m entre les roues, 0,2 m de décalage coûte peu, à 0,5 m il en reste moins de la moitié, à 0,9 m presque rien', () => {
    const centre = reductionSillage(1, 0);
    expect(reductionSillage(1, 0.2) / centre).toBeGreaterThan(0.85);
    expect(reductionSillage(1, 0.5) / centre).toBeLessThan(0.5);
    expect(reductionSillage(1, 0.5) / centre).toBeGreaterThan(0.35);
    expect(reductionSillage(1, 0.9) / centre).toBeLessThan(0.1); // UF 5.1 : sillage plus large en aval (0,07 jusqu'à l'UF 4.5)
    expect(reductionSillage(1, 0.3)).toBeCloseTo(reductionSillage(1, -0.3), 12); // symétrique
    // le sillage s'élargit en aval : le même décalage coûte moins loin derrière
    expect(reductionSillage(8, 0.5) / reductionSillage(8, 0)).toBeGreaterThan(reductionSillage(1, 0.5) / reductionSillage(1, 0));
  });

  it('abri décalé (UF 5.5) : à mi-roue, décalé de 0,4 à 0,5 m, entre 15 et 30 % (Kyle 1979 : 0 à 30 %) ; il baisse plus vite de côté qu’en long ; côte à côte, rien', () => {
    for (const y of [0.4, 0.5]) {
      expect(reductionSillage(-0.5, y)).toBeGreaterThan(0.15);
      expect(reductionSillage(-0.5, y)).toBeLessThan(0.3);
    }
    expect(reductionSillage(-0.5, 0.6)).toBeGreaterThan(0.05); // à 0,6 m de côté, il en reste un peu (10 %)
    // de côté, 0,2 m de plus retire plus que 0,2 m de plus en long (vers l'avant)
    expect(reductionSillage(-0.5, 0.4) - reductionSillage(-0.5, 0.6)).toBeGreaterThan(reductionSillage(-0.5, 0.4) - reductionSillage(-0.7, 0.4));
    // la roue avant à hauteur du boîtier de l'autre, ou au-delà : côte à côte, aucun abri
    for (const y of [0, 0.5, 1]) expect(reductionSillage(-ASPIRATION.chevauchement.nul_m - 0.01, y)).toBe(0);
    // décroissant en avançant le long de l'autre
    for (let x = 0; x > -1.1; x -= 0.05) expect(reductionSillage(x - 0.05, 0.5)).toBeLessThanOrEqual(reductionSillage(x, 0.5));
  });

  it('cumul (UF 5.1) : multiplicatif, tous les sillages à portée, plafonné à 85 %', () => {
    expect(cumulSillages([])).toBe(0);
    expect(cumulSillages([0.3])).toBeCloseTo(0.3, 12);
    expect(cumulSillages([0.3, 0.2])).toBeCloseTo(1 - 0.7 * 0.8, 12);
    expect(cumulSillages([0.1, 0.05, 0.2, 0.15])).toBeCloseTo(1 - 0.9 * 0.95 * 0.8 * 0.85, 12);
    expect(ASPIRATION.plafond_ratio).toBe(0.85);
    expect(cumulSillages([0.38, 0.18, 0.09, 0.04])).toBeCloseTo(1 - 0.62 * 0.82 * 0.91 * 0.96, 12); // une file : le 5e compte ses quatre sillages
    expect(cumulSillages(Array(12).fill(0.4))).toBe(ASPIRATION.plafond_ratio);
  });

  it('dans le monde : écart entre roues = écart des milieux de vélo − 1,75 m ; seuls ceux de devant abritent ; un coureur arrivé n’abrite plus', () => {
    const m = mondeDroit([{ s_m: 100 }, { s_m: 100 + VELO + 0.5, d_m: 0.3 }, { s_m: 100 - VELO - 2 }, { s_m: 200 }]);
    const a = abris(m);
    expect(a.get('coureur')).toBeCloseTo(loi(0.5, -0.3), 12);
    expect(a.get('coureur-2')).toBe(0); // en tête de ce groupe : personne devant à portée
    expect(a.get('coureur-3')).toBeCloseTo(cumulSillages([loi(2, 0), loi(2 + VELO + 0.5, -0.3)]), 12);
    expect(a.get('coureur-4')).toBe(0);
    const arrive = { ...m, coureurs: m.coureurs.map((c) => (c.id === 'coureur-2' ? { ...c, arrivee_s: 10 } : c)) };
    expect(abris(arrive).get('coureur')).toBe(0);
    // la portée : 14 m entre les roues, pas plus
    expect(abris(mondeDroit([{ s_m: 0 }, { s_m: 14 + VELO - 0.01 }])).get('coureur')).toBeGreaterThan(0);
    expect(abris(mondeDroit([{ s_m: 0 }, { s_m: 14 + VELO + 0.01 }])).get('coureur')).toBe(0);
  });
});

describe('UF 4.3 — la puissance économisée', () => {
  it('à vitesse égale, la puissance économisée suit la loi selon la distance entre roues (35 km/h, l’air fait 87 % de l’effort : 33 % à 0,5 m, 28 % à 1 m, 14 % à 3 m, 5 % à 6 m, rien au-delà de 14 m)', () => {
    const v = 35 / 3.6;
    const seul = puissanceTenue(v, 0);
    const lignes: string[] = [];
    for (const x of [0.5, 1, 2, 3, 6, 10, 14.5]) {
      const m = mondeDroit([{ s_m: 0, v }, { s_m: x + VELO, v }]);
      const r = coureur(appliquerPhysique(m, new Map([['coureur', cmd(seul)], ['coureur-2', cmd(seul)]]), 0.25), 0).abri_ratio;
      expect(r).toBeCloseTo(loi(x, 0), 12);
      const economie = 1 - puissanceTenue(v, r) / seul;
      lignes.push(`${x} m : ${(economie * 100).toFixed(1)} %`);
      if (x === 0.5) expect(economie).toBeCloseTo(0.330, 3);
      if (x === 1) expect(economie).toBeCloseTo(0.279, 3);
      if (x === 3) expect(economie).toBeCloseTo(0.143, 3);
      if (x === 6) expect(economie).toBeCloseTo(0.053, 3);
      if (x > 14) expect(economie).toBe(0);
    }
    expect(lignes.length).toBe(7);
  });

  it('un suiveur reste dans la roue à puissance inférieure à celle du meneur : à 0,5 m, avec la puissance que la loi prédit, l’écart ne bouge pas en 2 minutes', () => {
    const P = 300;
    // vitesse d'équilibre du meneur seul à 300 W
    let v = 10; for (let k = 0; k < 60; k++) v -= (puissanceTenue(v, 0) - P) / (puissanceTenue(v + 1e-3, 0) - puissanceTenue(v, 0)) * 1e-3;
    const Pf = puissanceTenue(v, loi(0.5, 0));
    expect(Pf).toBeLessThan(P * 0.72);
    let m = mondeDroit([{ s_m: 0, v }, { s_m: 0.5 + VELO, v }]);
    const commandes = new Map([['coureur', cmd(Pf)], ['coureur-2', cmd(P)]]);
    for (let k = 0; k < 480; k++) m = appliquerPhysique(m, commandes, 0.25);
    const ecart = coureur(m, 1).position.s_m - coureur(m, 0).position.s_m - VELO;
    expect(Math.abs(ecart - 0.5)).toBeLessThan(0.02);
    expect(coureur(m, 0).vitesse_m_s).toBeCloseTo(v, 3);
    // à la même puissance que le meneur, il le rattrape
    let m2 = mondeDroit([{ s_m: 0, v }, { s_m: 0.5 + VELO, v }]);
    for (let k = 0; k < 20; k++) m2 = appliquerPhysique(m2, new Map([['coureur', cmd(P)], ['coureur-2', cmd(P)]]), 0.25);
    expect(coureur(m2, 1).position.s_m - coureur(m2, 0).position.s_m - VELO).toBeLessThan(0.4);
  });

  it('un meneur seul garde sa puissance : avec ou sans suiveur, il roule exactement pareil (le sillage n’agit que derrière)', () => {
    const v = 11;
    const rouler = (avecSuiveur: boolean) => {
      let m = mondeDroit(avecSuiveur ? [{ s_m: 50, v }, { s_m: 50 - VELO - 0.4, v }, { s_m: 50 - 2 * VELO - 1, v, d_m: 0.3 }] : [{ s_m: 50, v }]);
      const commandes = new Map([['coureur', cmd(320)], ['coureur-2', cmd(250)], ['coureur-3', cmd(250, 0.3)]]);
      const out: number[] = [];
      for (let k = 0; k < 400; k++) { m = appliquerPhysique(m, commandes, 0.25); out.push(coureur(m, 0).position.s_m, coureur(m, 0).vitesse_m_s, coureur(m, 0).abri_ratio); }
      return out;
    };
    expect(rouler(true)).toEqual(rouler(false));
  });

  it('côte à côte (décalage de 1 m ou plus, ou à hauteur l\'un de l\'autre) : aucun abri ; à mi-roue, décalé, un abri partiel (UF 5.5)', () => {
    const a = abris(mondeDroit([{ s_m: 0, d_m: -1 }, { s_m: VELO + 0.5, d_m: 1 }, { s_m: 0.8, d_m: 1 }]));
    expect(a.get('coureur')).toBeLessThan(1e-3);
    expect(abris(mondeDroit([{ s_m: 0, d_m: 0 }, { s_m: 0.3, d_m: 0.6 }])).get('coureur')).toBe(0);
    const miRoue = abris(mondeDroit([{ s_m: 0, d_m: 0 }, { s_m: VELO - 0.5, d_m: 0.5 }])).get('coureur') ?? 0;
    expect(miRoue).toBeGreaterThan(0.15);
    expect(miRoue).toBeLessThan(0.3);
  });
});

describe('UF 4.3 — ce que le coureur en croit', () => {
  it('son idée du sillage est celle de la loi : avec une perception exacte, l’abri qu’il se croit est l’abri réel', () => {
    expect({ ...ABRI }).toEqual({ ...ASPIRATION }); // mêmes valeurs, mais deux paramètres distincts : le monde et ce qu'il en croit
    for (const [ecart, lat] of [[VELO + 0.5, 0], [VELO + 1, 0.3], [VELO + 4, -0.2], [VELO + 13, 0]] as const) {
      let p = creerPartie(2, { type: 'plaine', longueur_m: 20_000 }, {}, [{ s_m: 500, d_m: 0 }, { s_m: 500 + ecart, d_m: lat }]);
      const r = pas(p, DEPENDANCES);
      p = r.partie;
      const croyances = r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.produit;
      if (croyances?.etage !== 'croyances') throw new Error('pas de croyances');
      expect(croyances.soi.abriEstime_ratio).toBeCloseTo(loi(ecart - VELO, -lat), 9);
      expect(p.monde.coureurs[0]?.abri_ratio).toBeCloseTo(loi(ecart - VELO, -lat), 9);
      expect(r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.raisons.find((x) => x.code === 'abri')?.explication).toMatch(/coureur-2/);
      expect(r.traces.find((t) => t.coureurId === 'coureur-2')?.interpreter.raisons.find((x) => x.code === 'au_vent')).toBeDefined();
    }
  });

  it('il le tire de ce qu’il perçoit : une Observation faussée change ce qu’il croit, pas la physique', () => {
    const p = creerPartie(2, { type: 'plaine', longueur_m: 20_000 }, {}, [{ s_m: 500 }, { s_m: 520 }]);
    const menteur = (monde: Parameters<typeof observer>[0], id: string): Observation => {
      const o = observer(monde, id);
      return { ...o, coureursVisibles: o.coureursVisibles.map((c) => ({ ...c, ecartDevant_m: VELO + 0.5, ecartLateral_m: 0 })) };
    };
    const r = pas(p, { ...DEPENDANCES, observer: menteur });
    const c = r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.produit;
    expect(c?.etage === 'croyances' ? c.soi.abriEstime_ratio : NaN).toBeCloseTo(loi(0.5, 0), 9);
    expect(r.partie.monde.coureurs[0]?.abri_ratio).toBe(0); // en vrai, 20 m devant : hors de portée
  });

  it('dans une vraie course : celui qui part dans la roue y reste, abrité, à moindre puissance (UF 4.4 ; avant, à puissance de plan égale, il passait) ; l’instantané donne l’abri', () => {
    const sim = creerSimulation(4, { parcours: { type: 'plaine', longueur_m: 20_000 }, coureurs: [{ s_m: 0, d_m: 0 }, { s_m: VELO + 0.6, d_m: 0 }], capaciteJournal_n: 4 });
    let abriMax = 0;
    // (100 s : avant que le meneur, ses jambes chargées, ne lui cède le relais, UF 4.5)
    for (let k = 0; k < 100; k++) { sim.avancer(1); abriMax = Math.max(abriMax, sim.instantane().coureurs[0]?.abri_ratio ?? 0); }
    const [suiveur, meneur] = sim.instantane().coureurs;
    expect(abriMax).toBeGreaterThan(0.3);
    const roues_m = (meneur?.s_m ?? 0) - (suiveur?.s_m ?? 0) - VELO;
    expect(roues_m).toBeGreaterThan(0.3);
    expect(roues_m).toBeLessThan(0.8);
    expect(suiveur?.puissance_w ?? Infinity).toBeLessThan(0.8 * (meneur?.puissance_w ?? 0));
  }, 30_000);
});
