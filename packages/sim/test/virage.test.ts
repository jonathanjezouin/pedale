import { describe, expect, it } from 'vitest';
import {
  PHYSIQUE, VIRAGE, appliquerPhysique, courbureEffective, creerLargeur, creerMondeTemoin, creerRoute, creerRoute2D, vitesseLimiteVirage_m_s, vitesseSecurite_m_s,
  LIGNES, type Etape, type EtatMonde, type Ligne, type SegmentRoute,
} from '../src/monde/index.ts';
import { TYPES_ETAPE, creerEtape, creerSimulation } from '../src/moteur/index.ts';
import { courirLesTroisLignes, courirLigne } from './aide/virages.ts';

// UF 3.6 — Vitesse et sécurité en virage : vitesse maximale selon la ligne, aucune sortie de chaussée, trois façons de prendre le même virage.

const A_PRUD = VIRAGE.accelerationLateralePrudence_m_s2;
const A_ADH = VIRAGE.accelerationLateraleAdherence_m_s2;

/** Étape synthétique : segments (droites et arcs), chaussée de 6,6 m. Fournit aussi `versMonde` pour mesurer les rayons réellement décrits. */
function etapeSynthetique(segments: readonly SegmentRoute[], largeur_m = 6.6, pente_ratio = 0) {
  const route = creerRoute(segments);
  const r2 = creerRoute2D(route, creerLargeur([{ debut_m: 0, fin_m: route.longueur_m, largeurDebut_m: largeur_m, largeurFin_m: largeur_m }]));
  const etape = {
    longueur_m: route.longueur_m,
    lire: (s: number) => { const p = route.point(s); return { s_m: p.s_m, x_m: p.x_m, y_m: p.y_m, cap_rad: p.cap_rad, courbure_rad_m: p.courbure_rad_m, pente_ratio }; },
    demiChaussee: (s: number) => r2.demiChaussee_m(s),
    versMonde: (s: number, d: number) => { const q = r2.versMonde(s, d); return { x_m: q.x_m, y_m: q.y_m }; },
  } as unknown as Etape;
  return { etape, route };
}
const arc = (R_m: number, theta_rad: number, signe = 1): SegmentRoute => ({ longueur_m: R_m * theta_rad, courbure_rad_m: signe / R_m });
const droite = (longueur_m: number): SegmentRoute => ({ longueur_m, courbure_rad_m: 0 });

const coureurLibre = (etape: Etape, modifs: Record<string, number> = {}): EtatMonde => {
  const m = creerMondeTemoin(etape);
  return { ...m, coureurs: m.coureurs.map((c) => ({ ...c, puissanceMax_w: 2_000, seuil_w: 5_000, sensibiliteFond_ratio: 0, fond_j: 1e12, fondMax_j: 1e12, ...modifs })) };
};
const commande = (puissance_w: number, d_m = 0, frein = 0) => new Map([['temoin', { etage: 'commandes' as const, instant_s: 0, puissanceVisee_w: puissance_w, positionLateraleVisee_m: d_m, freinage_ratio: frein }]]);
const moi = (m: EtatMonde) => { const c = m.coureurs[0]; if (!c) throw new Error('pas de coureur'); return c; };

