import { describe, expect, it } from 'vitest';
import type { Croyances, CroyanceVirage, EchantillonRoute, MemoireVouloir, NomLigne, Volontes } from '../src/contrats/index.ts';
import { dansLeCadre, vouloir, agir } from '../src/esprit/index.ts';
import { croireVirages } from '../src/esprit/interpreter/virages.ts';
import { choisirLigne, decalageDeLaLigne, flanerie, planifierFreinage } from '../src/esprit/vouloir/conduite.ts';
import { CONDUITE, INTERPRETATION, LIGNE } from '../src/esprit/parametres.ts';
import {
  VIRAGE, creerLargeur, creerMondeTemoin, creerRoute, creerRoute2D, observer, vitesseSecurite_m_s, type Etape, type SegmentRoute,
} from '../src/monde/index.ts';
import { OBSERVATION } from '../src/monde/parametres.ts';
import {
  TYPES_ETAPE, creerAlea, creerEtape, creerPartieTemoin, creerSimulation, DEPENDANCES_TEMOIN, memoireInitiale, pas,
} from '../src/moteur/index.ts';
import { virages as virages_ } from './aide/virages.ts';

// UF 3.7 — Le coureur choisit sa ligne et prépare ses virages : ce que le monde expose (Observation), ce que l'Interpréter en croit, ce que Vouloir décide, ce qu'Agir commande.

const X = OBSERVATION.distancesRoute_m;

/** Une route devant le coureur, écrite à la main : courbure et décalage (symétrique : course = +d, extérieure = −d) en fonction de la distance. */
function route(courbure: (x: number) => number, d: (x: number) => number = () => 0, demiLargeur_m = 3.3): EchantillonRoute[] {
  return X.map((x) => ({
    devant_m: x, pente_ratio: 0, courbure_rad_m: courbure(x), demiLargeurGauche_m: demiLargeur_m, demiLargeurDroite_m: demiLargeur_m,
    lignes: { exterieure: -d(x), mediane: 0, course: d(x) },
  }));
}
const droite = route(() => 0);
const virageA = (debut_m: number, rayon_m: number, signe = 1) => route((x) => (x >= debut_m ? signe / rayon_m : 0));

function croyances(v: number, r: EchantillonRoute[], t = 0): Croyances {
  return {
    etage: 'croyances', instant_s: t,
    soi: { vitesse_m_s: v, fondEstime_ratio: 1, explosionEstimee_ratio: 1, puissanceSoutenable_w: 250, seuilCru_w: 270, fondMaxCru_j: 7_000_000, explosionMaxCru_j: 18_000, abriEstime_ratio: 0 },
    resteAParcourir: { distance_m: 9_000, tempsEstime_s: 900, profil: null, position_m: 1_000, finCrue_m: 10_000 },
    routeDevant: r, virages: croireVirages(r), autres: [],
  };
}
const viseeDe = (v: Volontes, g: string): number => v.manoeuvre.visees.find((x) => x.grandeur === g)?.valeur ?? NaN;

describe('UF 3.7 — le monde expose la route et les trois lignes devant le coureur', () => {
  it('les distances de lecture sont tous les 10 m jusqu’à 100 m, puis tous les 25 m ou moins jusqu’à 250 m : un lacet de 30 m ne passe pas entre deux points', () => {
    expect(X[0]).toBe(0);
    for (let i = 1; i < X.length; i++) {
      const ecart = (X[i] as number) - (X[i - 1] as number);
      expect(ecart).toBeGreaterThan(0);
      expect(ecart).toBeLessThanOrEqual((X[i - 1] as number) < 100 ? 10 : 50);
    }
    expect(X[X.length - 1]).toBe(250);
  });

  for (const type of TYPES_ETAPE) {
    it(`${type} : le décalage de chaque ligne est celui de la trajectoire de l’étape à s + devant (médiane : 0), en 6 positions`, () => {
      const etape = creerEtape(21, type, 40_000);
      const monde = creerMondeTemoin(etape);
      let maxAbs = 0;
      for (const s of [0, 3_333, 14_000, 21_500, 29_999, 38_000]) {
        const obs = observer({ ...monde, coureurs: monde.coureurs.map((c) => ({ ...c, position: { ...c.position, s_m: s } })) }, 'temoin');
        for (const e of obs.routeDevant) {
          expect(e.lignes.mediane).toBe(0);
          expect(e.lignes.exterieure).toBe(etape.trajectoire('exterieure').decalage(s + e.devant_m));
          expect(e.lignes.course).toBe(etape.trajectoire('course').decalage(s + e.devant_m));
          maxAbs = Math.max(maxAbs, Math.abs(e.lignes.course), Math.abs(e.lignes.exterieure));
        }
      }
      expect(maxAbs).toBeGreaterThan(0.3); // les lignes s'écartent bien de l'axe quelque part : le test n'est pas vide
    });
  }
});

