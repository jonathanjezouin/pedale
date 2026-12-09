import { beforeEach, describe, expect, it } from 'vitest';
import type { Croyances, ProfilConnu } from '../src/contrats/index.ts';
import { interpreter } from '../src/esprit/interpreter/index.ts';
import { EFFORT } from '../src/esprit/parametres.ts';
import { planifier, puissanceMaxDevant, puissancePlanifiee, vitesseEquilibre, vitessePlanifiee } from '../src/esprit/vouloir/planification.ts';
import { vouloir } from '../src/esprit/index.ts';
import { COUREUR_REFERENCE, FOND, PHYSIQUE } from '../src/monde/parametres.ts';
import { creerEtape, creerPartie, creerSimulation, memoireInitiale, pas, DEPENDANCES, reconnaitreProfil, type ConnaissanceCoureur } from '../src/moteur/index.ts';
import { appliquerPhysique, creerMonde, type Etape } from '../src/monde/index.ts';

// Les courses de 200 km sont longues et synchrones : on rend la main au lanceur de tests entre deux tests (sinon son message de suivi expire au bout de 60 s).
beforeEach(async () => { await new Promise((r) => setTimeout(r, 0)); });

// UF 3.8 — Le coureur connaît le profil de l'étape, planifie son effort et estime ce qui lui reste.

const PAS = EFFORT.pasTroncon_m;
/** Un coureur sans aléa : parfaitement juste sur lui-même, sur le reste et dans la régularité de son effort (pour comparer des situations à égalité). */
const NEUTRE = { biaisReste_ratio: 0, appreciationForme_ratio: 0, irregularite_ratio: 0 } as const;

/** Un profil écrit à la main : `pentes` est la pente de chaque tronçon de 200 m. */
const profil = (pentes: number[]): ProfilConnu => ({ pas_m: PAS, longueur_m: pentes.length * PAS, pente_ratio: pentes });
const repete = (pente: number, km: number): number[] => Array.from({ length: Math.round((km * 1000) / PAS) }, () => pente);

function croyances(p: ProfilConnu, opts: { position_m?: number; fin_m?: number; fond?: number; explosion?: number; v?: number; t?: number } = {}): Croyances {
  const position_m = opts.position_m ?? 0, fin_m = opts.fin_m ?? p.longueur_m;
  return {
    etage: 'croyances', instant_s: opts.t ?? 0,
    soi: { vitesse_m_s: opts.v ?? 8, fondEstime_ratio: opts.fond ?? 1, explosionEstimee_ratio: opts.explosion ?? 1, seuilCru_w: 270, fondMaxCru_j: 7_000_000, explosionMaxCru_j: 18_000, abriEstime_ratio: 0, decalage_m: 0, chargeJambes_ratio: 0, enTeteDepuis_s: 0, ventDeFace_m_s: 0, ventDeTravers_m_s: 0 },
    resteAParcourir: { distance_m: fin_m - position_m, tempsEstime_s: 1000, profil: p, position_m, finCrue_m: fin_m },
    routeDevant: [], routeConnue: { pas_m: 5, debut_m: 0, courbure_rad_m: [], demiChaussee_m: [], ecartLecture_m: [] }, virages: [], autres: [], places: [],
  };
}
const moyenne = (a: readonly number[]): number => a.reduce((s, x) => s + x, 0) / a.length;

describe('UF 3.8 — son modèle de lui-même : la vitesse qu’une puissance donne', () => {
  it('vitesse d’équilibre : l’équation de la résistance, P = v·(m·g·(pente + Crr) + ½·ρ·CdA·v²), au watt près', () => {
    for (const [p, pente] of [[100, 0], [270, 0], [270, 0.03], [200, 0.08], [150, -0.01]] as const) {
      const v = vitesseEquilibre(p, pente);
      const reste = v * (EFFORT.masse_kg * EFFORT.gravite_m_s2 * (pente + EFFORT.resistanceRoulement_ratio) + 0.5 * EFFORT.densiteAir_kg_m3 * EFFORT.surfaceAero_m2 * v * v);
      expect(reste, `${p} W, ${pente * 100} %`).toBeCloseTo(p, 4);
    }
  });
  it('monotone : plus de puissance, plus vite ; plus de pente, moins vite ; bornée en descente et sur le plat', () => {
    for (const pente of [-0.05, 0, 0.05, 0.1]) {
      let prec = 0;
      for (let p = 0; p <= 400; p += 20) { const v = vitesseEquilibre(p, pente); expect(v).toBeGreaterThanOrEqual(prec - 1e-9); prec = v; }
    }
    expect(vitesseEquilibre(250, 0.02)).toBeGreaterThan(vitesseEquilibre(250, 0.05));
    expect(vitesseEquilibre(0, -0.15)).toBe(EFFORT.vitesseMaxPlan_m_s); // en roue libre sur une forte descente : il va au plafond de son plan
    expect(vitesseEquilibre(270, 0)).toBeGreaterThan(10); // 270 W sur le plat : de l'ordre de 40 km/h
    expect(vitesseEquilibre(270, 0)).toBeLessThan(14);
  });
  it('proche de celui du monde : la vitesse d’équilibre du monde à 250 W sur le plat est à moins de 7 % de celle qu’il croit', () => {
    // équilibre du monde : des commandes envoyées directement à la physique (pas de coureur), sur une route rendue plate
    const e = creerEtape(2, 'plaine', 20_000);
    const plate: Etape = { ...e, lire: (s: number) => ({ ...e.lire(s), pente_ratio: 0 }) } as Etape;
    let m = creerMonde(plate);
    for (let i = 0; i < 2_400; i++) m = appliquerPhysique(m, new Map([['coureur', { etage: 'commandes', instant_s: m.instant_s, puissanceVisee_w: 250, positionLateraleVisee_m: 0, freinage_ratio: 0 }]]), PHYSIQUE.pasDeTemps_s);
    const vMonde = m.coureurs[0]?.vitesse_m_s ?? 0;
    expect(Math.abs(vitesseEquilibre(250, 0) - vMonde) / vMonde).toBeLessThan(0.07);
    expect(EFFORT.masse_kg).toBe(78);
    expect(Math.abs(EFFORT.seuil_w - COUREUR_REFERENCE.seuil_w) / COUREUR_REFERENCE.seuil_w).toBeLessThan(0.07);
    expect(EFFORT.fondMax_j).toBe(COUREUR_REFERENCE.fond_j);
    expect(EFFORT.explosionMax_j).toBe(COUREUR_REFERENCE.explosion_j);
    expect(EFFORT.exposant).toBe(FOND.exposant);
    expect(EFFORT.gravite_m_s2).toBe(PHYSIQUE.gravite_m_s2);
  });
});

