import { describe, expect, it } from 'vitest';
import { deriveCrue } from '../src/esprit/interpreter/abri.ts';
import { ABRI, INTENTION } from '../src/esprit/parametres.ts';
import { deriveSillage, reductionSillage } from '../src/monde/index.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, type Partie } from '../src/moteur/index.ts';
import { creerMesureGroupe, type BilanGroupe } from './aide/groupe.ts';

// UF 5.12 — Vent de côté : éventail et bordure, vérifiés. Seule la physique s'ajoute (le sillage dérive sous le vent) ; le coureur le sait, et se met dans
// le sillage plutôt que derrière la roue. Aucune règle ne parle d'« éventail » ni de « bordure ».

const NORD = Math.PI / 2, SUD = -Math.PI / 2; // la route va à peu près vers l'est : un vent du nord vient de la gauche, un vent du sud de la droite
const vent = (kmh: number, provenance_rad: number) => ({ vitesse_m_s: kmh / 3.6, provenance_rad });

describe('UF 5.12 — le sillage dérive sous le vent (le monde et sa croyance)', () => {
  it('la dérive suit l’air apparent : nulle sans vent de côté ; un air venu de la gauche pousse le sillage à droite, de tan β par mètre ; bornée', () => {
    expect(deriveSillage(0, 10)).toBe(0);
    expect(deriveSillage(5, 10)).toBeCloseTo(-0.5, 12);
    expect(deriveSillage(-5, 10)).toBeCloseTo(0.5, 12);
    expect(deriveSillage(30, 10)).toBe(-1.2);
    expect(deriveSillage(3, 0)).toBe(-1.2); // à l'arrêt, l'air vient de côté : la borne
    for (const [t, a] of [[5, 10], [-3, 12], [8, 2]] as const) expect(deriveCrue(t, a)).toBe(deriveSillage(t, a)); // il en a la même idée
  });

  it('derrière un coureur, sous un vent de côté : à l’abri dans l’axe de son sillage, décalé sous le vent ; plus dans l’axe de sa roue', () => {
    // deux coureurs lancés à 36 km/h, un vent de 20 km/h venu de la gauche (du nord) : β ≈ 29°, le sillage dérive de 0,56 m par mètre
    const abriDerriere = (d_m: number, v?: { vitesse_m_s: number; provenance_rad: number }): number => {
      let p = creerPartie(1, { type: 'plaine', longueur_m: 20_000, ...(v && { vent: v }) }, {}, [{ s_m: 300, d_m }, { s_m: 302.4, d_m: 0 }]);
      p = { ...p, monde: { ...p.monde, coureurs: p.monde.coureurs.map((c) => ({ ...c, vitesse_m_s: 10 })) } };
      return pas(p, DEPENDANCES).partie.monde.coureurs[0]?.abri_ratio ?? NaN;
    };
    const sansVent = abriDerriere(0);
    expect(abriDerriere(0, vent(20, NORD))).toBeLessThan(0.1 * sansVent);
    const decale = Math.max(...[-0.9, -1.1, -1.3, -1.5].map((d) => abriDerriere(d, vent(20, NORD))));
    expect(decale).toBeGreaterThan(0.9 * sansVent);
    expect(Math.max(...[0.9, 1.1, 1.3, 1.5].map((d) => abriDerriere(d, vent(20, NORD))))).toBeLessThan(0.05); // au vent, rien
    expect(reductionSillage(0.65, 0)).toBeCloseTo(sansVent, 1);
  });
});

/** Le décalage moyen, au coureur le plus proche devant lui (à moins de 4 m), de ceux qui y trouvent de l'abri (plus de 15 %), après 2 min ; et le bilan. */
function courir(n: number, v: { vitesse_m_s: number; provenance_rad: number } | undefined, duree_s: number): { decalage_m: number; abri_ratio: number; partie: Partie } {
  const departs = n === 2 ? [{ s_m: 0, d_m: 0 }, { s_m: 4, d_m: 0 }] : { paquet_n: n, formes: Array<number>(n).fill(0) };
  let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000, ...(v && { vent: v }) }, {}, departs);
  let somme = 0, nb = 0, abri = 0, na = 0;
  while (p.monde.instant_s < duree_s) {
    p = pas(p, DEPENDANCES).partie;
    if (p.monde.instant_s < 120) continue;
    for (const c of p.monde.coureurs) {
      let o: (typeof c) | null = null;
      for (const x of p.monde.coureurs) if (x.position.s_m > c.position.s_m && x.position.s_m - c.position.s_m < 4 && (!o || x.position.s_m < o.position.s_m)) o = x;
      if (o) { abri += c.abri_ratio; na++; }
      if (o && c.abri_ratio > 0.15) { somme += c.position.d_m - o.position.d_m; nb++; }
    }
  }
  return { decalage_m: nb ? somme / nb : NaN, abri_ratio: na ? abri / na : NaN, partie: p };
}