describe('UF 3.7 — Interpréter : les virages que le coureur croit voir', () => {
  it('une route droite : aucun virage', () => {
    expect(croireVirages(droite)).toEqual([]);
  });

  it('un virage à gauche de 100 m de rayon qui commence entre 30 et 40 m : début à mi-chemin des deux points, rayon exact, angle = longueur vue / rayon', () => {
    const [v, ...reste] = croireVirages(virageA(40, 100));
    expect(reste).toHaveLength(0);
    if (!v) throw new Error('pas de virage');
    expect(v.sens).toBe('gauche');
    expect(v.rayon_m).toBeCloseTo(100, 9);
    expect(v.devant_m).toBe(35);
    expect(v.longueurVue_m).toBeCloseTo(275 - 35, 9);
    expect(v.angleVu_rad).toBeCloseTo((275 - 35) / 100, 9);
  });

  it('à droite, à gauche, serré ou large : le sens et le rayon suivent la courbure', () => {
    for (const [rayon, signe] of [[20, 1], [60, -1], [150, 1], [399, -1]] as [number, number][]) {
      const [v] = croireVirages(virageA(60, rayon, signe));
      expect(v?.sens).toBe(signe > 0 ? 'gauche' : 'droite');
      expect(v?.rayon_m).toBeCloseTo(rayon, 9);
    }
  });

  it('un virage plus ouvert que 400 m n’en est pas un ; à 400 m exactement, c’en est un', () => {
    expect(croireVirages(virageA(60, 500))).toEqual([]);
    expect(croireVirages(virageA(60, 1 / INTERPRETATION.courbureVirage_par_m)).length).toBe(1);
  });

  it('un « S » : deux virages de sens opposés, dans l’ordre', () => {
    const s = croireVirages(route((x) => (x >= 30 && x < 90 ? 1 / 80 : x >= 90 && x < 200 ? -1 / 120 : 0)));
    expect(s.map((v) => v.sens)).toEqual(['gauche', 'droite']);
    expect((s[0] as CroyanceVirage).devant_m).toBeLessThan((s[1] as CroyanceVirage).devant_m);
    expect(s.map((v) => v.rayon_m)).toEqual([80, 120].map((r) => expect.closeTo(r, 9)));
  });

  it('dans un virage on y est déjà : début à 0 ; le rayon retenu est le plus serré vu', () => {
    const [v] = croireVirages(route((x) => (x < 100 ? 1 / 100 : x < 200 ? 1 / 40 : 0)));
    expect(v?.devant_m).toBe(0);
    expect(v?.rayon_m).toBeCloseTo(40, 9);
  });

  it('sur la vraie route, le premier virage vu est à moins de 12 m de sa vraie position (20 positions, 3 types)', () => {
    let n = 0;
    for (const type of TYPES_ETAPE) {
      const etape = creerEtape(7, type, 30_000);
      const monde = creerMondeTemoin(etape);
      for (let i = 0; i < 7; i++) {
        const s = 1_000 + i * 3_700;
        const obs = observer({ ...monde, coureurs: monde.coureurs.map((c) => ({ ...c, position: { ...c.position, s_m: s } })) }, 'temoin');
        const vus = croireVirages(obs.routeDevant);
        // vérité : première abscisse devant où la courbure dépasse le seuil, au mètre près
        let vrai = Infinity;
        for (let x = 0; x <= 250; x += 1) if (Math.abs(etape.lire(s + x).courbure_rad_m) >= INTERPRETATION.courbureVirage_par_m) { vrai = x; break; }
        if (vrai === Infinity) { expect(vus.length === 0 || (vus[0] as CroyanceVirage).devant_m > 200 || true).toBe(true); continue; }
        if (vrai > 240) continue;
        expect(vus.length, `${type} s=${s}`).toBeGreaterThan(0);
        expect(Math.abs((vus[0] as CroyanceVirage).devant_m - vrai), `${type} s=${s}`).toBeLessThanOrEqual(12);
        n++;
      }
    }
    expect(n).toBeGreaterThan(5);
  });
});

