import { describe, expect, it } from 'vitest';
import type { Commandes } from '../src/contrats/index.ts';
import { EXPLOSION, PHYSIQUE, appliquerPhysique, creerMonde, observer, type CoureurReel, type EtatMonde } from '../src/monde/index.ts';
import { COUREUR_REFERENCE } from '../src/monde/parametres.ts';
import { creerAlea, creerEtape, creerSimulation } from '../src/moteur/index.ts';

// UF 3.3a — Explosion (W′), sprint, compteur de travail mécanique.

const DT = 0.25;
const SEUIL = COUREUR_REFERENCE.seuil_w; // 280 W
const W_PRIME = COUREUR_REFERENCE.explosion_j; // 18 kJ
const P_MAX = COUREUR_REFERENCE.puissanceMax_w; // 1 000 W

function routeFictive(pente_ratio: number) {
  const base = creerEtape(1, 'plaine', 100_000);
  return { ...base, lire: (s_m: number) => ({ ...base.lire(s_m), pente_ratio, cap_rad: 0, courbure_rad_m: 0 }), demiChaussee: () => 3 };
}
// Le coefficient du fond sur le seuil est mis à zéro : les tests de l'explosion isolent les deux réserves (UF 3.3b).
const depart = (pente = 0, modifs: Partial<CoureurReel> = {}): EtatMonde => {
  const m = creerMonde(routeFictive(pente));
  return { ...m, coureurs: m.coureurs.map((c) => ({ ...c, sensibiliteFond_ratio: 0, ...modifs })) };
};
const cmd = (P_w: number): Commandes => ({ etage: 'commandes', instant_s: 0, puissanceVisee_w: P_w, positionLateraleVisee_m: 0, freinage_ratio: 0 });
const moi = (m: EtatMonde): CoureurReel => { const c = m.coureurs[0]; if (!c) throw new Error('pas de coureur'); return c; };
/** Fait rouler `duree_s` à puissance visée constante. */
function rouler(m0: EtatMonde, P_w: number, duree_s: number, dt_s = DT): EtatMonde {
  let m = m0;
  const commandes = new Map([['coureur', cmd(P_w)]]);
  for (let t = 0; t < duree_s - 1e-9; t += dt_s) m = appliquerPhysique(m, commandes, dt_s);
  return m;
}

describe('UF 3.3a — explosion (W′) : elle se vide au-dessus du seuil', () => {
  it('baisse exactement de (P − seuil) × durée, pour 6 puissances et 3 durées', () => {
    for (const exces of [10, 50, 120, 250, 400, 600]) {
      for (const duree of [3, 10, 20]) {
        const apres = moi(rouler(depart(), SEUIL + exces, duree));
        const attendu = Math.max(0, W_PRIME - exces * duree);
        expect(apres.explosion_j, `${exces} W au-dessus, ${duree} s`).toBeCloseTo(attendu, 6);
      }
    }
  });

  it('ne bouge pas de façon sensible tant qu’on reste au seuil de très près par le haut, et se vide d’autant plus vite qu’on est haut', () => {
    const apres = [20, 100, 300].map((e) => moi(rouler(depart(), SEUIL + e, 20)).explosion_j);
    expect(apres[0]).toBeGreaterThan(apres[1] ?? Infinity);
    expect(apres[1]).toBeGreaterThan(apres[2] ?? Infinity);
  });

  it('à zéro, le coureur ne peut plus dépasser son seuil : la puissance délivrée retombe exactement au seuil', () => {
    let m = depart();
    const commandes = new Map([['coureur', cmd(SEUIL + 300)]]);
    let tVide = -1;
    for (let i = 0; i < 400; i++) {
      m = appliquerPhysique(m, commandes, DT);
      expect(moi(m).explosion_j).toBeGreaterThanOrEqual(0);
      if (tVide < 0 && moi(m).explosion_j === 0) tVide = m.instant_s;
    }
    expect(tVide).toBeCloseTo(W_PRIME / 300, 0); // 60 s à 300 W au-dessus du seuil
    expect(moi(m).puissanceDelivree_w).toBe(SEUIL);
    expect(moi(m).explosion_j).toBe(0);
  });

  it('le pas qui vide l’explosion ne dépense jamais plus que ce qui reste : la réserve tombe pile à zéro, sans créer d’énergie', () => {
    let m = depart(0, { explosion_j: 1_000, puissanceMax_w: 10_000 });
    m = appliquerPhysique(m, new Map([['coureur', cmd(SEUIL + 5_000)]]), DT);
    expect(moi(m).explosion_j).toBe(0);
    expect((moi(m).puissanceDelivree_w - SEUIL) * DT).toBeCloseTo(1_000, 9);
  });

  it('vide, le coureur peut encore rouler au seuil, indéfiniment, sans que l’explosion ne bouge', () => {
    const m = rouler(depart(0, { explosion_j: 0 }), SEUIL, 600);
    expect(moi(m).explosion_j).toBe(0);
    expect(moi(m).puissanceDelivree_w).toBe(SEUIL);
  });
});

