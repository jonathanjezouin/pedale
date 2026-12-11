import { describe, expect, it } from 'vitest';
import type { CroyanceAutre } from '../src/contrats/index.ts';
import { decrochage, placesVues } from '../src/esprit/interpreter/places.ts';
import { ENVIES, PLACE } from '../src/esprit/parametres.ts';
import { reductionSillage } from '../src/monde/index.ts';
import { creerPartie, DEPENDANCES, pas, type Partie } from '../src/moteur/index.ts';
import { groupes, type CoureurMesure } from './aide/groupe.ts';

// UF 5.5 — Le groupe plutôt que la roue : l'abri décalé, dans le monde et dans leur tête ; viser le groupe et passer celui qui décroche ; retrait des causes.

const VELO = 1.75;
const autre = (id: string, ecartDevant_m: number, opts: Partial<CroyanceAutre> = {}): CroyanceAutre =>
  ({ id, ecartDevant_m, ecartLateral_m: 0, vitesse_m_s: 10, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0, ...opts });
const mesures = (p: Partie): CoureurMesure[] => p.monde.coureurs.map((c) => ({
  id: c.id, s_m: c.position.s_m, d_m: c.position.d_m, vitesse_m_s: c.vitesse_m_s, abri_ratio: c.abri_ratio, travail_j: c.travail_j, arrivee_s: c.arrivee_s,
}));

describe('UF 5.5 — l’abri décalé, dans leur tête', () => {
  it('à mi-roue, décalé, il croit l’abri du monde (et il le dit)', () => {
    for (const [ecart, lat] of [[VELO - 0.5, 0.5], [VELO - 0.3, -0.4], [VELO - 0.9, 0.6]] as const) {
      let p = creerPartie(2, { type: 'plaine', longueur_m: 20_000 }, {}, [{ s_m: 500, d_m: 0 }, { s_m: 500 + ecart, d_m: lat }]);
      const r = pas(p, DEPENDANCES);
      p = r.partie;
      const t = r.traces.find((x) => x.coureurId === 'coureur');
      const croyances = t?.interpreter.produit;
      if (croyances?.etage !== 'croyances') throw new Error('pas de croyances');
      const monde = p.monde.coureurs[0]?.abri_ratio ?? NaN;
      expect(monde).toBeGreaterThan(0.01);
      expect(croyances.soi.abriEstime_ratio).toBeCloseTo(monde, 9);
      expect(monde).toBeCloseTo(reductionSillage(ecart - VELO, -lat), 9); // il n'élargit pas lui-même le sillage qui l'abrite (le mur, UF 5.2)
      expect(t?.interpreter.raisons.find((x) => x.code === 'abri')?.explication).toMatch(/décalé/);
    }
  });
});

describe('UF 5.5 — viser le groupe (Interpréter)', () => {
  it('il voit décrocher le coureur qui laisse un trou qui s’ouvre, encore petit ; pas celui qui referme en accélérant, ni derrière un vrai trou', () => {
    const groupe = autre('g', 10, { vitesse_m_s: 11 });
    const a = autre('a', 5, { vitesse_m_s: 10 });
    const d = decrochage([groupe, a], a);
    expect(d?.groupe.id).toBe('g');
    expect(d?.trou_m).toBeCloseTo(10 - 5 - VELO, 9);
    expect(d?.ouverture_m_s).toBeCloseTo(1, 9);
    // trou trop petit
    const proche = autre('p', 10 - VELO - 1, { vitesse_m_s: 10 });
    expect(decrochage([groupe, proche], proche)).toBeNull();
    // il referme : il accélère vers le groupe
    const referme = autre('r', 5, { vitesse_m_s: 10, acceleration_m_s2: 1 });
    expect(decrochage([groupe, referme], referme)).toBeNull();
    // un vrai trou (plus de 3 s à sa vitesse) : c'est un autre groupe (UF 5.6)
    const loin = autre('g2', 5 + VELO + PLACE.trouRefermable_s * 10 + 1, { vitesse_m_s: 11 });
    expect(decrochage([loin, a], a)).toBeNull();
    // celui qui fait signe de passer cède le relais, il ne décroche pas
    const cede = autre('c', 5, { vitesse_m_s: 10, signeDePasser: true });
    expect(decrochage([groupe, cede], cede)).toBeNull();
  });

  it('derrière un coureur qui décroche, il voit aussi la place derrière le groupe, au-delà de lui : il faudra le passer ; celui-là ne lui barre pas le chemin', () => {
    const autres = [autre('a', VELO + 0.5, { vitesse_m_s: 10 }), autre('g', VELO + 0.5 + VELO + 4, { vitesse_m_s: 11 })];
    const places = placesVues(autres, 0, 3);
    const derriereA = places.find((p) => p.devant === 'a');
    const auDela = places.find((p) => p.devant === 'g');
    expect(derriereA?.decroche?.trou_m).toBeCloseTo(4, 9);
    expect(auDela?.passe).toBe('a');
    // sans décrochage (même vitesse), une seule place, derrière a
    const sans = placesVues([autres[0] as CroyanceAutre, autre('g', VELO + 0.5 + VELO + 4, { vitesse_m_s: 10 })], 0, 3);
    expect(sans.map((p) => p.devant)).toEqual(['a']);
    expect(sans[0]?.decroche).toBeUndefined();
  });
});