describe('UF 5.12 — l’éventail', () => {
  it('à deux, sous 20 km/h de vent de côté : le suiveur se met dans le sillage, sous le vent (à plus de 0,9 m de côté), du côté opposé au vent ; sans vent, dans la roue', () => {
    expect(Math.abs(courir(2, undefined, 600).decalage_m)).toBeLessThan(0.1);
    expect(courir(2, vent(20, NORD), 600).decalage_m).toBeLessThan(-0.9);
    expect(courir(2, vent(20, SUD), 600).decalage_m).toBeGreaterThan(0.9);
  }, 60_000);

  it('à huit : ceux qui s’abritent forment une diagonale sous le vent, qui change de côté avec lui ; le groupe tient', () => {
    for (const [v, signe] of [[NORD, -1], [SUD, 1]] as const) {
      const r = courir(8, vent(20, v), 600);
      expect(signe * r.decalage_m).toBeGreaterThan(0.5);
      const s = r.partie.monde.coureurs.map((c) => c.position.s_m);
      expect(Math.max(...s) - Math.min(...s)).toBeLessThan(30);
    }
    expect(Math.abs(courir(8, undefined, 600).decalage_m)).toBeLessThan(0.1);
  }, 120_000);

  it('retrait des causes : s’il ne sait pas que le sillage dérive, il reste dans l’axe de la roue et n’y trouve presque plus d’abri', () => {
    // (UF 6.7 : sous un vent de côté, ils se relaient désormais, et passer ne s'abrite pas : l'essai porte sur le suiveur, sans relais)
    const poids = INTENTION.poids as unknown as Record<string, number>, partager = poids['partager'] as number;
    poids['partager'] = -10;
    const a = ABRI as unknown as Record<string, number>;
    const avant = a.deriveMax_ratio as number;
    let avec: number, sans: number;
    try {
      avec = courir(2, vent(20, NORD), 600).abri_ratio;
      a.deriveMax_ratio = 0;
      sans = courir(2, vent(20, NORD), 600).abri_ratio;
    } finally { a.deriveMax_ratio = avant; poids['partager'] = partager; }
    expect(avec).toBeGreaterThan(0.3);
    expect(sans).toBeLessThan(0.1);
  }, 60_000);
});

/** Le banc de groupe, à 20 coureurs, 15 min de plat. */
function banc(graine: number, v?: { vitesse_m_s: number; provenance_rad: number }): BilanGroupe {
  let p = creerPartie(graine, { type: 'plaine', longueur_m: 60_000, ...(v && { vent: v }) }, {}, { paquet_n: 20, formes: formesTirees(graine, 20) });
  const m = creerMesureGroupe(60);
  while (p.monde.instant_s < 900) {
    p = pas(p, DEPENDANCES).partie;
    m.ajouter(p.monde.instant_s, p.monde.coureurs.map((x) => ({
      id: x.id, s_m: x.position.s_m, d_m: x.position.d_m, vitesse_m_s: x.vitesse_m_s, abri_ratio: x.abri_ratio, travail_j: x.travail_j, arrivee_s: x.arrivee_s,
    })));
  }
  return m.bilan();
}

describe('UF 5.12 — la bordure (20 coureurs)', () => {
  it('sous 20 km/h de vent de côté, la chaussée ne tient pas tout le monde dans l’éventail : ceux qui restent sans abri, dans la bordure, sont distancés et le groupe se coupe ; sans vent, un seul groupe', () => {
    const calme = banc(1), cote = banc(1, vent(20, NORD));
    expect(calme.groupesFin_n).toBe(1);
    expect(cote.groupesFin_n).toBeGreaterThanOrEqual(3);
    expect(cote.abriFaible_ratio).toBeGreaterThan(calme.abriFaible_ratio + 0.2);
    expect(cote.chevauchements_n).toBe(0);
  }, 120_000);
});
