import { describe, expect, it } from 'vitest';
import type { Croyances, CroyanceAutre, Observation, RoueTenue, Volontes } from '../src/contrats/index.ts';
import { agir, vitesseDeTenue_m_s } from '../src/esprit/agir/agir.ts';
import { interpreter } from '../src/esprit/interpreter/interpreter.ts';
import { INTENTION, ROUE } from '../src/esprit/parametres.ts';
import { aPasser, choisirRoue, cotePassage } from '../src/esprit/vouloir/roue.ts';
import { observer, type DepartCoureur } from '../src/monde/index.ts';
import { creerPartie, DEPENDANCES, memoireInitiale, pas } from '../src/moteur/index.ts';
import type { Partie } from '../src/moteur/index.ts';

// UF 4.4 — La prise de roue : Vouloir choisit la roue à suivre, Agir la tient (écart visé 0,5 m entre les roues, effort borné pour revenir).

const VELO = 1.75;
const PLAINE = { type: 'plaine' as const, longueur_m: 30_000 };

/** Des croyances réelles (celles d'un coureur lancé sur le plat), dont on remplace ce qu'il croit des autres. */
const croyancesDeBase = ((): Croyances => {
  let p = creerPartie(1, PLAINE, {}, 1);
  let c: Croyances | null = null;
  for (let k = 0; k < 200; k++) { const r = pas(p, DEPENDANCES); p = r.partie; c = r.traces[0]?.interpreter.produit as Croyances; }
  return c as Croyances;
})();
const avecAutres = (autres: CroyanceAutre[]): Croyances => ({ ...croyancesDeBase, autres });
const autre = (ecartRoues_m: number, vitesse_m_s: number, ecartLateral_m = 0, id = 'x'): CroyanceAutre =>
  ({ id, ecartDevant_m: ecartRoues_m + VELO, ecartLateral_m, vitesse_m_s, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0 });

interface Releve { t: number; roues: number; lateral: number; vSuiveur: number; vMeneur: number; pSuiveur: number; pMeneur: number; roue: RoueTenue | null; commande_w: number; abri: number }
/**
 * Des coureurs qui ne se relaient pas (UF 4.5) : leurs jambes ne chargent jamais ; le reste de leur esprit est le vrai. Pour voir tenir une roue longtemps.
 * (UF 6.4 : ils n'ont pas non plus envie de partager l'effort (`courir`) : ils suivent sans relayer, et celui qui mène roule son plan, comme avant.)
 */
