import { describe, expect, it } from 'vitest';
import type { Commandes } from '../src/contrats/index.ts';
import {
  FOND, appliquerPhysique, creerMonde, observer, poidsIntensite, seuilEffectif_w, usureFond_j,
  type CoureurReel, type EtatMonde,
} from '../src/monde/index.ts';
import { COUREUR_REFERENCE } from '../src/monde/parametres.ts';
import { creerAlea, creerEtape, creerSimulation } from '../src/moteur/index.ts';

// UF 3.3b — Fond : usure de la journée pondérée par l'intensité, effet progressif sur le seuil soutenable.

const DT = 1; // les grandeurs en jeu varient lentement : un pas d'une seconde suffit pour des heures simulées
const SEUIL = COUREUR_REFERENCE.seuil_w; // 280 W
const FOND_MAX = COUREUR_REFERENCE.fond_j; // 7 MJ pondérés
const K = COUREUR_REFERENCE.sensibiliteFond_ratio; // 0,08
const HEURE = 3_600;

function routeFictive() {
  const base = creerEtape(1, 'plaine', 100_000);
  return { ...base, lire: (s_m: number) => ({ ...base.lire(Math.min(s_m, base.longueur_m)), pente_ratio: 0, cap_rad: 0, courbure_rad_m: 0 }), demiChaussee: () => 3 };
}
const depart = (modifs: Partial<CoureurReel> = {}): EtatMonde => {
  const m = creerMonde(routeFictive());
  // route sans arrivée : ces essais durent des heures, bien au-delà de 100 km (un coureur arrivé ne court plus, UF 4.2)
  return { ...m, etape: { ...m.etape, longueur_m: Infinity }, coureurs: m.coureurs.map((c) => ({ ...c, ...modifs })) };
};
const cmd = (P_w: number): Commandes => ({ etage: 'commandes', instant_s: 0, puissanceVisee_w: P_w, positionLateraleVisee_m: 0, freinage_ratio: 0 });
const moi = (m: EtatMonde): CoureurReel => { const c = m.coureurs[0]; if (!c) throw new Error('pas de coureur'); return c; };
/** Un profil d'effort : suite de (puissance visée, durée). */
function rouler(m0: EtatMonde, profil: readonly (readonly [number, number])[]): EtatMonde {
  let m = m0;
  for (const [P, duree] of profil) {
    const commandes = new Map([['coureur', cmd(P)]]);
    for (let t = 0; t < duree - 1e-9; t += DT) m = appliquerPhysique(m, commandes, DT);
  }
  return m;
}
const usure = (m: EtatMonde): number => FOND_MAX - moi(m).fond_j;
const ratio = (m: EtatMonde): number => moi(m).fond_j / FOND_MAX;
const poids = (i: number): number => (Math.min(i, 1) / 0.7) ** 2; // écrit ici indépendamment du code

