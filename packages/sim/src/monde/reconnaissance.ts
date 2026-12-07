import type { ProfilConnu } from '../contrats/index.ts';
import type { Etape } from './etape.ts';
import { RECONNAISSANCE } from './parametres.ts';

/** Ce qu'une reconnaissance de l'étape rapporte : la pente moyenne de chaque tronçon de `pas_m` mètres, depuis le départ (UF 3.8, 3b.2). */
export function reconnaitreProfil(etape: Etape, pas_m: number = RECONNAISSANCE.pasTroncon_m): ProfilConnu {
  const n = Math.ceil(etape.longueur_m / pas_m);
  const pente = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    const a = k * pas_m, b = Math.min((k + 1) * pas_m, etape.longueur_m);
    pente[k] = b <= a ? 0 : (etape.lire(b).altitude_m - etape.lire(a).altitude_m) / (b - a);
  }
  return { pas_m, longueur_m: etape.longueur_m, pente_ratio: pente };
}
