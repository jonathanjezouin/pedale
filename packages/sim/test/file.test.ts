import { describe, expect, it } from 'vitest';
import type { Croyances, CroyanceAutre, Volontes } from '../src/contrats/index.ts';
import { ABRI, RELAIS } from '../src/esprit/parametres.ts';
import { ASPIRATION } from '../src/monde/parametres.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, type Partie } from '../src/moteur/index.ts';
import { creerMesureGroupe, type BilanGroupe } from './aide/groupe.ts';

// UF 5.4 — La file et ses relais : céder sans freiner la file (s'écarter, glisser le long d'elle jusqu'à sa dernière roue), garder l'allure du groupe
// en prenant le relais, ne pas faire l'accordéon ; retrait des causes.

const VELO = 1.75;
const PLAINE = { type: 'plaine' as const, longueur_m: 60_000 };
const VENT = { vitesse_m_s: 20 / 3.6, provenance_rad: 0 };

const croyancesDeBase = ((): Croyances => {
  let p = creerPartie(1, { type: 'plaine', longueur_m: 40_000 }, {}, 1);
  let c: Croyances | null = null;
  for (let k = 0; k < 200; k++) { const r = pas(p, DEPENDANCES); p = r.partie; c = r.traces[0]?.interpreter.produit as Croyances; }
  return c as Croyances;
})();
const autre = (id: string, ecartDevant_m: number, opts: Partial<CroyanceAutre> = {}): CroyanceAutre =>
  ({ id, ecartDevant_m, ecartLateral_m: 0, vitesse_m_s: 10, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0, ...opts });
const croyances = (autres: CroyanceAutre[], soi: Partial<Croyances['soi']> = {}): Croyances =>
  ({ ...croyancesDeBase, autres, soi: { ...croyancesDeBase.soi, vitesse_m_s: 10, decalage_m: 0, chargeJambes_ratio: 1.1, enTeteDepuis_s: 45, ventDeFace_m_s: 0, ...soi } });
const libre = (d: number): number => d;
/** Derrière lui, à `ecart_m` entre les roues de celui qui le précède. */
const derriere = (ecarts_m: number[]): number[] => {
  let s = 0;
  return ecarts_m.map((e) => (s -= VELO + e));
};

/** Une course de `formes.length` coureurs partis en paquet, sur le plat ; `chaquePas` voit la partie et les buts de chacun. */
function courir(graine: number, formes: readonly number[], duree_s: number, vent = false, chaquePas?: (p: Partie, buts: ReadonlyMap<string, string>) => void): BilanGroupe {
  let partie = creerPartie(graine, { ...PLAINE, ...(vent && { vent: VENT }) }, {}, { paquet_n: formes.length, formes: [...formes] });
  const m = creerMesureGroupe(60);
  while (partie.monde.instant_s < duree_s) {
    const r = pas(partie, DEPENDANCES);
    partie = r.partie;
    chaquePas?.(partie, new Map(r.traces.map((t) => [t.coureurId, (t.vouloir.produit as Volontes).manoeuvre.but])));
    m.ajouter(partie.monde.instant_s, partie.monde.coureurs.map((c) => ({
      id: c.id, s_m: c.position.s_m, d_m: c.position.d_m, vitesse_m_s: c.vitesse_m_s, abri_ratio: c.abri_ratio, travail_j: c.travail_j, arrivee_s: c.arrivee_s,
    })));
  }
  return m.bilan();
}

/** Des paramètres changés le temps de `f` (retrait d'une cause). */
function avec<T>(changer: () => () => void, f: () => T): T {
  const remettre = changer();
  try { return f(); } finally { remettre(); }
}
const mutable = <O extends object>(o: O): Record<string, number> => o as unknown as Record<string, number>;
const poser = (o: object, cle: string, valeur: number) => (): (() => void) => {
  const m = mutable(o), avant = m[cle] as number;
  m[cle] = valeur;
  return () => { m[cle] = avant; };
};

const ouZero = (x: number): number => (Number.isNaN(x) ? 0 : x);