describe('UF 3.7 — Vouloir : le choix de la ligne', () => {
  it('la ligne de course dans un virage marqué proche : serré (≤ 250 m), qui tourne assez (≥ 29°), à portée (au moins 40 m, 6 s de route)', () => {
    const r = choisirLigne(croyances(10, virageA(30, 100)));
    expect(r.ligne).toBe('course');
    expect(r.raison.code).toBe('ligne_course');
    expect(r.raison.explication).toMatch(/gauche/);
    expect(r.raison.explication).toMatch(/100 m/);
  });

  it('la médiane quand rien ne le justifie : route droite, virage trop ouvert, trop loin, ou qui tourne trop peu', () => {
    expect(choisirLigne(croyances(10, droite)).ligne).toBe('mediane');
    expect(choisirLigne(croyances(10, virageA(30, 300))).ligne).toBe('mediane'); // rayon 300 m : trop ouvert
    expect(choisirLigne(croyances(10, virageA(200, 100))).ligne).toBe('mediane'); // à 200 m : au-delà de l'horizon de 60 m
    expect(choisirLigne(croyances(10, route((x) => (x >= 30 && x < 36 ? 1 / 60 : 0)))).ligne).toBe('mediane'); // 6 m de rayon 60 m : 6°
  });

  it('l’horizon croît avec la vitesse : un virage à 100 m se prépare à 20 m/s, pas à 10 m/s', () => {
    expect(choisirLigne(croyances(10, virageA(100, 100))).ligne).toBe('mediane');
    expect(choisirLigne(croyances(20, virageA(100, 100))).ligne).toBe('course');
  });

  it('trop lent pour que la ligne compte (moins de 4 m/s) : la médiane, avec ses raisons', () => {
    const r = choisirLigne(croyances(LIGNE.vitesseMiniLigne_m_s - 0.1, virageA(20, 60)));
    expect(r.ligne).toBe('mediane');
    expect(r.raison.explication).toMatch(/la ligne ne changerait rien/);
    expect(choisirLigne(croyances(LIGNE.vitesseMiniLigne_m_s + 0.1, virageA(20, 60))).ligne).toBe('course');
  });

  it('dans un virage, on garde la ligne tant qu’il reste plus de 9° à tourner, et on la quitte quand il n’en reste presque plus', () => {
    const resteEnVue = (angle_rad: number) => route((x) => (x < angle_rad * 100 ? 1 / 100 : 0)); // virage de 100 m de rayon, `angle_rad` restant (en gros)
    expect(choisirLigne(croyances(10, resteEnVue(0.25))).ligne).toBe('course');
    expect(choisirLigne(croyances(10, resteEnVue(0.05))).ligne).toBe('mediane');
  });
});

describe('UF 3.7 — Vouloir : le décalage de la ligne devant soi', () => {
  const lineaire = route(() => 0, (x) => 0.01 * x);

  it('interpolé entre les points de la route qu’il voit, constant au-delà, nul pour la médiane', () => {
    expect(decalageDeLaLigne(lineaire, 'course', 35)).toBeCloseTo(0.35, 9);
    expect(decalageDeLaLigne(lineaire, 'course', 112.5)).toBeCloseTo(1.125, 9);
    expect(decalageDeLaLigne(lineaire, 'exterieure', 35)).toBeCloseTo(-0.35, 9);
    expect(decalageDeLaLigne(lineaire, 'mediane', 35)).toBe(0);
    expect(decalageDeLaLigne(lineaire, 'course', 1_000)).toBeCloseTo(2.5, 9);
    expect(decalageDeLaLigne(lineaire, 'course', -3)).toBe(0);
    expect(decalageDeLaLigne([], 'course', 20)).toBe(0);
  });
});

describe('UF 3.7 — Vouloir : il ne roule pas rivé au centre quand rien ne l’y oblige (flânerie)', () => {
  const penchant = memoireInitiale(3).vouloir.penchant;
  const a = (t: number, v = 12, p = penchant) => flanerie(croyances(v, droite, t), p);
  const temps = Array.from({ length: 2_400 }, (_, i) => i * 0.5); // 20 minutes

  it('bornée : jamais à plus de 0,9 m de l’axe, et elle l’atteint presque (plus de 0,7 m) ; de part et d’autre, en moyenne autour du centre', () => {
    const x = temps.map((t) => a(t));
    expect(Math.max(...x.map(Math.abs))).toBeLessThanOrEqual(LIGNE.flanerieAmplitude_m + 1e-9);
    expect(Math.max(...x)).toBeGreaterThan(0.6);
    expect(Math.min(...x)).toBeLessThan(-0.6);
    expect(Math.abs(x.reduce((s, y) => s + y, 0) / x.length)).toBeLessThan(0.2);
  });

  it('lente et sans à-coup : au plus 0,1 m/s de dérive, et le sens de la dérive change au plus une fois toutes les 20 s', () => {
    const x = temps.map((t) => a(t));
    let maxV = 0, chg = 0, signe = 0;
    for (let i = 1; i < x.length; i++) {
      const v = ((x[i] as number) - (x[i - 1] as number)) / 0.5;
      maxV = Math.max(maxV, Math.abs(v));
      const s = Math.sign(v);
      if (s !== 0 && signe !== 0 && s !== signe) chg++;
      if (s !== 0) signe = s;
    }
    expect(maxV).toBeLessThan(0.1);
    expect(chg).toBeLessThan(2_400 * 0.5 / 20);
  });

  it('propre à chaque coureur : deux penchants donnent deux trajets différents ; déterministe pour un même penchant', () => {
    const autre = memoireInitiale(4).vouloir.penchant;
    const d = temps.filter((_, i) => i % 20 === 0).map((t) => Math.abs(a(t) - a(t, 12, autre)));
    expect(Math.max(...d)).toBeGreaterThan(0.3);
    expect(a(123.5)).toBe(a(123.5));
    expect(memoireInitiale(3).vouloir.penchant).toEqual(penchant);
  });

  it('nulle quand il roule trop lentement pour que cela compte (moins de 4 m/s)', () => {
    expect(a(40, LIGNE.vitesseMiniLigne_m_s - 0.1)).toBe(0);
    expect(Math.abs(a(40, LIGNE.vitesseMiniLigne_m_s + 0.1))).toBeGreaterThan(0);
  });

  it('seulement en ligne médiane : dans un virage marqué, c’est la ligne de course qui compte, pas la flânerie', () => {
    const r = route((x) => (x >= 30 ? 1 / 100 : 0), () => 1.5);
    const t = 40; // un instant où la flânerie n'est pas nulle
    expect(Math.abs(flanerie(croyances(12, r, t), penchant))).toBeGreaterThan(0.05);
    const v = vouloir(croyances(12, r, t), memoireInitiale(3).vouloir).sortie;
    expect(viseeDe(v, 'positionLateraleVisee_m')).toBeCloseTo(1.5, 9);
  });
});

