import { describe, expect, it } from 'vitest';
import { creerEtape, creerSimulation } from '@pedale/sim';
import { ANGLE_MAX_VELO_RAD, capDuVelo } from '../src/banc/affichage.ts';
import { appliquer, matriceCoureur } from '../src/coureurs/dessin.ts';
import { SEUILS_POSTURE, posture, type EntreePosture } from '../src/coureurs/posture.ts';
import {
  AXE_ROUE_M, COUDE_LEVE, DEVELOPPEMENT_M, DIMENSIONS, PEAUX, POSTURES, TENUES, apparenceDe, phaseJambes, silhouette, type Primitive,
} from '../src/coureurs/silhouette.ts';
import { creerCamera, versEcran } from '../src/defilement/camera.ts';

// UF 4.1 — Le coureur dessiné : dimensions réelles, orientation et position, posture déterministe tirée de l'instantané.

const T = TENUES[0] as (typeof TENUES)[number];
const P = PEAUX[0] as string;
const role = (prims: readonly Primitive[], r: string) => prims.filter((p) => p.k !== 'torse' && p.role === r);
const etendue = (prims: readonly Primitive[]) => {
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const p of prims) {
    if (p.k === 'ellipse') { xmin = Math.min(xmin, p.x - p.rx); xmax = Math.max(xmax, p.x + p.rx); ymin = Math.min(ymin, p.y - p.ry); ymax = Math.max(ymax, p.y + p.ry); }
    else if (p.k === 'trait') { const e = p.epaisseur / 2; xmin = Math.min(xmin, p.x1 - e, p.x2 - e); xmax = Math.max(xmax, p.x1 + e, p.x2 + e); ymin = Math.min(ymin, p.y1 - e, p.y2 - e); ymax = Math.max(ymax, p.y1 + e, p.y2 + e); }
  }
  return { longueur: xmax - xmin, largeur: ymax - ymin, xmin, xmax };
};

