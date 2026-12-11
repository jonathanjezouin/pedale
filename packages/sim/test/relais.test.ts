import { describe, expect, it } from 'vitest';
import type { CoureurVisible, Croyances, CroyanceAutre, Observation, RoueTenue, Volontes } from '../src/contrats/index.ts';
import { chargerJambes } from '../src/esprit/interpreter/interpreter.ts';
import { RELAIS } from '../src/esprit/parametres.ts';
import { aPasser, cederLeRelais, choisirRoue, seLaisserRejoindre } from '../src/esprit/vouloir/roue.ts';
import { agir, seLaisseRejoindre, vitesseDeTenue_m_s } from '../src/esprit/agir/agir.ts';
import { ROUE } from '../src/esprit/parametres.ts';
import { memoireInitiale } from '../src/moteur/index.ts';
import { observer } from '../src/monde/index.ts';
import { creerPartie, DEPENDANCES, pas } from '../src/moteur/index.ts';
import type { Partie } from '../src/moteur/index.ts';

// UF 4.5 — Le relais : celui qui mène, ses jambes chargées, fait signe à celui qui est dans sa roue, s'écarte et lève le pied ; l'autre passe et mène à son tour.

const VELO = 1.75;
const PLAINE = { type: 'plaine' as const, longueur_m: 40_000 };

const croyancesDeBase = ((): Croyances => {
  let p = creerPartie(1, PLAINE, {}, 1);
  let c: Croyances | null = null;
  for (let k = 0; k < 200; k++) { const r = pas(p, DEPENDANCES); p = r.partie; c = r.traces[0]?.interpreter.produit as Croyances; }
  return c as Croyances;
})();
const autre = (ecartDevant_m: number, opts: Partial<CroyanceAutre> = {}): CroyanceAutre =>
  ({ id: 'x', ecartDevant_m, ecartLateral_m: 0, vitesse_m_s: 10, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0, ...opts });
const croyances = (autres: CroyanceAutre[], soi: Partial<Croyances['soi']> = {}): Croyances =>
  ({ ...croyancesDeBase, autres, soi: { ...croyancesDeBase.soi, vitesse_m_s: 10, decalage_m: 0, chargeJambes_ratio: 1.1, enTeteDepuis_s: 45, ...soi } });
const libre = (d: number): number => d;

interface Releve { t: number; meneur: string; ds: number; dd: number; p: [number, number]; buts: [string, string]; signes: [boolean, boolean] }
function courir(graine: number, duree_s: number, dependances = DEPENDANCES, departs = [{ s_m: 0, d_m: -1 }, { s_m: 20, d_m: 1 }]): Releve[] {
  let p: Partie = creerPartie(graine, PLAINE, {}, departs);
  const out: Releve[] = [];
  for (let k = 0; k * 0.25 < duree_s; k++) {
    const r = pas(p, dependances); p = r.partie;
    const [a, b] = p.monde.coureurs;
    if (!a || !b) break;
    const but = (i: number): string => (r.traces[i]?.vouloir.produit as Volontes | undefined)?.manoeuvre.but ?? '';
    out.push({
      t: (k + 1) * 0.25, meneur: a.position.s_m > b.position.s_m ? a.id : b.id, ds: b.position.s_m - a.position.s_m, dd: b.position.d_m - a.position.d_m,
      p: [a.puissanceDelivree_w, b.puissanceDelivree_w], buts: [but(0), but(1)], signes: [a.signeDePasser, b.signeDePasser],
    });
  }
  return out;
}
const moyenne = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('UF 4.5 — la charge de ses jambes (Interpréter, d’après la puissance qu’il sent)', () => {
  it('elle monte au-dessus de 75 % de son seuil cru, d’autant plus vite qu’il est au-dessus (pleine en 60 s à son seuil), redescend en 20 s quand il souffle, sans sortir de [0 ; 1,5]', () => {
    expect(chargerJambes(0, 1, 60)).toBeCloseTo(1, 9);
    expect(chargerJambes(0, 0.85, 150)).toBeCloseTo(1, 9);
    expect(chargerJambes(0, 0.75, 100)).toBe(0); // à 75 %, rien ne charge
    expect(chargerJambes(1, 0.6, 10)).toBeCloseTo(0.5, 9);
    expect(chargerJambes(0.2, 0.5, 60)).toBe(0);
    expect(chargerJambes(1.4, 1.3, 60)).toBe(1.5);
  });
  it('dans une course, elle vient de ce qu’il pédale : seul, à son plan, elle monte ; au repos (à l’arrêt), elle reste nulle', () => {
    let p = creerPartie(1, PLAINE, {}, 1);
    let c: Croyances | null = null;
    for (let k = 0; k < 400; k++) { const r = pas(p, DEPENDANCES); p = r.partie; c = r.traces[0]?.interpreter.produit as Croyances; }
    expect(c?.soi.chargeJambes_ratio).toBeGreaterThan(0.5);
    expect(c?.soi.enTeteDepuis_s).toBeCloseTo(100 - 0.25, 6); // seul, il mène depuis sa première lecture
  });
});

