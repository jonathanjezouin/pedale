import type { ClassePente, TypeEtape, TypeTroncon } from './etapes.ts';
import type { Ligne, Trajectoire } from './trajectoire.ts';

// Lecture d'une étape (UF 2.5), définie dans `monde/` pour que l'état du monde puisse porter sa route (UF 3.1).
// La construction (`creerEtape`) reste dans `moteur/etape.ts`, qui a le droit de tout assembler.

/** Tout ce que l'on sait d'une étape en un point de la route, lu sans jamais écrire dans le monde. */
export interface LectureEtape {
  readonly s_m: number;
  readonly x_m: number;
  readonly y_m: number;
  /** Cap de la route, radians depuis l'axe x (est), positif vers la gauche. */
  readonly cap_rad: number;
  /** Positive à gauche, négative à droite ; 0 en ligne droite. */
  readonly courbure_rad_m: number;
  /** Rayon de courbure (m), ou null pour une ligne droite (rayon > 5 km). */
  readonly rayon_m: number | null;
  readonly altitude_m: number;
  readonly pente_ratio: number;
  readonly classePente: ClassePente;
  readonly largeurChaussee_m: number;
  readonly accotement_m: number;
  readonly troncon: TypeTroncon;
  readonly enLacets: boolean;
}

export interface Point2D { readonly x_m: number; readonly y_m: number }
export interface ProjectionEtape { readonly s_m: number; readonly d_m: number; readonly bord_m: number; readonly cap_rad: number }
export interface BordsEtape {
  readonly gaucheAccotement: Point2D;
  readonly gaucheChaussee: Point2D;
  readonly droiteChaussee: Point2D;
  readonly droiteAccotement: Point2D;
}

/** Points de la route échantillonnés à pas régulier (tableaux parallèles). */
export interface EchantillonsEtape {
  readonly pas_m: number;
  readonly s_m: readonly number[];
  readonly x_m: readonly number[];
  readonly y_m: readonly number[];
  readonly altitude_m: readonly number[];
  /** 0 = pente faible, 1 = moyenne, 2 = forte. */
  readonly classe: readonly (0 | 1 | 2)[];
}

export interface BilanEtape {
  readonly denivelePositif_m: number;
  readonly altitudeMin_m: number;
  readonly altitudeMax_m: number;
  readonly partDroite_ratio: number;
  readonly plusLongueDroite_m: number;
  readonly viragesParKm: number;
  readonly angleMoyen_rad: number;
  readonly rayonMin_m: number;
  readonly nbLacets: number;
  readonly longueurLacets_m: number;
  readonly largeurMin_m: number;
  readonly largeurMax_m: number;
}

export interface TronconEtape { readonly type: TypeTroncon; readonly debut_m: number; readonly fin_m: number }
export interface ZoneEtape { readonly debut_m: number; readonly fin_m: number }

/** Une étape : profil, tracé et largeur de route d'une même graine, avec leur lecture en lecture seule. */
export interface Etape {
  readonly graine: number;
  readonly type: TypeEtape;
  readonly longueur_m: number;
  readonly troncons: readonly TronconEtape[];
  readonly lacets: readonly ZoneEtape[];
  readonly bilan: BilanEtape;
  lire(s_m: number): LectureEtape;
  bords(s_m: number): BordsEtape;
  /** Point du plan à l'abscisse `s` et au décalage `d` (positif à gauche), sans toucher à l'étape. */
  versMonde(s_m: number, d_m: number): Point2D;
  /** Demi-largeur de chaussée (sans accotement) à l'abscisse `s`. */
  demiChaussee(s_m: number): number;
  /** Demi-largeur de chaussée + accotement à l'abscisse `s`. */
  demiTotale(s_m: number): number;
  /**
   * Où est la route par rapport à ce point du plan : abscisse et décalage du point le plus proche de l'axe, cap de la route,
   * et `bord_m` = distance au bord extérieur de l'accotement (négative sur la route ou l'accotement).
   * `null` si l'axe est à plus de 12 m : le point est alors à plus de 7 m de tout bord de route.
   * Avec `indice_s_m`, seuls les segments à ±400 m de cet indice sont examinés (beaucoup plus rapide ; null si la route proche en est plus loin).
   */
  projeter(x_m: number, y_m: number, indice_s_m?: number): ProjectionEtape | null;
  echantillonner(pas_m: number): EchantillonsEtape;
  /** La trajectoire d'une ligne sur cette étape (UF 3.5) : calculée à la première demande, puis gardée. */
  trajectoire(ligne: Ligne): Trajectoire;
}