describe('UF 3.3b — le fond s’use avec le travail pondéré par l’intensité', () => {
  it('l’usure d’une heure à puissance constante suit la loi (puissance × poids de l’intensité × durée), pour 6 intensités de 30 à 95 %', () => {
    for (const intensite of [0.3, 0.45, 0.55, 0.7, 0.9, 0.95]) {
      const P = intensite * SEUIL;
      const m = rouler(depart({ sensibiliteFond_ratio: 0 }), [[P, HEURE]]);
      expect(usure(m) / (P * poids(intensite) * HEURE), `${intensite * 100} %`).toBeCloseTo(1, 9);
    }
  });

  it('à travail mécanique égal, une heure à 90 % du seuil use nettement plus que le même travail à 55 % (au moins 2 fois)', () => {
    const fort = rouler(depart({ sensibiliteFond_ratio: 0 }), [[0.9 * SEUIL, HEURE]]);
    const facile = rouler(depart({ sensibiliteFond_ratio: 0 }), [[0.55 * SEUIL, (0.9 / 0.55) * HEURE]]);
    expect(moi(facile).travail_j / moi(fort).travail_j).toBeCloseTo(1, 3); // même travail...
    expect(usure(fort) / usure(facile)).toBeGreaterThan(2); // ...mais pas la même usure : le fond n'est pas le compteur de travail
    expect(usure(fort) / usure(facile)).toBeCloseTo((0.9 / 0.55) ** 2, 3);
  });

  it('une heure à 90 % use plus de 4 fois plus qu’une heure à 55 %', () => {
    const fort = rouler(depart({ sensibiliteFond_ratio: 0 }), [[0.9 * SEUIL, HEURE]]);
    const facile = rouler(depart({ sensibiliteFond_ratio: 0 }), [[0.55 * SEUIL, HEURE]]);
    expect(usure(fort) / usure(facile)).toBeGreaterThan(4);
  });

  it('l’usure par joule croît strictement avec l’intensité, jusqu’au seuil, puis ne bouge plus : au-delà, c’est l’explosion qui encaisse', () => {
    const parJoule = (i: number) => usureFond_j(i * SEUIL, SEUIL, 1) / (i * SEUIL);
    const intensites = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1];
    for (let k = 1; k < intensites.length; k++) expect(parJoule(intensites[k] ?? 0)).toBeGreaterThan(parJoule(intensites[k - 1] ?? 0));
    expect(parJoule(1.2)).toBe(parJoule(1));
    expect(parJoule(3.5)).toBe(parJoule(1));
    expect(poidsIntensite(0.7)).toBe(1); // le régime d'étape de référence pèse 1
    expect(poidsIntensite(0)).toBe(0);
    expect(FOND.intensiteMax_ratio).toBe(1);
  });

  it('en sprint à puissance maximale, le fond s’use comme à l’intensité du seuil, pas plus (15 s à 1 000 W : moins de 1 % du fond)', () => {
    const m = rouler(depart({ sensibiliteFond_ratio: 0 }), [[1_000, 15]]);
    expect(usure(m)).toBeCloseTo(1_000 * poids(1) * 15, 6);
    expect(usure(m) / FOND_MAX).toBeLessThan(0.01);
  });
});

describe('UF 3.3b — l’usure suit la puissance réellement délivrée, pas celle qu’on demande', () => {
  it('explosion vide et 1 000 W demandés : le coureur délivre son seuil, et c’est ce travail-là qui use le fond (pas les 1 000 W)', () => {
    const m = rouler(depart({ sensibiliteFond_ratio: 0, explosion_j: 0 }), [[1_000, 100]]);
    expect(moi(m).puissanceDelivree_w).toBe(SEUIL);
    expect(usure(m)).toBeCloseTo(SEUIL * poids(1) * 100, 6);
    expect(moi(m).travail_j).toBeCloseTo(SEUIL * 100, 6);
  });
});

describe('UF 3.3b — le fond ne se recharge pas, et ne se vide pas en régime normal', () => {
  it('il ne remonte jamais, même au repos ou en roue libre : 1 h à 0 W le laisse exactement où il est', () => {
    let m = rouler(depart(), [[200, 600]]);
    const apres = moi(m).fond_j;
    m = rouler(m, [[0, HEURE]]);
    expect(moi(m).fond_j).toBe(apres);
    // et sur une séquence au hasard de 3 h, jamais en hausse
    const alea = creerAlea(5);
    let avant = moi(m).fond_j;
    for (let bloc = 0; bloc < 60; bloc++) {
      m = rouler(m, [[[0, 50, 120, 200, 280, 600][Math.floor(alea.suivant() * 6)] ?? 0, 180]]);
      expect(moi(m).fond_j).toBeLessThanOrEqual(avant);
      avant = moi(m).fond_j;
    }
  });

  it('régime d’étape normal : 6 h à 70 % du seuil en usent 55 à 65 % ; une journée dure (6 h en alternant 20 min à 90 % et 40 min à 60 %) en use 60 à 75 % ; jamais à zéro', () => {
    const a = rouler(depart(), [[0.7 * SEUIL, 6 * HEURE]]);
    expect(1 - ratio(a)).toBeGreaterThan(0.55);
    expect(1 - ratio(a)).toBeLessThan(0.65);
    const profil: (readonly [number, number])[] = [];
    for (let h = 0; h < 6; h++) profil.push([0.9 * SEUIL, 1_200], [0.6 * SEUIL, 2_400]);
    const b = rouler(depart(), profil);
    expect(1 - ratio(b)).toBeGreaterThan(0.6);
    expect(1 - ratio(b)).toBeLessThan(0.75);
    expect(ratio(b)).toBeGreaterThan(0);
  });

  it('étape longue avec un sprint de 12 s toutes les 5 minutes pendant 5 h : le fond reste au-dessus de 20 %', () => {
    const profil: (readonly [number, number])[] = [];
    for (let i = 0; i < 60; i++) profil.push([0.65 * SEUIL, 288], [1_000, 12]);
    const m = rouler(depart(), profil);
    expect(ratio(m)).toBeGreaterThan(0.2);
    expect(ratio(m)).toBeLessThan(0.8);
  });

  it('hors régime normal (12 h à 90 %), il se vide, tombe à zéro exactement et n’y devient jamais négatif', () => {
    let m = depart();
    let min = Infinity;
    for (let h = 0; h < 12; h++) { m = rouler(m, [[0.9 * SEUIL, HEURE]]); min = Math.min(min, moi(m).fond_j); }
    expect(moi(m).fond_j).toBe(0);
    expect(min).toBe(0);
  });
});

