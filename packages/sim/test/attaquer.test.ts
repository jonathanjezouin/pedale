import { describe, expect, it } from 'vitest';
import type { CroyanceAutre, Croyances, EstimationAutre, PlanEffort } from '../src/contrats/index.ts';
import { ATTAQUE } from '../src/esprit/parametres.ts';
import { evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, PROFILS_COUREUR } from '../src/moteur/index.ts';

// UF 6.13 — Attaquer, contrer, suivre : un effort au-dessus de son plan pour creuser un écart ; suivre l'attaque de qui il croit dangereux, laisser
// partir les autres.

describe('UF 6.13 — attaquer, suivre, laisser partir', () => {
  let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000 }, {}, { paquet_n: 6, formes: formesTirees(1, 6) });
  let c0: Croyances | undefined;
  while (p.monde.instant_s < 400) {
    const r = pas(p, DEPENDANCES);
    p = r.partie;
    c0 = r.traces.find((t) => t.coureurId === 'coureur')?.interpreter.produit as unknown as Croyances;
  }
  const c = c0 as Croyances;
  const plan = p.memoires['coureur']?.vouloir.plan as PlanEffort;
  const lu = (verdict: EstimationAutre['verdict']): EstimationAutre[] =>
    (c.groupe?.membres ?? []).map((id) => ({ ...((c.lecture ?? [])[0] as EstimationAutre), id, verdict, confiance_ratio: 1 }));
  // une bosse devant lui, sa force pleine, son groupe qu'il croit plus faible
  const enBosse = (verdict: EstimationAutre['verdict'], force = 1): Croyances => ({
    ...c, soi: { ...c.soi, forceEstimee_ratio: force }, routeDevant: c.routeDevant.map((r) => ({ ...r, pente_ratio: 0.06 })), lecture: lu(verdict),
    groupe: { ...(c.groupe as NonNullable<Croyances['groupe']>), devant_n: 0 },
  });
  const decide = (x: Croyances, pond: Record<string, number>, memoire = {}) => evaluerIntention(x, [], 'echeance', null, plan, null, null, pond, null, memoire);

  it('sur une bosse, devant un groupe qu’il croit plus faible, l’attaquant attaque, et dit pourquoi ; sans force, ou juste après une attaque, non', () => {
    const v = decide(enBosse('plus_faible'), { attaque: 1.5 });
    expect(v.but).toBe('attaquer');
    expect(v.raisons.map((r) => r.explication).join(' ')).toMatch(/J’attaque : j’en crois \d+ sur \d+ plus faibles que moi\. Je force à \d+ W pendant 40 s/);
    expect(decide(enBosse('plus_faible', 0.3), { attaque: 1.5 }).arbitrage?.ecartes?.find((e) => e.choix === 'attaquer')?.raison.code).toBe('force_basse');
    const recente = decide(enBosse('plus_faible'), { attaque: 1.5 }, { attaque: { debut_s: c.instant_s - ATTAQUE.duree_s - 10 } });
    expect(recente.arbitrage?.ecartes?.find((e) => e.choix === 'attaquer')?.raison.code).toBe('deja_attaque');
    // sans facteur d'attaque (le polyvalent), il n'y pense pas
    expect(decide(enBosse('plus_faible'), {}).arbitrage?.ecartes?.some((e) => e.choix === 'attaquer')).toBe(false);
  });

  it('une attaque vue : il suit qui il croit dangereux, laisse partir qui il croit plus faible', () => {
    const tete_m = Math.max(0, ...c.autres.filter((a) => c.groupe?.membres.includes(a.id)).map((a) => a.ecartDevant_m));
    const attaquant = { ...(c.autres[0] as CroyanceAutre), id: 'x', ecartDevant_m: tete_m + 30, vitesse_m_s: (c.groupe?.allure_m_s ?? 10) * 1.3 };
    const vue = (verdict: EstimationAutre['verdict']): Croyances => ({
      ...c, autres: [...c.autres, attaquant], lecture: [...(c.lecture ?? []), { ...((c.lecture ?? [])[0] as EstimationAutre), id: 'x', verdict, confiance_ratio: 1 }],
    });
    const suit = decide(vue('plus_fort'), { suivre: 1 });
    expect(suit.but).toBe('suivre_l_attaque');
    expect(suit.raisons.map((r) => r.explication).join(' ')).toMatch(/Je suis l’attaque de x : je le crois dangereux/);
    const laisse = decide(vue('plus_faible'), { suivre: 1 });
    expect(laisse.but).not.toBe('suivre_l_attaque');
    expect(laisse.raisons.map((r) => r.explication).join(' ')).toMatch(/x attaque : je le crois plus faible que moi, je le laisse partir/);
  });

  it('UF 6.20 : l’échappée qu’il savait devant (la course) revient dans son groupe : il contre, et dit pourquoi ; trop tôt ou trop tard, non', () => {
    const id = c.groupe?.membres[0] as string;
    const memoire = (il_y_a_s: number) => ({ attaqueVue: { id, vue_s: c.instant_s - il_y_a_s, echappee: true } });
    const v = decide(enBosse('egal'), { attaque: 1.5 }, memoire(30));
    expect(v.but).toBe('contrer');
    expect(v.raisons.map((r) => r.explication).join(' ')).toContain(`Je contre : l’échappée de ${id} vient d’être reprise, le groupe souffle.`);
    expect(decide(enBosse('egal'), { attaque: 1.5 }, memoire(5)).arbitrage?.ecartes?.find((e) => e.choix === 'contrer')?.raison.code).toBe('rien_a_contrer');
    expect(decide(enBosse('egal'), { attaque: 1.5 }, memoire(ATTAQUE.contreAvant_s + 10)).arbitrage?.ecartes?.find((e) => e.choix === 'contrer')?.raison.code).toBe('rien_a_contrer');
  });
});

describe('UF 6.13 — en course', () => {
  it('en vallonné, avec des profils : des attaques, jamais en rafale, avec de la force ; elles sont suivies', { timeout: 300_000 }, () => {
    const profils = PROFILS_COUREUR.flatMap((x) => [x, x]);
    let p = creerPartie(8, { type: 'vallonne', longueur_m: 40_000 }, {}, { paquet_n: profils.length, formes: formesTirees(8, profils.length, 0.08), profils });
    const debuts = new Map<string, number[]>();
    let suivies = 0, forceMin = 1;
    while (p.monde.instant_s < 4000) {
      p = pas(p, DEPENDANCES).partie;
      for (const c of p.monde.coureurs) {
        const m = p.memoires[c.id], a = m?.vouloir.attaque, b = m?.vouloir.courantes?.intention.but;
        if (b === 'suivre_l_attaque') suivies++;
        if (a && !(debuts.get(c.id) ?? []).includes(a.debut_s)) {
          debuts.set(c.id, [...(debuts.get(c.id) ?? []), a.debut_s]);
          forceMin = Math.min(forceMin, c.force_j / c.forceMax_j);
        }
      }
    }
    const toutes = [...debuts.values()];
    expect(toutes.flat().length).toBeGreaterThan(1);
    expect(toutes.flat().length).toBeLessThan(20);
    for (const l of toutes) for (let k = 1; k < l.length; k++) expect((l[k] as number) - (l[k - 1] as number)).toBeGreaterThanOrEqual(ATTAQUE.intervalle_s);
    expect(forceMin).toBeGreaterThanOrEqual(ATTAQUE.forceMin_ratio - 0.05);
    expect(suivies).toBeGreaterThan(0);
  });
});
