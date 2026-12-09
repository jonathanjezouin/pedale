// Les places qu'il voit dans le groupe (UF 5.2) : tout vient de ce qu'il voit des autres (positions relatives à lui), avec SON idée du sillage.
import type { CroyanceAutre, PlaceVue } from '../../contrats/index.ts';
import { ABRI, PLACE, ROUE } from '../parametres.ts';
import { abriEn } from './abri.ts';

/**
 * Les couloirs : l'axe de chaque coureur devant lui à portée, le milieu de deux coureurs côte à côte (ils font un mur) ; sur la chaussée
 * qu'il s'autorise (`utile_m` de chaque côté de l'axe de la route). Décalages relatifs à lui (+ à gauche).
 */
function couloirs(autres: readonly CroyanceAutre[], soi_m: number, utile_m: number): number[] {
  const devant = autres.filter((a) => a.ecartDevant_m > 0 && a.ecartDevant_m - ABRI.longueurVelo_m <= PLACE.portee_m);
  const ys: number[] = devant.map((a) => a.ecartLateral_m);
  for (let i = 0; i < devant.length; i++) {
    for (let j = i + 1; j < devant.length; j++) {
      const a = devant[i] as CroyanceAutre, b = devant[j] as CroyanceAutre;
      const dl = Math.abs(a.ecartLateral_m - b.ecartLateral_m);
      if (Math.abs(a.ecartDevant_m - b.ecartDevant_m) < PLACE.coteACote_m && dl >= PLACE.murMin_m && dl <= PLACE.murMax_m) ys.push((a.ecartLateral_m + b.ecartLateral_m) / 2);
    }
  }
  const garde: number[] = [];
  for (const y of ys) {
    if (Math.abs(soi_m + y) > utile_m) continue;
    if (garde.some((g) => Math.abs(g - y) < PLACE.memeCouloir_m)) continue;
    garde.push(y);
  }
  return garde;
}

/**
 * Les places qu'il voit : dans chaque couloir, derrière le coureur le plus proche devant lui (à l'écart qu'il tient d'une roue), si elle est libre et
 * qu'il peut l'atteindre : aucun vélo (autre que celui de devant) dans ce qu'il balaierait pour y aller, de là où il est jusqu'à la place, à moins d'une
 * emprise de côté et d'une marge devant ou derrière. Un couloir où personne n'est devant lui n'offre pas de place (il y serait au vent) ; une place à plus de `reculMax_m` derrière lui non plus.
 */
export function placesVues(autres: readonly CroyanceAutre[], soi_m: number, utile_m: number): PlaceVue[] {
  const L = ABRI.longueurVelo_m;
  const places: PlaceVue[] = [];
  for (const y of couloirs(autres, soi_m, utile_m)) {
    const devant = autres
      .filter((a) => a.ecartDevant_m > 0 && Math.abs(a.ecartLateral_m - y) < PLACE.emprise_m && a.ecartDevant_m - L <= PLACE.portee_m)
      .sort((a, b) => a.ecartDevant_m - b.ecartDevant_m)[0];
    if (!devant) continue;
    const x = devant.ecartDevant_m - L - ROUE.ecartVise_m;
    if (x < -PLACE.reculMax_m) continue;
    const sMin = Math.min(0, x) - L - PLACE.marge_m, sMax = Math.max(0, x) + L + PLACE.marge_m;
    const yMin = Math.min(0, y) - PLACE.emprise_m, yMax = Math.max(0, y) + PLACE.emprise_m;
    const barre = autres.some((a) => a !== devant && a.ecartDevant_m > sMin && a.ecartDevant_m < sMax && a.ecartLateral_m > yMin && a.ecartLateral_m < yMax);
    if (barre) continue;
    places.push({ decalage_m: soi_m + y, ecartDevant_m: x, abri_ratio: abriEn(autres, x, y), devant: devant.id });
  }
  return places;
}
