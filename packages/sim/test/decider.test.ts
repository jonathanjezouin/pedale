import { describe, expect, it } from 'vitest';
import type { CroyanceAutre, Croyances } from '../src/contrats/index.ts';
import { decider, type Envie } from '../src/esprit/vouloir/decider.ts';
import { deciderManoeuvre, situation } from '../src/esprit/vouloir/place.ts';
import { placesVues } from '../src/esprit/interpreter/places.ts';
import { ENVIES } from '../src/esprit/parametres.ts';

// UF 5.3 — la brique « décider » : des choix, des envies qui les notent de 0 à 1, des poids ; la plus haute somme pondérée, tenue un moment.
type C = { readonly nom: string; readonly abri: number; readonly effort: number };
const A: C = { nom: 'abrité', abri: 1, effort: 0.2 };
const B: C = { nom: 'économe', abri: 0.3, effort: 1 };
const envies = (pAbri: number, pEffort: number): Envie<C>[] => [
  { nom: "m'abriter", poids: pAbri, noter: (c) => c.abri },
  { nom: 'suivre mon plan', poids: pEffort, noter: (c) => c.effort },
];
const STABLE = { tenueMini_s: 3, gainChangement: 0.03 };
const meme = (a: C, b: C): boolean => a.nom === b.nom;

describe('UF 5.3 — la brique « décider »', () => {
  it('chaque envie seule choisit ce qu’elle veut', () => {
    expect(decider([A, B], envies(1, 0), 0, null, meme, STABLE)?.retenu.choix).toBe(A);
    expect(decider([A, B], envies(0, 1), 0, null, meme, STABLE)?.retenu.choix).toBe(B);
  });
  it('augmenter un poids déplace le choix dans le bon sens', () => {
    const choisi = (p: number): C | undefined => decider([A, B], envies(p, 1), 0, null, meme, STABLE)?.retenu.choix;
    expect(choisi(0.5)).toBe(B);
    expect(choisi(2)).toBe(A);
    // le choix ne repasse jamais à B quand le poids de l'abri ne fait que monter
    let vuA = false;
    for (let p = 0; p <= 3; p += 0.05) { const c = choisi(p); if (c === A) vuA = true; else expect(vuA).toBe(false); }
  });
  it('les notes sont bornées à [0, 1] et la trace donne chaque envie, son poids et sa note', () => {
    const d = decider([{ nom: 'x', abri: 2, effort: -1 }], envies(1, 1), 0, null, meme, STABLE);
    expect(d?.retenu.notes).toEqual([{ nom: "m'abriter", poids: 1, note: 1 }, { nom: 'suivre mon plan', poids: 1, note: 0 }]);
    expect(d?.retenu.total).toBe(1);
  });
  it('deux choix presque à égalité ne le font pas basculer : il garde le sien ; il en change pour nettement mieux, et pas avant de l’avoir tenu 3 s', () => {
    // A vaut 1,2, B vaut 1,3 (avec ces poids) : 0,1 de mieux pour B
    const e = envies(1, 1);
    const tenu = { choix: A, depuis_s: 0 };
    expect(decider([A, B], e, 1, tenu, meme, STABLE)?.retenu.choix).toBe(A); // tenu depuis 1 s seulement
    expect(decider([A, B], e, 10, tenu, meme, STABLE)?.retenu.choix).toBe(B); // 0,1 de mieux, tenu 10 s : il change
    const presque: C = { ...B, nom: 'presque', abri: 0.21 }; // 1,21 : à peine mieux que A
    const d = decider([A, presque], e, 10, tenu, meme, STABLE);
    expect(d?.retenu.choix).toBe(A);
    expect(d?.garde).toBe(true);
  });
  it('sans choix (une règle dure les a tous retirés), il ne décide rien', () => {
    expect(decider([], envies(1, 1), 0, null, meme, STABLE)).toBeNull();
  });
});

// ---------- La Manœuvre : sa place et son effort ----------
const autre = (id: string, devant_m: number, lateral_m: number, v = 11, a = 0): CroyanceAutre => ({
  id, ecartDevant_m: devant_m, ecartLateral_m: lateral_m, vitesse_m_s: v, acceleration_m_s2: a, signeDePasser: false, fatigueEstimee_ratio: 0,
});
const croyances = (autres: CroyanceAutre[], v = 11, explosion = 1): Croyances => ({
  etage: 'croyances', instant_s: 100,
  soi: {
    vitesse_m_s: v, fondEstime_ratio: 1, explosionEstimee_ratio: explosion, seuilCru_w: 270, fondMaxCru_j: 7e6, explosionMaxCru_j: 18_000, abriEstime_ratio: 0.3,
    decalage_m: 0, chargeJambes_ratio: 0, enTeteDepuis_s: 0, ventDeFace_m_s: 0, ventDeTravers_m_s: 0,
  },
  resteAParcourir: { distance_m: 10_000, tempsEstime_s: 1000, profil: { pas_m: 100, longueur_m: 20_000, pente_ratio: [] }, position_m: 0, finCrue_m: 10_000 },
  routeDevant: [], routeConnue: { pas_m: 5, debut_m: 0, courbure_rad_m: [], demiChaussee_m: [], ecartLecture_m: [] }, virages: [],
  autres, places: placesVues(autres, 0, 2.25),
});

describe('UF 5.3 — la Manœuvre arbitre sa place et son effort', () => {
  it('dans la roue, à la même vitesse : il reste à la puissance de son plan', () => {
    const r = autre('r', 2.25, 0);
    const c = croyances([r]);
    const d = deciderManoeuvre(c, null, r, situation(c, 220, 1.4 * 270));
    expect(d.place?.pousse_ratio).toBeNull();
  });
  it('la roue s’en va (elle roule 1 m/s plus vite et il en est à 3 m) : il pousse au-dessus de son plan pour ne pas perdre le groupe', () => {
    const r = autre('r', 1.75 + 3, 0, 12);
    const c = croyances([r]);
    const d = deciderManoeuvre(c, null, r, situation(c, 220, 1.4 * 270));
    expect(d.place?.pousse_ratio).not.toBeNull();
    expect(d.raison?.code).toBe('pousser_pour_rester');
  });
  it('explosion vide et une roue bien plus rapide : il laisse filer, sans s’acharner', () => {
    const r = autre('r', 1.75 + 4, 0, 13.5);
    const c = croyances([r], 11, 0.03);
    const d = deciderManoeuvre(c, null, r, situation(c, 220, 1.4 * 270));
    expect(d.place?.pousse_ratio ?? 0).toBeLessThanOrEqual(1);
    expect(d.raison?.code).toBe('laisser_filer');
  });
  it('règle dure : jamais plus que son cadre, quel que soit ce qu’il voudrait ; jamais une place barrée', () => {
    const r = autre('r', 1.75 + 5, 0, 13);
    const c = croyances([r, autre('voisin', 0.3, 0.7)]);
    const d = deciderManoeuvre(c, null, r, situation(c, 220, 280));
    expect(d.puissanceMax_w).toBeLessThanOrEqual(280);
    expect(ENVIES.efforts_ratio.some((x) => x * 270 > 280)).toBe(true);
    expect(c.places.map((p) => p.devant)).toEqual(['r']); // la place derrière r, côté voisin, est barrée : il ne la voit pas
    expect(d.place?.devant).toBe('r');
  });
});
