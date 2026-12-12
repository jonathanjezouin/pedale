import { describe, expect, it } from 'vitest';
import type { Commandes, CroyanceAutre, Pilote } from '../src/contrats/index.ts';
import { abriEn, abrisEn } from '../src/esprit/interpreter/abri.ts';
import { avanceEn, carteDeChaleur, croireGroupe, groupeDe, libreEn, ressentirAcoups } from '../src/esprit/interpreter/carte.ts';
import { CARTE } from '../src/esprit/parametres.ts';
import { creerPartie, DEPENDANCES, pas } from '../src/moteur/index.ts';

// UF 5.9 — la carte de chaleur, l'allure du groupe et les à-coups qu'il subit (Interpréter). Rien ne s'en sert encore pour décider.

const L = 1.75;
const vu = (id: string, devant_m: number, gauche_m: number, vitesse_m_s = 11, acceleration_m_s2 = 0): CroyanceAutre => ({
  id, ecartDevant_m: devant_m, ecartLateral_m: gauche_m, vitesse_m_s, acceleration_m_s2, signeDePasser: false, fatigueEstimee_ratio: 0,
});
/** Une file devant lui : n coureurs dans son axe, à 2,2 m les uns des autres (milieu à milieu). */
const file = (n: number, depuis_m = 2.2): CroyanceAutre[] => Array.from({ length: n }, (_, k) => vu(`f${k}`, depuis_m + 2.2 * k, 0));
const point = (carte: ReturnType<typeof carteDeChaleur>, devant_m: number, gauche_m: number) => carte.find((p) => p.devant_m === devant_m && p.gauche_m === gauche_m);

describe('UF 5.9 — la carte de chaleur', () => {
  it('elle suit son idée de l’abri : au cœur d’un quinconce, plus chaud qu’à la même place dans une file ; derrière le meneur, plus chaud qu’à côté de lui', () => {
    // le point 2 m devant lui : dans une file, derrière un seul coureur ; dans un quinconce, derrière deux coureurs côte à côte (le mur) et un troisième
    const enFile = file(4, 4.2);
    const quinconce = [vu('a', 4.2, 0.35), vu('b', 4.2, -0.35), vu('c', 6.4, 0), vu('d', 8.6, 0.35), vu('e', 8.6, -0.35)];
    const cFile = carteDeChaleur(enFile, enFile, 0, 3);
    const cQuinconce = carteDeChaleur(quinconce, quinconce, 0, 3);
    expect(point(cQuinconce, 2, 0)?.abri_ratio ?? 0).toBeGreaterThan((point(cFile, 2, 0)?.abri_ratio ?? 1) + 0.05);
    // derrière le meneur, dans son axe, plutôt qu'à 1,2 m de côté
    const seul = [vu('m', 4.2, 0)];
    const c = carteDeChaleur(seul, seul, 0, 3);
    expect(point(c, 2, 0)?.abri_ratio ?? 0).toBeGreaterThan(0.3);
    expect(point(c, 2, 1.2)?.abri_ratio ?? 1).toBeLessThan((point(c, 2, 0)?.abri_ratio ?? 0) / 2);
  });

  it('le calcul de la carte (le mur calculé une fois par coureur vu) donne l’abri de `abriEn`, point par point (à 10⁻⁴ près : un sillage loin de côté n’est pas calculé)', () => {
    const quinconce = [vu('a', 4.2, 0.35), vu('b', 4.2, -0.35), vu('c', 6.4, 0), vu('d', 8.6, 0.35), vu('e', 8.6, -0.35), vu('f', 1, 0.7), vu('g', -2, -0.6)];
    const points = [];
    for (let x = -4; x <= 6; x += 0.5) for (let y = -1.5; y <= 1.5; y += 0.25) points.push({ devant_m: x, gauche_m: y });
    const abris = abrisEn(quinconce, points);
    points.forEach((p, k) => expect(abris[k]).toBeCloseTo(abriEn(quinconce, p.devant_m, p.gauche_m), 4));
  });

  it('aucun point libre ne chevauche l’emprise d’un autre ; son propre point est libre ; rien hors de la chaussée qu’il s’autorise', () => {
    const autres = [vu('a', 2, 0), vu('b', 0, 0.6), vu('c', -2, -0.6), vu('d', 4.1, 1.2)];
    const c = carteDeChaleur(autres, autres, 0, 1);
    expect(point(c, 0, 0)?.libre).toBe(true);
    for (const p of c) {
      if (p.devant_m === 0 && p.gauche_m === 0) continue;
      const touche = autres.some((a) => Math.abs(a.ecartDevant_m - p.devant_m) < CARTE.libreDevant_m && Math.abs(a.ecartLateral_m - p.gauche_m) < CARTE.libreCote_m);
      expect(p.libre).toBe(!touche);
    }
    expect(point(c, 2, 0)?.libre).toBe(false);
    expect(point(c, 0, 0.6)?.libre).toBe(false);
    // la chaussée : 1 m de chaque côté de l'axe ; il est dessus, à l'axe : les points à 1,2 m n'y sont pas
    expect(c.some((p) => Math.abs(p.gauche_m) > 1)).toBe(false);
    expect(libreEn(autres, 0, 1.2)).toBe(true);
  });

  it('l’avance : 0 derrière le dernier, 1 devant le premier, et elle croît quand il remonte', () => {
    const groupe = [...file(4), vu('x', -2.2, 0), vu('y', -4.4, 0)];
    expect(avanceEn(groupe, -10)).toBe(0);
    expect(avanceEn(groupe, 20)).toBe(1);
    expect(avanceEn(groupe, 0)).toBeCloseTo(2 / 6, 12);
    const c = carteDeChaleur(groupe, groupe, 0, 3);
    const lignes = CARTE.devant_m.map((x) => point(c, x, 0)?.avance_ratio ?? NaN);
    for (let k = 1; k < lignes.length; k++) expect(lignes[k]).toBeGreaterThanOrEqual(lignes[k - 1] as number);
    expect(lignes.at(-1)).toBeGreaterThan(lignes[0] as number);
  });

  it('son groupe : ceux qui se suivent avec lui sans trou d’une seconde ; l’allure, la moyenne de leurs vitesses ; seul, pas de groupe', () => {
    // à 11 m/s, un trou de plus de 11 m entre les roues coupe le groupe
    const autres = [vu('a', 3, 0, 11), vu('b', 6, 0, 12), vu('loin', 6 + L + 12, 0, 13), vu('c', -3, 0.5, 10)];
    const g = groupeDe(autres, 11).map((a) => a.id).sort();
    expect(g).toEqual(['a', 'b', 'c']);
    const r = croireGroupe(autres, 11, 0, 0, 0.25, 0, 3);
    expect(r.groupe?.devant_n).toBe(2);
    expect(r.groupe?.derriere_n).toBe(1);
    expect(r.groupe?.allure_m_s).toBeCloseTo(11, 9);
    expect(r.groupe?.avance_ratio).toBeCloseTo(1 / 3, 9);
    expect(r.groupe?.carte.length).toBe(CARTE.devant_m.length * CARTE.gauche_m.length);
    expect(croireGroupe([vu('loin', 40, 0)], 11, 0, 0, 0.25, 0, 3).groupe).toBeNull();
  });

  it('les à-coups, ressentis : seulement ce qu’il accélère de plus que ceux qu’il suit ; en tête, rien ; ils s’effacent quand tout est calme', () => {
    const devant = [vu('a', 3, 0, 11, 0.2)];
    expect(ressentirAcoups(0, 0.2, devant, 1)).toBe(0); // il accélère comme celui qu'il suit
    expect(ressentirAcoups(0, 0.8, devant, 1)).toBeCloseTo(0.6 / CARTE.acoupsTemps_s, 12);
    expect(ressentirAcoups(0, 0.8, [vu('b', -3, 0)], 1)).toBe(0); // personne devant : il donne l'allure
    let a = 0.5;
    for (let t = 0; t < 4 * CARTE.acoupsTemps_s; t++) a = ressentirAcoups(a, 0, devant, 1);
    expect(a).toBeLessThan(0.5 * Math.exp(-3));
  });
});