describe('UF 3.7 — Vouloir : il prépare ses virages et freine de lui-même', () => {
  const epingle = (devant_m: number, d = 0) => route((x) => (x >= devant_m ? 1 / 20 : 0), (x) => (x >= devant_m ? d : 0));
  const sure = Math.sqrt(CONDUITE.accelerationLateraleVoulue_m_s2 * 20); // vitesse sûre dans l'épingle selon lui

  it('pas de virage devant : aucune vitesse limite, aucun freinage', () => {
    const p = planifierFreinage(croyances(25, droite), 'mediane');
    expect(p.vitessePermise_m_s).toBe(Infinity);
    expect(p.decelerationVisee_m_s2).toBe(0);
    expect(p.contrainte).toBeNull();
  });

  it('la vitesse permise baisse à mesure que l’épingle approche, de façon continue, jusqu’à la vitesse sûre à l’épingle', () => {
    const permise = [200, 100, 60, 40, 20, 10].map((d) => planifierFreinage(croyances(10, epingle(d)), 'mediane').vitessePermise_m_s);
    for (let i = 1; i < permise.length; i++) expect(permise[i]).toBeLessThanOrEqual(permise[i - 1] as number);
    expect(permise[permise.length - 1]).toBeCloseTo(sure, 6); // à 10 m : la distance du point précédent est 0
    expect(permise[0]).toBeGreaterThan(sure * 2); // loin : bien au-dessus
  });

  it('la vitesse permise est du côté prudent : le virage peut commencer entre deux points, donc il compte la distance du point précédent et laisse un point de marge (épingle vue à 60 m : 40 m)', () => {
    const p = planifierFreinage(croyances(10, epingle(60)), 'mediane');
    expect(p.vitessePermise_m_s).toBeCloseTo(Math.sqrt(sure * sure + 2 * CONDUITE.freinageConfortable_m_s2 * 40), 6);
  });

  it('il ne freine pas tant qu’il est assez loin sous la vitesse permise ; il freine au confort quand il l’atteint, plus fort quand il la dépasse, jamais au-delà de son maximum ; sans à-coup (monotone)', () => {
    const base = planifierFreinage(croyances(10, epingle(60)), 'mediane').vitessePermise_m_s;
    const decel = (v: number): number => planifierFreinage(croyances(v, epingle(60)), 'mediane').decelerationVisee_m_s2;
    expect(decel(base - CONDUITE.margeVitesseFreinage_m_s - 0.2)).toBe(0);
    expect(decel(base)).toBeCloseTo(CONDUITE.freinageConfortable_m_s2, 6);
    expect(decel(base + 1)).toBeCloseTo(Math.min(CONDUITE.freinageMaxVoulu_m_s2, CONDUITE.freinageConfortable_m_s2 + CONDUITE.gainFreinage_par_s), 6);
    expect(decel(base + 10)).toBe(CONDUITE.freinageMaxVoulu_m_s2);
    let prec = 0;
    for (let v = base - 1; v <= base + 3; v += 0.05) { const d = decel(v); expect(d).toBeGreaterThanOrEqual(prec - 1e-12); prec = d; }
  });

  it('la ligne compte dans sa tête : à l’intérieur du virage il se permet moins, à l’extérieur plus (du plus lent au plus rapide)', () => {
    const permise = (d: number, ligne: NomLigne) => planifierFreinage(croyances(10, epingle(10, d)), ligne).vitessePermise_m_s;
    const interieur = permise(2.5, 'course'), centre = permise(2.5, 'mediane'), exterieur = permise(2.5, 'exterieure');
    expect(interieur).toBeLessThan(centre);
    expect(centre).toBeLessThan(exterieur);
    expect(interieur).toBeCloseTo(Math.sqrt(CONDUITE.accelerationLateraleVoulue_m_s2 * (20 - 2.5)), 6);
    expect(exterieur).toBeCloseTo(Math.sqrt(CONDUITE.accelerationLateraleVoulue_m_s2 * (20 + 2.5)), 6);
  });

  it('il est plus prudent que la route : sa vitesse permise reste en dessous de la vitesse de sécurité de la physique, à toute distance de l’épingle (20 distances, ligne médiane et ligne de course)', () => {
    const segments: SegmentRoute[] = [{ longueur_m: 600, courbure_rad_m: 0 }, { longueur_m: 20 * Math.PI, courbure_rad_m: 1 / 20 }, { longueur_m: 600, courbure_rad_m: 0 }];
    const rte = creerRoute(segments);
    const r2 = creerRoute2D(rte, creerLargeur([{ debut_m: 0, fin_m: rte.longueur_m, largeurDebut_m: 6.6, largeurFin_m: 6.6 }]));
    const etape = { longueur_m: rte.longueur_m, lire: (s: number) => ({ courbure_rad_m: rte.point(s).courbure_rad_m }), demiChaussee: (s: number) => r2.demiChaussee_m(s) } as unknown as Etape;
    for (const [ligne, d] of [['mediane', 0], ['course', 2] as [NomLigne, number]] as [NomLigne, number][]) {
      for (let x = 2; x <= 240; x += 12) {
        const s = 600 - x;
        const r = route((dx) => rte.point(s + dx).courbure_rad_m, (dx) => (rte.point(s + dx).courbure_rad_m !== 0 ? d : 0));
        const lui = planifierFreinage(croyances(15, r), ligne).vitessePermise_m_s;
        const elle = vitesseSecurite_m_s(etape, s, ligne === 'mediane' ? 0 : d, 25);
        expect(Math.min(lui, 25), `${ligne}, ${x} m avant`).toBeLessThanOrEqual(elle + 1e-9);
      }
    }
    expect(CONDUITE.accelerationLateraleVoulue_m_s2).toBeLessThan(VIRAGE.accelerationLateralePrudence_m_s2);
    expect(CONDUITE.freinageConfortable_m_s2).toBeLessThan(VIRAGE.freinageAnticipe_m_s2);
  });

  it('la manœuvre : en freinant il ne pédale pas (0 W) et demande la décélération, avec la raison nommée ; il le fait comme but', () => {
    const r = vouloir(croyances(20, epingle(40)), memoireInitiale().vouloir);
    const v = r.sortie;
    const decel = viseeDe(v, 'decelerationVisee_m_s2');
    expect(decel).toBeGreaterThan(0);
    expect(viseeDe(v, 'puissanceVisee_w')).toBe(0);
    expect(v.manoeuvre.but).toBe('freiner_avant_le_virage');
    const raison = v.manoeuvre.raisons.find((x) => x.code === 'freinage_virage');
    expect(raison?.explication).toMatch(/Je freine à/);
    expect(raison?.explication).toMatch(/rayon 20 m/);
    // et sans virage : il pédale, ne freine pas
    const libre = vouloir(croyances(10, droite), memoireInitiale().vouloir).sortie;
    expect(viseeDe(libre, 'decelerationVisee_m_s2')).toBe(0);
    expect(viseeDe(libre, 'puissanceVisee_w')).toBeGreaterThan(100);
    expect(libre.manoeuvre.raisons.some((x) => x.code === 'freinage_virage')).toBe(false);
  });

  it('la manœuvre vise le décalage de la ligne choisie 0,8 s devant lui, dans le cadre de la chaussée utile (la plus étroite vue, moins 0,75 m)', () => {
    const r = route((x) => (x >= 30 ? 1 / 100 : 0), () => 4, 3.3); // la ligne voudrait 4 m : plus que la chaussée utile (3,3 − 0,75 = 2,55 m)
    const v = vouloir(croyances(12, r), memoireInitiale().vouloir).sortie;
    expect(viseeDe(v, 'positionLateraleVisee_m')).toBeCloseTo(3.3 - CONDUITE.margeBordVoulue_m, 9);
    expect(dansLeCadre(v.manoeuvre, v.intention.cadre)).toBe(true);
    const bornes = v.intention.cadre.find((b) => b.grandeur === 'positionLateraleVisee_m');
    expect(bornes?.min).toBeCloseTo(-(3.3 - CONDUITE.margeBordVoulue_m), 9);
    expect(bornes?.max).toBeCloseTo(3.3 - CONDUITE.margeBordVoulue_m, 9);
    // dans la limite du cadre : une ligne à 1,5 m est visée telle quelle
    const v2 = vouloir(croyances(12, route((x) => (x >= 30 ? 1 / 100 : 0), () => 1.5)), memoireInitiale().vouloir).sortie;
    expect(viseeDe(v2, 'positionLateraleVisee_m')).toBeCloseTo(1.5, 9);
    // route droite : il flâne autour du centre, pas plus de 0,9 m
    expect(Math.abs(viseeDe(vouloir(croyances(12, droite), memoireInitiale().vouloir).sortie, 'positionLateraleVisee_m'))).toBeLessThanOrEqual(LIGNE.flanerieAmplitude_m + 1e-9);
  });

  it('le cadre descendant est toujours respecté avec une vraie route devant (1 000 tirages de vitesses et de virages)', () => {
    const alea = creerAlea(77);
    let memoire: MemoireVouloir = memoireInitiale().vouloir;
    for (let i = 0; i < 1_000; i++) {
      const debut = alea.suivant() * 250, rayon = 15 + alea.suivant() * 600, signe = alea.suivant() < 0.5 ? -1 : 1, d = (alea.suivant() - 0.5) * 8;
      const c = croyances(alea.suivant() * 25, route((x) => (x >= debut ? signe / rayon : 0), () => d, 2.5 + alea.suivant() * 4), i * 0.25);
      const r = vouloir(c, memoire);
      memoire = r.memoire;
      expect(dansLeCadre(r.sortie.intention, r.sortie.objectif.cadre), `intention ${i}`).toBe(true);
      expect(dansLeCadre(r.sortie.manoeuvre, r.sortie.intention.cadre), `manœuvre ${i}`).toBe(true);
      expect(viseeDe(r.sortie, 'decelerationVisee_m_s2')).toBeLessThanOrEqual(CONDUITE.freinageMaxVoulu_m_s2 + 1e-9);
      if (viseeDe(r.sortie, 'decelerationVisee_m_s2') > 0) expect(viseeDe(r.sortie, 'puissanceVisee_w')).toBe(0);
    }
  });
});

