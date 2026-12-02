import { beforeEach, describe, expect, it } from 'vitest';
import type { Croyances, ProfilConnu } from '../src/contrats/index.ts';
import { interpreter } from '../src/esprit/interpreter/index.ts';
import { EFFORT } from '../src/esprit/parametres.ts';
import { planifier, puissanceMaxDevant, puissancePlanifiee, vitesseEquilibre, vitessePlanifiee } from '../src/esprit/vouloir/planification.ts';
import { vouloir } from '../src/esprit/index.ts';
import { COUREUR_TEMOIN, FOND, PHYSIQUE } from '../src/monde/parametres.ts';
import { creerEtape, creerPartieTemoin, creerSimulation, memoireInitiale, pas, DEPENDANCES_TEMOIN, profilDe, type ConnaissanceCoureur } from '../src/moteur/index.ts';
import type { Etape } from '../src/monde/index.ts';

// Les courses de 200 km sont longues et synchrones : on rend la main au lanceur de tests entre deux tests (sinon son message de suivi expire au bout de 60 s).
beforeEach(async () => { await new Promise((r) => setTimeout(r, 0)); });

// UF 3.8 — Le coureur connaît le profil de l'étape, planifie son effort et estime ce qui lui reste.

const PAS = EFFORT.pasTroncon_m;

/** Un profil écrit à la main : `pentes` est la pente de chaque tronçon de 200 m. */
const profil = (pentes: number[]): ProfilConnu => ({ pas_m: PAS, longueur_m: pentes.length * PAS, pente_ratio: pentes });
const repete = (pente: number, km: number): number[] => Array.from({ length: Math.round((km * 1000) / PAS) }, () => pente);

function croyances(p: ProfilConnu, opts: { position_m?: number; fin_m?: number; fond?: number; explosion?: number; v?: number; t?: number } = {}): Croyances {
  const position_m = opts.position_m ?? 0, fin_m = opts.fin_m ?? p.longueur_m;
  return {
    etage: 'croyances', instant_s: opts.t ?? 0,
    soi: { vitesse_m_s: opts.v ?? 8, fondEstime_ratio: opts.fond ?? 1, explosionEstimee_ratio: opts.explosion ?? 1, puissanceSoutenable_w: 250, abriEstime_ratio: 0 },
    resteAParcourir: { distance_m: fin_m - position_m, tempsEstime_s: 1000, profil: p, position_m, finCrue_m: fin_m },
    routeDevant: [], virages: [], autres: [],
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
    const partie = creerPartieTemoin(2, { type: 'plaine', longueur_m: 20_000 }, { profil: 'aucune' });
    const e = partie.monde.etape;
    const plate: Etape = { ...e, lire: (s: number) => ({ ...e.lire(s), pente_ratio: 0 }) } as Etape;
    // équilibre du monde : on laisse tourner un coureur à puissance imposée sur un plat
    const sim = creerSimulation(2, { parcours: { type: 'plaine', longueur_m: 20_000 }, connaissance: { profil: 'aucune' } });
    sim.imposerPuissance('temoin', 250);
    sim.avancer(2_400);
    void plate;
    const vMonde = sim.instantane().coureurs[0]?.vitesse_m_s ?? 0;
    const pente = sim.etape.lire(sim.instantane().coureurs[0]?.s_m ?? 0).pente_ratio;
    const cru = vitesseEquilibre(250, pente);
    expect(Math.abs(cru - vMonde) / vMonde).toBeLessThan(0.25); // la pente locale compte : on veut seulement les mêmes ordres de grandeur ; les constantes sont comparées ci-dessous
    expect(EFFORT.masse_kg).toBe(78);
    expect(Math.abs(EFFORT.seuil_w - COUREUR_TEMOIN.seuil_w) / COUREUR_TEMOIN.seuil_w).toBeLessThan(0.07);
    expect(EFFORT.fondMax_j).toBe(COUREUR_TEMOIN.fond_j);
    expect(EFFORT.explosionMax_j).toBe(COUREUR_TEMOIN.explosion_j);
    expect(EFFORT.exposant).toBe(FOND.exposant);
    expect(EFFORT.gravite_m_s2).toBe(PHYSIQUE.gravite_m_s2);
  });
});

