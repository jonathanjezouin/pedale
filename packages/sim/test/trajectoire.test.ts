import { describe, expect, it } from 'vitest';
import {
  TRAJECTOIRE, creerLargeur, creerRoute, creerRoute2D, creerTrajectoire, LIGNES, type Ligne, type SegmentRoute,
} from '../src/monde/index.ts';
import type { Etape } from '../src/monde/index.ts';
import { TYPES_ETAPE, creerEtape } from '../src/moteur/index.ts';

// UF 3.5 — Géométrie de la trajectoire : d(s), trois lignes, distance parcourue, bornes de pente et de courbure du décalage.

const A_MAX = (largeur_m: number): number => largeur_m / 2 - TRAJECTOIRE.margeBord_m;

/** Étape synthétique (arcs et droites, largeur constante) : seules les propriétés que lit la trajectoire sont fournies. */
function etapeSynthetique(segments: readonly SegmentRoute[], largeur_m = 7) {
  const route = creerRoute(segments);
  const r2 = creerRoute2D(route, creerLargeur([{ debut_m: 0, fin_m: route.longueur_m, largeurDebut_m: largeur_m, largeurFin_m: largeur_m }]));
  const etape = {
    longueur_m: route.longueur_m,
    lire: (s: number) => ({ courbure_rad_m: route.point(s).courbure_rad_m }),
    demiChaussee: (s: number) => r2.demiChaussee_m(s),
    versMonde: (s: number, d: number) => { const q = r2.versMonde(s, d); return { x_m: q.x_m, y_m: q.y_m }; },
  } as unknown as Etape;
  return { etape, route, r2 };
}
/** Un virage isolé : 500 m de droite, un arc de rayon R sur l'angle θ (gauche si signe > 0), 500 m de droite. */
function virageIsole(R_m: number, theta_rad: number, signe = 1, largeur_m = 7) {
  const arc = R_m * theta_rad;
  const s = etapeSynthetique([{ longueur_m: 500, courbure_rad_m: 0 }, { longueur_m: arc, courbure_rad_m: signe / R_m }, { longueur_m: 500, courbure_rad_m: 0 }], largeur_m);
  return { ...s, c0: 500, c1: 500 + arc, milieu: 500 + arc / 2, arc };
}
/** Longueur de la polyligne des points réels (s, d(s)) : une mesure indépendante de la formule de longueur. */
function polyligne(etape: Etape, d: (s: number) => number, s0: number, s1: number, pas = 0.5): number {
  let total = 0, prec = etape.versMonde(s0, d(s0));
  for (let s = s0 + pas; s < s1 + pas / 2; s += pas) {
    const sc = Math.min(s, s1); const q = etape.versMonde(sc, d(sc));
    total += Math.hypot(q.x_m - prec.x_m, q.y_m - prec.y_m); prec = q;
  }
  return total;
}
const ROUTES: [string, number][] = TYPES_ETAPE.flatMap((t) => [[t, 3], [t, 8]] as [string, number][]);
const etapeReelle = (type: string, graine: number, km = 20) => creerEtape(graine, type as (typeof TYPES_ETAPE)[number], km * 1000);

describe('UF 3.5 — la distance parcourue est celle de la ligne réellement tracée', () => {
  for (const [type, graine] of ROUTES) {
    it(`${type} (graine ${graine}) : formule de longueur = longueur de la polyligne des points réels, à 6·10⁻⁵ près, sur toute l’étape et sur 6 tronçons, pour les 3 lignes`, () => {
      const e = etapeReelle(type, graine);
      for (const ligne of LIGNES) {
        const t = creerTrajectoire(e, ligne);
        expect(t.longueurParcourue(0, e.longueur_m) / polyligne(e, (s) => t.decalage(s), 0, e.longueur_m)).toBeCloseTo(1, 4);
        for (const [a, b] of [[500, 1_700], [3_100, 4_900], [7_000, 9_000], [11_250, 12_001], [15_000, 16_500], [18_000, 19_900]]) {
          const mesure = polyligne(e, (s) => t.decalage(s), a as number, b as number);
          // 6·10⁻⁵ : la formule intègre aux échantillons (2 m) et se trompe un peu aux sauts de courbure de l'axe (0,07 m sur 2 km de lacets, mesuré)
          expect(Math.abs(t.longueurParcourue(a as number, b as number) / mesure - 1), `${ligne} [${a}, ${b}]`).toBeLessThan(6e-5);
        }
      }
    });
  }

  it('la médiane est l’axe : décalage nul, longueur égale à l’abscisse', () => {
    const e = etapeReelle('montagne', 3);
    const t = creerTrajectoire(e, 'mediane');
    for (let s = 0; s <= e.longueur_m; s += 137) { expect(t.decalage(s)).toBe(0); expect(t.pente(s)).toBe(0); }
    expect(t.longueurParcourue(0, e.longueur_m)).toBeCloseTo(e.longueur_m, 6);
    expect(t.longueurParcourue(1_234, 5_678)).toBeCloseTo(5_678 - 1_234, 6);
  });
});