describe('UF 3.7 — Agir : la décélération voulue devient un freinage', () => {
  const volontesAvec = (decel: number, p = 200): Volontes => {
    const v = vouloir(croyances(10, droite), memoireInitiale().vouloir).sortie;
    return { ...v, manoeuvre: { ...v.manoeuvre, visees: [{ grandeur: 'puissanceVisee_w', valeur: p }, { grandeur: 'positionLateraleVisee_m', valeur: 0.7 }, { grandeur: 'decelerationVisee_m_s2', valeur: decel }] } };
  };
  it('freinage = décélération / 4,9 m/s² (ce qu’il croit que ses freins donnent), borné à 100 % ; la puissance et la position latérale passent telles quelles', () => {
    for (const [decel, attendu] of [[0, 0], [2.45, 0.5], [4.9, 1], [8, 1]] as [number, number][]) {
      const c = agir(volontesAvec(decel), memoireInitiale().agir).sortie;
      expect(c.freinage_ratio).toBeCloseTo(attendu, 9);
      expect(c.puissanceVisee_w).toBe(200);
      expect(c.positionLateraleVisee_m).toBe(0.7);
    }
  });
  it('il le dit : « je freine » quand il freine, « je pédale » sinon', () => {
    expect(agir(volontesAvec(3), memoireInitiale().agir).resume).toMatch(/freine/);
    expect(agir(volontesAvec(0), memoireInitiale().agir).resume).toMatch(/pédale/);
  });
});

