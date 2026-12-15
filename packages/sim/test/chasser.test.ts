import { describe, expect, it } from 'vitest';
import type { Croyances, EstimationAutre, PlanEffort } from '../src/contrats/index.ts';
import { CHASSE } from '../src/esprit/parametres.ts';
import { evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { puissanceDuTour_w, relayeurs_n, tourTenable_ratio } from '../src/esprit/vouloir/relais.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.18 — Rattraper ceux de devant : il connaît la course (UF 6.17) ; un groupe devant le sien, d'autant plus pressé de le reprendre que la ligne
// approche et que l'écart est grand, et qu'il le croit dangereux, il collabore à plus que son plan pour le reprendre ; trop loin, il y renonce.

describe('UF 6.18 — rattraper ceux de devant', () => {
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
  const membres = ['coureur', ...(c.groupe?.membres ?? [])];
  // deux échappés devant, à `ecart_m`, la ligne à `reste_m` ; ce qu'il croit d'eux
  const devant = (ecart_m: number, reste_m: number, verdict: EstimationAutre['verdict'] = 'egal'): Croyances => ({
    ...c,
    resteAParcourir: { ...c.resteAParcourir, distance_m: reste_m },
    course: {
      groupes: [{ membres: ['e1', 'e2'], ecart_m, ecart_s: ecart_m / 12, vitesse_m_s: 12 }, { membres, ecart_m: 0, ecart_s: 0, vitesse_m_s: 12 }],
      groupesDevant_n: 1, devant_n: 2, derriere_n: 0,
    },
    lecture: [...(c.lecture ?? []), ...['e1', 'e2'].map((id) => ({ ...((c.lecture ?? [])[0] as EstimationAutre), id, verdict, confiance_ratio: 1 }))],
  });
  const decide = (x: Croyances, ponderations: Record<string, number>) => evaluerIntention(x, [], 'echeance', null, plan, null, null, ponderations);
  const urgence = (x: Croyances): number => decide(x, { chasse: 1 }).arbitrage?.retenu.notes.find((n) => n.nom === 'reprendre ceux de devant')?.note_ratio
    ?? (decide(x, { chasse: 1 }).arbitrage?.autre?.notes.find((n) => n.nom === 'reprendre ceux de devant')?.note_ratio as number);

  it('à 1 min 30, à 25 km de la ligne : il chasse, et dit pourquoi ; à 20 s, il n’est pas pressé', () => {
    const v = decide(devant(1_100, 25_000), { chasse: 1 });
    expect(v.but).toBe('chasser');
    expect(v.raisons.map((r) => r.explication).join(' ')).toMatch(/Je roule pour reprendre ceux de devant : e1 et e2 sont à 1 min 32 devant, à 23,9 km de la ligne ; .* il nous faut [\d,]+ % de vitesse de plus qu'eux\. Je collabore à 110 % de mon plan/);
    expect(v.cadre.find((b) => b.grandeur === 'puissanceVisee_w')?.max).toBeGreaterThan(0);
    expect(decide(devant(240, 25_000), { chasse: 1 }).but).not.toBe('chasser');
  });

  it('l’urgence : plus l’écart est grand, plus la ligne est proche, plus il presse ; s’il les croit plus faibles, moitié moins', () => {
    expect(urgence(devant(600, 25_000))).toBeLessThan(urgence(devant(600, 10_000)));
    expect(urgence(devant(300, 25_000))).toBeLessThan(urgence(devant(600, 25_000)));
    expect(urgence(devant(600, 10_000, 'plus_faible'))).toBeCloseTo(urgence(devant(600, 10_000)) * CHASSE.dangerFaible_ratio, 9);
  });

  it('trop loin, il y renonce, et le dit ; personne devant, sans force, ou sans envie (son profil) : il ne chasse pas', () => {
    const loin = decide(devant(2_000, 6_000), { chasse: 1 });
    expect(loin.but).not.toBe('chasser');
    expect(loin.arbitrage?.ecartes?.find((e) => e.choix === 'rouler pour reprendre ceux de devant')?.raison.explication).toMatch(/on ne les reprendra pas/);
    const personne = decide(c, { chasse: 1 });
    expect(personne.arbitrage?.ecartes?.find((e) => e.choix === 'rouler pour reprendre ceux de devant')?.raison.code).toBe('personne_devant');
    const vide = devant(1_100, 25_000);
    expect(decide({ ...vide, soi: { ...vide.soi, forceEstimee_ratio: 0.2 } }, { chasse: 1 }).but).not.toBe('chasser');
    expect(decide(devant(1_100, 25_000), {}).arbitrage?.ecartes?.some((e) => e.choix === 'rouler pour reprendre ceux de devant')).toBe(false);
  });
});

// UF 6.19 — L'intensité du relais : un relais reste un relais ; c'est son intensité qui change selon ce qu'il veut. En chasse, plus ils sont à
// relayer, plus il se repose entre deux tours, plus ses tours sont appuyés.
describe('UF 6.19 — l’intensité du relais', () => {
  it('le tour tenable : 100 % seul, plus à mesure qu’ils sont nombreux et qu’il a vidé sa force', () => {
    expect(tourTenable_ratio(1, 0.5)).toBe(1);
    const n = [2, 4, 8, 14].map((k) => tourTenable_ratio(k, 0.5));
    for (let i = 1; i < n.length; i++) expect(n[i]).toBeGreaterThan(n[i - 1] as number);
    expect(tourTenable_ratio(8, 0.2)).toBeLessThan(tourTenable_ratio(8, 0.6));
  });

  it('en collaborant, son tour ne dépend pas du nombre ; en chasse, il appuie plus à huit qu’à deux, jusqu’à son plafond', () => {
    let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000 }, {}, { paquet_n: 6, formes: formesTirees(1, 6) });
    let c0: Croyances | undefined;
    while (p.monde.instant_s < 60) {
      const r = pas(p, DEPENDANCES);
      p = r.partie;
      c0 = r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.produit as unknown as Croyances;
    }
    const c = c0 as Croyances;
    const base = (c.lecture ?? [])[0] as EstimationAutre;
    const avec = (k: number): Croyances => {
      const ids = Array.from({ length: k - 1 }, (_, i) => `r${i}`);
      return {
        ...c,
        soi: { ...c.soi, forceEstimee_ratio: 0.6 },
        groupe: { ...(c.groupe as NonNullable<Croyances['groupe']>), membres: ids },
        lecture: ids.map((id) => ({ ...base, id, partage: { tete_s: 120, groupe_s: 600 } })),
      };
    };
    expect(relayeurs_n(avec(8))).toBe(8);
    expect(puissanceDuTour_w(avec(2), 'collaborer')).toBeCloseTo(puissanceDuTour_w(avec(8), 'collaborer'), 9);
    expect(puissanceDuTour_w(avec(8), 'chasser')).toBeGreaterThan(puissanceDuTour_w(avec(2), 'chasser') + 20);
    expect(puissanceDuTour_w(avec(40), 'chasser')).toBeLessThanOrEqual(CHASSE.tourMax_ratio * c.soi.seuilCru_w + 1e-9);
  });
});