/**
 * Le meneur d'une file, piloté : il alterne 20 s à 380 W et 20 s à 240 W (il accélère et ralentit sans cesse). (UF 5.11, adapté : à 180 W, le groupe
 * roulait trop lentement pour le plan des suiveurs, qui le passaient dès 160 s ; à 240 W, il mène toute la mesure.)
 */
const meneurIrregulier: Pilote = (entree) => {
  const t = entree.percu.instant_s;
  const commandes: Commandes = {
    etage: 'commandes', instant_s: t, puissanceVisee_w: Math.floor(t / 20) % 2 === 0 ? 380 : 240, positionLateraleVisee_m: 0, freinage_ratio: 0,
  };
  return commandes;
};

describe('UF 5.9 — les à-coups dans une file qui accordéonne (8 coureurs, 7 min de plat)', () => {
  it('plus forts en queue qu’au milieu de la file, nuls pour le meneur', () => {
    const departs = Array.from({ length: 8 }, (_, k) => ({ s_m: 2.4 * (7 - k), d_m: 0 }));
    let partie = creerPartie(3, { type: 'plaine', longueur_m: 30_000 }, {}, departs);
    const ids = partie.monde.coureurs.map((c) => c.id);
    const meneur = ids[0] as string;
    const dep = { ...DEPENDANCES, pilotes: new Map([[meneur, meneurIrregulier]]) };
    const somme = new Map<string, number>(), rang = new Map<string, number>();
    let n = 0;
    // (le meneur piloté mène tout du long de la mesure)
    while (partie.monde.instant_s < 420) {
      partie = pas(partie, dep).partie;
      if (partie.monde.instant_s < 120) continue;
      n++;
      const ordre = [...partie.monde.coureurs].sort((a, b) => b.position.s_m - a.position.s_m);
      ordre.forEach((c, k) => {
        somme.set(c.id, (somme.get(c.id) ?? 0) + (partie.memoires[c.id]?.interpreter.acoups_m_s2 ?? 0));
        rang.set(c.id, (rang.get(c.id) ?? 0) + k);
      });
    }
    const moyen = (id: string): number => (somme.get(id) ?? 0) / n;
    const parRang = [...ids].sort((a, b) => (rang.get(a) ?? 0) - (rang.get(b) ?? 0));
    const queue = parRang.slice(-2).map(moyen), milieu = parRang.slice(2, 4).map(moyen);
    const moy = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(moyen(meneur)).toBeLessThan(1e-3); // (le départ en ligne : quelques secondes au début, effacées depuis)
    expect(moy(queue)).toBeGreaterThan(moy(milieu));
  }, 60_000);
});