describe('UF 3.5 — proportions géométriques dans un virage isolé (rayon 300 m, 150°, route de 7 m)', () => {
  const R = 300, theta = (150 * Math.PI) / 180, a = A_MAX(7);
  const v = virageIsole(R, theta);
  const ext = creerTrajectoire(v.etape, 'exterieure'), med = creerTrajectoire(v.etape, 'mediane'), cou = creerTrajectoire(v.etape, 'course');

  it('extérieure : au cœur du virage, elle est à l’extérieur à la marge du bord, et chaque mètre d’abscisse coûte (R + a)/R mètres de route', () => {
    expect(ext.decalage(v.milieu)).toBeCloseTo(-a, 3); // virage à gauche : l'extérieur est à droite, donc négatif
    const [s0, s1] = [v.c0 + 300, v.c1 - 300];
    expect(ext.longueurParcourue(s0, s1) / (s1 - s0)).toBeCloseTo((R + a) / R, 4);
  });

  it('de course : au milieu du virage elle serre l’intérieur à la marge du bord, et chaque mètre coûte (R − a)/R mètres', () => {
    expect(cou.decalage(v.milieu)).toBeCloseTo(a, 3);
    expect(cou.longueurParcourue(v.milieu - 10, v.milieu + 10) / 20).toBeCloseTo((R - a) / R, 3);
  });

  it('de course : à l’entrée et à la sortie elle est à l’extérieur, bien avant d’avoir atteint l’apex', () => {
    expect(Math.min(...Array.from({ length: 200 }, (_, i) => cou.decalage(v.c0 - 100 + i)))).toBeLessThan(-0.6 * a);
    expect(Math.min(...Array.from({ length: 200 }, (_, i) => cou.decalage(v.c1 - 100 + i)))).toBeLessThan(-0.6 * a);
    expect(cou.decalage(v.c0 + 0.4 * v.arc)).toBeGreaterThan(0.9 * a); // l'apex est tenu sur le milieu du virage
  });

  it('les trois lignes sont ordonnées : course < médiane < extérieure, et les écarts sont de l’ordre de a·θ (7,2 m ici)', () => {
    const [s0, s1] = [0, v.route.longueur_m];
    const le = ext.longueurParcourue(s0, s1), lm = med.longueurParcourue(s0, s1), lc = cou.longueurParcourue(s0, s1);
    expect(lm).toBeCloseTo(v.route.longueur_m, 6);
    expect(lc).toBeLessThan(lm);
    expect(lm).toBeLessThan(le);
    const a_theta = a * theta;
    expect(le - lm).toBeGreaterThan(0.8 * a_theta);
    expect(le - lm).toBeLessThan(1.02 * a_theta);
    expect(lm - lc).toBeGreaterThan(0.25 * a_theta); // la ligne de course gagne une part nette de ce que perd l'extérieure
    expect(lm - lc).toBeLessThan(a_theta);
  });

  it('virage à droite : tout est le miroir du virage à gauche (décalages opposés, mêmes longueurs), pour l’extérieure et la course', () => {
    const g = virageIsole(R, theta, 1), d = virageIsole(R, theta, -1);
    for (const ligne of ['exterieure', 'course'] as Ligne[]) {
      const tg = creerTrajectoire(g.etape, ligne), td = creerTrajectoire(d.etape, ligne);
      for (let s = 0; s <= g.route.longueur_m; s += 7) expect(td.decalage(s)).toBeCloseTo(-tg.decalage(s), 9);
      expect(td.longueurParcourue(0, d.route.longueur_m)).toBeCloseTo(tg.longueurParcourue(0, g.route.longueur_m), 9);
    }
  });

  it('un virage de plus en plus serré allonge davantage l’extérieure : l’écart de longueur croît quand le rayon baisse, à angle égal (R = 400, 200, 100, 60)', () => {
    const ecarts = [400, 200, 100, 60].map((r) => {
      const w = virageIsole(r, Math.PI / 2);
      return creerTrajectoire(w.etape, 'exterieure').longueurParcourue(0, w.route.longueur_m) - w.route.longueur_m;
    });
    // l'écart est ≈ a·θ pour un virage long devant l'échelle de lissage ; plus le virage est court, moins la ligne a le temps de s'écarter
    for (const e of ecarts) { expect(e).toBeGreaterThan(0); expect(e).toBeLessThan(A_MAX(7) * (Math.PI / 2) * 1.02); }
  });

  it('une route sans virage : les trois lignes sont l’axe (décalage nul, longueur égale)', () => {
    const w = etapeSynthetique([{ longueur_m: 3_000, courbure_rad_m: 0 }]);
    for (const ligne of LIGNES) {
      const t = creerTrajectoire(w.etape, ligne);
      for (let s = 0; s <= 3_000; s += 100) expect(Math.abs(t.decalage(s))).toBeLessThan(1e-12);
      expect(t.longueurParcourue(0, 3_000)).toBeCloseTo(3_000, 9);
    }
  });
});