const SANS_RELAIS: typeof DEPENDANCES = {
  ...DEPENDANCES,
  interpreter: (percu, memoire) => {
    const r = interpreter(percu, memoire);
    return { ...r, sortie: { ...r.sortie, soi: { ...r.sortie.soi, chargeJambes_ratio: 0 } } };
  },
};
/** Fait courir une partie ; relève, pour le premier coureur (le suiveur) et le second (le meneur), l'écart entre roues, les vitesses et les puissances. */
function courir(graine: number, parcours: { type: 'plaine' | 'vallonne' | 'montagne'; longueur_m: number }, departs: DepartCoureur[], duree_s: number, relais = true): Releve[] {
  const poids = INTENTION.poids as unknown as Record<string, number>, partager = poids['partager'] as number;
  // (UF 6.6) ces essais portent sur la roue : il ne part pas finir seul (sans relais, le plus fort finit par vouloir lâcher celui qui l'abrite)
  const reglages = INTENTION as unknown as Record<string, number>, lacher = reglages['lacherPart_ratio'] as number;
  if (!relais) poids['partager'] = -10;
  reglages['lacherPart_ratio'] = 2;
  try { return courirAvec(graine, parcours, departs, duree_s, relais); } finally { poids['partager'] = partager; reglages['lacherPart_ratio'] = lacher; }
}
function courirAvec(graine: number, parcours: { type: 'plaine' | 'vallonne' | 'montagne'; longueur_m: number }, departs: DepartCoureur[], duree_s: number, relais: boolean): Releve[] {
  let p: Partie = creerPartie(graine, parcours, {}, departs);
  const out: Releve[] = [];
  for (let k = 0; k * 0.25 < duree_s; k++) {
    const r = pas(p, relais ? DEPENDANCES : SANS_RELAIS); p = r.partie;
    const [a, b] = p.monde.coureurs;
    if (!a || !b || a.arrivee_s !== null || b.arrivee_s !== null) break;
    const t = r.traces.find((x) => x.coureurId === a.id);
    const v = t?.vouloir.produit as Volontes | undefined;
    out.push({
      t: (k + 1) * 0.25, roues: b.position.s_m - a.position.s_m - VELO, lateral: b.position.d_m - a.position.d_m,
      vSuiveur: a.vitesse_m_s, vMeneur: b.vitesse_m_s, pSuiveur: a.puissanceDelivree_w, pMeneur: b.puissanceDelivree_w,
      roue: v?.roue ?? null, commande_w: (t?.agir.produit as { puissanceVisee_w: number } | undefined)?.puissanceVisee_w ?? NaN, abri: a.abri_ratio,
    });
  }
  return out;
}
const moyenne = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('UF 4.4 — quelle roue il prend (Vouloir, d’après ce qu’il croit)', () => {
  const allure = 10;
  it('le plus proche devant lui, à 30 m au plus entre les roues, s’il roule à au moins 90 % de l’allure qu’il aurait seul', () => {
    const r = choisirRoue(avecAutres([autre(12, 10, 0, 'loin'), autre(4, 9.5, 0.3, 'proche')]), allure, null);
    expect(r.roue?.id).toBe('proche');
    expect(r.raison?.code).toBe('prendre_la_roue');
    expect(choisirRoue(avecAutres([autre(29, 9.1)]), allure, null).roue).not.toBeNull();
    expect(choisirRoue(avecAutres([autre(31, 10)]), allure, null).roue).toBeNull();
    expect(choisirRoue(avecAutres([autre(-5, 10)]), allure, null).roue).toBeNull(); // derrière lui
    expect(choisirRoue(avecAutres([autre(5, 10)]), null, null).roue).toBeNull(); // sans plan, pas de roue
  });
  it('il lâche la roue qu’il tient plus difficilement qu’il ne la prend : 40 m et 85 % (sinon, à la limite, il la prendrait et la lâcherait à chaque pas)', () => {
    expect(choisirRoue(avecAutres([autre(35, 10)]), allure, null).roue).toBeNull();
    expect(choisirRoue(avecAutres([autre(35, 10)]), allure, 'x').raison?.code).toBe('tenir_la_roue');
    expect(choisirRoue(avecAutres([autre(41, 10)]), allure, 'x').raison?.code).toBe('lacher_la_roue');
    expect(choisirRoue(avecAutres([autre(5, 8.7)]), allure, null).roue).toBeNull();
    expect(choisirRoue(avecAutres([autre(5, 8.7)]), allure, 'x').roue).not.toBeNull();
    const lent = choisirRoue(avecAutres([autre(5, 8.4)]), allure, 'x');
    expect(lent.roue).toBeNull();
    expect(lent.raison?.code).toBe('trop_lent');
  });
  it('un coureur juste devant lui dont il ne prend pas la roue, ou encore à sa hauteur : il se met à 1,2 m de côté pour le passer, du côté où il y a la place', () => {
    const d = croyancesDeBase.soi.decalage_m;
    const p = aPasser(avecAutres([autre(3, 8, 0.5)]));
    expect(p?.cotes_m[0]).toBeCloseTo(d + 0.5 - 1.2, 9); // il est sur ma gauche : je passe par la droite...
    expect(cotePassage(p!, (x) => x)).toBeCloseTo(d + 0.5 - 1.2, 9);
    expect(cotePassage(p!, (x) => Math.max(x, d + 0.2))).toBeCloseTo(d + 0.5 + 1.2, 9); // ... sauf si la chaussée manque de ce côté
    expect(aPasser(avecAutres([autre(-1, 8, -0.2)]))?.cotes_m[0]).toBeCloseTo(d - 0.2 + 1.2, 9); // encore à ma hauteur
    expect(aPasser(avecAutres([autre(11, 8)]))).toBeNull();
    expect(aPasser(avecAutres([autre(-4, 8)]))).toBeNull(); // il est derrière moi (les vélos ne se chevauchent plus)
  });
  it('au départ arrêté, tout le monde est sous son allure : il ne cherche pas à passer celui qui se lance devant lui, il prend sa roue tout de suite', () => {
    for (const forme of [-0.05, 0, 0.05, 0.15]) {
      let p = creerPartie(1, PLAINE, {}, [{ s_m: 0, d_m: 1 }, { s_m: 5, d_m: -1, forme_ratio: forme }]);
      const buts: string[] = [];
      for (let k = 0; k < 120; k++) { const r = pas(p, DEPENDANCES); p = r.partie; buts.push((r.traces[0]?.vouloir.produit as Volontes).manoeuvre.but); }
      expect(buts.filter((b) => b === 'depasser' || b === 'attendre_pour_passer')).toEqual([]);
      expect(buts.slice(1, 120)).not.toContain('tenir_mon_plan');
    }
  });
  it('il voit un coureur accélérer d’une lecture à l’autre ; un coureur qui se lance n’est pas trop lent, même loin sous son allure', () => {
    const lance = { ...autre(5, 6), acceleration_m_s2: 0.5 };
    expect(choisirRoue(avecAutres([lance]), 10, null).raison?.code).toBe('prendre_la_roue');
    expect(choisirRoue(avecAutres([lance]), 10, 'x').raison?.code).toBe('tenir_la_roue');
    let p = creerPartie(1, PLAINE, {}, [{ s_m: 0 }, { s_m: 20 }]);
    let c: Croyances | null = null;
    for (let k = 0; k < 8; k++) { const r = pas(p, DEPENDANCES); p = r.partie; c = r.traces[0]?.interpreter.produit as Croyances; }
    const vu = c?.autres[0];
    expect(vu?.acceleration_m_s2).toBeGreaterThan(0.5); // il se lance
  });
  it('le choix vient du Perçu : un coureur que l’Observation invente devant lui, il en prend la roue ; le monde n’y est pour rien', () => {
    let p = creerPartie(2, PLAINE, {}, 1);
    for (let k = 0; k < 200; k++) p = pas(p, DEPENDANCES).partie;
    const v = p.monde.coureurs[0]?.vitesse_m_s ?? 0;
    const menteur = (m: typeof p.monde, id: string): Observation => {
      const o = observer(m, id);
      return { ...o, coureursVisibles: [{ id: 'fantome', ecartDevant_m: 8, ecartLateral_m: 0.4, vitesse_m_s: v }] };
    };
    const r = pas(p, { ...DEPENDANCES, observer: menteur });
    const vol = r.traces[0]?.vouloir.produit as Volontes;
    expect(vol.roue?.id).toBe('fantome');
    expect(vol.roue?.ecartRoues_m).toBeCloseTo(8 - VELO, 9);
    expect(vol.manoeuvre.visees.find((x) => x.grandeur === 'ecartRoueProche_m')?.valeur).toBe(0.5);
    expect(vol.manoeuvre.visees.find((x) => x.grandeur === 'positionLateraleVisee_m')?.valeur).toBeCloseTo((p.monde.coureurs[0]?.position.d_m ?? 0) + 0.4, 9);
    expect(r.traces[0]?.agir.resume).toMatch(/Je tiens la roue de fantome/);
  });
});

