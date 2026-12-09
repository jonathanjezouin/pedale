import { agir, interpreter, percevoir, vouloir } from '../esprit/index.ts';
import { appliquerPhysique, creerMonde, observer, ETAPE_PAR_DEFAUT, PHYSIQUE, type DepartCoureur, type TypeEtape, type VentReel } from '../monde/index.ts';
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

/**
 * Partie de départ, sur une étape générée avec la même graine (UF 3.1) : le coureur seul, `coureurs` coureurs identiques sur la ligne (UF 3b.5),
 * ou le départ de chacun (position, forme ; UF 4.2). Chaque coureur connaît sa forme.
 */
export function creerPartie(graine: number, parcours: ParcoursEtape = ETAPE_PAR_DEFAUT, connaissance: ConnaissanceCoureur = {}, coureurs: number | readonly DepartCoureur[] = 1): Partie {
  // La reconnaissance du profil est un fait du monde : il l'expose ensuite au coureur dans l'Observation (UF 3b.2).
  const monde = creerMonde(creerEtape(graine, parcours.type, parcours.longueur_m), parcours.vent, (connaissance.profil ?? 'complete') === 'complete', coureurs);
  const formes = typeof coureurs === 'number' ? [] : coureurs.map((d) => d.forme_ratio ?? 0);
  return {
    monde,
    memoires: Object.fromEntries(monde.coureurs.map((c, i) => [c.id, memoireInitiale(graine * 31 + i, {
      ...(connaissance.biaisReste_ratio !== undefined && { biaisReste_ratio: connaissance.biaisReste_ratio }),
      ...(connaissance.appreciationForme_ratio !== undefined && { appreciationForme_ratio: connaissance.appreciationForme_ratio }),
      ...(connaissance.irregularite_ratio !== undefined && { irregularite_ratio: connaissance.irregularite_ratio }),
      // chacun son rythme pour refaire son plan : les coureurs d'un peloton ne le refont pas tous au même pas (UF 3b.5)
      decalagePlan_ratio: i / monde.coureurs.length,
      forme_ratio: formes[i] ?? 0,
    })])),
    alea: creerAlea(graine),
    pas_s: PHYSIQUE.pasDeTemps_s,
  };
}