describe('UF 3.6 — vitesse maximale selon la ligne : la formule', () => {
  it('rayon effectif = (1 − κ·d)/|κ|, comparé au rayon réellement décrit par un trajet à décalage constant (cercle par trois points de la route réelle)', () => {
    for (const [R, d, signe] of [[100, 0, 1], [100, 2.5, 1], [100, -2.5, 1], [45, 1.8, -1], [45, -1.8, -1], [300, 2.7, 1]] as [number, number, number][]) {
      const { etape } = etapeSynthetique([droite(100), arc(R, Math.PI, signe), droite(100)]);
      const s = 100 + (R * Math.PI) / 2;
      const a = etape.versMonde(s - 3, d), b = etape.versMonde(s, d), c = etape.versMonde(s + 3, d);
      const ab = Math.hypot(b.x_m - a.x_m, b.y_m - a.y_m), bc = Math.hypot(c.x_m - b.x_m, c.y_m - b.y_m), ac = Math.hypot(c.x_m - a.x_m, c.y_m - a.y_m);
      const kMesure = Math.abs((2 * ((b.x_m - a.x_m) * (c.y_m - a.y_m) - (b.y_m - a.y_m) * (c.x_m - a.x_m))) / (ab * bc * ac));
      expect(courbureEffective(signe / R, d) / kMesure, `R ${R}, d ${d}`).toBeCloseTo(1, 3);
    }
  });

  it('vitesse limite = √(a / courbure effective) : à l’intérieur plus basse qu’au centre, qui est plus basse qu’à l’extérieur ; symétrique gauche/droite ; plafonnée en ligne droite', () => {
    for (const R of [20, 40, 100, 250]) {
      const interieur = vitesseLimiteVirage_m_s(1 / R, 2.5), centre = vitesseLimiteVirage_m_s(1 / R, 0), exterieur = vitesseLimiteVirage_m_s(1 / R, -2.5);
      expect(centre).toBeCloseTo(Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(A_PRUD * R)), 9);
      expect(interieur).toBeCloseTo(Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(A_PRUD * (R - 2.5))), 9);
      expect(exterieur).toBeCloseTo(Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(A_PRUD * (R + 2.5))), 9);
      if (R <= 100) { expect(interieur).toBeLessThan(centre); expect(centre).toBeLessThan(exterieur); }
      expect(vitesseLimiteVirage_m_s(-1 / R, -2.5)).toBeCloseTo(interieur, 9); // virage à droite : l'intérieur est à droite (négatif)
    }
    expect(vitesseLimiteVirage_m_s(0, 3)).toBe(PHYSIQUE.vitesseMax_m_s);
    expect(vitesseLimiteVirage_m_s(1 / 5_000, 0)).toBe(PHYSIQUE.vitesseMax_m_s);
    // ordres de grandeur : lacet de 20 m à 28 km/h, 100 m à 62 km/h
    expect(vitesseLimiteVirage_m_s(1 / 20, 0) * 3.6).toBeCloseTo(27.9, 0);
    expect(vitesseLimiteVirage_m_s(1 / 100, 0) * 3.6).toBeCloseTo(62.4, 0);
  });

  it('au rayon limite de la prudence, l’accélération latérale v²/r vaut exactement la valeur de prudence', () => {
    for (const [k, d] of [[1 / 30, 0], [1 / 60, 2], [-1 / 80, 1.5], [1 / 150, -2]] as [number, number][]) {
      const v = vitesseLimiteVirage_m_s(k, d);
      expect(v * v * courbureEffective(k, d)).toBeCloseTo(A_PRUD, 9);
    }
  });
});