describe('UF 3.5 — sur les vraies routes, la ligne qui coupe le virage est plus courte que l’extérieure', () => {
  /** Virages d'au moins 60° et de rayon d'au plus 400 m, avec 100 m de route avant et après. */
  function virages(e: Etape): { c0: number; c1: number; R: number }[] {
    const k = (s: number) => e.lire(s).courbure_rad_m;
    const res: { c0: number; c1: number; R: number }[] = [];
    const pas = 2;
    let i = 0;
    while (i * pas < e.longueur_m) {
      const kk = k(i * pas);
      if (Math.abs(kk) < 1 / 400) { i++; continue; }
      const sg = Math.sign(kk); let j = i;
      while ((j + 1) * pas < e.longueur_m && Math.sign(k((j + 1) * pas)) === sg && Math.abs(k((j + 1) * pas)) >= 1 / 400) j++;
      const c0 = i * pas, c1 = j * pas;
      if (Math.abs((c1 - c0) * k((c0 + c1) / 2)) >= Math.PI / 3) res.push({ c0, c1, R: 1 / Math.abs(k((c0 + c1) / 2)) });
      i = j + 1;
    }
    return res;
  }

  it('dans chacun des virages de 9 routes de 30 km (3 types × 3 graines) : course < médiane < extérieure', () => {
    let n = 0, mal = 0;
    const rapports: number[] = [];
    for (const type of TYPES_ETAPE) for (const graine of [1, 2, 3]) {
      const e = etapeReelle(type, graine, 30);
      const ext = creerTrajectoire(e, 'exterieure'), med = creerTrajectoire(e, 'mediane'), cou = creerTrajectoire(e, 'course');
      for (const { c0, c1 } of virages(e)) {
        const a = Math.max(0, c0 - 100), b = Math.min(e.longueur_m, c1 + 100);
        const le = ext.longueurParcourue(a, b), lm = med.longueurParcourue(a, b), lc = cou.longueurParcourue(a, b);
        n++; if (!(lc < lm && lm < le)) mal++;
        rapports.push((le - lc) / lm);
      }
    }
    expect(n).toBeGreaterThan(150);
    expect(mal).toBe(0);
    expect(rapports.reduce((x, y) => x + y, 0) / n).toBeGreaterThan(0.005); // l'écart entre extérieure et course est en moyenne d'au moins 0,5 % de la longueur
  });

  it('sur une étape entière de montagne : course < médiane < extérieure, avec un écart total de plus de 1 %', () => {
    const e = etapeReelle('montagne', 3, 40);
    const [le, lm, lc] = (['exterieure', 'mediane', 'course'] as Ligne[]).map((l) => creerTrajectoire(e, l).longueurParcourue(0, e.longueur_m)) as [number, number, number];
    expect(lc).toBeLessThan(lm);
    expect(lm).toBeLessThan(le);
    expect((le - lc) / lm).toBeGreaterThan(0.01);
  });
});

