import { agir, interpreter, percevoir, vouloir } from '../esprit/index.ts';
import { appliquerPhysique, creerMondeTemoin, observer, ETAPE_TEMOIN, PHYSIQUE, type TypeEtape, type VentReel } from '../monde/index.ts';
import { creerEtape } from './etape.ts';
import { creerAlea } from './alea.ts';
import { memoireInitiale, type Dependances, type Partie } from './pas.ts';

/** Les vrais morceaux, branchés ensemble. */
export const DEPENDANCES_TEMOIN: Dependances = {
  observer, percevoir, interpreter, vouloir, agir, physique: appliquerPhysique,
};

/** Quelle étape courir : la même graine donne la même route et le même hasard de perception. */
export interface ParcoursTemoin {
  readonly type: TypeEtape;
  readonly longueur_m: number;
  /** Vent uniforme sur l'étape (par défaut : air immobile). */
  readonly vent?: VentReel;
}

/** Partie de départ du coureur témoin, au départ d'une étape générée avec la même graine (UF 3.1). */
export function creerPartieTemoin(graine: number, parcours: ParcoursTemoin = ETAPE_TEMOIN): Partie {
  const monde = creerMondeTemoin(creerEtape(graine, parcours.type, parcours.longueur_m), parcours.vent);
  return {
    monde,
    memoires: Object.fromEntries(monde.coureurs.map((c, i) => [c.id, memoireInitiale(graine * 31 + i)])),
    alea: creerAlea(graine),
    pas_s: PHYSIQUE.pasDeTemps_s,
  };
}