describe('UF 3.6 — vitesse de sécurité : on ralentit avant le virage, avec un freinage lisse', () => {
  const { etape } = etapeSynthetique([droite(600), arc(20, Math.PI), droite(600)]);
  const vEpingle = vitesseLimiteVirage_m_s(1 / 20, 0);

  it('avant une épingle de 20 m, la vitesse de sécurité est celle d’un freinage lisse vers la vitesse de l’épingle, du côté prudent de 10 m au plus : entre √(v² + 2·a·(x − 10)) et √(v² + 2·a·x)', () => {
    const pas = VIRAGE.pasAnticipation_m;
    for (const x of [0, 3, 10, 22, 40, 100, 200, 400]) {
      const exact = Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(vEpingle ** 2 + 2 * VIRAGE.freinageAnticipe_m_s2 * x));
      const prudent = Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(vEpingle ** 2 + 2 * VIRAGE.freinageAnticipe_m_s2 * Math.max(0, x - 2 * pas)));
      const obtenu = vitesseSecurite_m_s(etape, 600 - x, 0, 25);
      expect(obtenu, `${x} m avant`).toBeLessThanOrEqual(exact + 1e-9); // jamais moins prudent que l'exact
      expect(obtenu, `${x} m avant`).toBeGreaterThanOrEqual(prudent - 1e-9); // et jamais plus prudent que de deux pas
    }
  });

  it('quel que soit l’endroit où commence le virage par rapport à la grille de regard (0 à 4,9 m de décalage), la vitesse de sécurité reste du côté prudent : jamais au-dessus de l’exact, jamais plus basse que de deux pas', () => {
    const pas = VIRAGE.pasAnticipation_m;
    for (const decalage of [0, 0.7, 1.9, 2.5, 3.3, 4.2, 4.9]) {
      const { etape: e } = etapeSynthetique([droite(600 + decalage), arc(20, Math.PI), droite(600)]);
      for (const x of [6, 15, 33, 61, 120]) {
        const exact = Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(vEpingle ** 2 + 2 * VIRAGE.freinageAnticipe_m_s2 * x));
        const prudent = Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(vEpingle ** 2 + 2 * VIRAGE.freinageAnticipe_m_s2 * Math.max(0, x - 2 * pas)));
        const obtenu = vitesseSecurite_m_s(e, 600 + decalage - x, 0, 25);
        expect(obtenu, `décalage ${decalage}, ${x} m avant`).toBeLessThanOrEqual(exact + 1e-9);
        expect(obtenu, `décalage ${decalage}, ${x} m avant`).toBeGreaterThanOrEqual(prudent - 1e-9);
      }
    }
  });

  it('un virage dans les tout derniers mètres de l’étape (2 m de rayon 20 m après 601 m de route) est vu de loin : la dernière extrémité de la route est examinée', () => {
    const { etape: e } = etapeSynthetique([droite(601), { longueur_m: 2, courbure_rad_m: 1 / 20 }]);
    expect(vitesseSecurite_m_s(e, 603 - 30, 0, 25)).toBeLessThanOrEqual(Math.sqrt(vEpingle ** 2 + 2 * VIRAGE.freinageAnticipe_m_s2 * 30) + 1e-9);
    expect(vitesseSecurite_m_s(e, 603 - 30, 0, 25)).toBeLessThan(18);
  });

  it('un segment très court ne fait pas « clignoter » la limite : avec 4 m de courbure plus serrée au milieu d’un virage doux (rayon 44 m sur 4 m dans un virage de 146 m), la vitesse de sécurité varie de façon continue quand on avance de 25 cm en 25 cm', () => {
    const { etape: e } = etapeSynthetique([droite(300), arc(146, 0.8), { longueur_m: 4, courbure_rad_m: 1 / 44 }, arc(146, 0.8), droite(300)]);
    const debutPatch = 300 + 146 * 0.8;
    let precedent = vitesseSecurite_m_s(e, debutPatch - 90, 0, 15), pireSaut = 0, mini = Infinity;
    for (let s = debutPatch - 90; s <= debutPatch + 10; s += 0.25) {
      const cap = vitesseSecurite_m_s(e, s, 0, 15);
      pireSaut = Math.max(pireSaut, Math.abs(cap - precedent)); mini = Math.min(mini, cap); precedent = cap;
    }
    // pente naturelle du profil : a/v ≈ 3,5/11 = 0,32 m/s par mètre, soit 0,08 m/s tous les 25 cm. Un « clignotement » donnerait des sauts de plusieurs m/s.
    expect(pireSaut).toBeLessThan(0.3);
    expect(mini).toBeLessThan(vitesseLimiteVirage_m_s(1 / 44, 0) + 0.5); // le segment est bien pris en compte : la limite descend à celle de son rayon
  });

  it('la portée du regard ne change pas la réponse quand elle compte : à 25 m/s ou à 12 m/s, même vitesse de sécurité dès qu’elle est inférieure à la vitesse', () => {
    for (const x of [5, 20, 60, 120]) {
      const grande = vitesseSecurite_m_s(etape, 600 - x, 0, 25);
      const petite = vitesseSecurite_m_s(etape, 600 - x, 0, 12);
      if (grande < 12) expect(petite).toBeCloseTo(grande, 9);
      else expect(petite).toBeGreaterThanOrEqual(Math.min(grande, 12) - 1e-9);
    }
  });

  it('la ligne compte : au même endroit, la vitesse de sécurité est plus basse à l’intérieur qu’au centre, et plus basse au centre qu’à l’extérieur', () => {
    const s = 600 + 31;
    const v = [2.5, 0, -2.5].map((d) => vitesseSecurite_m_s(etape, s, d, 25));
    expect(v[0]).toBeLessThan(v[1] ?? 0);
    expect(v[1]).toBeLessThan(v[2] ?? 0);
  });

  it('la vitesse de sécurité ne dépend pas de la vitesse du moment quand le coureur est déjà lent : à l’arrêt, elle est la limite locale dans le virage', () => {
    expect(vitesseSecurite_m_s(etape, 631, 0, 0)).toBeCloseTo(vEpingle, 6);
  });
});