describe('UF 4.4 — comment il la tient (Agir)', () => {
  const roue = (ecart_m: number, o: Partial<RoueTenue> = {}): RoueTenue => ({
    id: 'x', ecartVise_m: 0.5, ecartRoues_m: ecart_m, ecartLateral_m: 0, vitesseRoue_m_s: 10, vitesse_m_s: 10, pente_ratio: 0, abri_ratio: 0, puissanceMax_w: 300, ...o,
  });
  it('vitesse visée : celle de la roue à l’écart voulu ; plus loin, au plus 1,5 m/s de plus et jamais plus que ce qui lui laisse ralentir de 0,3 m/s² avant d’y arriver', () => {
    expect(vitesseDeTenue_m_s(roue(0.5))).toBe(10);
    expect(vitesseDeTenue_m_s(roue(30))).toBeCloseTo(11.5, 9);
    for (const e of [0.6, 1, 2, 5, 10, 20]) {
      const vise = vitesseDeTenue_m_s(roue(e)) - 10;
      expect(vise).toBeLessThanOrEqual(Math.sqrt(2 * 0.3 * (e - 0.5)) + 1e-12);
      expect(vise).toBeLessThanOrEqual(0.25 * (e - 0.5) + 1e-12);
    }
    expect(vitesseDeTenue_m_s(roue(0))).toBeLessThan(10); // trop près : il rouvre
  });
  it('effort borné : jamais plus que ce que la manœuvre lui accorde ; trop près dans une descente, il freine', () => {
    const vol = (r: RoueTenue): Volontes => {
      const base = { niveau: 'manoeuvre' as const, evalueeA_s: 0, but: 'tenir_la_roue', raisons: [], visees: [], cadre: [], echeance_s: null, declencheurs: [], impossibilite: null };
      return { etage: 'volontes', instant_s: 0, objectif: base, intention: base, manoeuvre: { ...base, visees: [{ grandeur: 'puissanceVisee_w', valeur: 123 }] }, plan: null, roue: r, relais: null };
    };
    const loin = agir(vol(roue(20, { puissanceMax_w: 250 })), memoireInitiale().agir).sortie;
    expect(loin.puissanceVisee_w).toBe(250);
    expect(loin.freinage_ratio).toBe(0);
    const descente = agir(vol(roue(-0.5, { pente_ratio: -0.08, vitesse_m_s: 15, vitesseRoue_m_s: 14 })), memoireInitiale().agir).sortie;
    expect(descente.puissanceVisee_w).toBe(0);
    expect(descente.freinage_ratio).toBeGreaterThan(0);
    const pile = agir(vol(roue(0.5)), memoireInitiale().agir).sortie; // à l'écart voulu, à la même vitesse : l'effort qui tient 10 m/s au vent
    expect(pile.puissanceVisee_w).toBeGreaterThan(150);
    expect(pile.puissanceVisee_w).toBeLessThan(250);
  });
});