describe('UF 3.5 — la forme de la ligne de course est la plus rapide, avec une vitesse limitée par la courbure de la ligne', () => {
  // Modèle de contrôle (celui de l'UF 3.6 sera plus complet) : v ≤ min(16 m/s, √(3 m/s² / |courbure de la ligne|)), accélération 1 m/s², freinage 3 m/s², le long de la ligne.
  function tempsCumule(t: ReturnType<typeof creerTrajectoire>, L: number): Float64Array {
    const n = Math.floor(L), dl = new Float64Array(n), v = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) dl[i] = t.longueurParcourue(i, i + 1);
    for (let i = 0; i <= n; i++) v[i] = Math.min(16, Math.sqrt(3 / Math.max(1e-6, Math.abs(t.courbure(i)))));
    for (let i = 1; i <= n; i++) v[i] = Math.min(v[i] as number, Math.sqrt((v[i - 1] as number) ** 2 + 2 * 1 * (dl[i - 1] as number)));
    for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i] as number, Math.sqrt((v[i + 1] as number) ** 2 + 2 * 3 * (dl[i] as number)));
    const cum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) cum[i + 1] = (cum[i] as number) + (dl[i] as number) / (0.5 * ((v[i] as number) + (v[i + 1] as number)));
    return cum;
  }

  it('dans chaque virage de 9 routes de 20 km (146 virages d’au moins 60° et de rayon d’au plus 400 m, avec 150 m de route autour) : temps de la course < médiane < extérieure', () => {
    let n = 0, mal = 0, gain = 0;
    for (const type of TYPES_ETAPE) for (const graine of [1, 2, 3]) {
      const e = etapeReelle(type, graine, 20);
      const L = e.longueur_m;
      const tE = tempsCumule(creerTrajectoire(e, 'exterieure'), L), tM = tempsCumule(creerTrajectoire(e, 'mediane'), L), tC = tempsCumule(creerTrajectoire(e, 'course'), L);
      const k = (s: number) => e.lire(s).courbure_rad_m;
      let i = 0;
      while (i * 2 < L) {
        if (Math.abs(k(i * 2)) < 1 / 400) { i++; continue; }
        const sg = Math.sign(k(i * 2)); let j = i;
        while ((j + 1) * 2 < L && Math.sign(k((j + 1) * 2)) === sg && Math.abs(k((j + 1) * 2)) >= 1 / 400) j++;
        const c0 = i * 2, c1 = j * 2;
        i = j + 1;
        if (Math.abs((c1 - c0) * k((c0 + c1) / 2)) < Math.PI / 3) continue;
        const a = Math.floor(Math.max(0, c0 - 150)), b = Math.floor(Math.min(L - 1, c1 + 150));
        const dE = (tE[b] as number) - (tE[a] as number), dM = (tM[b] as number) - (tM[a] as number), dC = (tC[b] as number) - (tC[a] as number);
        n++; if (!(dC < dM && dM < dE)) mal++;
        gain += (dM - dC) / dM;
      }
    }
    expect(n).toBeGreaterThan(120);
    expect(mal).toBe(0);
    expect(gain / n).toBeGreaterThan(0.003); // gain moyen d'au moins 0,3 % du temps du virage
  });
});