describe('UF 3.6 — la physique applique la sécurité', () => {
  it('coureur lancé à 25 m/s vers une épingle de 20 m : il ne dépasse jamais la vitesse de sécurité, ne freine jamais plus fort que son maximum, et entre dans l’épingle à sa vitesse limite', () => {
    const { etape } = etapeSynthetique([droite(800), arc(20, Math.PI), droite(800)]);
    let m = coureurLibre(etape);
    m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, vitesse_m_s: 25 })) };
    let vPrec = 25, decelMax = 0, vAuDebut = NaN, vMin = Infinity, vApres = 0;
    for (let i = 0; i < 1_200; i++) {
      m = appliquerPhysique(m, commande(1_000), 0.25); // 1 000 W maintiennent environ 25 m/s : le coureur arrive à fond sur l'épingle
      const c = moi(m);
      expect(c.vitesse_m_s, `pas ${i}`).toBeLessThanOrEqual(c.limiteVirage_m_s + 1e-9);
      decelMax = Math.max(decelMax, (vPrec - c.vitesse_m_s) / 0.25);
      vPrec = c.vitesse_m_s;
      if (Number.isNaN(vAuDebut) && c.position.s_m >= 800) vAuDebut = c.vitesse_m_s;
      if (c.position.s_m > 800 && c.position.s_m < 860) vMin = Math.min(vMin, c.vitesse_m_s);
      if (c.position.s_m > 1_600) { vApres = c.vitesse_m_s; break; }
    }
    expect(decelMax).toBeLessThanOrEqual(VIRAGE.freinageMaximal_m_s2 + 1e-9);
    expect(vAuDebut).toBeLessThanOrEqual(vitesseLimiteVirage_m_s(1 / 20, 0) + 0.3); // à l'entrée : déjà à la vitesse du virage
    expect(vMin).toBeGreaterThan(0.9 * vitesseLimiteVirage_m_s(1 / 20, 0)); // et il n'est pas allé beaucoup plus bas
    expect(vApres).toBeGreaterThan(0); // la course s'est poursuivie
  });

  it('un coureur déjà trop rapide au début d’un virage freine au maximum de son corps (6 m/s²), pas d’un coup : vitesse décroissante pas à pas jusqu’à la limite, qu’il atteint puis tient', () => {
    const { etape } = etapeSynthetique([droite(100), arc(20, Math.PI), droite(300)]);
    let m = coureurLibre(etape);
    m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, vitesse_m_s: 25, position: { ...c.position, s_m: 100.5 } })) }; // dans l'épingle, à 25 m/s
    const v: number[] = [25];
    for (let i = 0; i < 20; i++) { m = appliquerPhysique(m, commande(250), 0.25); v.push(moi(m).vitesse_m_s); } // 250 W donneraient 10,6 m/s : c'est la limite qui retient
    const limite = vitesseLimiteVirage_m_s(1 / 20, 0);
    for (let i = 1; i < v.length; i++) {
      expect((v[i - 1] as number) - (v[i] as number)).toBeLessThanOrEqual(VIRAGE.freinageMaximal_m_s2 * 0.25 + 1e-9); // jamais plus de 1,5 m/s par pas
      expect(v[i] as number).toBeLessThanOrEqual(v[i - 1] as number);
    }
    expect((v[1] as number)).toBeCloseTo(25 - VIRAGE.freinageMaximal_m_s2 * 0.25, 9); // il freine au maximum dès le premier pas
    expect(v[v.length - 1] as number).toBeCloseTo(limite, 6); // et se tient à la limite
    expect(v.filter((x) => x > limite + 1e-6).length).toBeGreaterThan(8); // plusieurs pas au-dessus de la limite : le freinage n'est pas instantané
  });

  it('la ligne agit sur la vitesse maximale dans la physique : en descente dans un arc de 40 m, un coureur à +2,5 m (intérieur), au centre et à −2,5 m (extérieur) est limité à √(3·(R − d)), du plus lent au plus rapide', () => {
    const R = 40;
    const vitesseMini = (d: number): number => {
      const { etape } = etapeSynthetique([droite(400), arc(R, Math.PI / 2), droite(200)], 6.6, -0.08);
      let m = coureurLibre(etape);
      m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, position: { ...c.position, d_m: d } })) };
      let mini = Infinity;
      for (let i = 0; i < 4_000; i++) {
        m = appliquerPhysique(m, commande(0, d), 0.25);
        const s = moi(m).position.s_m;
        if (s > 400 + 8 && s < 400 + R * Math.PI / 2 - 3) mini = Math.min(mini, moi(m).vitesse_m_s);
        if (s > etape.longueur_m - 5) break;
      }
      return mini;
    };
    const [interieur, centre, exterieur] = [2.5, 0, -2.5].map(vitesseMini) as [number, number, number];
    for (const [v, d] of [[interieur, 2.5], [centre, 0], [exterieur, -2.5]] as [number, number][]) expect(v, `décalage ${d}`).toBeCloseTo(Math.sqrt(A_PRUD * (R - d)), 1);
    expect(interieur).toBeLessThan(centre);
    expect(centre).toBeLessThan(exterieur);
  });

  it('le freinage commence avant le virage et reste lisse : la décélération vaut le freinage planifié (3,5 m/s²), pas le freinage maximal', () => {
    const { etape } = etapeSynthetique([droite(800), arc(20, Math.PI), droite(800)]);
    let m = coureurLibre(etape);
    m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, vitesse_m_s: 25 })) };
    const decels: number[] = [];
    let vPrec = 25;
    for (let i = 0; i < 400; i++) {
      m = appliquerPhysique(m, commande(1_000), 0.25);
      const c = moi(m);
      if (c.position.s_m > 800) break;
      decels.push((vPrec - c.vitesse_m_s) / 0.25); vPrec = c.vitesse_m_s;
    }
    const freinages = decels.filter((x) => x > 0.5);
    expect(freinages.length).toBeGreaterThan(20); // un freinage long, pas un coup sec
    expect(Math.max(...freinages)).toBeLessThan(VIRAGE.freinageMaximal_m_s2);
  });

  it('sur une route droite à l’arrêt de toute contrainte, la sécurité ne change rien : mêmes vitesses qu’avant (équilibre à 250 W sur le plat : 38 km/h)', () => {
    const { etape } = etapeSynthetique([droite(60_000)]);
    let m = coureurLibre(etape);
    for (let i = 0; i < 4_800; i++) m = appliquerPhysique(m, commande(250), 0.25);
    expect(moi(m).vitesse_m_s * 3.6).toBeGreaterThan(38);
    expect(moi(m).vitesse_m_s * 3.6).toBeLessThan(39);
    expect(moi(m).limiteVirage_m_s).toBe(PHYSIQUE.vitesseMax_m_s);
  });

  it('en descente (−8 %, 0 W), les virages plafonnent la vitesse : épingles à 28 km/h, virages de 60 m à 48 km/h, et on ne dépasse jamais la vitesse de sécurité', () => {
    const { etape } = etapeSynthetique([droite(500), arc(60, Math.PI / 2), droite(400), arc(20, Math.PI), droite(500)], 6.6, -0.08);
    let m = coureurLibre(etape);
    let vDansArc60 = Infinity, vDansEpingle = Infinity, vAvant = 0;
    const s60 = [500, 500 + 60 * Math.PI / 2], sEp = [500 + 60 * Math.PI / 2 + 400, 500 + 60 * Math.PI / 2 + 400 + 20 * Math.PI];
    for (let i = 0; i < 4_000; i++) {
      m = appliquerPhysique(m, commande(0), 0.25);
      const c = moi(m);
      expect(c.vitesse_m_s).toBeLessThanOrEqual(c.limiteVirage_m_s + 1e-9);
      if (c.position.s_m < 450) vAvant = Math.max(vAvant, c.vitesse_m_s);
      if (c.position.s_m > (s60[0] as number) + 5 && c.position.s_m < (s60[1] as number)) vDansArc60 = Math.min(vDansArc60, c.vitesse_m_s);
      if (c.position.s_m > (sEp[0] as number) + 5 && c.position.s_m < (sEp[1] as number)) vDansEpingle = Math.min(vDansEpingle, c.vitesse_m_s);
      if (c.position.s_m > (etape.longueur_m - 10)) break;
    }
    expect(vAvant * 3.6).toBeGreaterThan(50); // la descente lance bien le coureur
    expect(vDansArc60).toBeLessThanOrEqual(vitesseLimiteVirage_m_s(1 / 60, 0) + 1e-6);
    expect(vDansEpingle).toBeLessThanOrEqual(vitesseLimiteVirage_m_s(1 / 20, 0) + 1e-6);
    expect(vDansEpingle * 3.6).toBeLessThan(29);
  });
});