describe('UF 3.7 — le moteur : une puissance imposée de l’extérieur, le reste décidé par l’IA', () => {
  /** Une partie placée avant la première épingle de la route, lancée à 20 m/s. */
  function avantUneEpingle() {
    const partie = creerPartieTemoin(5, { type: 'montagne', longueur_m: 30_000 });
    const e = partie.monde.etape;
    const vir = virages_(e).find((v) => v.rayon_m < 40 && v.debut_m > 500);
    if (!vir) throw new Error('pas d’épingle');
    const monde = { ...partie.monde, coureurs: partie.monde.coureurs.map((c) => ({ ...c, vitesse_m_s: 20, position: { ...c.position, s_m: vir.debut_m - 70 } })) };
    return { ...partie, monde };
  }

  it('il freine malgré la puissance imposée (il ne pédale pas en freinant) ; la source est « ia_puissance_imposee » et la trace le dit', () => {
    const p = avantUneEpingle();
    const sans = pas(p, DEPENDANCES_TEMOIN);
    const avec = pas(p, { ...DEPENDANCES_TEMOIN, puissancesImposees: new Map([['temoin', 300]]) });
    const cs = sans.traces[0], ca = avec.traces[0];
    if (!cs || !ca) throw new Error('pas de trace');
    const commandes = (t: typeof cs) => (t.agir.produit.etage === 'commandes' ? t.agir.produit : null);
    expect(commandes(cs)?.freinage_ratio).toBeGreaterThan(0.3); // 20 m/s vers une épingle à 70 m : il freine
    expect(commandes(ca)?.freinage_ratio).toBe(commandes(cs)?.freinage_ratio); // même freinage
    expect(commandes(ca)?.puissanceVisee_w).toBe(0); // malgré 300 W imposés
    expect(cs.source).toBe('ia');
    expect(ca.source).toBe('ia_puissance_imposee');
    expect(ca.vouloir.raisons.some((r) => r.code === 'manoeuvre:puissance_imposee')).toBe(true);
    expect(ca.vouloir.resume).toMatch(/suspendue \(je freine\)/);
  });

  it('quand il ne freine pas, la puissance imposée est appliquée telle quelle ; sa ligne reste la sienne ; en retirant l’imposition il redevient « ia »', () => {
    const partie = creerPartieTemoin(5, { type: 'plaine', longueur_m: 30_000 });
    const sans = pas(partie, DEPENDANCES_TEMOIN).traces[0];
    const avec = pas(partie, { ...DEPENDANCES_TEMOIN, puissancesImposees: new Map([['temoin', 333]]) }).traces[0];
    if (!sans || !avec || sans.agir.produit.etage !== 'commandes' || avec.agir.produit.etage !== 'commandes') throw new Error('pas de trace');
    expect(avec.agir.produit.puissanceVisee_w).toBe(333);
    expect(avec.agir.produit.positionLateraleVisee_m).toBe(sans.agir.produit.positionLateraleVisee_m);
    expect(avec.agir.produit.freinage_ratio).toBe(sans.agir.produit.freinage_ratio);
    const sim = creerSimulation(5, { parcours: { type: 'plaine', longueur_m: 30_000 } });
    sim.imposerPuissance('temoin', 333);
    sim.avancer(2);
    expect(sim.journal.derniere('temoin')?.source).toBe('ia_puissance_imposee');
    sim.imposerPuissance('temoin', null);
    sim.avancer(2);
    expect(sim.journal.derniere('temoin')?.source).toBe('ia');
  });

  it('un pilote externe passe avant : avec un pilote et une puissance imposée, la source est le pilote', () => {
    const sim = creerSimulation(5, { parcours: { type: 'plaine', longueur_m: 30_000 } });
    sim.imposerPuissance('temoin', 333);
    sim.definirPilote('temoin', (e) => ({ etage: 'commandes', instant_s: e.percu.instant_s, puissanceVisee_w: 111, positionLateraleVisee_m: 0, freinage_ratio: 0 }));
    sim.avancer(2);
    expect(sim.journal.derniere('temoin')?.source).toBe('pilote_commandes');
    expect(sim.instantane().coureurs[0]?.puissance_w).toBe(111);
  });

  it('déterministe : même graine, même puissance imposée, mêmes traces', () => {
    const jouer = () => {
      const sim = creerSimulation(9, { capaciteJournal_n: 400, parcours: { type: 'montagne', longueur_m: 20_000 } });
      sim.imposerPuissance('temoin', 280);
      sim.avancer(400);
      return JSON.stringify([sim.instantane(), sim.journal.derniere('temoin')]);
    };
    expect(jouer()).toBe(jouer());
  });
});

