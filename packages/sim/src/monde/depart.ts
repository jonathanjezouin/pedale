import type { CoureurId, ProfilCoureur } from '../contrats/index.ts';
import type { CoureurReel, EtatMonde } from './etat.ts';
import type { Etape } from './etape.ts';
import { APTITUDES, COUREUR_REFERENCE, PHYSIQUE, VENT_CALME } from './parametres.ts';
import { reconnaitreProfil } from './reconnaissance.ts';
import type { VentReel } from './vent.ts';

/**
 * Comment un coureur prend le départ (UF 4.2) : où il se tient et sa forme. Tout est optionnel : par défaut, le coureur de référence sur la ligne, au milieu.
 * `forme_ratio` : +0,05 = 5 % plus fort que le coureur de référence (seuil, force, fond et sprint ; même masse). Bornée à ±20 %.
 */
export interface DepartCoureur {
  readonly id?: CoureurId;
  /** Abscisse de départ (m) : 0 = sur la ligne ; un coureur parti devant a moins à parcourir. */
  readonly s_m?: number;
  /** Décalage latéral au départ (m, + à gauche). */
  readonly d_m?: number;
  readonly forme_ratio?: number;
  /** Son profil (UF 6.10) : ses aptitudes (`APTITUDES`) ; ce qu'il vise est dans sa tête (par défaut : polyvalent). */
  readonly profil?: ProfilCoureur;
}

export const FORME_MAX_RATIO = 0.2;

/** Identifiant par défaut du coureur de rang i : « coureur », « coureur-2 »… */
export const idParDefaut = (i: number): CoureurId => (i === 0 ? 'coureur' : `coureur-${i + 1}`);

/** Les départs, complétés et vérifiés : identifiants uniques, positions sur la chaussée et avant l'arrivée, forme bornée. */
export function departsComplets(etape: Etape, coureurs: number | readonly DepartCoureur[]): Required<DepartCoureur>[] {
  const liste: readonly DepartCoureur[] = typeof coureurs === 'number' ? Array.from({ length: coureurs }, () => ({})) : coureurs;
  if (liste.length < 1) throw new Error('Il faut au moins un coureur');
  const departs = liste.map((d, i) => {
    const s_m = d.s_m ?? 0, d_m = d.d_m ?? 0, forme_ratio = d.forme_ratio ?? 0, profil = d.profil ?? 'polyvalent';
    if (!(profil in APTITUDES)) throw new Error(`Profil inconnu : ${profil}`);
    if (!(s_m >= 0 && s_m < etape.longueur_m)) throw new Error(`Départ hors de l'étape : ${s_m} m`);
    if (!(Math.abs(d_m) <= etape.demiChaussee(s_m) - 0.5)) throw new Error(`Départ hors de la chaussée : ${d_m} m`);
    if (!(Math.abs(forme_ratio) <= FORME_MAX_RATIO)) throw new Error(`Forme hors bornes : ${forme_ratio}`);
    return { id: d.id ?? idParDefaut(i), s_m, d_m, forme_ratio, profil };
  });
  if (new Set(departs.map((d) => d.id)).size !== departs.length) throw new Error('Deux coureurs ont le même identifiant');
  return departs;
}

/**
 * Le départ en paquet (UF 5.1) : des rangs de coureurs côte à côte, centrés sur l'axe de la route, du premier rang (devant) au dernier (sur la ligne).
 * Autant de coureurs par rang que la chaussée en laisse (`demiChaussee_m`, avec une marge au bord), au plus `parRangMax_n`.
 * `formes` : la forme de chacun, dans l'ordre (par défaut, tous le coureur de référence). Le coureur de rang 0 est à gauche du premier rang.
 */
export const PAQUET = {
  ecartLateral_m: 0.8, // d'axe à axe : épaules et guidons ne se touchent pas (largeur d'un coureur ≈ 0,45 m)
  ecartLongitudinal_m: 2.5, // de milieu de vélo à milieu de vélo : 0,75 m entre les roues
  margeBord_m: 0.75,
  parRangMax_n: 4,
} as const;

export function departsEnPaquet(n: number, demiChaussee_m: number, formes: readonly number[] = [], profils: readonly ProfilCoureur[] = []): DepartCoureur[] {
  const P = PAQUET;
  if (!(n >= 1 && Number.isInteger(n))) throw new Error(`Nombre de coureurs invalide : ${n}`);
  const place = Math.floor((2 * (demiChaussee_m - P.margeBord_m)) / P.ecartLateral_m) + 1;
  const parRang = Math.max(1, Math.min(P.parRangMax_n, place, n));
  const rangs = Math.ceil(n / parRang);
  return Array.from({ length: n }, (_, i) => {
    const rang = Math.floor(i / parRang), dansLeRang = Math.min(parRang, n - rang * parRang), j = i % parRang;
    return {
      s_m: (rangs - 1 - rang) * P.ecartLongitudinal_m,
      d_m: ((dansLeRang - 1) / 2 - j) * P.ecartLateral_m,
      forme_ratio: formes[i] ?? 0,
      ...(profils[i] !== undefined && { profil: profils[i] }),
    };
  });
}

/**
 * Monde de départ : les coureurs à l'arrêt, au départ de l'étape donnée ; `reconnue` : ils ont reconnu le profil de l'étape (cas normal).
 * `coureurs` : un nombre de coureurs de référence identiques sur la ligne (« coureur », « coureur-2 »…), ou le départ de chacun (UF 4.2). Le même profil reconnu
 * pour tous (le même objet).
 */
export function creerMonde(etape: Etape, vent: VentReel = VENT_CALME, reconnue = true, coureurs: number | readonly DepartCoureur[] = 1): EtatMonde {
  const profil = reconnue ? reconnaitreProfil(etape) : null;
  const R = COUREUR_REFERENCE;
  return {
    instant_s: 0,
    etape,
    vent,
    coureurs: departsComplets(etape, coureurs).map((d): CoureurReel => {
      const k = 1 + d.forme_ratio, A = APTITUDES[d.profil];
      return {
        id: d.id,
        position: { s_m: d.s_m, d_m: d.d_m, capRelatif_rad: 0 },
        vitesse_m_s: 0,
        puissanceDelivree_w: 0,
        vitesseLaterale_m_s: 0,
        limiteVirage_m_s: PHYSIQUE.vitesseMax_m_s,
        ralentiParSecurite_m_s: 0,
        fond_j: R.fond_j * k * A.fond_ratio,
        fondMax_j: R.fond_j * k * A.fond_ratio,
        force_j: R.force_j * k * A.force_ratio,
        forceMax_j: R.force_j * k * A.force_ratio,
        travail_j: 0,
        parcoursReconnu: profil,
        arrivee_s: null,
        abri_ratio: 0,
        signeDePasser: false,
        effortLisse_ratio: 0,
        contacts_n: 0,
        masse_kg: R.masseAvecVelo_kg,
        puissanceMax_w: R.puissanceMax_w * k * A.sprint_ratio,
        seuil_w: R.seuil_w * k,
        sensibiliteFond_ratio: R.sensibiliteFond_ratio,
      };
    }),
  };
}
