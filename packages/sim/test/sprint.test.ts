import { describe, expect, it } from 'vitest';
import type { Croyances, PlanEffort } from '../src/contrats/index.ts';
import { SPRINT } from '../src/esprit/parametres.ts';
import { evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { bienPlace, puissanceSprint_w } from '../src/esprit/vouloir/niveaux.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, profilsMeles } from '../src/moteur/index.ts';

// UF 6.15 — Être bien placé, et le sprint final : celui que son profil y porte remonte dans son groupe pour une raison qu'il nomme (une côte qui vient,
// le sprint), et le paie en watts ; à 250 m de la ligne, il lance le sprint, de quoi vider sa force sur la ligne, jusqu'à sa pointe.

describe('UF 6.15 — le sprint final', () => {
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
  const a = (reste_m: number, force_ratio = c.soi.forceEstimee_ratio): Croyances => ({
    ...c, resteAParcourir: { ...c.resteAParcourir, distance_m: reste_m }, soi: { ...c.soi, forceEstimee_ratio: force_ratio },
  });
  const decide = (x: Croyances, ponderations: Record<string, number>) => evaluerIntention(x, [], 'echeance', null, plan, null, null, ponderations);

  it('à portée de la ligne, celui qui veut gagner le sprint le lance, et le dit ; plus loin, c’est trop tôt ; sans envie (son profil), il n’y pense pas', () => {
    const v = decide(a(SPRINT.lancement_m - 50), { sprint: 1 });
    expect(v.but).toBe('sprinter');
    expect(v.raisons.map((r) => r.explication).join(' ')).toMatch(/Je lance le sprint : la ligne est à 200 m/);
    expect(v.arbitrage?.retenu.notes.find((n) => n.nom === 'gagner le sprint')?.note_ratio).toBe(1);
    // (dans son dernier kilomètre, il se le demande chaque seconde)
    expect(v.echeance_s).toBe(c.instant_s + SPRINT.reevaluation_s);
    const tot = decide(a(SPRINT.lancement_m + 200), { sprint: 1 });
    expect(tot.but).not.toBe('sprinter');
    expect(tot.arbitrage?.ecartes?.find((e) => e.choix === 'lancer le sprint')?.raison.code).toBe('trop_loin');
    const sans = decide(a(SPRINT.lancement_m - 50), {});
    expect(sans.but).not.toBe('sprinter');
    expect(sans.arbitrage?.ecartes?.some((e) => e.choix === 'lancer le sprint')).toBe(false);
  });

  it('(UF 6.16) à portée de victoire seulement : s’il voit devant lui, hors de son groupe, un coureur trop loin pour être repris, il ne lance pas, et dit pourquoi', () => {
    const reste_m = SPRINT.lancement_m - 50;
    // (UF 6.17) il le sait par la course en direct : un groupe d'un coureur devant le sien
    const avec = (ecart_m: number): Croyances => ({
      ...a(reste_m),
      autres: [...c.autres, { ...(c.autres[0] as Croyances['autres'][number]), id: 'echappe', ecartDevant_m: ecart_m }],
      course: { groupes: [{ membres: ['echappe'], ecart_m, ecart_s: ecart_m / 15, vitesse_m_s: 15 }, { membres: ['coureur', ...c.autres.map((x) => x.id)], ecart_m: 0, ecart_s: 0, vitesse_m_s: 12 }], groupesDevant_n: 1, devant_n: 1, derriere_n: 0 },
    });
    const loin = decide(avec(reste_m * SPRINT.portee_ratio + 20), { sprint: 1 });
    expect(loin.but).not.toBe('sprinter');
    const e = loin.arbitrage?.ecartes?.find((x) => x.choix === 'lancer le sprint');
    expect(e?.raison.code).toBe('hors_de_portee');
    expect(e?.raison.explication).toMatch(/echappe est \d+ m devant moi.*je ne peux plus gagner/);
    // à portée (un écart que le sprint peut combler), il lance
    expect(decide(avec(reste_m * SPRINT.portee_ratio - 10), { sprint: 1 }).but).toBe('sprinter');
  });

  it('sa puissance au sprint : de quoi vider sa force sur la ligne, de plus en plus fort à mesure qu’elle approche, jamais plus que sa pointe', () => {
    const loin = puissanceSprint_w(a(250, 0.5)), pres = puissanceSprint_w(a(100, 0.5)), vide = puissanceSprint_w(a(250, 0.05));
    expect(pres).toBeGreaterThan(loin);
    expect(loin).toBeGreaterThan(vide);
    expect(vide).toBeLessThan(c.soi.seuilCru_w * 1.5);
    expect(puissanceSprint_w(a(5, 1))).toBeCloseTo(c.soi.puissanceMaxCrue_w as number, 6);
  });

  it('être bien placé : le sprinteur y pense dans ses derniers kilomètres, de plus en plus ; le polyvalent, jamais', () => {
    const loin = bienPlace(a(5_000), 'sprinteur'), approche = bienPlace(a(2_000), 'sprinteur'), pres = bienPlace(a(600), 'sprinteur');
    expect(loin).toBeNull();
    expect(approche?.raison).toBe('pour le sprint');
    expect(pres?.poids).toBeGreaterThan(approche?.poids as number);
    expect(bienPlace(a(600), undefined)).toBeNull();
    expect(bienPlace(a(600), 'polyvalent')).toBeNull();
    // (UF 6.16 : le polyvalent sprinte, comme tous ceux qui sont à portée de victoire, mais ne remonte pas pour cela)
  });

  it('en course, profils mêlés : ceux qui le veulent lancent le sprint et appuient bien au-dessus de leur seuil dans les derniers mètres', () => {
    const n = 8, L = 8_000;
    let q = creerPartie(3, { type: 'plaine', longueur_m: L }, {}, { paquet_n: n, formes: formesTirees(3, n, 0.08), profils: profilsMeles(n) });
    const sprinte = new Set<string>();
    let pointe_w = 0;
    while (q.monde.coureurs.some((x) => x.arrivee_s === null) && q.monde.instant_s < 3_000) {
      q = pas(q, DEPENDANCES).partie;
      for (const x of q.monde.coureurs) {
        if (x.arrivee_s !== null || L - x.position.s_m > SPRINT.lancement_m) continue;
        if (q.memoires[x.id]?.vouloir.courantes?.intention.but === 'sprinter') sprinte.add(x.id);
        pointe_w = Math.max(pointe_w, x.puissanceDelivree_w);
      }
    }
    expect(sprinte.size).toBeGreaterThanOrEqual(3);
    expect(pointe_w).toBeGreaterThan(800);
  }, 60_000);
});