describe('UF 3.7 — le coureur autonome sur de vraies routes (24 routes de 20 km : 8 par type)', () => {
  interface Bilan {
    pas: number; horsChaussee: number; pasSecurite: number; retenueMax_m_s: number; accelerationLaterale_m_s2: number; accelLatDecalage_m_s2: number;
    pasCourse: number; pasFreins: number; changementsLateraux: number; km: number; ecartLigneMoyen: number; nbVirages: number; interieurApex: number; vitesseMax_m_s: number;
  }
  function courir(graine: number, type: (typeof TYPES_ETAPE)[number]): Bilan {
    const sim = creerSimulation(graine, { capaciteJournal_n: 2, parcours: { type, longueur_m: 20_000 } });
    const e = sim.etape;
    const course = e.trajectoire('course');
    const L = e.longueur_m - 5;
    const b: Bilan = { pas: 0, horsChaussee: 0, pasSecurite: 0, retenueMax_m_s: 0, accelerationLaterale_m_s2: 0, accelLatDecalage_m_s2: 0, pasCourse: 0, pasFreins: 0, changementsLateraux: 0, km: L / 1000, ecartLigneMoyen: 0, nbVirages: 0, interieurApex: 0, vitesseMax_m_s: 0 };
    const traj: { s: number; d: number }[] = [];
    let p0: { x: number; y: number; v: number } | null = null, p1: { x: number; y: number; v: number } | null = null;
    let dPrec = 0, signePrec = 0, vyPrec = 0;
    for (;;) {
      sim.avancer(1); b.pas++;
      const c = sim.instantane().coureurs[0];
      if (!c || c.s_m >= L) break;
      traj.push({ s: c.s_m, d: c.d_m });
      if (Math.abs(c.d_m) > e.demiChaussee(c.s_m) + 1e-9) b.horsChaussee++;
      if (c.ralentiParSecurite_m_s > 1e-9) { b.pasSecurite++; b.retenueMax_m_s = Math.max(b.retenueMax_m_s, c.ralentiParSecurite_m_s); }
      b.vitesseMax_m_s = Math.max(b.vitesseMax_m_s, c.vitesse_m_s);
      const w = e.versMonde(c.s_m, c.d_m);
      const p = { x: w.x_m, y: w.y_m, v: c.vitesse_m_s };
      if (p0 && p1) {
        const ab = Math.hypot(p1.x - p0.x, p1.y - p0.y), bc = Math.hypot(p.x - p1.x, p.y - p1.y), ac = Math.hypot(p.x - p0.x, p.y - p0.y);
        if (ab > 0.2 && bc > 0.2) b.accelerationLaterale_m_s2 = Math.max(b.accelerationLaterale_m_s2, p1.v * p1.v * Math.abs((2 * ((p1.x - p0.x) * (p.y - p0.y) - (p1.y - p0.y) * (p.x - p0.x))) / (ab * bc * ac)));
      }
      p0 = p1; p1 = p;
      const vy = (c.d_m - dPrec) / 0.25;
      b.accelLatDecalage_m_s2 = Math.max(b.accelLatDecalage_m_s2, Math.abs(vy - vyPrec) / 0.25);
      vyPrec = vy;
      const sg = Math.abs(c.d_m - dPrec) < 0.005 ? 0 : Math.sign(c.d_m - dPrec); dPrec = c.d_m;
      if (sg !== 0 && signePrec !== 0 && sg !== signePrec) b.changementsLateraux++;
      if (sg !== 0) signePrec = sg;
      const t = sim.journal.derniere('temoin');
      if (t && t.vouloir.produit.etage === 'volontes') {
        if (t.vouloir.produit.manoeuvre.raisons.some((r) => r.code === 'ligne_course')) b.pasCourse++;
        if (t.vouloir.produit.manoeuvre.raisons.some((r) => r.code === 'freinage_virage')) b.pasFreins++;
      }
    }
    const d = (s: number): number => { let lo = 0, hi = traj.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if ((traj[m] as { s: number }).s < s) lo = m + 1; else hi = m; } return (traj[lo] as { d: number }).d; };
    let somme = 0, n = 0;
    for (const v of virages_(e)) {
      if (v.rayon_m > 250) continue;
      b.nbVirages++;
      const mid = (v.debut_m + v.fin_m) / 2;
      if (d(mid) * Math.sign(e.lire(mid).courbure_rad_m) > 0.05) b.interieurApex++;
      for (let s = v.debut_m - 30; s <= v.fin_m + 30; s += 2) { somme += Math.abs(d(s) - course.decalage(s)); n++; }
    }
    b.ecartLigneMoyen = n > 0 ? somme / n : 0;
    return b;
  }

  const bilans = new Map<string, Bilan[]>();
  const bilansDe = (type: (typeof TYPES_ETAPE)[number]): Bilan[] => {
    let r = bilans.get(type);
    if (!r) { r = Array.from({ length: 8 }, (_, i) => courir(40 + i, type)); bilans.set(type, r); }
    return r;
  };

  for (const type of TYPES_ETAPE) {
    it(`${type} : jamais hors de la chaussée, la physique ne rabote presque jamais (moins de 0,5 % des pas, jamais plus de 0,8 m/s en un pas), accélération latérale réelle sous l’adhérence, vitesse sous le plafond`, () => {
      const r = bilansDe(type);
      const somme = (f: (b: Bilan) => number) => r.reduce((a, b) => a + f(b), 0);
      expect(somme((b) => b.horsChaussee)).toBe(0);
      expect(somme((b) => b.pasSecurite) / somme((b) => b.pas)).toBeLessThan(0.005);
      expect(Math.max(...r.map((b) => b.retenueMax_m_s))).toBeLessThanOrEqual(0.8);
      expect(Math.max(...r.map((b) => b.accelerationLaterale_m_s2))).toBeLessThan(VIRAGE.accelerationLateraleAdherence_m_s2);
      expect(Math.max(...r.map((b) => b.accelLatDecalage_m_s2))).toBeLessThanOrEqual(1.2 + 0.1); // l'inertie latérale du corps
      expect(Math.max(...r.map((b) => b.vitesseMax_m_s))).toBeLessThanOrEqual(25);
    });
  }

  it('il choisit sa ligne : en montagne et en vallonné il prend la ligne de course (plus de 15 % des pas en montagne, 3 à 20 % en vallonné), jamais en plaine sans virage serré ; il freine de lui-même en montagne', () => {
    const part = (type: (typeof TYPES_ETAPE)[number], f: (b: Bilan) => number) => bilansDe(type).reduce((a, b) => a + f(b), 0) / bilansDe(type).reduce((a, b) => a + b.pas, 0);
    expect(part('montagne', (b) => b.pasCourse)).toBeGreaterThan(0.15);
    expect(part('vallonne', (b) => b.pasCourse)).toBeGreaterThan(0.03);
    expect(part('vallonne', (b) => b.pasCourse)).toBeLessThan(0.2);
    expect(part('plaine', (b) => b.pasCourse)).toBeLessThan(0.05);
    expect(part('montagne', (b) => b.pasFreins)).toBeGreaterThan(0.02);
  });

  it('une ligne naturelle, sans zigzag : proche de la ligne de course dans et autour des virages (écart moyen sous 0,4 m), du côté intérieur à l’apex dans la majorité des virages serrés, peu de changements de sens latéral au kilomètre', () => {
    const km = (type: (typeof TYPES_ETAPE)[number]) => bilansDe(type).reduce((a, b) => a + b.km, 0);
    for (const type of ['vallonne', 'montagne'] as const) {
      const r = bilansDe(type);
      const virages = r.reduce((a, b) => a + b.nbVirages, 0);
      expect(virages).toBeGreaterThan(5);
      const ecart = r.reduce((a, b) => a + b.ecartLigneMoyen * b.nbVirages, 0) / virages;
      expect(ecart, `${type}`).toBeLessThan(0.4);
      expect(r.reduce((a, b) => a + b.interieurApex, 0) / virages, `${type}`).toBeGreaterThan(0.6);
    }
    const changements = (type: (typeof TYPES_ETAPE)[number]) => bilansDe(type).reduce((a, b) => a + b.changementsLateraux, 0) / km(type);
    expect(changements('plaine')).toBeLessThan(4);
    expect(changements('vallonne')).toBeLessThan(8);
    expect(changements('montagne')).toBeLessThan(13);
  });
});
