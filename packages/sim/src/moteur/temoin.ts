import { agir, interpreter, percevoir, vouloir } from '../esprit/index.ts';
import { EFFORT } from '../esprit/parametres.ts';
import { appliquerPhysique, creerMondeTemoin, observer, ETAPE_TEMOIN, PHYSIQUE, type TypeEtape, type VentReel } from '../monde/index.ts';
import { creerEtape } from './etape.ts';
import { creerAlea } from './alea.ts';
import type { ProfilConnu } from '../contrats/index.ts';
import { memoireInitiale, type Dependances, type Partie } from './pas.ts';
import type { Etape } from '../monde/index.ts';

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

/** Ce que le coureur sait du parcours et de ce qui lui reste (UF 3.8). */
export interface ConnaissanceCoureur {
  /**
   * « complete » : il a reconnu toute l'étape (cas normal). « plat » : il croit l'étape plate (comparaison : un coureur qui ne sait rien du profil mais planifie).
   * « aucune » : il ne planifie pas et roule à une vitesse visée (le coureur du chantier 1).
   */
  readonly profil?: 'complete' | 'plat' | 'aucune';
  /**
   * Ses erreurs propres. Non données : tirées au sort d'après la graine (chaque coureur se trompe à sa façon : sur ce qui lui reste, sur sa force, dans la régularité de son effort).
   * Pour les tests et les comparaisons seulement : −0,1 = il croit qu'il lui reste 10 % de moins ; 0 partout = un coureur parfaitement juste.
   */
  readonly biaisReste_ratio?: number;
  readonly appreciationForme_ratio?: number;
  readonly irregularite_ratio?: number;
}

/** La pente moyenne de chaque tronçon de l'étape (ce qu'une reconnaissance donne). */
export function profilDe(etape: Etape, pas_m: number, plat = false): ProfilConnu {
  const n = Math.ceil(etape.longueur_m / pas_m);
  const pente = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    const a = k * pas_m, b = Math.min((k + 1) * pas_m, etape.longueur_m);
    pente[k] = plat || b <= a ? 0 : (etape.lire(b).altitude_m - etape.lire(a).altitude_m) / (b - a);
  }
  return { pas_m, longueur_m: etape.longueur_m, pente_ratio: pente };
}

function profilSelon(etape: Etape, niveau: 'complete' | 'plat' | 'aucune'): ProfilConnu | null {
  return niveau === 'aucune' ? null : profilDe(etape, EFFORT.pasTroncon_m, niveau === 'plat');
}

/** Partie de départ du coureur témoin, au départ d'une étape générée avec la même graine (UF 3.1). */
export function creerPartieTemoin(graine: number, parcours: ParcoursTemoin = ETAPE_TEMOIN, connaissance: ConnaissanceCoureur = {}): Partie {
  const monde = creerMondeTemoin(creerEtape(graine, parcours.type, parcours.longueur_m), parcours.vent);
  return {
    monde,
    memoires: Object.fromEntries(monde.coureurs.map((c, i) => [c.id, memoireInitiale(graine * 31 + i, {
      parcours: profilSelon(monde.etape, connaissance.profil ?? 'complete'),
      ...(connaissance.biaisReste_ratio !== undefined && { biaisReste_ratio: connaissance.biaisReste_ratio }),
      ...(connaissance.appreciationForme_ratio !== undefined && { appreciationForme_ratio: connaissance.appreciationForme_ratio }),
      ...(connaissance.irregularite_ratio !== undefined && { irregularite_ratio: connaissance.irregularite_ratio }),
    })])),
    alea: creerAlea(graine),
    pas_s: PHYSIQUE.pasDeTemps_s,
  };
}
