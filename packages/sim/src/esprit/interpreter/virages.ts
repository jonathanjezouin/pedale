import type { CroyanceVirage, EchantillonRoute } from '../../contrats/index.ts';
import { INTERPRETATION } from '../parametres.ts';

/**
 * Les virages que le coureur croit voir, déduits de la courbure aux points de la route devant lui (UF 3.7).
 * Un virage est une suite de points de même côté dont la courbure dépasse le seuil. Les limites sont prises à mi-chemin entre deux points ;
 * l'angle est l'intégrale de la courbure sur la partie vue (un virage long déborde de ce qu'on voit).
 */
export function croireVirages(route: readonly EchantillonRoute[]): CroyanceVirage[] {
  const virages: CroyanceVirage[] = [];
  const n = route.length;
  const seuil = INTERPRETATION.courbureVirage_par_m;
  const x = (i: number): number => (route[i] as EchantillonRoute).devant_m;
  const k = (i: number): number => (route[i] as EchantillonRoute).courbure_rad_m;
  /** Frontière entre le point i et le suivant ; aux extrémités, un demi-pas vers l'extérieur. */
  const frontiere = (i: number, apres: boolean): number => {
    if (apres) return i + 1 < n ? (x(i) + x(i + 1)) / 2 : x(i) + (i > 0 ? (x(i) - x(i - 1)) / 2 : 0);
    return i > 0 ? (x(i - 1) + x(i)) / 2 : x(i);
  };
  let i = 0;
  while (i < n) {
    if (Math.abs(k(i)) < seuil) { i++; continue; }
    const signe = Math.sign(k(i));
    let j = i;
    while (j + 1 < n && Math.abs(k(j + 1)) >= seuil && Math.sign(k(j + 1)) === signe) j++;
    const debut = frontiere(i, false), fin = frontiere(j, true);
    let angle = 0, kMax = 0;
    for (let m = i; m <= j; m++) {
      angle += Math.abs(k(m)) * (frontiere(m, true) - frontiere(m, false));
      kMax = Math.max(kMax, Math.abs(k(m)));
    }
    virages.push({ devant_m: Math.max(0, debut), longueurVue_m: fin - Math.max(0, debut), rayon_m: 1 / kMax, sens: signe > 0 ? 'gauche' : 'droite', angleVu_rad: angle });
    i = j + 1;
  }
  return virages;
}