describe('UF 3.8 — la planification : mettre son énergie là où elle rapporte', () => {
  const plat50ThenCote50 = profil([...repete(0, 50), ...repete(0.06, 50)]);

  it('pas de profil : pas de plan', () => {
    expect(planifier({ ...croyances(plat50ThenCote50), resteAParcourir: { ...croyances(plat50ThenCote50).resteAParcourir, profil: null } })).toBeNull();
  });

  it('étape courte, fond plein : le fond ne le limite pas (prix du fond nul) ; sur une pente régulière il ne roule jamais sous son seuil, et en sort grâce à son explosion', () => {
    const p = planifier(croyances(profil(repete(0.01, 20)))) as NonNullable<ReturnType<typeof planifier>>;
    expect(p.prixDuFond_ratio).toBe(0);
    for (const w of p.puissance_w) expect(w).toBeGreaterThanOrEqual(EFFORT.seuil_w - 1e-9);
    expect(Math.max(...p.puissance_w)).toBeGreaterThan(EFFORT.seuil_w + 10);
  });

  it('fond limité : il garde des forces sur le plat avant la côte et donne plus dans la côte (garder des forces)', () => {
    const p = planifier(croyances(plat50ThenCote50, { fond: 0.45, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(p.prixDuFond_ratio).toBeGreaterThan(0);
    const plat = moyenne(p.puissance_w.slice(0, 200)), cote = moyenne(p.puissance_w.slice(300, 480));
    expect(cote - plat, `plat ${plat.toFixed(0)} W, côte ${cote.toFixed(0)} W`).toBeGreaterThan(25);
  });

  it('la dépense annoncée tient dans le budget (fond ressenti moins sa marge d’arrivée), à sa tolérance près', () => {
    for (const fond of [0.3, 0.45, 0.7]) {
      const p = planifier(croyances(plat50ThenCote50, { fond, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
      const budget = (fond - EFFORT.margeFondArrivee_ratio) * EFFORT.fondMax_j;
      expect(p.fondADepenser_j, `fond ${fond}`).toBeLessThanOrEqual(budget * (1 + EFFORT.toleranceFond_ratio) + 1);
      expect(p.fondADepenser_j).toBeGreaterThan(budget * 0.9); // et il le dépense : il n’arrive pas avec de reste
    }
  });

  it('moins de fond : moins de puissance en moyenne et plus de temps ; plus de fond : l’inverse (monotone)', () => {
    let precP = 0, precT = Infinity;
    for (const fond of [0.2, 0.3, 0.45, 0.6, 0.8]) {
      const p = planifier(croyances(plat50ThenCote50, { fond, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
      const m = moyenne(p.puissance_w);
      expect(m).toBeGreaterThanOrEqual(precP - 3); // à la finesse de son choix près
      expect(p.tempsRestant_s).toBeLessThanOrEqual(precT + 5);
      precP = m; precT = p.tempsRestant_s;
    }
  });

  it('en descente il ne pédale presque pas (la vitesse est plafonnée) et la puissance économisée sert ailleurs', () => {
    const p = planifier(croyances(profil([...repete(0.05, 30), ...repete(-0.06, 20), ...repete(0.05, 30)]), { fond: 0.4, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
    const montee1 = moyenne(p.puissance_w.slice(0, 140)), descente = moyenne(p.puissance_w.slice(160, 240));
    expect(descente).toBeLessThan(80); // juste de quoi atteindre le plafond de vitesse qu'il se donne
    expect(montee1).toBeGreaterThan(150);
    expect(descente).toBeLessThan(montee1 / 2);
  });

  // L'explosion du plan, simulée comme le fait le planificateur (dépense au-dessus du seuil, recharge en dessous) : sert à vérifier qu'il ne se compte jamais à bout.
  const explosionLeLongDuPlan = (pl: NonNullable<ReturnType<typeof planifier>>, depart_j: number): number[] => {
    const seuil = EFFORT.seuil_w, max = EFFORT.explosionMax_j;
    let w = depart_j;
    const niveaux = [w];
    pl.puissance_w.forEach((p, i) => {
      const d = PAS / (pl.vitesse_m_s[i] as number);
      w = p > seuil ? w - (p - seuil) * d : max - (max - w) * Math.exp(-EFFORT.rendementRechargeExplosion_ratio * (seuil - p) * d / max);
      niveaux.push(w);
    });
    return niveaux;
  };
  const energieAuDessus = (pl: NonNullable<ReturnType<typeof planifier>>, de = 0, a = Infinity): number =>
    pl.puissance_w.reduce((s, p, i) => (i >= de && i < a ? s + Math.max(0, p - EFFORT.seuil_w) * (PAS / (pl.vitesse_m_s[i] as number)) : s), 0);

  it('l’explosion sert à sortir du seuil là où ça rapporte le plus : sur la côte, pas sur le plat', () => {
    const pl = planifier(croyances(profil([...repete(0, 8), ...repete(0.08, 2), ...repete(0, 8)]), { explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    const surCote = energieAuDessus(pl, 40, 50);
    expect(surCote).toBeGreaterThan(0.6 * EFFORT.explosionMax_j);
    expect(energieAuDessus(pl, 0, 40) + energieAuDessus(pl, 50)).toBeLessThan(0.3 * surCote);
    expect(pl.puissance_w[44]).toBeGreaterThan(EFFORT.seuil_w + 30);
  });

  it('il lisse son effort sur une montée : puissance presque constante au-dessus du seuil d’un bout à l’autre de la côte, explosion qui baisse régulièrement', () => {
    const pl = planifier(croyances(profil([...repete(0, 2), ...repete(0.08, 3), ...repete(0, 2)]), { explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    const cote = pl.puissance_w.slice(11, 24); // l'intérieur de la côte (tronçons 10 à 24)
    expect(Math.max(...cote) - Math.min(...cote), cote.map((w) => w.toFixed(0)).join(' ')).toBeLessThanOrEqual(2 * EFFORT.pasSurpuissance_ratio * EFFORT.seuil_w + 1e-6);
    expect(moyenne(cote)).toBeGreaterThan(EFFORT.seuil_w + 10);
    const niveaux = explosionLeLongDuPlan(pl, EFFORT.explosionMax_j);
    const milieu = niveaux[17] as number;
    expect(milieu).toBeGreaterThan(0.25 * EFFORT.explosionMax_j); // pas tout au pied
    expect(milieu).toBeLessThan(0.75 * EFFORT.explosionMax_j);
  });

  it('il récupère en descente : il ne pédale pas (pédaler n’y rapporte presque rien), son explosion remonte, et la côte suivante en profite', () => {
    const pl = planifier(croyances(profil([...repete(0.07, 1.6), ...repete(-0.08, 4), ...repete(0.07, 1.6)]), { explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    const n = pl.puissance_w.length;
    for (let i = 9; i < 28; i++) expect(pl.puissance_w[i]).toBeLessThan(60);
    const niveaux = explosionLeLongDuPlan(pl, EFFORT.explosionMax_j);
    expect((niveaux[28] as number) - (niveaux[8] as number)).toBeGreaterThan(0.3 * EFFORT.explosionMax_j);
    expect(energieAuDessus(pl, n - 8)).toBeGreaterThan(0.4 * EFFORT.explosionMax_j);
  });

  it('tout donner : il arrive l’explosion vide (ou vide au sommet si l’étape finit en descente, où elle se recharge sans servir), sans jamais passer sous son plancher avant', () => {
    // [profil, tronçon où l'explosion doit être vide]
    const cas: [ProfilConnu, number | null][] = [
      [profil(repete(0, 12)), null],
      [profil([...repete(0.03, 4), ...repete(-0.02, 4), ...repete(0.06, 3), ...repete(0, 5)]), null],
      [profil([...repete(0.09, 3), ...repete(-0.07, 3)]), 15],
    ];
    for (const [p, ou] of cas) {
      const pl = planifier(croyances(p, { explosion: 1, fond: 1 })) as NonNullable<ReturnType<typeof planifier>>;
      const niveaux = explosionLeLongDuPlan(pl, EFFORT.explosionMax_j);
      expect(Math.min(...niveaux)).toBeGreaterThanOrEqual(EFFORT.plancherExplosion_ratio * EFFORT.explosionMax_j - 1e-6);
      expect(niveaux[ou ?? niveaux.length - 1]).toBeLessThan(0.12 * EFFORT.explosionMax_j);
    }
  });

  it('moins d’explosion au départ : moins de surpuissance', () => {
    const p0 = profil([...repete(0, 4), ...repete(0.07, 2.4), ...repete(0, 2)]);
    const e = (x: number) => energieAuDessus(planifier(croyances(p0, { explosion: x })) as NonNullable<ReturnType<typeof planifier>>);
    expect(e(0.5)).toBeLessThan(0.8 * e(1));
    expect(e(0)).toBeLessThan(0.8 * e(0.5));
  });

  it('il ne se crame pas pour la suite : la côte la plus raide reçoit plus d’explosion que la douce qui la précède', () => {
    const pl = planifier(croyances(profil([...repete(0.03, 2), ...repete(0, 1.2), ...repete(0.09, 2), ...repete(0, 2)]), { explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(energieAuDessus(pl, 16, 26)).toBeGreaterThan(energieAuDessus(pl, 0, 10));
  });

  it('une descente à l’arrivée ne reçoit pas de surpuissance, le plat avant elle oui', () => {
    const p = planifier(croyances(profil([...repete(0, 10), ...repete(-0.15, 3)]), { fond: 0.9, explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    const n = p.puissance_w.length, nDesc = Math.round(3_000 / PAS);
    for (let i = n - nDesc; i < n; i++) expect(p.puissance_w[i]).toBeLessThan(60);
    expect(energieAuDessus(p, 0, n - nDesc)).toBeGreaterThan(0.5 * EFFORT.explosionMax_j);
  });

  it('même quand son fond le contraint (il économise sur le plat), il sort du seuil dans la côte, et son plan garde un prix du fond', () => {
    const p = planifier(croyances(profil([...repete(0.002, 20), ...repete(0.07, 2.4), ...repete(0, 4)]), { fond: 0.25, explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(p.prixDuFond_ratio).toBeGreaterThan(0);
    expect(energieAuDessus(p, 100, 112)).toBeGreaterThan(0.5 * EFFORT.explosionMax_j);
    expect(p.puissance_w[10]).toBeLessThan(EFFORT.seuil_w); // il économise encore ailleurs
    expect(p.fondADepenser_j).toBeLessThan((0.25 - EFFORT.margeFondArrivee_ratio) * EFFORT.fondMax_j * (1 + EFFORT.toleranceFond_ratio) + 1); // la surpuissance coûte du fond : le budget en tient compte
  });

  it('avec peu d’explosion il en dépense quand même, sans passer sous son plancher', () => {
    const pl = planifier(croyances(profil([...repete(0, 2), ...repete(0.08, 1), ...repete(0, 2)]), { explosion: 0.12 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(energieAuDessus(pl)).toBeGreaterThan(300);
    expect(Math.min(...explosionLeLongDuPlan(pl, 0.12 * EFFORT.explosionMax_j))).toBeGreaterThanOrEqual(EFFORT.plancherExplosion_ratio * EFFORT.explosionMax_j - 1e-6);
  });

  it('un coureur qui se surestime planifie plus haut, un qui se sous-estime plus bas (son seuil cru est celui qui compte)', () => {
    const p0 = profil(repete(0.01, 12));
    const avec = (seuil_w: number) => {
      const c = croyances(p0, { fond: 1, explosion: 0 });
      return planifier({ ...c, soi: { ...c.soi, seuilCru_w: seuil_w } }) as NonNullable<ReturnType<typeof planifier>>;
    };
    expect(avec(290).puissance_w[5]).toBeCloseTo(290, 6);
    expect(avec(250).puissance_w[5]).toBeCloseTo(250, 6);
    expect(avec(290).tempsRestant_s).toBeLessThan(avec(250).tempsRestant_s);
  });

  it('la lecture du plan est exacte au milieu de chaque tronçon et interpolée entre deux milieux', () => {
    const p = planifier(croyances(profil([...repete(0, 10), ...repete(0.06, 10)]), { fond: 0.12, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
    for (const i of [0, 10, 49, 50, 60, 99]) expect(puissancePlanifiee(p, (p.premierTroncon_n + i + 0.5) * PAS)).toBeCloseTo(p.puissance_w[i] as number, 9);
    const a = p.puissance_w[49] as number, b = p.puissance_w[50] as number;
    expect(Math.abs(a - b)).toBeGreaterThan(20); // un vrai saut de plat à côte
    expect(puissancePlanifiee(p, 50 * PAS)).toBeCloseTo((a + b) / 2, 9);
  });

  it('au-delà du profil connu, du plat : une arrivée crue plus loin que la vraie prolonge le plan ; plus près, le raccourcit', () => {
    const p = profil(repete(0.02, 10));
    const vraie = planifier(croyances(p)) as NonNullable<ReturnType<typeof planifier>>;
    const loin = planifier(croyances(p, { fin_m: 11_000 })) as NonNullable<ReturnType<typeof planifier>>;
    const pres = planifier(croyances(p, { fin_m: 9_000 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(loin.puissance_w.length).toBe(vraie.puissance_w.length + 5);
    expect(pres.puissance_w.length).toBe(vraie.puissance_w.length - 5);
    expect(loin.tempsRestant_s).toBeGreaterThan(vraie.tempsRestant_s);
    expect(pres.tempsRestant_s).toBeLessThan(vraie.tempsRestant_s);
  });

  it('en cours de route : le plan commence à sa position (premier tronçon, tronçon partiel), et la lecture est continue', () => {
    const p = profil(repete(0.03, 20));
    const plan = planifier(croyances(p, { position_m: 5_100 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(plan.premierTroncon_n).toBe(Math.floor(5_100 / PAS));
    expect(plan.puissance_w.length).toBe(Math.ceil((p.longueur_m - 5_000) / PAS));
    // lecture adoucie : pas de saut entre deux positions voisines
    let prec = puissancePlanifiee(plan, 5_100);
    for (let s = 5_101; s < 15_000; s += 1) { const w = puissancePlanifiee(plan, s); expect(Math.abs(w - prec)).toBeLessThan(4); prec = w; }
    expect(vitessePlanifiee(plan, 5_150)).toBe(plan.vitesse_m_s[0]);
    expect(puissanceMaxDevant(plan, 5_100, 1e9)).toBe(Math.max(...plan.puissance_w));
  });

  it('un plan de 250 km se refait en moins de 5 ms en moyenne en cours de route (UF 3b.5 : il reprend le calcul de ses plans d’avant)', () => {
    const p = profil(Array.from({ length: 1_250 }, (_, i) => 0.06 * Math.sin(i / 20)));
    let plan = planifier(croyances(p, { fond: 0.9 })); // remplit la table du profil et trouve le prix du fond
    const t0 = performance.now();
    for (let i = 1; i <= 40; i++) plan = planifier({ ...croyances(p, { fond: 0.9 - 0.004 * i, position_m: 300 * i }), instant_s: 30 * i }, plan);
    // mesuré : moins de 1 ms ; la marge couvre une machine chargée (tests en parallèle)
    expect((performance.now() - t0) / 40).toBeLessThan(5);
  });

  it('reprendre le calcul d’avant ne change rien au plan : mêmes puissances qu’un plan calculé de zéro (UF 3b.5)', () => {
    const pentes = Array.from({ length: 300 }, (_, i) => 0.05 * Math.sin(i / 9) + 0.02 * Math.sin(i / 3.7));
    const p = profil(pentes);
    let plan = planifier(croyances(p, { fond: 0.8 }));
    for (let i = 1; i <= 12; i++) {
      const c = { ...croyances(p, { fond: 0.8 - 0.03 * i, position_m: 2_350 * i }), instant_s: 30 * i };
      const repris = planifier(c, plan) as NonNullable<typeof plan>;
      const deZero = planifier({ ...c, resteAParcourir: { ...c.resteAParcourir, profil: profil(pentes) } }, plan) as NonNullable<typeof plan>; // un autre objet : rien en mémoire
      expect(repris.puissance_w).toEqual(deZero.puissance_w);
      expect(repris.prixDuFond_ratio).toBe(deZero.prixDuFond_ratio);
      expect(repris.tempsRestant_s).toBe(deZero.tempsRestant_s);
      plan = repris;
    }
  });
});

describe('UF 3.8 — Interpréter : ce qu’il croit de ce qui lui reste', () => {
  const p = profil(repete(0.01, 10));
  const percu = (s: number, reconnu: ProfilConnu | null = p): Parameters<typeof interpreter>[0] => ({
    etage: 'percu', instant_s: 3, corps: { vitesse_m_s: 8, puissanceDelivree_w: 200, fond_ratio: 0.9, explosion_ratio: 1 },
    position: { s_m: s, d_m: 0, capRelatif_rad: 0 }, distanceArrivee_m: 10_000 - s, routeDevant: [], vent: { vitesse_m_s: 0, provenance_rad: 0 }, coureursVisibles: [], parcoursReconnu: reconnu,
  });
  const memoire = (biais: number) => ({ dernierInstant_s: null, parcours: null, parcoursCru: null, routeConnue: null, biaisReste_ratio: biais, appreciationForme_ratio: 0, forme_ratio: 0, autresVus: [], chargeJambes_ratio: 0, enTeteDepuis_s: null });

  it('sans erreur : il croit ce qui reste, et se repère sur le parcours à l’odomètre', () => {
    const c = interpreter(percu(4_000), memoire(0)).sortie;
    expect(c.resteAParcourir.distance_m).toBe(6_000);
    expect(c.resteAParcourir.position_m).toBe(4_000);
    expect(c.resteAParcourir.finCrue_m).toBe(10_000);
    expect(c.resteAParcourir.profil).toBe(p);
  });
  it('avec une erreur de −10 % : il croit qu’il lui reste 10 % de moins (et le temps estimé suit) ; +20 % : 20 % de plus', () => {
    const a = interpreter(percu(4_000), memoire(-0.1)).sortie.resteAParcourir;
    expect(a.distance_m).toBeCloseTo(5_400, 9);
    expect(a.finCrue_m).toBeCloseTo(9_400, 9);
    expect(a.tempsEstime_s).toBeCloseTo(5_400 / 8, 9);
    expect(interpreter(percu(4_000), memoire(0.2)).sortie.resteAParcourir.finCrue_m).toBeCloseTo(11_200, 9);
  });
  it('sans connaissance du parcours (chantier 3 bis) : il le croit plat jusqu’à l’arrivée, il le dit, et il garde ce parcours cru (même objet ensuite) ; la mémoire est conservée', () => {
    const r = interpreter(percu(0, null), memoire(0));
    const cru = r.sortie.resteAParcourir.profil;
    expect(cru?.pente_ratio.every((x) => x === 0)).toBe(true);
    expect(cru?.longueur_m).toBe(10_000);
    expect(cru?.pas_m).toBe(EFFORT.pasTroncon_m);
    expect(r.raisons.some((x) => x.code === 'parcours_cru_plat')).toBe(true);
    expect(r.memoire.parcoursCru).toBe(cru);
    expect(r.memoire.parcours).toBeNull();
    expect(interpreter(percu(500, null), r.memoire).sortie.resteAParcourir.profil).toBe(cru);
    expect(r.memoire.biaisReste_ratio).toBe(0);
    const connu = interpreter(percu(0), memoire(-0.1));
    expect(connu.memoire.parcours).toBe(p);
    expect(connu.memoire.parcoursCru).toBeNull();
  });
  it('UF 3b.2 : le profil reconnu lui vient du Perçu ; il le garde à sa première lecture (même objet), même si le Perçu ne le donne plus ensuite', () => {
    const r = interpreter(percu(0), memoire(0));
    expect(r.memoire.parcours).toBe(p);
    expect(r.sortie.resteAParcourir.profil).toBe(p);
    const ensuite = interpreter(percu(500, null), r.memoire);
    expect(ensuite.sortie.resteAParcourir.profil).toBe(p);
    expect(ensuite.raisons.some((x) => x.code === 'reste_a_parcourir')).toBe(true);
  });
});

describe('UF 3.8 — Vouloir : il suit son plan', () => {
  const p = profil([...repete(0, 6), ...repete(0.07, 6)]);
  const depart = () => memoireInitiale(1, { biaisReste_ratio: 0, appreciationForme_ratio: 0, irregularite_ratio: 0 }).vouloir;

  it('l’objectif est « finir selon mon plan » avec la raison du plan ; la manœuvre donne la puissance du plan, trois secondes devant lui', () => {
    const c = croyances(p, { fond: 0.4, explosion: 0, position_m: 2_000, v: 9 });
    const r = vouloir(c, depart());
    expect(r.sortie.objectif.but).toBe('finir_selon_mon_plan');
    expect(r.sortie.intention.but).toBe('suivre_mon_plan');
    expect(r.sortie.manoeuvre.but).toBe('tenir_mon_plan');
    expect(r.sortie.objectif.raisons.some((x) => x.code === 'plan_effort')).toBe(true);
    const plan = r.sortie.plan as NonNullable<typeof r.sortie.plan>;
    const visee = r.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur;
    expect(visee).toBeCloseTo(puissancePlanifiee(plan, 2_000 + EFFORT.anticipationPuissance_s * 9), 6);
    expect(r.memoire.plan).toBe(plan);
  });

  it('il lit son plan trois secondes devant lui : à 20 m/s, 60 m plus loin (là où le plan passe du plat à la côte)', () => {
    const q = profil([...repete(0, 6), ...repete(0.07, 6)]);
    const c = croyances(q, { fond: 0.12, explosion: 0, position_m: 5_900, v: 20 });
    const r = vouloir(c, memoireInitiale(1, { biaisReste_ratio: 0, appreciationForme_ratio: 0, irregularite_ratio: 0 }).vouloir);
    const plan = r.sortie.plan as NonNullable<typeof r.sortie.plan>;
    const visee = r.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur as number;
    expect(Math.abs(puissancePlanifiee(plan, 5_960) - puissancePlanifiee(plan, 5_900))).toBeGreaterThan(5);
    expect(visee).toBeCloseTo(puissancePlanifiee(plan, 5_960), 6);
  });

  it('un plan trop fort pour le cadre habituel n’est pas bridé par lui : le cadre de l’objectif laisse passer la puissance la plus haute du plan (+5 %)', () => {
    const c = croyances(p, { fond: 0.9, explosion: 1, position_m: 0, v: 9 });
    const r = vouloir(c, depart());
    const max = Math.max(...(r.sortie.plan as NonNullable<typeof r.sortie.plan>).puissance_w);
    const borne = r.sortie.objectif.cadre.find((b) => b.grandeur === 'puissanceVisee_w')?.max ?? 0;
    expect(borne).toBeGreaterThanOrEqual(max * EFFORT.margePlan_ratio - 1e-9);
  });

  it('il refait son plan toutes les 30 s (même plan entre-temps, partagé), pas à chaque pas', () => {
    let m = depart();
    let premier: unknown = null;
    let refaits = 0, precedent: unknown = null;
    for (let i = 0; i < 480; i++) { // 120 s
      const r = vouloir(croyances(p, { t: i * 0.25, position_m: i * 2, fond: 0.5 }), m);
      m = r.memoire;
      if (r.sortie.plan !== precedent) refaits++;
      precedent = r.sortie.plan;
      premier ??= r.sortie.plan;
    }
    expect(refaits).toBeGreaterThanOrEqual(4);
    expect(refaits).toBeLessThanOrEqual(6); // départ, puis à 30, 60, 90 et 120 s
  });

  it('à bout de fond (moins de 5 %), il ne force plus : l’objectif passe en survie et son cadre n’est plus celui du plan', () => {
    const r = vouloir(croyances(p, { fond: 0.03, explosion: 0, position_m: 2_000, v: 5 }), depart());
    expect(r.sortie.objectif.but).toBe('finir_sans_forcer');
    const borne = r.sortie.objectif.cadre.find((b) => b.grandeur === 'puissanceVisee_w')?.max ?? Infinity;
    expect(borne).toBeLessThan(EFFORT.seuil_w);
  });

  it('sans rien à planifier (pas de parcours : il n’en a encore rien lu, ou il est arrivé) : pas de plan, il laisse rouler, sans pédaler', () => {
    const c = { ...croyances(p, { position_m: 100 }), resteAParcourir: { ...croyances(p).resteAParcourir, profil: null } };
    const r = vouloir(c, memoireInitiale(1).vouloir);
    expect(r.sortie.plan).toBeNull();
    expect(r.sortie.objectif.but).toBe('finir');
    expect(r.sortie.intention.but).toBe('laisser_rouler');
    expect(r.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur).toBe(0);
  });

  it('il ne reste pas planté : à moins de 3 m/s il pédale plus que son plan (même un plan à 0 W en « descente » moyenne)', () => {
    const desc = profil(repete(-0.15, 5));
    const plan0 = vouloir(croyances(desc, { fond: 0.5, explosion: 0, v: 10 }), memoireInitiale(1, { biaisReste_ratio: 0, appreciationForme_ratio: 0, irregularite_ratio: 0 }).vouloir);
    expect(plan0.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur).toBeLessThan(50);
    const arret = vouloir(croyances(desc, { fond: 0.5, explosion: 0, v: 0 }), memoireInitiale(1, { biaisReste_ratio: 0, appreciationForme_ratio: 0, irregularite_ratio: 0 }).vouloir);
    expect(arret.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur).toBeGreaterThan(100);
  });

  it('… mais pas dans une côte raide où son plan prévoit lui-même moins de 3 m/s : il donne la puissance de son plan, sans vider son explosion', () => {
    const raide = profil(repete(0.12, 5));
    const r = vouloir(croyances(raide, { fond: 0.5, explosion: 0, v: 2.7 }), memoireInitiale(1, { biaisReste_ratio: 0, appreciationForme_ratio: 0, irregularite_ratio: 0 }).vouloir);
    const plan = r.sortie.plan as NonNullable<typeof r.sortie.plan>;
    expect(vitessePlanifiee(plan, 0)).toBeLessThan(3);
    const visee = r.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur as number;
    expect(visee).toBeCloseTo(puissancePlanifiee(plan, EFFORT.anticipationPuissance_s * 2.7), 6);
  });
});

describe('UF 3.8 — le moteur : ce que le coureur sait au départ', () => {
  it('profil connu : la pente moyenne de chaque tronçon de l’étape, dans le monde (il lui sera exposé) ; « inconnu » : rien (il le croira plat, voir Interpréter) ; sa mémoire ne contient que ses traits propres', () => {
    const e = creerEtape(5, 'montagne', 20_000);
    const prof = reconnaitreProfil(e, PAS);
    expect(prof.pente_ratio.length).toBe(100);
    expect(prof.longueur_m).toBe(20_000);
    const k = 40;
    expect(prof.pente_ratio[k]).toBeCloseTo((e.lire((k + 1) * PAS).altitude_m - e.lire(k * PAS).altitude_m) / PAS, 12);
    expect(Math.max(...prof.pente_ratio.map(Math.abs))).toBeGreaterThan(0.03); // la montagne n'est pas plate
    const partie = (c?: ConnaissanceCoureur) => creerPartie(5, { type: 'montagne', longueur_m: 20_000 }, c);
    const mem = (c?: ConnaissanceCoureur) => partie(c).memoires['coureur']?.interpreter;
    expect(partie().monde.coureurs[0]?.parcoursReconnu?.pente_ratio).toEqual(prof.pente_ratio);
    expect(partie({ profil: 'inconnu' }).monde.coureurs[0]?.parcoursReconnu).toBeNull();
    expect(mem()?.parcours).toBeNull();
    expect(mem({ biaisReste_ratio: -0.1 })?.biaisReste_ratio).toBe(-0.1);
    expect(mem(NEUTRE)?.biaisReste_ratio).toBe(0);
  });

  it('par défaut, le coureur est parfaitement juste : aucune erreur sur sa forme ni sur le reste, effort régulier (les imperfections viendront aux chantiers 6 et 7)', () => {
    for (const g of [0, 1, 7, 42]) {
      const m = memoireInitiale(g, {});
      expect(m.interpreter.appreciationForme_ratio).toBe(0);
      expect(m.interpreter.biaisReste_ratio).toBe(0);
      expect(m.vouloir.penchant.irregularite_ratio).toBe(0);
    }
  });

  it('il planifie toujours, qu’il connaisse le profil ou non (« inconnu » : sur une étape qu’il croit plate) ; la trace porte le plan', () => {
    const avec = creerSimulation(5, { parcours: { type: 'montagne', longueur_m: 20_000 } });
    avec.avancer(5);
    const t = avec.journal.derniere('coureur');
    const volontes = t?.vouloir.produit;
    expect(volontes?.etage === 'volontes' && volontes.plan !== null).toBe(true);
    const sans = creerSimulation(5, { parcours: { type: 'montagne', longueur_m: 20_000 }, connaissance: { profil: 'inconnu' } });
    sans.avancer(5);
    const v2 = sans.journal.derniere('coureur')?.vouloir.produit;
    expect(v2?.etage === 'volontes' && v2.plan !== null).toBe(true);
    const cru = sans.journal.derniere('coureur')?.interpreter.produit;
    expect(cru?.etage === 'croyances' && cru.resteAParcourir.profil?.pente_ratio.every((x) => x === 0)).toBe(true);
  });

  it('déterministe : même graine, même plan, mêmes traces ; le plan n’est pas recopié à chaque pas (même objet entre deux recalculs)', () => {
    const jouer = () => {
      let partie = creerPartie(9, { type: 'vallonne', longueur_m: 20_000 }, { biaisReste_ratio: -0.1 });
      const plans = new Set<unknown>();
      for (let i = 0; i < 400; i++) {
        const r = pas(partie, DEPENDANCES);
        partie = r.partie;
        const v = r.traces[0]?.vouloir.produit;
        if (v?.etage === 'volontes') plans.add(v.plan);
      }
      return { plans: plans.size, json: JSON.stringify(partie.memoires['coureur']?.vouloir.plan) };
    };
    const a = jouer(), b = jouer();
    expect(a.json).toBe(b.json);
    expect(a.plans).toBeGreaterThanOrEqual(3); // 100 s : au départ puis à 30, 60 et 90 s
    expect(a.plans).toBeLessThanOrEqual(5);
  });
});

describe('UF 3.8 — sur de vraies étapes : connaître le profil rend plus rapide', () => {
  interface Fin { readonly t_s: number; readonly fond: number; readonly hors: number }
  function courir(graine: number, type: 'plaine' | 'vallonne' | 'montagne', km: number, connaissance: ConnaissanceCoureur): Fin {
    const sim = creerSimulation(graine, { capaciteJournal_n: 2, connaissance: { ...NEUTRE, ...connaissance }, parcours: { type, longueur_m: km * 1000 } });
    const L = sim.etape.longueur_m - 5;
    let hors = 0;
    for (let n = 0; n < 900_000; n++) {
      sim.avancer(1);
      const c = sim.instantane().coureurs[0];
      if (!c) break;
      if (Math.abs(c.d_m) > sim.etape.demiChaussee(c.s_m) + 1e-9) hors++;
      if (c.s_m >= L) return { t_s: sim.instantane().instant_s, fond: c.fond_ratio, hors };
    }
    return { t_s: Infinity, fond: 0, hors };
  }

  for (const g of [1, 2, 3]) {
    it(`étape vallonnée de 200 km, graine ${g} : celui qui connaît le profil termine plus vite que celui qui croit l’étape plate (de 2 % au moins), sans sortir de la chaussée et sans finir à vide`, () => {
      const connu = courir(g, 'vallonne', 200, { profil: 'complete' });
      const plat = courir(g, 'vallonne', 200, { profil: 'inconnu' });
      expect(connu.t_s).toBeLessThan(plat.t_s * 0.98);
      expect(connu.hors + plat.hors).toBe(0);
      expect(connu.fond).toBeGreaterThan(0.05);
    }, 120_000);
  }

  it('étape de montagne de 200 km, graine 3 : même ordre', () => {
    const connu = courir(3, 'montagne', 200, { profil: 'complete' });
    const plat = courir(3, 'montagne', 200, { profil: 'inconnu' });
    expect(connu.t_s).toBeLessThan(plat.t_s * 0.98);
  }, 300_000);

  it('il garde des forces avant la montée : sur 200 km de montagne la puissance réalisée est plus basse sur le plat que dans les côtes de plus de 5 %, de plus de 20 W', () => {
    const sim = creerSimulation(1, { capaciteJournal_n: 2, connaissance: NEUTRE, parcours: { type: 'montagne', longueur_m: 200_000 } });
    const plat: number[] = [], cote: number[] = [];
    for (let n = 0; n < 40_000; n++) { // les 10 000 premières secondes
      sim.avancer(1);
      const c = sim.instantane().coureurs[0];
      if (!c || c.vitesse_m_s < 3) continue;
      const g = sim.etape.lire(c.s_m).pente_ratio;
      if (Math.abs(g) < 0.015) plat.push(c.puissance_w); else if (g > 0.05) cote.push(c.puissance_w);
    }
    expect(plat.length).toBeGreaterThan(500);
    expect(cote.length).toBeGreaterThan(500);
    expect(moyenne(cote) - moyenne(plat)).toBeGreaterThan(20);
  }, 120_000);

  it('il donne tout ce qu’il peut : sur 60 km de plaine, il sort du seuil réel en cours de route et arrive avec son explosion vidée (pas son fond : il ne tient pas plus que son seuil)', () => {
    const sim = creerSimulation(1, { capaciteJournal_n: 2, connaissance: NEUTRE, parcours: { type: 'plaine', longueur_m: 60_000 } });
    const L = sim.etape.longueur_m - 5;
    let audessus = 0, n = 0, expl = 1, fond = 1;
    for (;;) {
      sim.avancer(1);
      const c = sim.instantane().coureurs[0];
      if (!c) break;
      n++; if (c.puissance_w > c.seuil_w + 5) audessus++;
      expl = c.explosion_ratio; fond = c.fond_ratio;
      if (c.s_m >= L) break;
    }
    expect(audessus / n).toBeGreaterThan(0.04);
    expect(expl).toBeLessThan(0.2);
    expect(fond).toBeGreaterThan(0.4);
  }, 120_000);

  it('les coureurs ne finissent pas tous pareil : à 150 km vallonnés, celui qui se surestime de 8 % arrive plus à bout (fond et explosion consommés), celui qui s’estime 8 % de moins avec plus de fond et plus lentement', () => {
    const fin = (app: number) => courir(2, 'vallonne', 150, { appreciationForme_ratio: app });
    const fort = fin(0.08), juste = fin(0), faible = fin(-0.08);
    expect(faible.t_s).toBeGreaterThan(juste.t_s * 1.01);
    expect(faible.fond).toBeGreaterThan(juste.fond + 0.03);
    expect(fort.fond).toBeLessThanOrEqual(juste.fond + 0.005);
  }, 300_000);

  // deux courses de 200 km : on les fait une fois chacune, dans deux tests séparés (une course de 10 s monopolise le processus du test)
  const cache = new Map<string, Fin>();
  const course200 = (b: number): Fin => { const k = String(b); let f = cache.get(k); if (!f) { f = courir(3, 'vallonne', 200, { biaisReste_ratio: b }); cache.set(k, f); } return f; };
  it('sur 200 km vallonnés (graine 3), sans erreur d’estimation il termine sans sortie de chaussée, en ayant dépensé son fond jusqu’à la marge qu’il se donne (moins de 15 % restants)', () => {
    expect(Number.isFinite(course200(0).t_s)).toBe(true);
    expect(course200(0).hors).toBe(0);
    expect(course200(0).fond).toBeLessThan(0.15);
  }, 120_000);
  it('une erreur d’estimation volontaire rend la fin plus dure : croire qu’il reste 30 % de moins fait perdre plus de 1 % de temps (il réévalue son reste en route : l’erreur se corrige en partie)', () => {
    expect(course200(-0.3).t_s).toBeGreaterThan(course200(0).t_s * 1.01);
    expect(course200(-0.3).hors).toBe(0);
  }, 120_000);
});
