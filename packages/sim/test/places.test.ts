import { describe, expect, it } from 'vitest';
import type { CroyanceAutre, Croyances } from '../src/contrats/index.ts';
import { eviterLesVoisins } from '../src/esprit/vouloir/niveaux.ts';
import { PLACE } from '../src/esprit/parametres.ts';
import { creerMonde, EMPRISE, separer, type CoureurReel } from '../src/monde/index.ts';
import { creerEtape } from '../src/moteur/index.ts';

// UF 5.2 — la place de chacun : les voisins qu'il évite, et le filet de la physique.
// (UF 5.11 : les places qu'il voit et celle qu'il choisit ont laissé la place à la carte de chaleur et au balancier ; leurs tests sont retirés)
const autre = (id: string, devant_m: number, lateral_m: number): CroyanceAutre => ({
  id, ecartDevant_m: devant_m, ecartLateral_m: lateral_m, vitesse_m_s: 10, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0,
});
const croyances = (autres: CroyanceAutre[], t = 100, d_m = 0): Croyances => ({
  etage: 'croyances', instant_s: t,
  soi: {
    vitesse_m_s: 10, fondEstime_ratio: 1, forceEstimee_ratio: 1, seuilCru_w: 270, fondMaxCru_j: 7e6, forceMaxCru_j: 18_000, abriEstime_ratio: 0,
    decalage_m: d_m, chargeJambes_ratio: 0, enTeteDepuis_s: 0, ventDeFace_m_s: -10, ventDeTravers_m_s: 0, deriveSillage_ratio: 0,
  },
  resteAParcourir: { distance_m: 10_000, tempsEstime_s: 1000, profil: { pas_m: 100, longueur_m: 20_000, pente_ratio: [] }, position_m: 0, finCrue_m: 10_000 },
  routeDevant: [], routeConnue: { pas_m: 5, debut_m: 0, courbure_rad_m: [], demiChaussee_m: [], ecartLecture_m: [] }, virages: [],
  autres, groupe: null,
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
