import { describe, expect, it } from 'vitest';
import type { Croyances, CroyanceAutre, Volontes } from '../src/contrats/index.ts';
import { ABRI, RELAIS } from '../src/esprit/parametres.ts';
import { cederLeRelais, decalageLeLongDeLaFile, derniereRoue } from '../src/esprit/vouloir/roue.ts';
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

describe('UF 5.4 — céder sans freiner la file (Vouloir)', () => {
  it('sa dernière roue : la file derrière lui, de roue en roue tant que le trou entre deux roues ne dépasse pas 3 m ; personne derrière : null', () => {
    const [a, b, c] = derriere([0.5, 0.6, 3.5]);
    const file = [autre('a', a as number), autre('b', b as number), autre('c', c as number), autre('devant', 5)];
    expect(derniereRoue(croyances(file))?.id).toBe('b'); // c est à 3,5 m de b : il n'est plus dans la file
    expect(derniereRoue(croyances([autre('devant', 5)]))).toBeNull();
    // une fois écarté, il voit encore à sa hauteur celui à qui il a cédé : il fait partie de la file
    expect(derniereRoue(croyances([autre('a', 0.4, { ecartLateral_m: -1.2 }), autre('b', -1.4, { ecartLateral_m: -1.2 })]))?.id).toBe('b');
  });

  it('il s’écarte d’abord sans glisser ; une fois hors de la file, il glisse le long d’elle jusqu’à sa dernière roue, puis la prend quand elle arrive devant lui', () => {
    const [a, b] = derriere([0.5, 0.5]);
    const file = [autre('a', a as number), autre('b', b as number)];
    const precedent = { id: 'a', decalage_m: 1.2, derniere: null, glisse: false };
    const ecarte = cederLeRelais(croyances(file, { decalage_m: 0.3 }), precedent, libre);
    expect(ecarte.relais).toMatchObject({ id: 'a', glisse: false });
    expect(ecarte.raison?.explication).toMatch(/sans ralentir/);
    const dehors = cederLeRelais(croyances(file, { decalage_m: 1.2 - RELAIS.horsDeLaFile_m + 0.01 }), precedent, libre);
    expect(dehors.relais).toMatchObject({ id: 'a', glisse: true, derniere: 'b' });
    expect(dehors.raison?.explication).toMatch(/glisse le long de la file/);
    // la file l'a passé : sa dernière roue est devant lui, il la prend
    const auBout = cederLeRelais(croyances([autre('a', 6), autre('b', VELO + 0.3)], { decalage_m: 1.2 }), { ...precedent, glisse: true, derniere: 'b' }, libre);
    expect(auBout.relais).toBeNull();
    expect(auBout.raison?.code).toBe('relais_passe');
  });

  it('il longe la file à côté du coureur le plus près de sa hauteur, du côté où il s’est écarté, même si elle serpente', () => {
    const relais = { id: 'a', decalage_m: 1.2, derniere: 'b', glisse: true };
    expect(decalageLeLongDeLaFile(croyances([autre('a', -0.5, { ecartLateral_m: -1.5 })], { decalage_m: 1 }), relais)).toBeCloseTo(1 - 1.5 + RELAIS.ecartCote_m, 9);
    expect(decalageLeLongDeLaFile(croyances([autre('a', 20)], { decalage_m: 1 }), relais)).toBe(1.2); // personne à sa hauteur
  });

  it('il ne cède le relais que pour aller s’abriter : face au vent, c’est l’air qui compte ; sans abri cru, jamais', () => {
    const file = [autre('a', -(VELO + 0.5))];
    // 6 m/s au sol (21,6 km/h), 3 m/s de vent de face : 32 km/h d'air, l'abri vaut la peine
    expect(cederLeRelais(croyances(file, { vitesse_m_s: 6, ventDeFace_m_s: 3 }), null, libre).relais).not.toBeNull();
    expect(cederLeRelais(croyances(file, { vitesse_m_s: 6, ventDeFace_m_s: 0 }), null, libre).relais).toBeNull();
    expect(avec(poser(ABRI, 'base_ratio', 0), () => cederLeRelais(croyances(file), null, libre).relais)).toBeNull();
  });
});

describe('UF 5.4 — la file et ses relais (8 coureurs, 15 min de plat)', () => {
  const formes = formesTirees(1, 8);

  it.each([false, true])('vent %s : chacun passe en tête, sans perte de roue ni accordéon : à la relève, la queue ne ralentit guère plus que la tête', (vent) => {
    const b = courir(1, formes, 900, vent);
    expect(b.meneursDistincts_n).toBe(8);
    expect(b.groupesFin_n).toBe(1);
    expect(b.pertesDeRoue_n).toBe(0);
    expect(b.contacts_n).toBe(0);
    expect(b.creuxQueue_kmh).toBeLessThan(1);
    expect(b.creuxQueue_kmh - b.creuxTete_kmh).toBeLessThan(0.5);
  }, 60_000);

  it('retrait des causes : sans charge des jambes, personne ne cède sa place en tête', () => {
    const b = avec(poser(RELAIS, 'chargeTour_ratio', Infinity), () => courir(1, formes, 600));
    expect(b.changementsDeTete_n).toBe(0);
  }, 60_000);

  it('retrait des causes : sans abri (ni dans le monde ni dans leur tête), personne ne cède de relais', () => {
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
  it('un seul groupe ; tous passent en tête ; ni perte de roue en série ni retenues de la physique en nombre', () => {
    const b = courir(2, formesTirees(2, 20), 900, true);
    expect(b.groupesFin_n).toBe(1);
    expect(b.meneursDistincts_n).toBeGreaterThanOrEqual(15);
    expect(b.pertesDeRoue_n).toBeLessThanOrEqual(1);
    expect(b.contacts_n).toBeLessThanOrEqual(3);
    expect(b.creuxQueue_kmh).toBeLessThan(1.5);
  }, 120_000);
});
