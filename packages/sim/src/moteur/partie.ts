import type { ProfilCoureur } from '../contrats/index.ts';
import { agir, interpreter, percevoir, vouloir, PROFILS } from '../esprit/index.ts';
import { APTITUDES, appliquerPhysique, creerMonde, departsEnPaquet, observer, ETAPE_PAR_DEFAUT, FORME_MAX_RATIO, PHYSIQUE, type DepartCoureur, type TypeEtape, type VentReel } from '../monde/index.ts';
import { creerEtape } from './etape.ts';
import { creerAlea } from './alea.ts';
import { memoireInitiale, type Dependances, type Partie } from './pas.ts';

/** Les vrais morceaux, branchés ensemble. */
export const DEPENDANCES: Dependances = {
  observer, percevoir, interpreter, vouloir, agir, physique: appliquerPhysique,
};

/** Quelle étape courir : la même graine donne la même route et le même hasard de perception. */
export interface ParcoursEtape {
  readonly type: TypeEtape;
  readonly longueur_m: number;
  /** Vent uniforme sur l'étape (par défaut : air immobile). */
  readonly vent?: VentReel;
}

/** Ce que le coureur sait du parcours et de ce qui lui reste (UF 3.8). */
export interface ConnaissanceCoureur {
  /**
   * « complete » : il a reconnu toute l'étape (cas normal). « inconnu » : il ne la connaît pas, il la croit plate et planifie quand même (comparaison de l'UF 3.8).
   */
  readonly profil?: 'complete' | 'inconnu';
  /**
   * Ses erreurs propres, nulles par défaut (coureur parfaitement juste ; les imperfections viendront aux chantiers 6 et 7) : sur ce qui lui reste
   * (−0,1 = il croit qu'il lui reste 10 % de moins), sur sa forme (+0,05 = il se croit 5 % plus fort), et l'irrégularité de son effort autour de son plan.
   */
  readonly biaisReste_ratio?: number;
  readonly appreciationForme_ratio?: number;
  readonly irregularite_ratio?: number;
}

/** Un départ en paquet (UF 5.1) : `paquet_n` coureurs en rangs serrés sur la ligne (`departsEnPaquet`), chacun avec sa forme (par défaut identiques). */
export interface DepartEnPaquet {
  readonly paquet_n: number;
  readonly formes?: readonly number[];
  /** Le profil de chacun, dans l'ordre (UF 6.10 ; par défaut, polyvalent). */
  readonly profils?: readonly ProfilCoureur[];
}

/** Les profils (UF 6.10), dans l'ordre où `profilsMeles` les distribue. */
export const PROFILS_COUREUR: readonly ProfilCoureur[] = ['rouleur', 'sprinteur', 'grimpeur', 'attaquant', 'opportuniste', 'polyvalent'];

/** Des profils mêlés pour un peloton de `n` (UF 6.10) : chacun à son tour, dans l'ordre de `PROFILS_COUREUR`. */
export function profilsMeles(n: number): ProfilCoureur[] {
  return Array.from({ length: n }, (_, i) => PROFILS_COUREUR[i % PROFILS_COUREUR.length] as ProfilCoureur);
}

/**
 * Des formes tirées de la graine (UF 5.1), uniformes dans ±`amplitude_ratio` : pour que les jambes diffèrent d'un coureur à l'autre, de façon reproductible.
 * Un tirage à part de celui de la partie (une autre suite), pour ne rien changer au hasard de la course.
 */
export function formesTirees(graine: number, n: number, amplitude_ratio = 0.1): number[] {
  if (!(Math.abs(amplitude_ratio) <= FORME_MAX_RATIO)) throw new Error(`Amplitude hors bornes : ${amplitude_ratio}`);
  const alea = creerAlea((Math.imul(graine, 0x9e3779b1) ^ 0x5bd1e995) >>> 0);
  return Array.from({ length: n }, () => Math.round((2 * alea.suivant() - 1) * amplitude_ratio * 1000) / 1000);
}

/**
 * Partie de départ, sur une étape générée avec la même graine (UF 3.1) : le coureur seul, `coureurs` coureurs identiques sur la ligne (UF 3b.5),
 * ou le départ de chacun (position, forme ; UF 4.2), ou un paquet (UF 5.1). Chaque coureur connaît sa forme.
 */
export function creerPartie(
  graine: number, parcours: ParcoursEtape = ETAPE_PAR_DEFAUT, connaissance: ConnaissanceCoureur = {}, depart: number | readonly DepartCoureur[] | DepartEnPaquet = 1,
): Partie {
  const etape = creerEtape(graine, parcours.type, parcours.longueur_m);
  const coureurs = typeof depart === 'object' && 'paquet_n' in depart ? departsEnPaquet(depart.paquet_n, etape.demiChaussee(0), depart.formes, depart.profils) : depart;
  // La reconnaissance du profil est un fait du monde : il l'expose ensuite au coureur dans l'Observation (UF 3b.2).
  const monde = creerMonde(etape, parcours.vent, (connaissance.profil ?? 'complete') === 'complete', coureurs);
  const formes = typeof coureurs === 'number' ? [] : coureurs.map((d) => d.forme_ratio ?? 0);
  const profils = typeof coureurs === 'number' ? [] : coureurs.map((d) => d.profil ?? 'polyvalent');
  return {
    monde,
    memoires: Object.fromEntries(monde.coureurs.map((c, i) => {
      // son profil (UF 6.10) : ses aptitudes, et ses erreurs de jugement (celles données pour tous les remplacent)
      const profil = profils[i] ?? 'polyvalent', J = PROFILS[profil].jugement, A = APTITUDES[profil];
      const biaisReste_ratio = connaissance.biaisReste_ratio ?? J.biaisReste_ratio;
      const appreciationForme_ratio = connaissance.appreciationForme_ratio ?? J.appreciationForme_ratio;
      const irregularite_ratio = connaissance.irregularite_ratio ?? J.irregularite_ratio;
      return [c.id, memoireInitiale(graine * 31 + i, {
      ...(biaisReste_ratio !== 0 && { biaisReste_ratio }),
      ...(appreciationForme_ratio !== 0 && { appreciationForme_ratio }),
      ...(irregularite_ratio !== 0 && { irregularite_ratio }),
      profil, aptitudeFond_ratio: A.fond_ratio, aptitudeForce_ratio: A.force_ratio, aptitudeSprint_ratio: A.sprint_ratio,
      // chacun son rythme pour refaire son plan : les coureurs d'un peloton ne le refont pas tous au même pas (UF 3b.5)
      decalagePlan_ratio: i / monde.coureurs.length,
      forme_ratio: formes[i] ?? 0,
    })];
    })),
    alea: creerAlea(graine),
    pas_s: PHYSIQUE.pasDeTemps_s,
  };
}
