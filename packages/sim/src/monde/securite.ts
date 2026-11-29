import type { Etape } from './etape.ts';
import { PHYSIQUE, VIRAGE } from './parametres.ts';

// Vitesse de sécurité en virage (UF 3.6). Pure : elle lit la route, ne la modifie pas.

/**
 * Courbure effective d'un trajet qui reste à `d_m` de l'axe (positif à gauche) dans un virage de courbure `courbure_rad_m` (positive à gauche) :
 * le rayon décrit est `(1 − κ·d)/|κ|`. À l'intérieur du virage il est plus petit, à l'extérieur plus grand.
 */
export function courbureEffective(courbure_rad_m: number, d_m: number): number {
  return Math.abs(courbure_rad_m) / Math.max(1 - courbure_rad_m * d_m, 0.05);
}

/** Vitesse maximale en un point, au décalage `d_m`, pour l'accélération latérale de prudence : √(a / courbure effective), plafonnée à la vitesse maximale sur route. */
export function vitesseLimiteVirage_m_s(courbure_rad_m: number, d_m: number): number {
  const k = courbureEffective(courbure_rad_m, d_m);
  if (k < 1e-9) return PHYSIQUE.vitesseMax_m_s;
  return Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(VIRAGE.accelerationLateralePrudence_m_s2 / k));
}

/**
 * Vitesse de sécurité en `s_m`, au décalage `d_m`, pour un coureur qui roule à `vitesse_m_s` : la plus petite des vitesses permises sur la route devant,
 * chacune augmentée de ce que le freinage lisse permet de perdre d'ici là, `√(v_limite² + 2·a·distance)`. On suppose que le coureur garde son décalage.
 * Le profil est l'enveloppe inférieure de paraboles de freinage : le coureur peut toujours ralentir à temps, sans freinage brutal.
 *
 * La route est examinée sur une grille ancrée sur la route (un point tous les 5 m, toujours les mêmes), et la courbure retenue en chaque point est la plus
 * sévère de ses deux voisins. Un segment court (la route en contient de 2 à 5 m) a ainsi toujours le même effet, d'où qu'on le regarde : sans cela, la limite
 * clignoterait selon l'alignement du regard sur le segment, et le coureur aurait à freiner plus fort que son corps ne le permet. Au prix d'être prudent
 * de 5 m au plus.
 */
export function vitesseSecurite_m_s(etape: Etape, s_m: number, d_m: number, vitesse_m_s: number): number {
  const L = etape.longueur_m;
  const a = VIRAGE.freinageAnticipe_m_s2;
  const h: number = VIRAGE.pasAnticipation_m;
  const portee = Math.min(VIRAGE.anticipationMax_m, (vitesse_m_s * vitesse_m_s) / (2 * a) + VIRAGE.margeAnticipation_m);
  const jMax = Math.ceil(L / h); // dernier point de la grille : l'extrémité de l'étape
  const j0 = Math.max(0, Math.floor(s_m / h) - 1); // un point derrière le coureur : sa zone d'influence (±1 pas) peut le couvrir
  const j1 = Math.min(jMax, Math.ceil((s_m + portee) / h));
  // courbure effective aux points j0 − 1 … j1 + 1 (les voisins servent à la dilatation)
  const debut = Math.max(0, j0 - 1), fin = Math.min(jMax, j1 + 1);
  const k = new Float64Array(fin - debut + 1);
  for (let j = debut; j <= fin; j++) k[j - debut] = courbureEffective(etape.lire(Math.min(j * h, L)).courbure_rad_m, d_m);
  let cap: number = PHYSIQUE.vitesseMax_m_s;
  for (let j = j0; j <= j1; j++) {
    const kj = Math.max(k[j - debut] as number, j > debut ? (k[j - 1 - debut] as number) : 0, j < fin ? (k[j + 1 - debut] as number) : 0);
    if (kj < 1e-9) continue;
    const limite = Math.min(PHYSIQUE.vitesseMax_m_s, Math.sqrt(VIRAGE.accelerationLateralePrudence_m_s2 / kj));
    cap = Math.min(cap, Math.sqrt(limite * limite + 2 * a * Math.max(0, Math.min(j * h, L) - s_m)));
  }
  return cap;
}