/** Une file de 8 sur un parcours vallonné, un coureur à −20 % au milieu ; `chaquePas` voit la partie. */
function fileAvecUnFaible(duree_s: number, chaquePas: (p: Partie, faible: string) => void): Partie {
  const formes = [0, 0, 0, -0.2, 0, 0, 0, 0];
  let p = creerPartie(3, { type: 'vallonne', longueur_m: 60_000 }, {}, { paquet_n: 8, formes });
  const faible = p.monde.coureurs[3]?.id ?? '';
  while (p.monde.instant_s < duree_s) {
    p = pas(p, DEPENDANCES).partie;
    chaquePas(p, faible);
  }
  return p;
}

// UF 5.5 : sur le plat, depuis l'abri décalé, le coureur à −20 % tient le groupe (UF 5.3, décision du propriétaire) ; il décroche dans une côte
describe('UF 5.5 — passer celui qui décroche (8 coureurs, vallonné)', () => {
  it('un coureur à −20 % au milieu de la file décroche : ceux qui le suivent le passent et restent avec le groupe, et le disent ; lui finit seul derrière', () => {
    const raisons = new Set<string>();
    let faible = '';
    const p = fileAvecUnFaible(600, (q, f) => {
      faible = f;
      for (const c of q.monde.coureurs) {
        if (c.id === f) continue;
        for (const r of q.memoires[c.id]?.vouloir.courantes?.manoeuvre.raisons ?? []) raisons.add(r.code);
      }
    });
    const gs = groupes(mesures(p));
    expect(gs.length).toBe(2);
    expect(gs[0]?.length).toBe(7);
    expect(gs[1]?.map((c) => c.id)).toEqual([faible]);
    expect(raisons.has('viser_le_groupe')).toBe(true);
  }, 60_000);

  it('retrait des causes : sans le terme « pas plus que mon plan » de « suivre mon plan », ils dépensent plus d’explosion pour suivre et refermer', () => {
    const depense = (): number => {
      const prec = new Map<string, number>();
      let j = 0;
      fileAvecUnFaible(600, (q) => {
        for (const c of q.monde.coureurs) {
          const a = prec.get(c.id);
          if (a !== undefined && c.explosion_j < a) j += a - c.explosion_j;
          prec.set(c.id, c.explosion_j);
        }
      });
      return j;
    };
    const avec = depense();
    const e = ENVIES as unknown as Record<string, number>;
    const avant = e.excesPlanNul_ratio as number;
    e.excesPlanNul_ratio = 1e9;
    let sans: number;
    try { sans = depense(); } finally { e.excesPlanNul_ratio = avant; }
    // mesuré : +6 % (95,6 kJ contre 90,4) ; l'essentiel de leur dépense est leur plan lui-même, dans les côtes
    expect(sans).toBeGreaterThan(avec * 1.03);
  }, 120_000);
});
