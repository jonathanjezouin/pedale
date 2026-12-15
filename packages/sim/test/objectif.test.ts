import { describe, expect, it } from 'vitest';
import type { Croyances, PlanEffort, Volontes } from '../src/contrats/index.ts';
import { evaluerObjectif } from '../src/esprit/vouloir/objectif.ts';
import { pointe_w } from '../src/esprit/vouloir/niveaux.ts';
import { OBJECTIF, VOULOIR } from '../src/esprit/parametres.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.9 — L'Objectif passe par « décider », à comportement égal : ses choix, ses règles dures, son envie, sa trace ; et les poids qu'il donne aux
// envies de l'Intention.

const plan = { pas_m: 10_000, premierTroncon_n: 0, puissance_w: [250], vitesse_m_s: [10], tempsRestant_s: 1200, prixDuFond_ratio: 0 } as unknown as PlanEffort;
const croyances = (reste_m: number): Croyances => ({
  instant_s: 100, soi: { seuilCru_w: 270 }, resteAParcourir: { distance_m: reste_m, position_m: 1000 },
}) as unknown as Croyances;
const ecartes = (v: ReturnType<typeof evaluerObjectif>): string[] => (v.arbitrage?.ecartes ?? []).map((e) => e.raison.code);

describe('UF 6.9 — l’Objectif passe par « décider »', () => {
  it('loin de l’arrivée, avec un plan : il finit selon son plan, et la trace dit pourquoi les autres sont écartés', () => {
    const o = evaluerObjectif(croyances(10_000), 'premiere_evaluation', null, plan);
    expect(o.but).toBe('finir_selon_mon_plan');
    expect(o.arbitrage?.niveau).toBe('objectif');
    expect(ecartes(o)).toEqual(['arrivee_loin', 'un_plan', 'intention_tient']);
    expect(o.raisons.map((r) => r.code)).toEqual(['reevaluation:premiere_evaluation', 'plan_effort', 'arbitrage_objectif']);
    expect(o.cadre[0]?.max).toBeCloseTo(270 * VOULOIR.plafondObjectifNormal_ratio, 9);
    expect(o.declencheurs).toEqual(['fin_de_piste_proche']);
  });

  it('près de l’arrivée : il finit en force, plutôt que selon son plan (l’envie « finir le plus tôt » : la puissance qu’il s’accorde)', () => {
    const o = evaluerObjectif(croyances(VOULOIR.seuilFinProche_m - 1), 'declencheur:fin_de_piste_proche', null, plan);
    expect(o.but).toBe('finir_en_force');
    expect(o.arbitrage?.autre?.choix).toBe('finir selon mon plan');
    expect(o.arbitrage?.retenu.total_ratio).toBeGreaterThan(o.arbitrage?.autre?.total_ratio ?? Infinity);
    // (UF 6.16 : il veut gagner le sprint : il s'accorde sa pointe)
    expect(o.cadre[0]?.max).toBeCloseTo(Math.max(270 * VOULOIR.plafondObjectifEnForce_ratio, pointe_w(croyances(VOULOIR.seuilFinProche_m - 1))), 9);
  });

  it('quand son intention ne tient plus : seule « finir sans forcer » reste permise, même près de l’arrivée', () => {
    const o = evaluerObjectif(croyances(100), 'impossibilite_remontee', { code: 'reserve_vide', explication: 'Ma réserve est vide.' }, plan);
    expect(o.but).toBe('finir_sans_forcer');
    expect(ecartes(o)).toEqual(['intention_ne_tient_plus', 'intention_ne_tient_plus', 'intention_ne_tient_plus']);
    expect(o.cadre[0]?.max).toBeCloseTo(270 * VOULOIR.plafondObjectifPrudent_ratio, 9);
  });

  it('sans plan (plus rien à parcourir) : il finit', () => {
    expect(evaluerObjectif(croyances(10_000), 'echeance', null, null).but).toBe('finir');
  });

  it('à comportement égal, il ne pondère aucune envie de l’Intention (seuls les buts des profils en pondèrent, UF 6.10), sauf gagner le sprint (UF 6.16) et reprendre ceux de devant (UF 6.18)', () => {
    for (const [but, p] of Object.entries(OBJECTIF.ponderations)) if (!but.startsWith('gagner_')) expect(p).toEqual({});
    expect(evaluerObjectif(croyances(10_000), 'echeance', null, plan).ponderations).toEqual({ sprint: 1, chasse: 1 });
  });
});

describe('UF 6.9 — les poids que l’Objectif donne à l’Intention', () => {
  it('un objectif qui retourne « partager l’effort » (un facteur −20 : il fuit le travail en tête) : en groupe, personne ne collabore ; sans pondération, si', () => {
    const collaborations = (): number => {
      let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000 }, {}, { paquet_n: 4, formes: formesTirees(1, 4) });
      let n = 0;
      while (p.monde.instant_s < 300) {
        const r = pas(p, DEPENDANCES); p = r.partie;
        for (const t of r.traces) if ((t.vouloir.produit as Volontes).intention.but === 'collaborer') n++;
      }
      return n;
    };
    const ponderations = OBJECTIF.ponderations as unknown as Record<string, Record<string, number>>;
    const avant = ponderations['finir_selon_mon_plan'] as Record<string, number>;
    expect(collaborations()).toBeGreaterThan(0);
    ponderations['finir_selon_mon_plan'] = { partager: -20 } // (à 0, collaborer et suivre sans relayer sont à égalité : collaborer passe devant, dans l'ordre de ses choix);
    try { expect(collaborations()).toBe(0); } finally { ponderations['finir_selon_mon_plan'] = avant; }
  }, 60_000);
});