describe('UF 3.3a — explosion (W′) : elle se recharge en dessous du seuil', () => {
  it('suit la loi exponentielle attendue (comparée à une formule écrite à part), pour 5 puissances', () => {
    const w0 = 3_000;
    for (const P of [0, 100, 200, 250, 270]) {
      const m = rouler(depart(0, { explosion_j: w0 }), P, 180);
      // solution exacte de dW/dt = r·(seuil − P)·(Wmax − W)/Wmax, écrite ici indépendamment de la physique
      const attendu = W_PRIME - (W_PRIME - w0) * Math.exp(-0.2 * (SEUIL - P) * 180 / W_PRIME);
      expect(moi(m).explosion_j / attendu, `${P} W`).toBeCloseTo(1, 9);
    }
  });

  it('d’autant plus vite que la puissance est basse (strictement) ; jamais au-dessus du maximum ; jamais en baisse', () => {
    const apres = [0, 80, 160, 240, 279].map((P) => moi(rouler(depart(0, { explosion_j: 2_000 }), P, 120)).explosion_j);
    for (let i = 1; i < apres.length; i++) expect(apres[i]).toBeLessThan(apres[i - 1] ?? 0);
    let m = depart(0, { explosion_j: 500 });
    let avant = 500;
    for (let i = 0; i < 12_000; i++) { // 3 000 s à 150 W
      m = appliquerPhysique(m, new Map([['coureur', cmd(150)]]), DT);
      expect(moi(m).explosion_j).toBeGreaterThanOrEqual(avant);
      expect(moi(m).explosion_j).toBeLessThanOrEqual(W_PRIME);
      avant = moi(m).explosion_j;
    }
    expect(avant).toBeGreaterThan(0.95 * W_PRIME); // 3 000 s plus tard à 150 W : presque pleine
  });

  it('une explosion pleine reste pleine en roulant au seuil ou en dessous (sans dépasser le maximum)', () => {
    expect(moi(rouler(depart(), SEUIL, 300)).explosion_j).toBe(W_PRIME);
    expect(moi(rouler(depart(), 100, 300)).explosion_j).toBe(W_PRIME);
  });

  it('le résultat ne dépend presque pas du pas de temps (0,25 s contre 0,05 s : 0,1 %)', () => {
    const a = moi(rouler(depart(0, { explosion_j: 2_000 }), 150, 120, 0.25)).explosion_j;
    const b = moi(rouler(depart(0, { explosion_j: 2_000 }), 150, 120, 0.05)).explosion_j;
    expect(Math.abs(a - b) / b).toBeLessThan(0.001);
    const c = moi(rouler(depart(), SEUIL + 150, 40, 0.25)).explosion_j;
    const d = moi(rouler(depart(), SEUIL + 150, 40, 0.05)).explosion_j;
    expect(c).toBeCloseTo(d, 6); // la dépense au-dessus du seuil est exacte, quel que soit le pas
  });
});

describe('UF 3.3a — pas de repas gratuit autour du seuil', () => {
  it('à zéro d’explosion, demander toujours plus que le seuil pendant 2 heures donne une puissance moyenne qui ne dépasse pas le seuil (plus le reste de l’explosion de départ)', () => {
    const duree = 7_200;
    const m = rouler(depart(), P_MAX, duree);
    expect(moi(m).travail_j / duree).toBeLessThanOrEqual(SEUIL + W_PRIME / duree + 1e-9);
    expect(moi(m).travail_j / duree).toBeGreaterThan(SEUIL); // et il a bien pu dépasser le seuil grâce à l'explosion de départ
  });

  it('quelle que soit la stratégie (3 stratégies pulsées et 3 tirages au hasard, 3 heures), le travail ne dépasse jamais seuil × durée + explosion maximale', () => {
    const strategies: ((i: number) => number)[] = [
      (i) => ((i % 240) < 40 ? P_MAX : 150), // 10 s de sprint toutes les minutes
      (i) => ((i % 40) < 20 ? 500 : 0), // 5 s à 500 W, 5 s à 0
      (i) => ((i % 4_000) < 400 ? 400 : 260), // 100 s de force puis de la tenue
    ];
    for (const graine of [1, 2, 3]) {
      const alea = creerAlea(graine);
      let P = 0, bloc = 0;
      strategies.push(() => { if (bloc-- <= 0) { bloc = 2 + Math.floor(alea.suivant() * 200); P = alea.suivant() * 1_200; } return P; });
    }
    for (const strategie of strategies) {
      let m = depart();
      const pas = 3 * 3_600 / DT;
      for (let i = 0; i < pas; i++) m = appliquerPhysique(m, new Map([['coureur', cmd(strategie(i))]]), DT);
      expect(moi(m).travail_j).toBeLessThanOrEqual(SEUIL * pas * DT + W_PRIME + 1e-6);
    }
  });
});