describe('UF 3.3b — le fond abaisse progressivement le seuil soutenable', () => {
  const avecFond = (f_ratio: number, sensibilite: number = K) => ({ seuil_w: SEUIL, fond_j: f_ratio * FOND_MAX, fondMax_j: FOND_MAX, sensibiliteFond_ratio: sensibilite });

  it('le seuil est le seuil nominal à fond plein, baisse de façon continue et linéaire, et vaut (1 − sensibilité) × seuil à fond vide', () => {
    expect(seuilEffectif_w(avecFond(1))).toBe(SEUIL);
    expect(seuilEffectif_w(avecFond(0))).toBeCloseTo(SEUIL * (1 - K), 9);
    expect(seuilEffectif_w(avecFond(0.5))).toBeCloseTo(SEUIL * (1 - K / 2), 9);
    // pas de seuil brutal : sur 1 000 niveaux de fond, jamais de saut au-delà de la pente de la droite
    let avant = seuilEffectif_w(avecFond(1));
    for (let i = 1; i <= 1_000; i++) {
      const s = seuilEffectif_w(avecFond(1 - i / 1_000));
      expect(s).toBeLessThanOrEqual(avant);
      expect(avant - s).toBeLessThanOrEqual(SEUIL * K / 1_000 + 1e-9);
      avant = s;
    }
  });

  it('après une longue étape (6 h à 70 %), la baisse du seuil est de 3 à 7 %', () => {
    const m = rouler(depart(), [[0.7 * SEUIL, 6 * HEURE]]);
    const baisse = 1 - seuilEffectif_w(moi(m)) / SEUIL;
    expect(baisse).toBeGreaterThan(0.03);
    expect(baisse).toBeLessThan(0.07);
  });

  it('un coureur fatigué (fond à 50 %), explosion vide, ne peut plus dépasser son seuil abaissé : 268,8 W au lieu de 280', () => {
    const fatigue = depart({ fond_j: 0.5 * FOND_MAX, explosion_j: 0 });
    expect(moi(rouler(fatigue, [[500, 5]])).puissanceDelivree_w).toBeCloseTo(SEUIL * (1 - K / 2), 1); // le fond baisse encore pendant ces 5 s : l'écart est de quelques millièmes de watt
    expect(moi(rouler(depart({ explosion_j: 0 }), [[500, 5]])).puissanceDelivree_w).toBeCloseTo(SEUIL, 1); // frais : le seuil nominal (à quelques millièmes de watt)
  });

  it('au seuil nominal pendant 10 s, un coureur fatigué entame son explosion de 112 J (11,2 W de moins que son seuil), un coureur frais de moins de 1 J', () => {
    const frais = moi(rouler(depart(), [[SEUIL, 10]]));
    const fatigue = moi(rouler(depart({ fond_j: 0.5 * FOND_MAX }), [[SEUIL, 10]]));
    expect(frais.explosionMax_j - frais.explosion_j).toBeLessThan(1);
    expect(fatigue.explosionMax_j - fatigue.explosion_j).toBeGreaterThan(111);
    expect(fatigue.explosionMax_j - fatigue.explosion_j).toBeLessThan(113);
  });

  it('coefficient à zéro : le seuil ne bouge pas avec le fond, et le comportement de l’explosion ne dépend pas du fond', () => {
    expect(seuilEffectif_w(avecFond(0, 0))).toBe(SEUIL);
    expect(seuilEffectif_w(avecFond(0.3, 0))).toBe(SEUIL);
    const alea = creerAlea(21);
    const profil: (readonly [number, number])[] = Array.from({ length: 80 }, () => [[0, 100, 250, 280, 400, 900][Math.floor(alea.suivant() * 6)] ?? 0, 30]);
    const plein = rouler(depart({ sensibiliteFond_ratio: 0 }), profil);
    const use = rouler(depart({ sensibiliteFond_ratio: 0, fond_j: 0.2 * FOND_MAX }), profil);
    expect(moi(use).explosion_j).toBe(moi(plein).explosion_j);
    expect(moi(use).travail_j).toBe(moi(plein).travail_j);
    expect(moi(use).position.s_m).toBe(moi(plein).position.s_m);
    // témoin positif : avec le coefficient, un fond usé change bien le résultat
    const a = rouler(depart({ fond_j: 0.2 * FOND_MAX }), profil);
    const b = rouler(depart(), profil);
    expect(moi(a).explosion_j).not.toBe(moi(b).explosion_j);
  });

  it('plus le fond est bas, plus l’explosion est entamée pour le même effort (3 niveaux de fond, 2 minutes à 275 W)', () => {
    const e = [1, 0.6, 0.2].map((f) => moi(rouler(depart({ fond_j: f * FOND_MAX, sensibiliteFond_ratio: 0.3 }), [[275, 120]])).explosion_j);
    expect(e[1]).toBeLessThan(e[0] ?? 0);
    expect(e[2]).toBeLessThan(e[1] ?? 0);
  });
});