describe('UF 3.5 — trajectoire continue, lissée, accélération latérale bornée, toujours sur la chaussée', () => {
  /** ∫|g‴| pour un noyau gaussien d'écart type 1, calculée numériquement (le résultat est c/σ³ pour un écart type σ). */
  const integraleG3 = (() => {
    let s = 0; const h = 1e-3;
    for (let x = -8; x <= 8; x += h) { const g = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI); s += Math.abs((-(x ** 3) + 3 * x) * g) * h; }
    return s;
  })();

  for (const [type, graine] of ROUTES) {
    it(`${type} (graine ${graine}), 3 lignes tous les mètres : |d′| ≤ 5 cm/m, |d″| ≤ 0,003 m⁻¹ (1,2 m/s² à 72 km/h), ≥ 0,73 m du bord, d et d′ sans saut, d″ sans saut au-delà de la borne théorique`, () => {
      const e = etapeReelle(type, graine);
      for (const ligne of LIGNES) {
        const t = creerTrajectoire(e, ligne);
        let pMax = 0, ddMax = 0, dMax = 0, sautD = 0, sautDd = 0, margeMin = Infinity, aLatMax = 0;
        let prec = { d: t.decalage(0), dd: t.courbureDecalage(0) };
        for (let s = 1; s <= e.longueur_m; s += 1) {
          const d = t.decalage(s), dd = t.courbureDecalage(s);
          pMax = Math.max(pMax, Math.abs(t.pente(s))); ddMax = Math.max(ddMax, Math.abs(dd)); dMax = Math.max(dMax, Math.abs(d));
          sautD = Math.max(sautD, Math.abs(d - prec.d)); sautDd = Math.max(sautDd, Math.abs(dd - prec.dd));
          margeMin = Math.min(margeMin, e.demiChaussee(s) - Math.abs(d));
          aLatMax = Math.max(aLatMax, 20 * 20 * Math.abs(dd));
          prec = { d, dd };
        }
        expect(pMax, `${ligne} |d′|`).toBeLessThanOrEqual(TRAJECTOIRE.penteMax_ratio);
        expect(ddMax, `${ligne} |d″|`).toBeLessThanOrEqual(TRAJECTOIRE.courbureDecalageMax_par_m);
        expect(aLatMax).toBeLessThanOrEqual(1.2 + 1e-9);
        expect(margeMin, `${ligne} marge au bord`).toBeGreaterThanOrEqual(TRAJECTOIRE.margeBord_m - 0.03);
        expect(sautD).toBeLessThanOrEqual(TRAJECTOIRE.penteMax_ratio + 1e-9); // continue : au plus la pente maximale par mètre
        const borneDd = (A_MAX(7) * integraleG3) / (t.echelle_m ** 3) * 1.5; // |d‴| ≤ a·∫|g‴| et un pas de 1 m
        expect(sautDd, `${ligne} saut de d″`).toBeLessThanOrEqual(borneDd);
        if (ligne !== 'mediane') expect(dMax).toBeGreaterThan(0.5); // la ligne s'écarte vraiment de l'axe
      }
    });
  }

  it('les bornes sont tenues par construction, pas par chance : sur une route large (10 m) et une route étroite (4 m) elles le sont aussi, avec une échelle de lissage plus grande pour la route large', () => {
    const large = virageIsole(150, Math.PI, 1, 10), etroite = virageIsole(150, Math.PI, 1, 4);
    const echelles: number[] = [];
    for (const w of [large, etroite]) for (const ligne of ['exterieure', 'course'] as Ligne[]) {
      const t = creerTrajectoire(w.etape, ligne);
      echelles.push(t.echelle_m);
      let pMax = 0, ddMax = 0;
      for (let s = 0; s <= w.route.longueur_m; s += 0.5) { pMax = Math.max(pMax, Math.abs(t.pente(s))); ddMax = Math.max(ddMax, Math.abs(t.courbureDecalage(s))); }
      expect(pMax).toBeLessThanOrEqual(TRAJECTOIRE.penteMax_ratio);
      expect(ddMax).toBeLessThanOrEqual(TRAJECTOIRE.courbureDecalageMax_par_m);
    }
    expect(echelles[0]).toBeGreaterThan(echelles[2] as number); // route large : lissage plus long
  });

  it('la borne de courbure du décalage est aussi tenue quand c’est elle qui commande l’échelle de lissage (borne ramenée à 0,0005 m⁻¹ : lissage plus long, |d″| ≤ 0,0005)', () => {
    const e = etapeReelle('vallonne', 3, 20);
    for (const ligne of ['exterieure', 'course'] as Ligne[]) {
      const normale = creerTrajectoire(e, ligne);
      const stricte = creerTrajectoire(e, ligne, { ...TRAJECTOIRE, courbureDecalageMax_par_m: 0.0005 });
      expect(stricte.echelle_m).toBeGreaterThan(1.5 * normale.echelle_m);
      let ddMax = 0, pMax = 0;
      for (let s = 0; s <= e.longueur_m; s += 1) { ddMax = Math.max(ddMax, Math.abs(stricte.courbureDecalage(s))); pMax = Math.max(pMax, Math.abs(stricte.pente(s))); }
      expect(ddMax).toBeLessThanOrEqual(0.0005);
      expect(pMax).toBeLessThan(TRAJECTOIRE.penteMax_ratio);
    }
  });

  it('plus la ligne est lisse, plus le rétrécissement de la chaussée est respecté : la ligne ne sort jamais de l’amplitude permise là où la route se rétrécit', () => {
    const e = etapeReelle('montagne', 8, 20);
    for (const ligne of ['exterieure', 'course'] as Ligne[]) {
      const t = creerTrajectoire(e, ligne);
      for (let s = 0; s <= e.longueur_m; s += 0.5) expect(Math.abs(t.decalage(s))).toBeLessThanOrEqual(e.demiChaussee(s) - TRAJECTOIRE.margeBord_m + 0.02);
    }
  });

  it('la courbure de la ligne dans le plan est celle du cercle qui passe par trois points consécutifs de la polyligne réelle (hors des sauts de courbure de l’axe)', () => {
    const e = etapeReelle('vallonne', 8, 30);
    for (const ligne of ['exterieure', 'course'] as Ligne[]) {
      const t = creerTrajectoire(e, ligne);
      let n = 0, mal = 0, pire = 0;
      for (let s = 100; s < e.longueur_m - 100; s += 29) {
        // on s'écarte des changements de segment : la courbure de l'axe doit être constante sur ± 3 m
        const k0 = e.lire(s).courbure_rad_m;
        if ([-3, -2, -1, 1, 2, 3].some((x) => e.lire(s + x).courbure_rad_m !== k0)) continue;
        const a = e.versMonde(s - 1, t.decalage(s - 1)), b = e.versMonde(s, t.decalage(s)), c = e.versMonde(s + 1, t.decalage(s + 1));
        const ab = Math.hypot(b.x_m - a.x_m, b.y_m - a.y_m), bc = Math.hypot(c.x_m - b.x_m, c.y_m - b.y_m), ac = Math.hypot(c.x_m - a.x_m, c.y_m - a.y_m);
        const k = (2 * ((b.x_m - a.x_m) * (c.y_m - a.y_m) - (b.y_m - a.y_m) * (c.x_m - a.x_m))) / (ab * bc * ac);
        const ecart = Math.abs(k - t.courbure(s));
        n++; pire = Math.max(pire, ecart); if (ecart > 5e-6) mal++;
      }
      expect(n).toBeGreaterThan(500);
      expect(mal, `${ligne} : pire écart ${pire}`).toBe(0);
    }
  });
});