describe('UF 3.3a — sprint', () => {
  it('la puissance est plafonnée par la puissance maximale du coureur, même quand on en demande beaucoup plus', () => {
    const m = rouler(depart(), 5_000, 5);
    expect(moi(m).puissanceDelivree_w).toBe(P_MAX);
    expect(moi(depart(0, { puissanceMax_w: 700 })).puissanceMax_w).toBe(700);
    expect(moi(rouler(depart(0, { puissanceMax_w: 700 }), 5_000, 5)).puissanceDelivree_w).toBe(700);
  });

  it('un sprint de 10 à 15 s à puissance maximale consomme une part importante de l’explosion (35 à 65 %)', () => {
    for (const duree of [10, 12, 15]) {
      const part = 1 - moi(rouler(depart(), P_MAX, duree)).explosion_j / W_PRIME;
      expect(part, `${duree} s`).toBeGreaterThan(0.35);
      expect(part, `${duree} s`).toBeLessThan(0.65);
      expect(part).toBeCloseTo((P_MAX - SEUIL) * duree / W_PRIME, 6);
    }
  });

  it('il ne peut pas être répété sans récupération : le deuxième sprint de 15 s tourne court, le coureur retombe au seuil', () => {
    let m = rouler(depart(), P_MAX, 15);
    const apres1 = moi(m).explosion_j;
    expect(apres1).toBeGreaterThan(0); // le premier est complet
    const puissances: number[] = [];
    const commandes = new Map([['coureur', cmd(P_MAX)]]);
    for (let t = 0; t < 15; t += DT) { m = appliquerPhysique(m, commandes, DT); puissances.push(moi(m).puissanceDelivree_w); }
    expect(puissances[0]).toBe(P_MAX);
    expect(puissances[puissances.length - 1]).toBe(SEUIL);
    expect(puissances.filter((p) => p === P_MAX).length).toBeLessThan(puissances.length - 10); // plus de 2,5 s au seuil sur 15 s
    expect(moi(m).explosion_j).toBe(0);
  });

  it('après une récupération (15 minutes à 100 W), un sprint complet de 15 s redevient possible', () => {
    let m = rouler(depart(), P_MAX, 15);
    m = rouler(m, 100, 900);
    expect(moi(m).explosion_j).toBeGreaterThan(0.8 * W_PRIME);
    const commandes = new Map([['coureur', cmd(P_MAX)]]);
    for (let t = 0; t < 15; t += DT) {
      m = appliquerPhysique(m, commandes, DT);
      expect(moi(m).puissanceDelivree_w).toBe(P_MAX);
    }
  });

  it('il n’existe que deux réserves (fond et explosion) : l’état du coureur n’a pas de troisième', () => {
    const cles = Object.keys(moi(depart())).sort();
    expect(cles.filter((k) => /reserve|energie|sprint|_j$/i.test(k) && k !== 'travail_j')).toEqual(['explosion_j', 'explosionMax_j', 'fond_j', 'fondMax_j'].sort());
  });

  it('un sprint accélère vraiment : à puissance maximale, la vitesse dépasse nettement celle de 250 W', () => {
    const lent = moi(rouler(depart(), 250, 14)).vitesse_m_s;
    const sprint = moi(rouler(depart(), P_MAX, 14)).vitesse_m_s;
    expect(sprint).toBeGreaterThan(lent * 1.3);
  });
});