describe('UF 3.3b — ce que le coureur peut en savoir', () => {
  it('l’Observation expose le fond en rapport, qui ne remonte pas ; ni le coefficient ni le seuil effectif ne se voient', () => {
    const o = observer(depart({ fond_j: 0.25 * FOND_MAX }), 'coureur');
    expect(o.corps.fond_ratio).toBeCloseTo(0.25, 12);
    expect(observer(depart({ fond_j: 0.25 * FOND_MAX, sensibiliteFond_ratio: 0.5, seuil_w: 350 }), 'coureur')).toEqual(o);
  });

  it('sur la chaîne complète du coureur (il suit son plan d’effort), le fond baisse lentement et ne remonte jamais (4 000 pas)', () => {
    const sim = creerSimulation(3);
    let avant = 1;
    for (let i = 0; i < 4_000; i++) {
      sim.avancer(1);
      const f = sim.instantane().coureurs[0]?.fond_ratio ?? NaN;
      expect(f).toBeLessThanOrEqual(avant);
      avant = f;
    }
    expect(avant).toBeLessThan(1);
    expect(avant).toBeGreaterThan(0.85); // 1 000 s près de son seuil, sur une étape de 100 km : 7 % de fond environ
  });

  it('l’instantané (pour les diagnostics) donne le seuil du moment : nominal au départ, abaissé par le fond ensuite', () => {
    const sim = creerSimulation(3);
    sim.avancer(1);
    expect(sim.instantane().coureurs[0]?.seuil_w).toBeCloseTo(SEUIL, 1);
    sim.avancer(8_000);
    const apres = sim.instantane().coureurs[0];
    expect(apres?.seuil_w).toBeLessThan(SEUIL);
    expect(apres?.seuil_w).toBeGreaterThan(SEUIL * (1 - K));
  });
});