describe('UF 4.4 — il revient sur un autre et reste dans sa roue', () => {
  it('parti 20 m derrière un coureur de même forme, sur le plat : il revient sans le passer, se cale à 0,5 m sans osciller, et y reste à moindre puissance ; le meneur ne change pas', () => {
    const departs: DepartCoureur[] = [{ s_m: 580, d_m: -1 }, { s_m: 600, d_m: 1 }];
    const r = courir(3, PLAINE, departs, 600, false); // sans relais (UF 4.5) : il reste dans la roue
    const arrive = r.findIndex((x) => Math.abs(x.roues - 0.5) < 0.05);
    expect(r[arrive]?.t ?? Infinity).toBeLessThan(120);
    expect(Math.min(...r.map((x) => x.roues))).toBeGreaterThan(0.4); // pas de dépassement de l'écart voulu
    const apres = r.slice(arrive);
    expect(Math.max(...apres.map((x) => Math.abs(x.roues - 0.5)))).toBeLessThan(0.1);
    // sans oscillation : l'écart ne repasse d'un côté à l'autre de la cible (de plus de 2 cm) que rarement, au gré des changements d'allure du meneur
    let cotes = 0, cote = 0;
    for (const x of apres) { const s = x.roues > 0.52 ? 1 : x.roues < 0.48 ? -1 : 0; if (s !== 0 && s !== cote) { if (cote !== 0) cotes++; cote = s; } }
    expect(cotes).toBeLessThanOrEqual(4);
    // dans son axe : à quelques centimètres près, sauf un instant quand le meneur change de ligne dans un virage (il le suit avec le temps de se déplacer)
    expect(moyenne(apres.map((x) => Math.abs(x.lateral)))).toBeLessThan(0.05);
    expect(Math.max(...apres.map((x) => Math.abs(x.lateral)))).toBeLessThan(0.4);
    expect(moyenne(apres.map((x) => x.pSuiveur))).toBeLessThan(0.75 * moyenne(apres.map((x) => x.pMeneur)));
    expect(apres.every((x) => x.roue?.id === 'coureur-2')).toBe(true);
    // le meneur roule exactement comme s'il était seul (l'autre, plus faible, part 600 m derrière : il ne le voit jamais)
    const seul = courir(3, PLAINE, [{ s_m: 0, d_m: -1, forme_ratio: -0.2 }, { s_m: 600, d_m: 1 }], 600, false);
    expect(seul.map((x) => [x.vMeneur, x.pMeneur])).toEqual(r.map((x) => [x.vMeneur, x.pMeneur]));
  }, 60_000);

  it('un plus fort qui revient de loin (80 m) prend la roue à portée et s’y cale sans arriver trop vite ni la passer ; il revient à 1,5 m/s de plus au plus', () => {
    const r = courir(5, PLAINE, [{ s_m: 0, d_m: -1, forme_ratio: 0.1 }, { s_m: 80, d_m: 1 }], 900, false);
    const prise = r.findIndex((x) => x.roue !== null && x.t > 30);
    expect(r[prise]?.roues ?? 0).toBeLessThanOrEqual(30);
    expect(r[prise]?.roues ?? 0).toBeGreaterThan(20);
    const ensuite = r.slice(prise);
    expect(Math.min(...ensuite.map((x) => x.roues))).toBeGreaterThan(0.4);
    expect(Math.max(...ensuite.map((x) => x.vSuiveur - x.vMeneur))).toBeLessThan(1.5 + 0.1);
    expect(Math.abs((r.at(-1)?.roues ?? 0) - 0.5)).toBeLessThan(0.05);
  }, 60_000);

  it('effort borné pour revenir : derrière un bien plus fort, il ne dépasse jamais ce qu’il s’accorde ; en montagne (presque pas d’abri), il lâche la roue au-delà de 40 m', () => {
    // UF 5.3 : sur le plat, il pousse un peu au départ pour ne pas perdre la roue, puis la tient abrité (voir le test suivant) ; c'est en montagne qu'il lâche
    const r = courir(3, { type: 'montagne', longueur_m: 30_000 }, [{ s_m: 0, d_m: -1 }, { s_m: 5, d_m: 1, forme_ratio: 0.15 }], 900);
    const tenus = r.filter((x) => x.roue !== null);
    expect(tenus.length).toBeGreaterThan(100);
    for (const x of tenus) expect(x.commande_w).toBeLessThanOrEqual((x.roue?.puissanceMax_w ?? 0) + 1e-9);
    expect(Math.max(...tenus.map((x) => x.roue?.puissanceMax_w ?? 0))).toBeLessThanOrEqual(1.4 * 270 + 1e-6); // 140 % de son seuil au plus (UF 5.3 : le cadre de son objectif)
    expect(r.at(-1)?.roue).toBeNull();
    expect(r.at(-1)?.roues ?? 0).toBeGreaterThan(ROUE.porteeLacher_m);
  }, 60_000);

  it('UF 5.3 — sur le plat, dans la roue d’un bien plus fort, il reste : abrité, il lui faut moins que son seuil', () => {
    const r = courir(3, PLAINE, [{ s_m: 0, d_m: -1 }, { s_m: 5, d_m: 1, forme_ratio: 0.15 }], 900, false);
    const fin = r.slice(-200);
    expect(fin.every((x) => x.roue !== null && x.roues < 2)).toBe(true);
    expect(moyenne(fin.map((x) => x.commande_w))).toBeLessThan(0.95 * 270);
  }, 60_000);

  it.each([['vallonne', 3], ['vallonne', 4], ['montagne', 3], ['montagne', 4]] as const)(
    'une heure en %s (graine %i), deux coureurs de même forme partis à 5 m : ils ne se roulent jamais dedans ; en vallonné, l’un est abrité près de la moitié du temps', (type, graine) => {
      let p: Partie = creerPartie(graine, { type, longueur_m: 60_000 }, {}, [{ s_m: 0, d_m: -1 }, { s_m: 5, d_m: 1 }]);
      let abrite = 0, n = 0, chevauchement_m = 0;
      for (let k = 0; k < 14_400; k++) {
        p = pas(p, DEPENDANCES).partie;
        const [a, b] = p.monde.coureurs;
        if (!a || !b) break;
        n++;
        if (Math.max(a.abri_ratio, b.abri_ratio) > 0.2) abrite++;
        const ds = Math.abs(b.position.s_m - a.position.s_m), dd = Math.abs(b.position.d_m - a.position.d_m);
        if (k > 8 && ds < VELO && dd < 0.6) chevauchement_m = Math.max(chevauchement_m, VELO - ds);
      }
      // en montagne, celui qui a économisé du fond dans la roue refait un plan plus fort et passe l'autre dans une côte ; l'autre, qui borne son effort,
      // ne le suit pas, et à forme égale ils ne se retrouvent plus : rien à exiger sur l'abri
      // (UF 6.3 : celui qui mène en comptant sur l'abri qu'il a eu roule plus fort que son plan seul : un peu moins d'abri pour l'autre, 39 % sur la graine 3)
      if (type === 'vallonne') expect(abrite / n).toBeGreaterThan(0.35);
      expect(chevauchement_m).toBe(0);
    }, 120_000);
});
