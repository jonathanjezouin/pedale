import { describe, expect, it } from 'vitest';
import type { Croyances, Volonte, Volontes } from '../src/contrats/index.ts';
import { ABRI, ROUE } from '../src/esprit/parametres.ts';
import { evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, type Partie } from '../src/moteur/index.ts';

// UF 6.1 — la brique « décider » branchée sur l'Intention, à comportement égal : chaque intention est arbitrée, et la trace dit le choix retenu, ses notes,
// le meilleur autre et les choix écartés par une règle dure, avec leur raison. (L'égalité de comportement avec la 0.6.0 est vérifiée hors de `npm test`,
// par une empreinte de 15 courses rejouées pas à pas : voir l'UF 6.1 dans `docs/chantiers.md`.)

/** Une course ; `chaquePas` voit, pour chaque coureur, ce qu'il croyait et ce qu'il a voulu. */
function courir(partie: Partie, duree_s: number, chaquePas: (c: Croyances, v: Volontes) => void): void {
  let p = partie;
  while (p.monde.instant_s < duree_s) {
    const r = pas(p, DEPENDANCES);
    p = r.partie;
    for (const t of r.traces) {
      if (t.vouloir.recu.etage === 'croyances' && t.vouloir.produit.etage === 'volontes') chaquePas(t.vouloir.recu, t.vouloir.produit);
    }
  }
}

const ecartes = (v: Volonte): string[] => (v.arbitrage?.ecartes ?? []).map((e) => e.raison.code);
const effortCourt = (v: Volonte): boolean => v.cadre.some((b) => b.grandeur === 'puissanceEffortCourt_w');

describe('UF 6.1 — l’Intention passe par « décider »', () => {
  it('en groupe : chaque intention est arbitrée et tracée ; avec d’autres en vue, il reste dans le groupe plutôt que de le laisser filer', () => {
    let vues = 0, enGroupe = 0;
    courir(creerPartie(4, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: 8, formes: formesTirees(4, 8) }), 120, (c, v) => {
      vues++;
      const i = v.intention;
      // aucune décision sans trace : le choix retenu est le but, avec ses notes, et la raison qui le dit
      expect(i.arbitrage?.niveau).toBe('intention');
      // (UF 6.4 : deux envies de plus, partager l'effort et ménager sa force)
      expect(i.arbitrage?.retenu.notes.map((n) => n.nom)).toEqual(['suivre mon plan', 'rester dans le groupe', 'partager l’effort', 'ménager ma force', 'ne pas rouler pour les autres', 'finir le plus tôt', 'reprendre ceux de devant', 'gagner le sprint']); // (UF 6.5, 6.6 : une envie de plus chacune ; UF 6.16 : le polyvalent aussi veut gagner le sprint ; UF 6.18 : et reprendre ceux de devant)
      expect(i.raisons.some((r) => r.code === 'arbitrage_intention')).toBe(true);
      expect(i.arbitrage?.ecartes?.length).toBeGreaterThan(0);
      const avecDAutres = c.autres.some((a) => a.ecartDevant_m > 0) || c.autres.some((a) => Math.abs(a.ecartDevant_m) - ABRI.longueurVelo_m <= ROUE.porteePrise_m);
      if (i.evalueeA_s === c.instant_s && avecDAutres) {
        enGroupe++;
        // (UF 6.4 : avec sa force, il collabore ; sinon il reste dans le groupe sans relayer ; l'autre choix pesé est toujours de rester avec eux)
        expect(['collaborer', 'rester_dans_le_groupe']).toContain(i.but);
        expect(['collaborer', 'suivre sans relayer']).toContain(i.arbitrage?.autre?.choix);
        expect(ecartes(i)).toEqual(expect.arrayContaining(['pas_seul', 'route_devant']));
        expect(effortCourt(i)).toBe(true);
      }
    });
    expect(vues).toBeGreaterThan(1000);
    expect(enGroupe).toBeGreaterThan(50);
  });

  it('seul : il suit son plan ; rester dans le groupe et laisser filer sont écartés (personne avec qui rouler), sans effort court dans son cadre', () => {
    let vues = 0;
    courir(creerPartie(4, { type: 'plaine', longueur_m: 20_000 }, {}, 1), 60, (_c, v) => {
      vues++;
      expect(v.intention.but).toBe('suivre_mon_plan');
      expect(ecartes(v.intention)).toEqual(['seul', 'seul', 'seul', 'seul', 'seul', 'seul', 'trop_loin', 'route_devant']); // (UF 6.4 : collaborer aussi ; UF 6.5 : ne plus rouler pour les autres ; UF 6.6 : finir seul ; UF 6.16 : lancer le sprint, loin de la ligne ; UF 6.18 : chasser)
      expect(v.intention.arbitrage?.autre?.choix).toBe('m’en tenir à mon seuil');
      expect(effortCourt(v.intention)).toBe(false);
    });
    expect(vues).toBeGreaterThan(200);
  });

  it('force vide remontée : seule « m’en tenir à mon seuil » reste permise, et la trace dit pourquoi chacun des autres est écarté', () => {
    let c0: Croyances | null = null;
    let plan: Volontes['plan'] = null;
    courir(creerPartie(4, { type: 'plaine', longueur_m: 20_000 }, {}, 1), 5, (c, v) => { c0 = c; plan = v.plan; });
    const c = c0 as unknown as Croyances;
    const i = evaluerIntention(c, [], 'impossibilite_remontee', { code: 'force_vide', explication: 'ma force est vide' }, plan);
    expect(i.but).toBe('tenir_mon_seuil');
    expect(i.arbitrage?.autre).toBeNull();
    expect(ecartes(i)).toEqual(['force_vide', 'force_vide', 'force_vide', 'force_vide', 'force_vide', 'force_vide', 'route_devant']); // (UF 6.4 : collaborer aussi ; UF 6.5 : ne plus rouler ; UF 6.6 : finir seul)
    expect(i.cadre.find((b) => b.grandeur === 'puissanceVisee_w')?.max).toBeCloseTo(c.soi.seuilCru_w, 6);
  });

  it('sans plan (plus rien à parcourir) : il laisse rouler, tout le reste écarté', () => {
    let c0: Croyances | null = null;
    courir(creerPartie(4, { type: 'plaine', longueur_m: 20_000 }, {}, 1), 2, (c) => { c0 = c; });
    const i = evaluerIntention(c0 as unknown as Croyances, [], 'premiere_evaluation', null, null);
    expect(i.but).toBe('laisser_rouler');
    expect(ecartes(i)).toEqual(['sans_plan', 'sans_plan', 'sans_plan', 'sans_plan', 'sans_plan', 'sans_plan', 'sans_plan']); // (UF 6.4 : collaborer aussi ; UF 6.5 : ne plus rouler ; UF 6.6 : finir seul)
  });
});