describe('UF 3.6 — la géométrie de la ligne agit sur l’avancement : un coureur qui roule à l’intérieur avance plus vite, à l’extérieur plus lentement', () => {
  /** Temps pour parcourir l'arc (abscisse du début à la fin) à `d_m` du centre, vitesse libre inférieure à la limite de sécurité (puissance faible). */
  function tempsArc(R: number, d: number, theta = Math.PI): number {
    const { etape } = etapeSynthetique([droite(300), arc(R, theta), droite(300)]);
    let m = coureurLibre(etape);
    m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, vitesse_m_s: 8, position: { ...c.position, d_m: d, s_m: 300 } })) };
    const debut = m.instant_s;
    for (let i = 0; i < 4_000; i++) {
      m = appliquerPhysique(m, commande(130, d), 0.25); // ≈ 8 m/s en équilibre, sous la limite de sécurité (√(3×100) = 17 m/s)
      if (moi(m).position.s_m >= 300 + R * theta) return m.instant_s - debut - (moi(m).position.s_m - 300 - R * theta) / moi(m).vitesse_m_s;
    }
    return NaN;
  }

  it('sur un arc de 100 m de rayon, le temps pour parcourir la même abscisse est proportionnel au rayon décrit : (R − d)/R, à 1,5 % près', () => {
    const R = 100;
    const t0 = tempsArc(R, 0);
    for (const d of [2.5, 1, -1, -2.5]) expect(tempsArc(R, d) / t0, `décalage ${d}`).toBeCloseTo((R - d) / R, 1);
    expect(tempsArc(R, 2.5)).toBeLessThan(t0);
    expect(tempsArc(R, -2.5)).toBeGreaterThan(t0);
    expect(Math.abs(tempsArc(R, 2.5) / t0 - (R - 2.5) / R)).toBeLessThan(0.015);
    expect(Math.abs(tempsArc(R, -2.5) / t0 - (R + 2.5) / R)).toBeLessThan(0.015);
  });

  it('changer de ligne coûte de l’avancement : à chaque pas, l’abscisse avance de √((v·dt)² − Δd²) au lieu de v·dt (Δd : le déplacement latéral de ce pas)', () => {
    const { etape } = etapeSynthetique([droite(5_000)]);
    const roule = (cibleD: number, pas: number) => {
      let m = coureurLibre(etape);
      m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, vitesse_m_s: 10 })) };
      const v: number[] = [], dd: number[] = [];
      let dPrec = 0;
      for (let i = 0; i < pas; i++) { m = appliquerPhysique(m, commande(224, cibleD), 0.25); v.push(moi(m).vitesse_m_s); dd.push(moi(m).position.d_m - dPrec); dPrec = moi(m).position.d_m; }
      return { c: moi(m), v, dd };
    };
    const droit = roule(0, 20), decote = roule(2.5, 20); // le coureur se décale de 2,5 m en une quinzaine de pas
    expect(decote.c.position.d_m).toBeCloseTo(2.5, 6);
    // mêmes vitesses (la puissance est la même, la route est droite et plate) : la différence d'abscisse est exactement la somme des pertes par pas
    expect(decote.v).toEqual(droit.v);
    const perte = decote.v.reduce((somme, v, i) => somme + (v * 0.25 - Math.sqrt((v * 0.25) ** 2 - (decote.dd[i] as number) ** 2)), 0);
    expect(droit.c.position.s_m - decote.c.position.s_m).toBeCloseTo(perte, 9);
    expect(perte).toBeGreaterThan(0.05);
    expect(perte).toBeLessThan(0.2);
  });

  it('sur la route des essais (UF 3.1 à 3.4), un coureur qui reste au centre avance exactement comme avant : mêmes positions qu’avec l’ancienne formule s += v·dt', () => {
    const { etape } = etapeSynthetique([droite(5_000)]);
    let m = coureurLibre(etape);
    let attendu = 0, v = 0;
    for (let i = 0; i < 200; i++) {
      const avant = moi(m);
      m = appliquerPhysique(m, commande(250), 0.25);
      v = moi(m).vitesse_m_s; attendu = avant.position.s_m + v * 0.25;
      expect(moi(m).position.s_m).toBeCloseTo(attendu, 12);
    }
    expect(v).toBeGreaterThan(5);
  });
});