describe('UF 3.5 — usage : cache, déterminisme, bords', () => {
  it('l’étape rend la même trajectoire à chaque demande, trois lignes distinctes, et la même graine donne les mêmes décalages', () => {
    const a = creerEtape(5, 'vallonne', 20_000), b = creerEtape(5, 'vallonne', 20_000);
    expect(a.trajectoire('course')).toBe(a.trajectoire('course'));
    expect(a.trajectoire('course')).not.toBe(a.trajectoire('exterieure'));
    for (let s = 0; s <= 20_000; s += 111) {
      expect(a.trajectoire('course').decalage(s)).toBe(b.trajectoire('course').decalage(s));
      expect(a.trajectoire('exterieure').decalage(s)).toBe(b.trajectoire('exterieure').decalage(s));
    }
  });

  it('calculer les lignes ne modifie pas la route : mêmes lectures avant et après', () => {
    const e = creerEtape(7, 'montagne', 20_000);
    const avant = JSON.stringify([0, 3_000, 9_999, 15_000].map((s) => e.lire(s)));
    for (const l of LIGNES) e.trajectoire(l).longueurParcourue(0, 20_000);
    expect(JSON.stringify([0, 3_000, 9_999, 15_000].map((s) => e.lire(s)))).toBe(avant);
  });

  it('hors de l’étape, les valeurs sont celles des extrémités (pas d’extrapolation) ; une étape très courte fonctionne', () => {
    const e = creerEtape(2, 'montagne', 20_000);
    const t = e.trajectoire('course');
    expect(t.decalage(-50)).toBe(t.decalage(0));
    expect(t.decalage(e.longueur_m + 50)).toBe(t.decalage(e.longueur_m));
    const court = etapeSynthetique([{ longueur_m: 1, courbure_rad_m: 0 }]);
    const tc = creerTrajectoire(court.etape, 'course');
    expect(tc.decalage(0.5)).toBe(0);
    expect(tc.longueurParcourue(0, 1)).toBeCloseTo(1, 9);
  });

  it('une étape de 100 km se calcule en moins de 3 s pour les trois lignes (mesure de contrôle, pas un chrono précis)', () => {
    const e = creerEtape(4, 'montagne', 100_000);
    const t0 = performance.now();
    for (const l of LIGNES) e.trajectoire(l);
    expect(performance.now() - t0).toBeLessThan(3_000);
  });
});