// (UF 5.11 : céder sans freiner la file — l'écart, la glisse le long de la file, sa dernière roue — n'existe plus : le balancier recule ; ces tests
// unitaires sont retirés, les résultats de la file sont vérifiés plus bas)
// (UF 5.11 (décision du propriétaire, 2026-12-12) : prendre un relais est une décision stratégique, chantier 6 : « chacun passe en tête » et les retraits de cause des relais sont mis de côté pour lui ; la file, elle, reste vérifiée)
describe('UF 5.4 — la file (8 coureurs, 15 min de plat)', () => {
  const formes = formesTirees(1, 8);

  // (UF 6.4 : ils se relaient ; à chaque relève, la queue ralentit un peu (1 à 2 km/h, au lieu de rien quand un seul menait), et une course, ici ou là,
  // perd son plus faible dans un à-coup : sur une seule graine, le test dépendait de la chance. Sur ces 3 graines × 2 vents, avant les relais (0.6.3), une
  // course finissait déjà coupée, une autre ici ; sur 6 graines × 2 vents, 3 sur 12 avant (dont une en 4 groupes), 1 sur 12 avec)
  const bilans: BilanGroupe[] = [];
  it.each([1, 2, 3].flatMap((g) => [false, true].map((vent) => [g, vent] as const)))(
    'graine %i, vent %s : peu de pertes de roue, pas de contact, un accordéon modéré à la relève', (graine, vent) => {
      const b = courir(graine, formesTirees(graine, 8), 900, vent);
      bilans.push(b);
      expect(b.pertesDeRoue_n).toBeLessThanOrEqual(2);
      expect(b.contacts_n).toBe(0);
      expect(ouZero(b.creuxQueue_kmh)).toBeLessThan(2);
    }, 60_000);
  it('sur les 6 courses : un groupe à l’arrivée (au plus une course coupée) ; à la relève, la queue ralentit de moins de 1,5 km/h (médiane)', () => {
    expect(bilans.length).toBe(6);
    expect(bilans.filter((b) => b.groupesFin_n > 1).length).toBeLessThanOrEqual(1);
    const creux = bilans.map((b) => ouZero(b.creuxQueue_kmh)).sort((x, y) => x - y);
    expect(((creux[2] ?? 0) + (creux[3] ?? 0)) / 2).toBeLessThan(1.5);
  });

  it('(chantier 6) retrait des causes : sans charge des jambes, personne ne cède sa place en tête', () => {
    const b = avec(poser(RELAIS, 'chargeTour_ratio', Infinity), () => courir(1, formes, 600));
    expect(b.changementsDeTete_n).toBe(0);
  }, 60_000);

  it('(chantier 6) retrait des causes : sans abri (ni dans le monde ni dans leur tête), personne ne cède de relais', () => {
    let relais = 0;
    avec(() => { const a = poser(ASPIRATION, 'base_ratio', 0)(), b = poser(ABRI, 'base_ratio', 0)(); return () => { a(); b(); }; },
      () => courir(1, formes, 600, false, (_, buts) => { for (const but of buts.values()) if (but === 'ceder_le_relais') relais++; }));
    expect(relais).toBe(0);
  }, 60_000);

  // UF 5.5 (décision du propriétaire) : un coureur à +20 % ne passait devant (« trop lent ») qu'au départ arrêté ; en course, son allure n'est qu'environ
  // 6 % au-dessus de celle du groupe, sous les seuils de « trop lent » (85 et 90 %) : il ne passe en tête que par les relais. Limite notée, plus testée.
  it('on passe devant parce que le groupe va moins vite que son plan : entre égaux, presque jamais', () => {
    const tropLent = (fs: readonly number[]): number => {
      let n = 0;
      courir(1, fs, 600, false, (p) => {
        for (const c of p.monde.coureurs) if (p.memoires[c.id]?.vouloir.courantes?.manoeuvre.raisons.some((r) => r.code === 'trop_lent')) n++;
      });
      return n;
    };
    expect(tropLent(Array(8).fill(0))).toBeLessThanOrEqual(8);
  }, 60_000);
});

describe('UF 5.4 — à 20 coureurs, au vent', () => {
  // (UF 5.11 (décision du propriétaire, 2026-12-12) : prendre un relais est une décision stratégique, chantier 6 : « tous passent en tête » est mis de côté pour lui)
  it('un seul groupe ; ni perte de roue en série ni retenues de la physique en nombre', () => {
    const b = courir(2, formesTirees(2, 20), 900, true);
    expect(b.groupesFin_n).toBe(1);
    expect(b.pertesDeRoue_n).toBeLessThanOrEqual(1);
    expect(b.contacts_n).toBeLessThanOrEqual(3);
    // (UF 6.4 : ils se relaient ; la queue ralentit un peu à chaque relève : 1,6 km/h)
    // (UF 6.7 : sur 5 graines, de 1,4 à 2,2 km/h en 0.6.6, de 0,7 à 2,2 depuis que le meneur reconnaît qui s'abrite dans son sillage dérivé ; cette graine
    // passe de 1,4 à 2,2 : la borne suit la dispersion)
    expect(ouZero(b.creuxQueue_kmh)).toBeLessThan(2.5);
  }, 120_000);
});