describe('coureur dessiné : dimensions réelles (UF 4.1)', () => {
  it('vélo de 1,75 m, quelle que soit la posture et l’image des jambes ; la silhouette entière tient dans la longueur du vélo', () => {
    for (const p of POSTURES) {
      for (let k = 0; k < 8; k++) {
        const prims = silhouette(T, P, p, (k / 8) * 2 * Math.PI);
        const roues = etendue(role(prims, 'roue'));
        expect(roues.longueur).toBeCloseTo(DIMENSIONS.longueurVelo_m, 9);
        expect(roues.xmin).toBeCloseTo(-DIMENSIONS.longueurVelo_m / 2, 9); // le vélo est centré sur le point (s, d) de la simulation
        const tout = etendue(prims);
        expect(tout.xmax).toBeLessThanOrEqual(DIMENSIONS.longueurVelo_m / 2 + 1e-9);
        expect(tout.xmin).toBeGreaterThanOrEqual(-DIMENSIONS.longueurVelo_m / 2 - 1e-9);
        expect(tout.largeur).toBeLessThan(0.8); // coudes compris : moins de 80 cm de large
      }
    }
    expect(AXE_ROUE_M * 2).toBeCloseTo(1.07, 9); // empattement d'un vélo de route : environ 1 m
  });

  it('le coude levé (UF 5.4) : un seul bras s’ouvre, du côté demandé, au-delà de l’autre ; sans signe, la silhouette ne change pas', () => {
    for (const p of POSTURES) {
      expect(silhouette(T, P, p, 0.7, 0)).toEqual(silhouette(T, P, p, 0.7));
      for (const cote of [-1, 1] as const) {
        const prims = silhouette(T, P, p, 0.7, cote);
        const leve = role(prims, 'coude_leve');
        expect(leve).toHaveLength(1);
        const b = leve[0];
        if (b?.k !== 'trait') throw new Error('pas de bras levé');
        expect(Math.sign(b.y2)).toBe(cote);
        expect(Math.abs(b.y2)).toBe(COUDE_LEVE.coudeY);
        const tout = etendue(prims);
        expect(tout.largeur).toBeLessThan(0.9); // le coude levé l'élargit : moins de 90 cm
        expect(tout.xmax).toBeLessThanOrEqual(DIMENSIONS.longueurVelo_m / 2 + 1e-9);
      }
    }
  });

  it('sur les cocottes : épaules de 0,43 m et casque de 0,32 m', () => {
    const prims = silhouette(T, P, 'cocottes', 0);
    const torse = prims.find((p) => p.k === 'torse');
    if (torse?.k !== 'torse') throw new Error('pas de torse');
    const ys = torse.courbes.map((c) => c[3]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(DIMENSIONS.epaules_m, 9);
    const casque = role(prims, 'casque')[0];
    expect(casque?.k === 'ellipse' ? casque.rx * 2 : NaN).toBeCloseTo(DIMENSIONS.casque_m, 9);
  });

  it('à l’écran : la longueur du vélo fait 1,75 m × zoom à 1 % près, pour tout zoom, toute orientation et tout cap, et le vélo pointe selon son cap', () => {
    for (const zoom of [1.5, 3, 6, 12, 24, 48]) {
      for (const orientation of ['cap', 'nord'] as const) {
        for (const capCam of [0, 1, -2.4]) {
          const cam = creerCamera(12_345.6, -98_765.4, capCam, orientation, zoom, 900, 700);
          for (const cap of [0, 0.3, Math.PI / 2, 2.9, -1.1]) {
            const x = 12_350, y = -98_760;
            const m = matriceCoureur(cam, x, y, cap);
            const L = DIMENSIONS.longueurVelo_m / 2;
            const av = appliquer(m, L, 0), ar = appliquer(m, -L, 0);
            const longueur_px = Math.hypot(av.x_px - ar.x_px, av.y_px - ar.y_px);
            expect(Math.abs(longueur_px / (DIMENSIONS.longueurVelo_m * zoom) - 1)).toBeLessThan(0.01);
            // l'avant du vélo est le point du monde situé à L devant, dans la direction du cap ; sa gauche, à sa gauche
            const avMonde = versEcran(cam, x + L * Math.cos(cap), y + L * Math.sin(cap));
            expect(av.x_px).toBeCloseTo(avMonde.x_px, 6); expect(av.y_px).toBeCloseTo(avMonde.y_px, 6);
            const gauche = appliquer(m, 0, 1), gaucheMonde = versEcran(cam, x - Math.sin(cap), y + Math.cos(cap));
            expect(gauche.x_px).toBeCloseTo(gaucheMonde.x_px, 6); expect(gauche.y_px).toBeCloseTo(gaucheMonde.y_px, 6);
            // le milieu du vélo est au point du coureur
            const o = appliquer(m, 0, 0), oMonde = versEcran(cam, x, y);
            expect(o.x_px).toBeCloseTo(oMonde.x_px, 6); expect(o.y_px).toBeCloseTo(oMonde.y_px, 6);
          }
        }
      }
    }
  });

  it('position : au décalage latéral du coureur sur la chaussée (le point du monde vient de la route, à (s, d))', () => {
    const etape = creerEtape(3, 'montagne', 20_000);
    for (const [s, d] of [[1000, 0], [5000, 2.5], [9000, -2.1], [15_000, 1]] as const) {
      const axe = etape.versMonde(s, 0), q = etape.versMonde(s, d), cap = etape.lire(s).cap_rad;
      // le point est à |d| de l'axe, perpendiculairement au cap, du bon côté (+ à gauche)
      expect(Math.hypot(q.x_m - axe.x_m, q.y_m - axe.y_m)).toBeCloseTo(Math.abs(d), 6);
      expect((q.x_m - axe.x_m) * -Math.sin(cap) + (q.y_m - axe.y_m) * Math.cos(cap)).toBeCloseTo(d, 6);
    }
  });
});

describe('coureur dessiné : cap du vélo (UF 4.1)', () => {
  it('cap de la route, plus l’angle de sa trajectoire sur la chaussée ; borné ; sans avance, celui de la route', () => {
    expect(capDuVelo(1, 100, 102.5, 0, 0)).toBe(1);
    expect(capDuVelo(1, 100, 102.5, 0, 0.25)).toBeCloseTo(1 + Math.atan2(0.25, 2.5), 12);
    expect(capDuVelo(1, 100, 102.5, 0.25, 0)).toBeCloseTo(1 - Math.atan2(0.25, 2.5), 12);
    expect(capDuVelo(1, 100, 100.1, 0, 3)).toBeCloseTo(1 + ANGLE_MAX_VELO_RAD, 12);
    expect(capDuVelo(1, 100, 100, 0, 3)).toBe(1);
  });
});

describe('coureur dessiné : posture (UF 4.1)', () => {
  const base: EntreePosture = { pente_ratio: 0, vitesse_m_s: 11, puissance_w: 250, seuil_w: 340, explosion_ratio: 0.9, fond_ratio: 0.9 };
  it('les quatre postures : plat, montée au seuil, descente rapide, fatigué', () => {
    expect(posture(base)).toBe('cocottes');
    expect(posture({ ...base, pente_ratio: 0.08, vitesse_m_s: 5, puissance_w: 360 })).toBe('danseuse');
    expect(posture({ ...base, pente_ratio: 0.08, vitesse_m_s: 5, puissance_w: 300 })).toBe('cocottes'); // en côte sous le seuil : assis
    expect(posture({ ...base, pente_ratio: -0.06, vitesse_m_s: 18, puissance_w: 0 })).toBe('bas_cintre');
    expect(posture({ ...base, explosion_ratio: 0.03 })).toBe('ecrase');
    expect(posture({ ...base, fond_ratio: 0.1 })).toBe('ecrase');
    expect(posture({ ...base, fond_ratio: 0.1, pente_ratio: 0.08, puissance_w: 400 })).toBe('ecrase'); // la fatigue l'emporte
  });

  it('hystérésis : entre le seuil d’entrée et celui de sortie, la posture précédente est gardée', () => {
    const v = (SEUILS_POSTURE.vitesseBasCintre_m_s + SEUILS_POSTURE.vitesseBasCintreSortie_m_s) / 2;
    expect(posture({ ...base, vitesse_m_s: v }, 'cocottes')).toBe('cocottes');
    expect(posture({ ...base, vitesse_m_s: v }, 'bas_cintre')).toBe('bas_cintre');
    const e = (SEUILS_POSTURE.explosionEcrase + SEUILS_POSTURE.explosionEcraseSortie) / 2;
    expect(posture({ ...base, explosion_ratio: e })).toBe('cocottes');
    expect(posture({ ...base, explosion_ratio: e }, 'ecrase')).toBe('ecrase');
  });

  it('déterministe sur une vraie étape : même instantané (et même posture précédente), même posture ; les postures attendues apparaissent', () => {
    const lire = () => {
      const sim = creerSimulation(4, { capaciteJournal_n: 10, parcours: { type: 'montagne', longueur_m: 25_000 } });
      const vues: string[] = [];
      let prec: ReturnType<typeof posture> | undefined;
      for (let k = 0; k < 20_000; k++) {
        sim.avancer(4);
        const c = sim.instantane().coureurs[0];
        if (!c) break;
        const entree = { ...c, pente_ratio: sim.etape.lire(Math.min(c.s_m, sim.etape.longueur_m)).pente_ratio };
        const p = posture(entree, prec);
        expect(posture(entree, prec)).toBe(p);
        vues.push(p); prec = p;
        if (c.s_m >= sim.etape.longueur_m) break;
      }
      return vues;
    };
    const a = lire();
    expect(lire()).toEqual(a);
    const n = (p: string) => a.filter((x) => x === p).length;
    expect(n('cocottes')).toBeGreaterThan(0);
    expect(n('danseuse') + n('bas_cintre')).toBeGreaterThan(0);
    expect(a[a.length - 1]).toBe('ecrase'); // il arrive l'explosion vide
  }, 60_000);
});

describe('coureur dessiné : apparence et jambes (UF 4.1)', () => {
  it('tenue et peau ne dépendent que de l’identifiant, et varient d’un coureur à l’autre', () => {
    expect(apparenceDe('coureur')).toEqual(apparenceDe('coureur'));
    const tenues = new Set(Array.from({ length: 40 }, (_, k) => apparenceDe(`c${k}`).tenue));
    const peaux = new Set(Array.from({ length: 40 }, (_, k) => apparenceDe(`c${k}`).peau));
    expect(tenues.size).toBeGreaterThanOrEqual(6); expect(peaux.size).toBe(4);
  });
  it('phase des jambes : un tour par développement, déduite de la distance seule', () => {
    expect(phaseJambes(0)).toBe(0);
    expect(phaseJambes(DEVELOPPEMENT_M / 4)).toBeCloseTo(Math.PI / 2, 12);
    expect(phaseJambes(1000 * DEVELOPPEMENT_M + 1)).toBeCloseTo(phaseJambes(1), 6);
    // les jambes bougent, le reste de la silhouette non
    const a = silhouette(T, P, 'cocottes', 0), b = silhouette(T, P, 'cocottes', 1);
    expect(role(a, 'chaussure')).not.toEqual(role(b, 'chaussure'));
    expect(role(a, 'roue')).toEqual(role(b, 'roue'));
  });
});
