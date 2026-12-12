import { describe, expect, it } from 'vitest';
import type { CroyanceAutre, Croyances, PlaceChoisie } from '../src/contrats/index.ts';
import { placesVues } from '../src/esprit/interpreter/places.ts';
import { abriEn } from '../src/esprit/interpreter/abri.ts';
import { deciderManoeuvre, situation } from '../src/esprit/vouloir/place.ts';
import { eviterLesVoisins } from '../src/esprit/vouloir/niveaux.ts';
import { PLACE } from '../src/esprit/parametres.ts';
import { creerMonde, EMPRISE, separer, type CoureurReel } from '../src/monde/index.ts';
import { creerEtape } from '../src/moteur/index.ts';

// UF 5.2 — la place de chacun : les places qu'il voit, celle qu'il choisit, les voisins qu'il évite, et le filet de la physique.
const autre = (id: string, devant_m: number, lateral_m: number): CroyanceAutre => ({
  id, ecartDevant_m: devant_m, ecartLateral_m: lateral_m, vitesse_m_s: 10, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0,
});
const croyances = (autres: CroyanceAutre[], t = 100, d_m = 0): Croyances => ({
  etage: 'croyances', instant_s: t,
  soi: {
    vitesse_m_s: 10, fondEstime_ratio: 1, forceEstimee_ratio: 1, seuilCru_w: 270, fondMaxCru_j: 7e6, forceMaxCru_j: 18_000, abriEstime_ratio: 0,
    decalage_m: d_m, chargeJambes_ratio: 0, enTeteDepuis_s: 0, ventDeFace_m_s: -10, ventDeTravers_m_s: 0,
  },
  resteAParcourir: { distance_m: 10_000, tempsEstime_s: 1000, profil: { pas_m: 100, longueur_m: 20_000, pente_ratio: [] }, position_m: 0, finCrue_m: 10_000 },
  routeDevant: [], routeConnue: { pas_m: 5, debut_m: 0, courbure_rad_m: [], demiChaussee_m: [], ecartLecture_m: [] }, virages: [],
  autres, places: placesVues(autres, d_m, 2.25), groupe: null,
});

describe('UF 5.2 — les places qu’il voit', () => {
  it('derrière un seul coureur : une seule place, dans son axe, à l’écart voulu de sa roue', () => {
    const p = placesVues([autre('a', 2.5, 0.3)], 0, 2.25);
    expect(p).toHaveLength(1);
    expect(p[0]?.decalage_m).toBeCloseTo(0.3, 9);
    expect(p[0]?.ecartDevant_m).toBeCloseTo(2.5 - 1.75 - 0.5, 9);
    expect(p[0]?.devant).toBe('a');
  });
  it('derrière deux coureurs côte à côte : aussi le couloir entre eux, le plus abrité (le mur)', () => {
    const p = placesVues([autre('a', 3, 0.4), autre('b', 3, -0.4)], 0, 2.25);
    expect(p.map((x) => x.decalage_m).sort()).toEqual([-0.4, 0, 0.4]);
    const milieu = p.find((x) => x.decalage_m === 0);
    expect(milieu?.abri_ratio).toBeGreaterThan(Math.max(...p.filter((x) => x !== milieu).map((x) => x.abri_ratio)));
  });
  it('pas de place prise (un coureur y est déjà), ni barrée (un coureur à sa hauteur entre lui et elle), ni hors de la chaussée qu’il s’autorise', () => {
    // la place derrière b est prise par c
    expect(placesVues([autre('b', 6, 0.8), autre('c', 3.5, 0.8)], 0, 2.25).map((x) => x.devant)).toEqual(['c']);
    // derrière b, sur sa gauche, mais d est à sa hauteur, entre les deux
    expect(placesVues([autre('b', 3, 1.2), autre('d', 0.2, 0.7)], 0, 2.25).filter((x) => x.devant === 'b')).toEqual([]);
    // b roule à 1,5 m sur sa gauche, au-delà de la chaussée qu'il s'autorise (il est à 1 m de l'axe ; utile : 2,25 m)
    expect(placesVues([autre('b', 3, 1.5)], 1, 2.25)).toEqual([]);
  });
  it('l’abri qu’il croit trouver à une place est celui qu’il croirait trouver s’il y était', () => {
    const autres = [autre('a', 3, 0.4), autre('b', 3, -0.4)];
    const ici = abriEn(autres, 0, 0);
    expect(ici).toBeGreaterThan(0.3);
    expect(abriEn(autres, 10, 0)).toBe(0); // devant eux : au vent
  });
});