describe('UF 4.5 — céder le relais (Vouloir, d’après ce qu’il croit)', () => {
  const suiveur = autre(-(VELO + 0.5), { id: 's' });
  it('ses jambes ont chargé, il a mené au moins 30 s, il roule à plus de 25 km/h et quelqu’un est dans sa roue : il lui cède le relais et s’écarte de 1,2 m vers le centre', () => {
    const r = cederLeRelais(croyances([suiveur], { decalage_m: -1 }), null, libre);
    expect(r.relais).toMatchObject({ id: 's', decalage_m: -1 + RELAIS.ecartCote_m });
    expect(r.raison?.code).toBe('ceder_le_relais');
    expect(r.raison?.explication).toMatch(/j'ai fait mon tour/);
    expect(cederLeRelais(croyances([suiveur], { decalage_m: 1 }), null, libre).relais?.decalage_m).toBeCloseTo(1 - RELAIS.ecartCote_m, 9);
    // pas la place du côté du centre (sa chaussée est bornée) : de l'autre côté
    expect(cederLeRelais(croyances([suiveur], { decalage_m: -1 }), null, (d) => Math.min(d, -0.9)).relais?.decalage_m).toBeCloseTo(-2.2, 9);
  });
  it('sinon, il ne cède rien : jambes pas assez chargées, pas mené assez longtemps, en montée (sous 25 km/h), ou personne dans sa roue (trop loin, ou pas dans son axe)', () => {
    expect(cederLeRelais(croyances([suiveur], { chargeJambes_ratio: 0.9 }), null, libre).relais).toBeNull();
    expect(cederLeRelais(croyances([suiveur], { enTeteDepuis_s: 20 }), null, libre).relais).toBeNull();
    expect(cederLeRelais(croyances([suiveur], { vitesse_m_s: 6 }), null, libre).relais).toBeNull();
    expect(cederLeRelais(croyances([]), null, libre).relais).toBeNull();
    expect(cederLeRelais(croyances([autre(-(VELO + 4))]), null, libre).relais).toBeNull();
    expect(cederLeRelais(croyances([autre(-(VELO + 0.5), { ecartLateral_m: 0.8 })]), null, libre).relais).toBeNull();
  });
  it('il garde son côté jusqu’à ce que l’autre l’ait passé d’une longueur de vélo ; s’il n’est plus à 10 m, il reprend sa route', () => {
    const cede = { id: 's', decalage_m: 0.4 };
    const c = (ecart: number): Croyances => croyances([autre(ecart, { id: 's' })], { chargeJambes_ratio: 0.2, enTeteDepuis_s: 0, decalage_m: 1.5 });
    expect(cederLeRelais(c(0.5), cede, libre).relais).toMatchObject(cede); // il est à sa hauteur
    expect(cederLeRelais(c(-8), cede, libre).relais).toMatchObject(cede);
    expect(cederLeRelais(c(VELO + 0.1), cede, libre)).toMatchObject({ relais: null, raison: { code: 'relais_passe' } });
    expect(cederLeRelais(c(-(VELO + 11)), cede, libre)).toMatchObject({ relais: null, raison: { code: 'relais_abandonne' } });
  });
  it('celui qui lui fait signe, il ne prend pas (ou ne garde pas) sa roue : il le passe, même s’il roule aussi vite que lui', () => {
    const meneur = autre(VELO + 0.5, { signeDePasser: true });
    expect(choisirRoue(croyances([meneur]), 10, 'x').roue).toBeNull();
    expect(choisirRoue(croyances([{ ...meneur, signeDePasser: false }]), 10, 'x').roue?.id).toBe('x');
    expect(aPasser(croyances([meneur]))?.autre.id).toBe('x');
    expect(aPasser(croyances([{ ...meneur, signeDePasser: false }]))).toBeNull();
  });
});

describe('UF 4.5 — le signe se voit (monde → Observation → Croyances)', () => {
  it('le signe qu’il commande est dans le monde au pas suivant ; l’autre le voit dans son Observation, et le croit', () => {
    const r = courir(1, 300);
    const i = r.findIndex((x) => x.signes[1]);
    expect(i).toBeGreaterThan(0);
    expect(r[i]?.buts[1]).toBe('ceder_le_relais');
    // l'Observation de l'autre le montre
    let p = creerPartie(1, PLAINE, {}, [{ s_m: 0, d_m: -1 }, { s_m: 20, d_m: 1 }]);
    for (let k = 0; k <= i; k++) p = pas(p, DEPENDANCES).partie;
    const vu = (o: Observation): CoureurVisible | undefined => o.coureursVisibles.find((c) => c.id === 'coureur-2');
    expect(vu(observer(p.monde, 'coureur'))?.signeDePasser).toBe(true);
  }, 30_000);
  it('un signe qu’il croit voir (l’Observation ment) suffit : il sort de la roue pour passer, alors que le meneur, lui, ne cède rien', () => {
    const menteur = (monde: Parameters<typeof observer>[0], id: string): Observation => {
      const o = observer(monde, id);
      return id === 'coureur' && monde.instant_s >= 30 ? { ...o, coureursVisibles: o.coureursVisibles.map((c) => ({ ...c, signeDePasser: true })) } : o;
    };
    // le meneur ne cède vraiment le relais qu'au bout d'une minute (ses jambes ne sont pas encore chargées) : de 30 à 50 s, le signe est un mensonge
    const r = courir(4, 50, { ...DEPENDANCES, observer: menteur }, [{ s_m: 0, d_m: 0 }, { s_m: VELO + 0.6, d_m: 0 }]);
    expect(r.filter((x) => x.t < 30).every((x) => x.ds > 0)).toBe(true); // jusque-là, il est dans la roue
    expect(r.some((x) => x.buts[0] === 'depasser')).toBe(true);
    // il sort de la roue, sur le côté, pour passer (le meneur, qui ne lève pas le pied, roule aussi vite que lui : il reste à sa hauteur)
    expect(Math.abs(r.at(-1)?.dd ?? 0)).toBeGreaterThan(1);
    expect(r.every((x) => !x.signes[1] && x.buts[1] !== 'ceder_le_relais')).toBe(true);
  }, 30_000);
});

describe('UF 4.5 — rejoindre : la même tenue de roue, devant comme derrière', () => {
  // Une roue derrière lui : `ecartRoues_m` (de la roue arrière de l'autre à sa roue avant) vaut −(écart entre ses roues à lui et l'autre) − 2 longueurs de vélo.
  const roue = (ecartRoues_m: number, o: Partial<RoueTenue> = {}): RoueTenue => ({
    id: 'x', ecartVise_m: 0.5, ecartRoues_m, ecartLateral_m: 1.2, vitesseRoue_m_s: 11, vitesse_m_s: 11, pente_ratio: 0, abri_ratio: 0, puissanceMax_w: 300, ...o,
  });
  const vol = (r: RoueTenue): Volontes => {
    const base = { niveau: 'manoeuvre' as const, evalueeA_s: 0, but: 'x', raisons: [], visees: [], cadre: [], echeance_s: null, declencheurs: [], impossibilite: null };
    return { etage: 'volontes', instant_s: 0, objectif: base, intention: base, manoeuvre: { ...base, visees: [{ grandeur: 'puissanceVisee_w', valeur: 123 }] }, plan: null, roue: r, relais: null };
  };
  it('un coureur qui le passe (derrière ou à sa hauteur, décalé, plus rapide, à son allure), il s’en laisse rejoindre ; pas celui qui vient dans sa roue, ni un trop lent, ni un trop rapide pour lui, ni un trop loin', () => {
    const passant = (ecartDevant_m: number, o: Partial<CroyanceAutre> = {}) => autre(ecartDevant_m, { vitesse_m_s: 11, ecartLateral_m: 1.2, ...o });
    const r = seLaisserRejoindre(croyances([passant(-(VELO + 4))]), 10, null, null);
    expect(r.roue?.id).toBe('x');
    expect(r.raison?.code).toBe('se_laisser_rejoindre');
    expect(seLaisserRejoindre(croyances([passant(0.5)]), 10, null, null).roue?.id).toBe('x'); // à sa hauteur
    expect(seLaisserRejoindre(croyances([passant(-(VELO + 4), { ecartLateral_m: 0.2 })]), 10, null, null).roue).toBeNull(); // il vient dans sa roue
    expect(seLaisserRejoindre(croyances([passant(-(VELO + 4), { vitesse_m_s: 10.1 })]), 10, null, null).roue).toBeNull(); // il ne le rattrape guère
    expect(seLaisserRejoindre(croyances([passant(-(VELO + 4), { vitesse_m_s: 10.1 })]), 10, 'x', null).roue?.id).toBe('x'); // ... sauf s'il l'attend déjà
    expect(seLaisserRejoindre(croyances([passant(-(VELO + 4))]), 13, null, null).roue).toBeNull(); // sous 90 % de son allure
    expect(seLaisserRejoindre(croyances([passant(-(VELO + 4))]), 10, null, null, 10.5).roue).toBeNull(); // plus vite qu'il ne pourrait aller
    expect(seLaisserRejoindre(croyances([passant(-(2 * VELO + 11))]), 10, null, null).roue).toBeNull(); // à plus de 10 m
    expect(seLaisserRejoindre(croyances([passant(VELO + 0.1)]), 10, null, null).roue).toBeNull(); // il l'a passé : c'est une roue devant (UF 4.4)
    // celui à qui il cède le relais, il le vise quelle que soit sa vitesse
    expect(seLaisserRejoindre(croyances([passant(-(VELO + 1), { vitesse_m_s: 10, ecartLateral_m: 0 })]), 10, null, 'x').roue?.id).toBe('x');
  });
  it('Agir, la même loi dans les deux sens : derrière lui, il vise la vitesse de l’autre moins 0,5 m/s au plus, de moins en moins à mesure qu’il passe ; devant, comme avant (UF 4.4)', () => {
    expect(seLaisseRejoindre(roue(-6))).toBe(true);
    expect(seLaisseRejoindre(roue(-1, { ecartLateral_m: 0 }))).toBe(false); // roues qui se chevauchent dans son axe : il est trop près
    expect(seLaisseRejoindre(roue(-4, { ecartLateral_m: 0 }))).toBe(true); // tout entier derrière lui
    expect(vitesseDeTenue_m_s(roue(-10))).toBeCloseTo(11 - ROUE.margeRejoindre_m_s, 9);
    expect(vitesseDeTenue_m_s(roue(-1))).toBeCloseTo(11 - 0.25 * 1.5, 9);
    expect(vitesseDeTenue_m_s(roue(0.5))).toBe(11);
    expect(vitesseDeTenue_m_s(roue(-1, { ecartLateral_m: 0 }))).toBeCloseTo(11 - 0.25 * 1.5, 9);
    expect(vitesseDeTenue_m_s(roue(-3, { ecartLateral_m: 0 }))).toBeCloseTo(11 - 0.25 * 3.5, 9); // trop près dans l'axe : il peut rouvrir plus vite (1,5 m/s)
  });
  it('quand il se laisse rejoindre, il lève le pied sans freiner, en douceur ; s’il faut aller plus vite que lui, il accélère avant d’être rejoint', () => {
    const lent = agir(vol(roue(-6, { vitesseRoue_m_s: 9, pente_ratio: -0.05 })), memoireInitiale().agir).sortie;
    expect(lent.puissanceVisee_w).toBe(0);
    expect(lent.freinage_ratio).toBe(0);
    expect(agir(vol(roue(-6, { vitesseRoue_m_s: 9, pente_ratio: -0.05, ecartLateral_m: 0, ecartRoues_m: -1 })), memoireInitiale().agir).sortie.freinage_ratio).toBeGreaterThan(0); // trop près dans l'axe, lui freine
    const vite = agir(vol(roue(-6, { vitesseRoue_m_s: 13 })), memoireInitiale().agir).sortie;
    const pareil = agir(vol(roue(-6, { vitesseRoue_m_s: 11 + ROUE.margeRejoindre_m_s })), memoireInitiale().agir).sortie;
    expect(vite.puissanceVisee_w).toBe(300); // il se lance, borné par ce qu'il s'accorde
    expect(pareil.puissanceVisee_w).toBeGreaterThan(150); // il garde sa vitesse : l'autre arrive 0,5 m/s plus vite
    expect(pareil.puissanceVisee_w).toBeLessThan(300);
  });
  it('en fin de relais, il est déjà à la vitesse de celui qui l’a passé : il prend sa roue sans que l’écart s’ouvre (au plus 1,2 m entre les roues ; avant, 2,3 m)', () => {
    const r = courir(1, 1200);
    let fins = 0, pire = 0;
    for (let k = 1; k < r.length; k++) {
      // fin d'un relais : l'un cesse de faire signe ; on suit les 30 s qui viennent
      for (const i of [0, 1] as const) {
        if (!(r[k - 1]?.signes[i] && !r[k]?.signes[i])) continue;
        fins++;
        for (const x of r.slice(k, k + 120)) if (Math.abs(x.dd) < 0.3) pire = Math.max(pire, Math.abs(x.ds) - VELO);
      }
    }
    expect(fins).toBeGreaterThanOrEqual(8);
    // (le pire, 1,09 m, dans une bosse où il est déjà à l'effort le plus fort qu'il s'accorde : il ne peut pas reprendre les derniers 0,4 m/s ; ailleurs, moins de 0,7 m)
    expect(pire).toBeLessThan(1.2);
    expect(pire).toBeGreaterThan(0.4);
  }, 60_000);
});

describe('UF 4.5 — deux coureurs se relaient', () => {
  it('sur le plat, 20 min : ils mènent tour à tour (tours de 30 à 120 s), sans jamais se rentrer dedans, à moindre puissance que seuls', () => {
    const r = courir(1, 1200);
    const changements = r.filter((x, i) => i > 0 && x.meneur !== r[i - 1]?.meneur && x.t > 10).map((x) => x.t);
    expect(changements.length).toBeGreaterThanOrEqual(12);
    const tours = changements.slice(1).map((t, i) => t - (changements[i] ?? 0));
    expect(Math.min(...tours)).toBeGreaterThanOrEqual(30);
    expect(Math.max(...tours)).toBeLessThanOrEqual(120);
    // chacun cède le relais plusieurs fois
    for (const i of [0, 1]) expect(r.filter((x, k) => x.signes[i] && !r[k - 1]?.signes[i]).length).toBeGreaterThanOrEqual(4);
    // sans chevauchement : jamais à moins d'une longueur de vélo l'un de l'autre dans le même axe
    expect(r.filter((x) => x.t > 2 && Math.abs(x.ds) < VELO && Math.abs(x.dd) < 0.6)).toEqual([]);
    // à moindre puissance que seul (sans perdre de terrain : ils vont à peu près aussi vite)
    let p = creerPartie(1, PLAINE, {}, 1);
    let seul_w = 0;
    for (let k = 0; k < r.length; k++) { p = pas(p, DEPENDANCES).partie; seul_w += p.monde.coureurs[0]?.puissanceDelivree_w ?? 0; }
    seul_w /= r.length;
    for (const i of [0, 1]) expect(moyenne(r.map((x) => x.p[i] ?? 0))).toBeLessThan(0.92 * seul_w);
  }, 60_000);
  it('le coureur seul ne fait jamais signe', () => {
    let p = creerPartie(2, PLAINE, {}, 1);
    for (let k = 0; k < 2400; k++) { p = pas(p, DEPENDANCES).partie; expect(p.monde.coureurs[0]?.signeDePasser).toBe(false); }
  }, 30_000);
});
