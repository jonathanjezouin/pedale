import { describe, expect, it } from 'vitest';
import type { Commandes, PlanEffort, Pilote } from '../src/contrats/index.ts';
import { PRIX_FORCE } from '../src/esprit/parametres.ts';
import { besoinDeForce, prixDeLaForce } from '../src/esprit/vouloir/planification.ts';
import { creerPartie, DEPENDANCES, pas } from '../src/moteur/index.ts';

// UF 5.10 — le prix de la force : entamer sa force coûte peu quand elle est pleine, énormément près de zéro, et plus quand son plan en aura besoin plus loin.

describe('UF 5.10 — le prix de la force', () => {
  it('croissant quand la force baisse, et convexe : la même part de force coûte de plus en plus cher à mesure qu’elle se vide', () => {
    const tranche = (f: number): number => prixDeLaForce(f, f - 0.1, 0);
    const prix = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1].map(tranche);
    for (let k = 1; k < prix.length; k++) expect(prix[k]).toBeGreaterThan(prix[k - 1] as number);
    for (let k = 2; k < prix.length; k++) expect((prix[k] as number) - (prix[k - 1] as number)).toBeGreaterThan((prix[k - 1] as number) - (prix[k - 2] as number) - 1e-12);
    // les 10 premiers pourcents ne coûtent presque rien ; de 30 % à 20 %, bien plus que de 90 % à 80 %
    expect(tranche(1)).toBeLessThan(0.002);
    expect(tranche(0.3) / tranche(0.9)).toBeGreaterThan(10);
    // n'en rien entamer ne coûte rien ; le prix ne dépend que d'où il part et où il arrive (deux tranches valent le tout)
    expect(prixDeLaForce(0.6, 0.6, 0)).toBe(0);
    expect(prixDeLaForce(0.9, 0.4, 0)).toBeCloseTo(prixDeLaForce(0.9, 0.7, 0) + prixDeLaForce(0.7, 0.4, 0), 12);
  });

  it('plus cher quand son plan en aura besoin plus loin : une côte au-dessus du seuil devant lui ; plus elle est proche, plus elle pèse', () => {
    const plan = (puissances: number[]): PlanEffort => ({
      planifieA_s: 0, pas_m: 1000, premierTroncon_n: 0, depart_m: 0, fin_m: 1000 * puissances.length,
      puissance_w: puissances, vitesse_m_s: puissances.map(() => 10), tempsRestant_s: 100 * puissances.length, fondADepenser_j: 0, prixDuFond_ratio: 0,
    });
    const plat = plan(Array(30).fill(250));
    const coteProche = plan([250, 250, 350, 350, ...Array(26).fill(250)]);
    const coteLoin = plan([...Array(20).fill(250), 350, 350, ...Array(8).fill(250)]);
    expect(besoinDeForce(plat, 0, 270, 18_000)).toBe(0);
    const proche = besoinDeForce(coteProche, 0, 270, 18_000), loin = besoinDeForce(coteLoin, 0, 270, 18_000);
    // 2 km à 80 W au-dessus du seuil, à 10 m/s : 16 kJ, presque toute sa force ; elle commence dans 200 s et dure 200 s : pesée de 0,72 à 0,51
    expect(proche).toBeGreaterThan(0.5);
    expect(loin).toBeGreaterThan(0);
    expect(loin).toBeLessThan(proche / 5);
    // passée la côte, il n'en a plus besoin
    expect(besoinDeForce(coteProche, 4000, 270, 18_000)).toBe(0);
    expect(prixDeLaForce(0.8, 0.6, proche)).toBeGreaterThan(prixDeLaForce(0.8, 0.6, 0) * (1 + PRIX_FORCE.besoinPoids * proche) - 1e-12);
  });
});

/** Le meneur, piloté : 260 W pour partir, puis `puissance_w` sans relâche, dans son axe. */
const meneur = (puissance_w: number): Pilote => (entree) => {
  const t = entree.percu.instant_s;
  const commandes: Commandes = { etage: 'commandes', instant_s: t, puissanceVisee_w: t < 150 ? 260 : puissance_w, positionLateraleVisee_m: 0, freinage_ratio: 0 };
  return commandes;
};

/** Un coureur de référence derrière un meneur piloté ; il ne connaît pas le parcours (son plan, le croyant plat, ne prévoit pas de puiser dans sa force). */
function suivre(graine: number, type: 'montagne' | 'vallonne', puissance_w: number, duree_s: number) {
  let p = creerPartie(graine, { type, longueur_m: 40_000 }, { profil: 'inconnu' }, [{ s_m: 3, d_m: 0 }, { s_m: 0, d_m: 0 }]);
  const [m, f] = p.monde.coureurs.map((c) => c.id) as [string, string];
  const dep = { ...DEPENDANCES, pilotes: new Map([[m, meneur(puissance_w)]]) };
  let lache: { t_s: number; force_ratio: number } | null = null, forceMin = 1, remonte = 0, contact = 0, n = 0;
  while (p.monde.instant_s < duree_s) {
    p = pas(p, dep).partie;
    const cm = p.monde.coureurs.find((c) => c.id === m), cf = p.monde.coureurs.find((c) => c.id === f);
    if (!cm || !cf || p.monde.instant_s < 150) continue;
    const fr = cf.force_j / cf.forceMax_j;
    n++;
    if (cm.position.s_m - cf.position.s_m < 6) contact++;
    if (!lache) forceMin = Math.min(forceMin, fr);
    remonte = Math.max(remonte, fr - forceMin);
    if (!lache && cm.position.s_m - cf.position.s_m > 20) lache = { t_s: p.monde.instant_s, force_ratio: fr };
  }
  return { lache, forceMin, remonte, contact_ratio: contact / Math.max(1, n) };
}

describe('UF 5.10 — suivre, sans se cramer', () => {
  it('le départ trop rapide : derrière un meneur à 380 W en montagne, il suit tant que sa force est haute, et le laisse filer avant de la vider', () => {
    const r = suivre(4, 'montagne', 380, 900);
    expect(r.lache).not.toBeNull();
    expect(r.lache?.t_s ?? 0).toBeGreaterThan(200); // il a suivi un moment
    expect(r.forceMin).toBeLessThan(0.6); // il a puisé dans sa force pour suivre...
    expect(r.forceMin).toBeGreaterThan(0.2); // ... sans la vider (avant l'UF 5.10, il descendait à 13 %)
  }, 60_000);

  it('le vallonné : derrière un meneur à 400 W qui ne relâche jamais, il suit, entame sa force dans les côtes et la refait', () => {
    const r = suivre(4, 'vallonne', 400, 1500);
    expect(r.contact_ratio).toBeGreaterThan(0.9);
    expect(r.forceMin).toBeLessThan(0.85);
    expect(r.remonte).toBeGreaterThan(0.1);
  }, 60_000);
});