describe('UF 5.2 — la place qu’il choisit (arbitrée par « décider », UF 5.3)', () => {
  const groupe = [autre('a', 3, 0.4), autre('b', 3, -0.4)];
  const choisir = (c: Croyances, prec: PlaceChoisie | null, roue: CroyanceAutre) => deciderManoeuvre(c, prec, roue, situation(c, 200, Infinity));
  it('il prend la plus abritée : entre deux coureurs côte à côte plutôt que derrière l’un d’eux', () => {
    const d = choisir(croyances(groupe), null, groupe[0] as CroyanceAutre);
    expect(d.place?.decalage_m).toBeCloseTo(0, 9);
    expect(d.arbitrage?.retenu.choix).toContain('creux');
  });
  it('il garde la sienne tant qu’une autre ne vaut pas nettement mieux, et pas avant de l’avoir tenue quelques secondes', () => {
    const c = croyances(groupe, 100);
    const sienne: PlaceChoisie = { decalage_m: 0.4, devant: 'a', abri_ratio: 0, depuis_s: 99, pousse_ratio: null };
    expect(choisir(c, sienne, groupe[0] as CroyanceAutre).place?.decalage_m).toBeCloseTo(0.4, 9); // tenue depuis 1 s : il la garde
    const ancienne: PlaceChoisie = { ...sienne, depuis_s: 100 - PLACE.tenueMini_s - 1 };
    expect(choisir(c, ancienne, groupe[0] as CroyanceAutre).place?.decalage_m).toBeCloseTo(0, 9); // le milieu vaut nettement mieux
  });
  it('il ne prend pas la place derrière un coureur qui lui fait signe de passer', () => {
    const a = { ...autre('a', 3, 0), signeDePasser: true };
    const b = autre('b', 3, 0.9);
    expect(choisir(croyances([a, b]), null, b).place?.devant).toBe('b');
  });
});

describe('UF 5.2 — il ne se rabat pas sur un voisin', () => {
  it('un coureur à sa hauteur, à 0,8 m sur sa gauche : il ne va pas à moins d’une emprise de lui ; à droite, rien ne le retient', () => {
    const c = croyances([autre('v', 0.5, 0.8)]);
    expect(eviterLesVoisins(c, 1)).toBeCloseTo(0.8 - PLACE.emprise_m, 9);
    expect(eviterLesVoisins(c, -1)).toBe(-1);
  });
  it('un coureur une longueur de vélo devant lui ne le retient pas de côté', () => {
    expect(eviterLesVoisins(croyances([autre('v', 3, 0.8)]), 1)).toBe(1);
  });
});

describe('UF 5.2 — le filet des emprises', () => {
  const base = creerEtape(1, 'plaine', 100_000);
  const monde = (ps: { s: number; d: number; v?: number }[]): CoureurReel[] =>
    creerMonde(base, undefined, true, ps.map((p) => ({ s_m: p.s, d_m: p.d }))).coureurs.map((c, i) => ({ ...c, vitesse_m_s: ps[i]?.v ?? 10 }));
  it('celui de derrière qui rentre dans la roue de devant reste juste derrière, à sa vitesse, et c’est compté', () => {
    const avant = monde([{ s: 10, d: 0, v: 8 }, { s: 7.5, d: 0, v: 11 }]);
    const apres = monde([{ s: 12, d: 0, v: 8 }, { s: 10.5, d: 0, v: 11 }]);
    const [a, b] = separer(avant, apres);
    expect(b?.position.s_m).toBeCloseTo(12 - EMPRISE.longueur_m, 9);
    expect(b?.vitesse_m_s).toBe(8);
    expect([a?.contacts_n, b?.contacts_n]).toEqual([0, 1]);
  });
  it('celui qui se rabat sur un coureur à sa hauteur garde son décalage d’avant', () => {
    const avant = monde([{ s: 10, d: 0 }, { s: 9.5, d: 0.8 }]);
    const apres = monde([{ s: 12, d: 0 }, { s: 11.5, d: 0.3 }]);
    const [a, b] = separer(avant, apres);
    expect(b?.position.d_m).toBeCloseTo(0.8, 9);
    expect(a?.position.d_m).toBe(0);
    expect(b?.contacts_n).toBe(1);
  });
  it('sans contact, rien ne change', () => {
    const avant = monde([{ s: 10, d: 0 }, { s: 7, d: 0 }]);
    const apres = monde([{ s: 12, d: 0 }, { s: 9.5, d: 0.1 }]);
    expect(separer(avant, apres)).toEqual(apres);
  });
});
