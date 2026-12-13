import { describe, expect, it } from 'vitest';
import type { Croyances, CroyanceAutre, ProfilConnu } from '../src/contrats/index.ts';
import { EFFORT, INTENTION } from '../src/esprit/parametres.ts';
import { evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { planifier } from '../src/esprit/vouloir/planification.ts';
import { creerPartie, DEPENDANCES, pas, type Partie } from '../src/moteur/index.ts';

// UF 6.3 — le plan qui sait qu'il sera abrité : il se souvient de l'abri qu'il a eu ; s'il reste dans le groupe, son Intention compte dessus, l'allure de son
// plan (à la même puissance) est plus vive que seul, et quand il mène, il la tient jusqu'à son seuil. Mesure complète hors de `npm test` : `tools/mesure-plan-abrite.mjs`.

const PAS = EFFORT.pasTroncon_m;
const plat = (km: number): ProfilConnu => ({ pas_m: PAS, longueur_m: km * 1000, pente_ratio: Array.from({ length: Math.round((km * 1000) / PAS) }, () => 0) });

function croyances(p: ProfilConnu, abriVecu_ratio: number, autres: CroyanceAutre[] = []): Croyances {
  return {
    etage: 'croyances', instant_s: 600,
    soi: {
      vitesse_m_s: 11, fondEstime_ratio: 1, forceEstimee_ratio: 1, seuilCru_w: 270, fondMaxCru_j: 7_000_000, forceMaxCru_j: 18_000, abriEstime_ratio: abriVecu_ratio,
      abriVecu_ratio, decalage_m: 0, chargeJambes_ratio: 0, enTeteDepuis_s: 0, ventDeFace_m_s: 0, ventDeTravers_m_s: 0, deriveSillage_ratio: 0,
    },
    resteAParcourir: { distance_m: p.longueur_m, tempsEstime_s: 5000, profil: p, position_m: 0, finCrue_m: p.longueur_m },
    routeDevant: [], routeConnue: { pas_m: 5, debut_m: 0, courbure_rad_m: [], demiChaussee_m: [], ecartLecture_m: [] }, virages: [], autres, groupe: null,
  };
}
const voisin: CroyanceAutre = { id: 'x', ecartDevant_m: 2.5, ecartLateral_m: 0, vitesse_m_s: 11, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0 };

describe('UF 6.3 — le plan qui sait qu’il sera abrité', () => {
  it('l’Intention : dans le groupe, il compte sur l’abri qu’il a eu, et le dit ; trop peu, ou seul, il n’y compte pas', () => {
    const p = plat(60);
    const plan = planifier(croyances(p, 0));
    const compte = (c: Croyances) => evaluerIntention(c, [], 'premiere_evaluation', null, plan).visees.find((v) => v.grandeur === 'abriCompte_ratio')?.valeur ?? 0;
    const enGroupe = croyances(p, 0.45, [voisin]);
    const v = evaluerIntention(enGroupe, [], 'premiere_evaluation', null, plan);
    expect(v.but).toBe('rester_dans_le_groupe');
    expect(compte(enGroupe)).toBeCloseTo(0.45);
    expect(v.raisons.find((r) => r.code === 'plan_abrite')?.explication).toMatch(/45 % d'abri/);
    // quand il mène, il s'accorde son seuil pour tenir l'allure de son plan
    expect(v.cadre.find((b) => b.grandeur === 'puissanceVisee_w')?.max).toBeGreaterThanOrEqual(270);
    expect(compte(croyances(p, INTENTION.abriCompteMin_ratio / 2, [voisin]))).toBe(0);
    expect(compte(croyances(p, 0.45))).toBe(0);
  });

  it('en course (8 coureurs de même forme, 15 min) : il se souvient de l’abri qu’il a eu ; les abrités comptent dessus, celui qui mène moins', () => {
    let p: Partie = creerPartie(1, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: 8, formes: new Array(8).fill(0) });
    let mene = 0;
    while (p.monde.instant_s < 900) {
      const r = pas(p, DEPENDANCES);
      p = r.partie;
      for (const t of r.traces) if (t.vouloir.produit.etage === 'volontes' && t.vouloir.produit.manoeuvre.raisons.some((x) => x.code === 'mener_abrite')) mene++;
    }
    const vecu = (id: string) => p.memoires[id]?.interpreter.abriVecu_ratio ?? NaN;
    const tries = [...p.monde.coureurs].sort((a, b) => b.position.s_m - a.position.s_m);
    const tete = tries[0], queue = tries[tries.length - 1];
    if (!tete || !queue) throw new Error('personne');
    expect(vecu(tete.id)).toBeLessThan(vecu(queue.id));
    for (const c of p.monde.coureurs) {
      expect(vecu(c.id)).toBeGreaterThanOrEqual(0);
      expect(vecu(c.id)).toBeLessThan(1);
    }
    // (au moins un a mené en comptant sur l'abri, plus fort qu'il ne l'aurait fait seul)
    expect(mene).toBeGreaterThan(0);
  }, 30_000);
});