describe('UF 3.6 — sur de vraies routes, avec un coureur qui suit chacune des trois lignes', () => {
  // Échantillon de la suite automatique : 150 routes de 20 km (50 par type). Les 1 000 routes sont contrôlées par `node tools/verifier-virages.mjs`.
  const NB_PAR_TYPE = 50;

  it(`aucune sortie de chaussée : ${3 * NB_PAR_TYPE} routes × 3 lignes à 450 W (descentes comprises) : jamais hors de la chaussée, jamais au-dessus de la vitesse de sécurité, freinage jamais au-delà du maximum, accélération latérale mesurée sous l’adhérence`, () => {
    let pasHors = 0, depassement = 0, decel = 0, acc = 0, nCourses = 0, vmax = 0;
    for (const type of TYPES_ETAPE) for (let g = 1; g <= NB_PAR_TYPE; g++) {
      const e = creerEtape(1_000 + g, type, 20_000);
      for (const ligne of LIGNES) {
        const c = courirLigne(e, ligne, 450, e.longueur_m - 5);
        pasHors += c.pasHorsChaussee_n; depassement = Math.max(depassement, c.depassementSecurite_m_s); decel = Math.max(decel, c.decelerationMax_m_s2);
        acc = Math.max(acc, c.accelerationLateraleMax_m_s2); vmax = Math.max(vmax, c.vitesseMax_m_s); nCourses++;
      }
    }
    expect(nCourses).toBe(9 * NB_PAR_TYPE / 3 * 3);
    expect(pasHors).toBe(0);
    expect(depassement).toBeLessThanOrEqual(1e-9);
    expect(decel).toBeLessThanOrEqual(VIRAGE.freinageMaximal_m_s2 + 1e-9);
    expect(acc).toBeLessThan(A_ADH);
    expect(acc).toBeGreaterThan(A_PRUD * 0.9); // la limite de prudence est bien atteinte : le test n'est pas vide
    expect(vmax).toBeLessThanOrEqual(PHYSIQUE.vitesseMax_m_s);
  }, 300_000);

  it('trois façons de prendre le même virage : dans les virages de 12 routes de 20 km (4 par type), à 250 W, la course met moins de temps que la médiane, qui en met moins que l’extérieure (au moins 97 % des virages strictement ordonnés, aucun écart à rebours de plus de 0,5 % du temps du virage ; les 1 000 routes sont plus strictes)', () => {
    let n = 0, ordonnes = 0, gain = 0, perte = 0, pireARebours = 0;
    for (const type of TYPES_ETAPE) for (const g of [1, 2, 3, 4]) {
      const e = creerEtape(g, type, 20_000);
      const r = courirLesTroisLignes(e, 250);
      for (const t of r.tempsVirages_s) {
        n++;
        if (t.course < t.mediane && t.mediane < t.exterieure) ordonnes++;
        pireARebours = Math.max(pireARebours, (t.course - t.mediane) / t.mediane, (t.mediane - t.exterieure) / t.mediane);
        gain += (t.mediane - t.course) / t.mediane; perte += (t.exterieure - t.mediane) / t.mediane;
      }
    }
    expect(n).toBeGreaterThan(150);
    expect(ordonnes / n).toBeGreaterThanOrEqual(0.97);
    expect(pireARebours).toBeLessThan(0.005); // les rares virages mal ordonnés le sont de quelques millisecondes (une épingle suivie, à 16 m, d'un virage de sens inverse)
    expect(gain / n).toBeGreaterThan(0.003); // la course gagne en moyenne plus de 0,3 % du temps du virage
    expect(perte / n).toBeGreaterThan(0.007); // l'extérieure en perd plus de 0,7 %
  }, 120_000);

  it('sur chaque route, de bout en bout : temps de la course < médiane < extérieure, avec 3 routes de chaque type', () => {
    for (const type of TYPES_ETAPE) for (const g of [11, 12, 13]) {
      const e = creerEtape(g, type, 20_000);
      const r = courirLesTroisLignes(e, 250);
      const t = (l: Ligne) => r.courses[l].temps_s[r.fin_m] as number;
      expect(t('course'), `${type} ${g}`).toBeLessThan(t('mediane'));
      expect(t('mediane'), `${type} ${g}`).toBeLessThan(t('exterieure'));
    }
  }, 120_000);

  it('la vitesse de sécurité est exposée aux diagnostics : l’instantané de la simulation donne la limite du moment, plafonnée en ligne droite et plus basse dans une épingle', () => {
    const sim = creerSimulation(3, { parcours: { type: 'montagne', longueur_m: 30_000 } });
    sim.avancer(1);
    expect(sim.instantane().coureurs[0]?.limite_m_s).toBeGreaterThan(5);
    let mini = Infinity;
    for (let i = 0; i < 8_000; i++) { sim.avancer(1); mini = Math.min(mini, sim.instantane().coureurs[0]?.limite_m_s ?? Infinity); }
    expect(mini).toBeLessThan(10); // des virages serrés ont été rencontrés
    expect(mini).toBeGreaterThan(5);
  });
});
