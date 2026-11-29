import {
  ACCOTEMENT_M, RAYON_DROITE_M, TYPES_ETAPE, LIGNES, creerTrajectoire, analyserTrace, classePente, creerRoute2D, genererLargeur, genererProfil, genererTrace,
  type ClassePente, type TypeEtape, type TypeTroncon, type Ligne, type Trajectoire,
  type Etape, type LectureEtape, type BordsEtape, type ProjectionEtape, type EchantillonsEtape, type BilanEtape, type TronconEtape, type ZoneEtape, type Point2D,
} from '../monde/index.ts';
import { creerAlea } from './alea.ts';

export { TYPES_ETAPE, LIGNES };
export type {
  ClassePente, TypeEtape, TypeTroncon, Ligne, Trajectoire,
  Etape, LectureEtape, BordsEtape, ProjectionEtape, EchantillonsEtape, BilanEtape, TronconEtape, ZoneEtape, Point2D,
};

const CLASSE_INDEX: Record<ClassePente, 0 | 1 | 2> = { faible: 0, moyenne: 1, forte: 2 };

/**
 * Génère l'étape de cette graine, de ce type et de cette longueur (UF 2.5).
 * Profil, tracé et largeur tirent chacun sur leur propre flux dérivé de la graine : même graine, même étape.
 */
export function creerEtape(graine: number, type: TypeEtape, longueur_m: number): Etape {
  const g = graine >>> 0;
  const profil = genererProfil(type, longueur_m, creerAlea(g ^ 0x9e3779b9));
  const trace = genererTrace(type, longueur_m, creerAlea(g), profil);
  const largeur = genererLargeur(type, longueur_m, creerAlea(g ^ 0x85ebca6b), trace.lacets);
  const route2d = creerRoute2D(trace.route, largeur);
  const analyse = analyserTrace(trace.route.segments, trace.lacets);

  const enLacets = (s: number) => trace.lacets.some((z) => s >= z.debut_m && s <= z.fin_m);
  const tronconDe = (s: number): TypeTroncon => {
    const t = profil.troncons.find((x) => s >= x.debut_m && s <= x.fin_m) ?? profil.troncons[profil.troncons.length - 1];
    return (t as { type: TypeTroncon }).type;
  };

  let zMin = Infinity, zMax = -Infinity, wMin = Infinity, wMax = -Infinity;
  for (let s = 0; s <= longueur_m; s += 20) {
    const z = profil.altitude(s), w = largeur.chaussee_m(s);
    zMin = Math.min(zMin, z); zMax = Math.max(zMax, z); wMin = Math.min(wMin, w); wMax = Math.max(wMax, w);
  }

  const trajectoires = new Map<Ligne, Trajectoire>();
  const etape: Etape = {
    graine: g,
    type,
    longueur_m,
    troncons: profil.troncons.map((t) => ({ type: t.type, debut_m: t.debut_m, fin_m: t.fin_m })),
    lacets: trace.lacets.map((z) => ({ debut_m: z.debut_m, fin_m: z.fin_m })),
    bilan: {
      denivelePositif_m: profil.denivelePositif_m,
      altitudeMin_m: zMin,
      altitudeMax_m: zMax,
      partDroite_ratio: analyse.partDroite_ratio,
      plusLongueDroite_m: analyse.plusLongueDroite_m,
      viragesParKm: analyse.viragesParKm,
      angleMoyen_rad: analyse.angleMoyen_rad,
      rayonMin_m: Math.min(analyse.rayonMinHorsLacet_m, analyse.rayonMinLacet_m),
      nbLacets: trace.lacets.length,
      longueurLacets_m: analyse.longueurLacets_m,
      largeurMin_m: wMin,
      largeurMax_m: wMax,
    },
    lire(s_m) {
      const p = trace.route.point(s_m);
      const k = p.courbure_rad_m;
      const pente = profil.pente(p.s_m);
      return {
        s_m: p.s_m, x_m: p.x_m, y_m: p.y_m, cap_rad: p.cap_rad, courbure_rad_m: k,
        rayon_m: Math.abs(k) < 1 / RAYON_DROITE_M ? null : 1 / Math.abs(k),
        altitude_m: profil.altitude(p.s_m), pente_ratio: pente, classePente: classePente(pente),
        largeurChaussee_m: largeur.chaussee_m(p.s_m), accotement_m: ACCOTEMENT_M,
        troncon: tronconDe(p.s_m), enLacets: enLacets(p.s_m),
      };
    },
    bords(s_m) { return route2d.bords(s_m); },
    versMonde(s_m, d_m) { const q = route2d.versMonde(s_m, d_m); return { x_m: q.x_m, y_m: q.y_m }; },
    demiChaussee(s_m) { return route2d.demiChaussee_m(s_m); },
    demiTotale(s_m) { return route2d.demiTotale_m(s_m); },
    projeter(x_m, y_m, indice_s_m) {
      const r = route2d.versRoute(x_m, y_m, indice_s_m);
      if (!r) return null;
      return { s_m: r.s_m, d_m: r.d_m, bord_m: Math.abs(r.d_m) - route2d.demiTotale_m(r.s_m), cap_rad: trace.route.point(r.s_m).cap_rad };
    },
    echantillonner(pas_m) {
      const n = Math.max(1, Math.ceil(longueur_m / pas_m));
      const s: number[] = [], x: number[] = [], y: number[] = [], z: number[] = [], c: (0 | 1 | 2)[] = [];
      for (let i = 0; i <= n; i++) {
        const sc = Math.min(i * pas_m, longueur_m);
        const p = trace.route.point(sc);
        s.push(sc); x.push(p.x_m); y.push(p.y_m); z.push(profil.altitude(sc)); c.push(CLASSE_INDEX[classePente(profil.pente(sc))]);
      }
      return { pas_m, s_m: s, x_m: x, y_m: y, altitude_m: z, classe: c };
    },
    trajectoire(ligne) {
      let tr = trajectoires.get(ligne);
      if (!tr) { tr = creerTrajectoire(etape, ligne); trajectoires.set(ligne, tr); }
      return tr;
    },
  };
  return etape;
}