describe('UF 3.3a — compteur de travail mécanique (conservation)', () => {
  it('égale exactement ∑ P·dt sur un parcours mélangeant sprint, seuil, récupération et roue libre (4 000 pas, 3 pentes)', () => {
    for (const pente of [-0.05, 0, 0.06]) {
      const alea = creerAlea(11 + Math.round(pente * 100));
      let m = depart(pente);
      let somme = 0;
      let bloc = 0, P = 0;
      for (let i = 0; i < 4_000; i++) {
        if (bloc-- <= 0) { bloc = 4 + Math.floor(alea.suivant() * 120); P = [0, 100, 250, 280, 400, 1_000][Math.floor(alea.suivant() * 6)] ?? 0; }
        m = appliquerPhysique(m, new Map([['coureur', cmd(P)]]), DT);
        somme += moi(m).puissanceDelivree_w * DT;
        expect(moi(m).explosion_j).toBeGreaterThanOrEqual(0);
        expect(moi(m).explosion_j).toBeLessThanOrEqual(W_PRIME);
      }
      expect(moi(m).travail_j / somme).toBeCloseTo(1, 12);
      expect(moi(m).travail_j).toBeGreaterThan(0);
    }
  });

  it('ne baisse jamais, et ne se recharge pas : il continue de croître pendant que l’explosion se recharge', () => {
    let m = depart();
    let avant = 0;
    for (let i = 0; i < 600; i++) {
      m = appliquerPhysique(m, new Map([['coureur', cmd(i < 100 ? P_MAX : 120)]]), DT);
      expect(moi(m).travail_j).toBeGreaterThanOrEqual(avant);
      avant = moi(m).travail_j;
    }
    expect(moi(m).explosion_j).toBeGreaterThan(0.1 * W_PRIME); // l'explosion s'est rechargée...
    expect(avant).toBeGreaterThan(100 * DT * P_MAX); // ...mais le travail n'a fait que croître
  });

  it('bilan d’énergie : le travail fourni = énergie potentielle gagnée + énergie cinétique + pertes (roulement, air), à 1 % près, sur 15 minutes à 6 %', () => {
    const pente = 0.06;
    const cosT = 1 / Math.sqrt(1 + pente * pente), sinT = pente * cosT;
    let m = depart(pente, { seuil_w: 5_000 });
    const m0 = moi(m);
    let pertes = 0;
    const dt = 0.05;
    for (let t = 0; t < 900; t += dt) {
      const av = moi(m);
      m = appliquerPhysique(m, new Map([['coureur', cmd(300)]]), dt);
      const ap = moi(m);
      const ds = ap.position.s_m - av.position.s_m;
      pertes += (PHYSIQUE.resistanceRoulement_ratio * ap.masse_kg * PHYSIQUE.gravite_m_s2 * cosT + 0.5 * PHYSIQUE.densiteAir_kg_m3 * PHYSIQUE.surfaceAeroEfficace_m2 * ap.vitesse_m_s ** 2) * ds;
    }
    const c = moi(m);
    const potentielle = c.masse_kg * PHYSIQUE.gravite_m_s2 * sinT * (c.position.s_m - m0.position.s_m);
    const cinetique = 0.5 * c.masse_kg * (c.vitesse_m_s ** 2 - m0.vitesse_m_s ** 2);
    expect((potentielle + cinetique + pertes) / c.travail_j).toBeGreaterThan(0.99);
    expect((potentielle + cinetique + pertes) / c.travail_j).toBeLessThan(1.01);
  });

  it('le compteur du témoin (chaîne complète) égale la somme des puissances délivrées, pas après pas', () => {
    const sim = creerSimulation(3);
    let somme = 0;
    const pas_s = sim.instantane().pas_s;
    for (let i = 0; i < 2_000; i++) {
      sim.avancer(1);
      somme += (sim.instantane().coureurs[0]?.puissance_w ?? 0) * pas_s;
    }
    expect((sim.instantane().coureurs[0]?.travail_j ?? 0) / somme).toBeCloseTo(1, 12);
  });
});

describe('UF 3.3a — ce que le coureur peut en savoir', () => {
  it('l’Observation expose l’explosion en rapport (0 à 1), pas le seuil réel ni le travail', () => {
    const o = observer(depart(0, { explosion_j: W_PRIME / 4 }), 'coureur');
    expect(o.corps.explosion_ratio).toBeCloseTo(0.25, 12);
    expect(Object.keys(o.corps).sort()).toEqual(['explosion_ratio', 'fond_ratio', 'puissanceDelivree_w', 'vitesse_m_s']);
    const autre = observer(depart(0, { explosion_j: W_PRIME / 4, seuil_w: 400, travail_j: 5e6 }), 'coureur');
    expect(autre).toEqual(o); // le seuil réel et le travail ne se voient pas
  });

  it('le rendement de la recharge est un paramètre nommé, entre 0 et 1 : au-delà de 1 on gagnerait de l’énergie à osciller autour du seuil', () => {
    expect(EXPLOSION.rendementRecharge_ratio).toBeGreaterThan(0);
    expect(EXPLOSION.rendementRecharge_ratio).toBeLessThanOrEqual(1);
  });
});