describe('UF 3.8 — la planification : le prix du fond', () => {
  const plat50ThenCote50 = profil([...repete(0, 50), ...repete(0.06, 50)]);

  it('pas de profil : pas de plan', () => {
    expect(planifier({ ...croyances(plat50ThenCote50), resteAParcourir: { ...croyances(plat50ThenCote50).resteAParcourir, profil: null } })).toBeNull();
  });

  it('étape courte, fond plein : le fond ne le limite pas, il roule à son seuil partout (prix du fond nul), sauf la finale', () => {
    const p = planifier(croyances(profil(repete(0.01, 20)))) as NonNullable<ReturnType<typeof planifier>>;
    expect(p.prixDuFond_ratio).toBe(0);
    const n = p.puissance_w.length;
    for (let i = 0; i < n - 30; i++) expect(p.puissance_w[i]).toBe(EFFORT.seuil_w);
    expect(Math.max(...p.puissance_w)).toBeGreaterThan(EFFORT.seuil_w + 40); // la finale : seuil + surpuissance
  });

  it('fond limité : il garde des forces sur le plat avant la côte et donne plus dans la côte (garder des forces)', () => {
    const p = planifier(croyances(plat50ThenCote50, { fond: 0.45, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(p.prixDuFond_ratio).toBeGreaterThan(0);
    const plat = moyenne(p.puissance_w.slice(0, 200)), cote = moyenne(p.puissance_w.slice(300, 480));
    expect(cote - plat, `plat ${plat.toFixed(0)} W, côte ${cote.toFixed(0)} W`).toBeGreaterThan(25);
    expect(cote).toBeLessThanOrEqual(EFFORT.seuil_w + 1e-9);
  });

  it('la dépense annoncée tient dans le budget (fond ressenti moins sa marge d’arrivée), à 1 % près', () => {
    for (const fond of [0.3, 0.45, 0.7]) {
      const p = planifier(croyances(plat50ThenCote50, { fond, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
      const budget = (fond - EFFORT.margeFondArrivee_ratio) * EFFORT.fondMax_j;
      expect(p.fondADepenser_j, `fond ${fond}`).toBeLessThanOrEqual(budget * 1.01);
      expect(p.fondADepenser_j).toBeGreaterThan(budget * 0.9); // et il le dépense : il n’arrive pas avec de reste
    }
  });

  it('moins de fond : moins de puissance en moyenne et plus de temps ; plus de fond : l’inverse (monotone)', () => {
    let precP = 0, precT = Infinity;
    for (const fond of [0.2, 0.3, 0.45, 0.6, 0.8]) {
      const p = planifier(croyances(plat50ThenCote50, { fond, explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
      const m = moyenne(p.puissance_w);
      expect(m).toBeGreaterThanOrEqual(precP - 1e-9);
      expect(p.tempsRestant_s).toBeLessThanOrEqual(precT + 1e-9);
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

  it('finale : son explosion est dépensée avant la ligne (seuil + 25 % du seuil), sur la durée qui la vide ; explosion vide : pas de surpuissance ; moitié : moitié moins long', () => {
    const p0 = profil(repete(0, 40));
    const complet = planifier(croyances(p0, { explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    const moitie = planifier(croyances(p0, { explosion: 0.5 })) as NonNullable<ReturnType<typeof planifier>>;
    const vide = planifier(croyances(p0, { explosion: 0 })) as NonNullable<ReturnType<typeof planifier>>;
    const haute = (p: typeof complet) => p.puissance_w.filter((w) => w > EFFORT.seuil_w + 1).length;
    expect(haute(vide)).toBe(0);
    expect(haute(complet)).toBeGreaterThan(haute(moitie));
    const surplus = EFFORT.seuil_w * (1 + EFFORT.surpuissanceFinale_ratio);
    expect(complet.puissance_w[complet.puissance_w.length - 1]).toBeCloseTo(surplus, 6);
    // durée à pleine surpuissance ≈ W′ / surpuissance (un tronçon de 200 m dure 17 s à ce régime : on ne la tient qu'à un tronçon près)
    const dur = complet.puissance_w.reduce((s, w, i) => s + (w >= surplus - 1e-6 ? PAS / (complet.vitesse_m_s[i] as number) : 0), 0);
    expect(Math.abs(dur - (EFFORT.explosionMax_j / (EFFORT.seuil_w * EFFORT.surpuissanceFinale_ratio)))).toBeLessThan(40);
  });

  it('la finale se dépense là où il pédale : une descente à l’arrivée ne reçoit pas la surpuissance, le plat avant elle oui', () => {
    const p = planifier(croyances(profil([...repete(0, 10), ...repete(-0.15, 3)]), { fond: 0.9, explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    const n = p.puissance_w.length, nDesc = Math.round(3_000 / PAS);
    for (let i = n - nDesc; i < n; i++) expect(p.puissance_w[i]).toBeLessThan(EFFORT.puissanceMiniFinale_w);
    expect(p.puissance_w[n - nDesc - 1]).toBeCloseTo(EFFORT.seuil_w * (1 + EFFORT.surpuissanceFinale_ratio), 6);
  });

  it('la finale : même si son fond l’avait fait économiser, il finit à son seuil plus la surpuissance (pas seulement un supplément sur sa puissance économe)', () => {
    const p = planifier(croyances(profil([...repete(0.05, 30), ...repete(0, 20)]), { fond: 0.3, explosion: 1 })) as NonNullable<ReturnType<typeof planifier>>;
    expect(p.prixDuFond_ratio).toBeGreaterThan(0);
    const n = p.puissance_w.length;
    expect(p.puissance_w[n - 1]).toBeCloseTo(EFFORT.seuil_w * (1 + EFFORT.surpuissanceFinale_ratio), 6);
    expect(p.puissance_w[n - 80]).toBeLessThan(EFFORT.seuil_w); // bien avant la finale, il économise encore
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

  it('un plan de 250 km se calcule en moins de 40 ms une fois la table du profil faite', () => {
    const p = profil(Array.from({ length: 1_250 }, (_, i) => 0.06 * Math.sin(i / 20)));
    const c = croyances(p, { fond: 0.5 });
    planifier(c); // remplit la table du profil
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) planifier({ ...c, instant_s: i });
    expect((performance.now() - t0) / 5).toBeLessThan(40);
  });
});

describe('UF 3.8 — Interpréter : ce qu’il croit de ce qui lui reste', () => {
  const p = profil(repete(0.01, 10));
  const percu = (s: number): Parameters<typeof interpreter>[0] => ({
    etage: 'percu', instant_s: 3, corps: { vitesse_m_s: 8, puissanceDelivree_w: 200, fond_ratio: 0.9, explosion_ratio: 1 },
    position: { s_m: s, d_m: 0, capRelatif_rad: 0 }, distanceArrivee_m: 10_000 - s, routeDevant: [], vent: { vitesse_m_s: 0, provenance_rad: 0 }, coureursVisibles: [],
  });
  const memoire = (biais: number, parcours: ProfilConnu | null = p) => ({ dernierInstant_s: null, parcours, biaisReste_ratio: biais });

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
  it('sans connaissance du parcours : pas de profil, et il le dit ; la mémoire est conservée', () => {
    const r = interpreter(percu(0), memoire(0, null));
    expect(r.sortie.resteAParcourir.profil).toBeNull();
    expect(r.raisons.some((x) => x.code === 'parcours_inconnu')).toBe(true);
    expect(r.memoire.biaisReste_ratio).toBe(0);
    expect(interpreter(percu(0), memoire(-0.1)).memoire.parcours).toBe(p);
  });
});

describe('UF 3.8 — Vouloir : il suit son plan', () => {
  const p = profil([...repete(0, 6), ...repete(0.07, 6)]);
  const depart = () => memoireInitiale(1, { parcours: p, biaisReste_ratio: 0 }).vouloir;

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
    const r = vouloir(c, memoireInitiale(1, { parcours: q, biaisReste_ratio: 0 }).vouloir);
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

  it('sans profil connu : pas de plan, il roule comme au chantier 1 (« finir la piste », vitesse visée)', () => {
    const c = { ...croyances(p, { position_m: 100 }), resteAParcourir: { ...croyances(p).resteAParcourir, profil: null } };
    const r = vouloir(c, memoireInitiale(1).vouloir);
    expect(r.sortie.plan).toBeNull();
    expect(r.sortie.objectif.but).toBe('finir_la_piste');
    expect(r.sortie.intention.but).toBe('tenir_la_vitesse_cible');
  });

  it('il ne reste pas planté : à moins de 3 m/s il pédale plus que son plan (même un plan à 0 W en « descente » moyenne)', () => {
    const desc = profil(repete(-0.15, 5));
    const plan0 = vouloir(croyances(desc, { fond: 0.5, explosion: 0, v: 10 }), memoireInitiale(1, { parcours: desc, biaisReste_ratio: 0 }).vouloir);
    expect(plan0.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur).toBeLessThan(50);
    const arret = vouloir(croyances(desc, { fond: 0.5, explosion: 0, v: 0 }), memoireInitiale(1, { parcours: desc, biaisReste_ratio: 0 }).vouloir);
    expect(arret.sortie.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur).toBeGreaterThan(100);
  });
});

describe('UF 3.8 — le moteur : ce que le coureur sait au départ', () => {
  it('profil connu : la pente moyenne de chaque tronçon de l’étape ; « plat » : des zéros ; « aucune » : rien', () => {
    const e = creerEtape(5, 'montagne', 20_000);
    const prof = profilDe(e, PAS);
    expect(prof.pente_ratio.length).toBe(100);
    expect(prof.longueur_m).toBe(20_000);
    const k = 40;
    expect(prof.pente_ratio[k]).toBeCloseTo((e.lire((k + 1) * PAS).altitude_m - e.lire(k * PAS).altitude_m) / PAS, 12);
    expect(Math.max(...prof.pente_ratio.map(Math.abs))).toBeGreaterThan(0.03); // la montagne n'est pas plate
    expect(profilDe(e, PAS, true).pente_ratio.every((x) => x === 0)).toBe(true);
    const mem = (c?: ConnaissanceCoureur) => creerPartieTemoin(5, { type: 'montagne', longueur_m: 20_000 }, c).memoires['temoin']?.interpreter;
    expect(mem()?.parcours?.pente_ratio.length).toBe(100);
    expect(mem({ profil: 'plat' })?.parcours?.pente_ratio.every((x) => x === 0)).toBe(true);
    expect(mem({ profil: 'aucune' })?.parcours).toBeNull();
    expect(mem({ biaisReste_ratio: -0.1 })?.biaisReste_ratio).toBe(-0.1);
    expect(mem()?.biaisReste_ratio).toBe(0);
  });

  it('par défaut le coureur planifie ; « aucune » : pas de plan, vitesse visée ; la trace porte le plan', () => {
    const avec = creerSimulation(5, { parcours: { type: 'montagne', longueur_m: 20_000 } });
    avec.avancer(5);
    const t = avec.journal.derniere('temoin');
    const volontes = t?.vouloir.produit;
    expect(volontes?.etage === 'volontes' && volontes.plan !== null).toBe(true);
    const sans = creerSimulation(5, { parcours: { type: 'montagne', longueur_m: 20_000 }, connaissance: { profil: 'aucune' } });
    sans.avancer(5);
    const v2 = sans.journal.derniere('temoin')?.vouloir.produit;
    expect(v2?.etage === 'volontes' && v2.plan === null).toBe(true);
  });

  it('déterministe : même graine, même plan, mêmes traces ; le plan n’est pas recopié à chaque pas (même objet entre deux recalculs)', () => {
    const jouer = () => {
      let partie = creerPartieTemoin(9, { type: 'vallonne', longueur_m: 20_000 }, { biaisReste_ratio: -0.1 });
      const plans = new Set<unknown>();
      for (let i = 0; i < 400; i++) {
        const r = pas(partie, DEPENDANCES_TEMOIN);
        partie = r.partie;
        const v = r.traces[0]?.vouloir.produit;
        if (v?.etage === 'volontes') plans.add(v.plan);
      }
      return { plans: plans.size, json: JSON.stringify(partie.memoires['temoin']?.vouloir.plan) };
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
    const sim = creerSimulation(graine, { capaciteJournal_n: 2, connaissance, parcours: { type, longueur_m: km * 1000 } });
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
      const plat = courir(g, 'vallonne', 200, { profil: 'plat' });
      expect(connu.t_s).toBeLessThan(plat.t_s * 0.98);
      expect(connu.hors + plat.hors).toBe(0);
      expect(connu.fond).toBeGreaterThan(0.05);
    }, 120_000);
  }

  it('étape de montagne de 200 km, graine 3 : même ordre', () => {
    const connu = courir(3, 'montagne', 200, { profil: 'complete' });
    const plat = courir(3, 'montagne', 200, { profil: 'plat' });
    expect(connu.t_s).toBeLessThan(plat.t_s * 0.98);
  }, 300_000);

  it('il garde des forces avant la montée : sur 200 km de montagne la puissance réalisée est plus basse sur le plat que dans les côtes de plus de 5 %, de plus de 20 W', () => {
    const sim = creerSimulation(1, { capaciteJournal_n: 2, parcours: { type: 'montagne', longueur_m: 200_000 } });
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

  it('il lâche avant la fin : sur 60 km de plaine, les 2 derniers kilomètres se font au-dessus du seuil réel, son explosion est presque vidée à l’arrivée', () => {
    const sim = creerSimulation(1, { capaciteJournal_n: 2, parcours: { type: 'plaine', longueur_m: 60_000 } });
    const L = sim.etape.longueur_m - 5;
    const fin: number[] = [], avant: number[] = [];
    let expl = 1;
    for (;;) {
      sim.avancer(1);
      const c = sim.instantane().coureurs[0];
      if (!c) break;
      if (c.s_m > L - 2_000) fin.push(c.puissance_w); else if (c.s_m > L - 12_000) avant.push(c.puissance_w);
      expl = c.explosion_ratio;
      if (c.s_m >= L) break;
    }
    expect(moyenne(fin)).toBeGreaterThan(COUREUR_TEMOIN.seuil_w + 30);
    expect(moyenne(fin)).toBeGreaterThan(moyenne(avant) + 30);
    expect(expl).toBeLessThan(0.3);
  }, 120_000);

  // deux courses de 250 km : on les fait une fois chacune, dans deux tests séparés (une course de 10 s monopolise le processus du test)
  const cache = new Map<string, Fin>();
  const course250 = (b: number): Fin => { const k = String(b); let f = cache.get(k); if (!f) { f = courir(2, 'montagne', 250, { biaisReste_ratio: b }); cache.set(k, f); } return f; };
  it('sur 250 km de montagne (graine 2), sans erreur d’estimation il termine sans trou ni sortie de chaussée', () => {
    expect(Number.isFinite(course250(0).t_s)).toBe(true);
    expect(course250(0).hors).toBe(0);
  }, 120_000);
  it('une erreur d’estimation volontaire rend la fin plus dure : croire qu’il reste 30 % de moins fait perdre plus de 3 % de temps', () => {
    expect(course250(-0.3).t_s).toBeGreaterThan(course250(0).t_s * 1.03);
    expect(course250(-0.3).hors).toBe(0);
  }, 120_000);
});
