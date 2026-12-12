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

/** Un coureur qui décroche (UF 5.5) : le groupe devant lui (le coureur le plus proche devant lui, à moins d'un rang de côté), le trou qu'il lui laisse, et à quelle vitesse il s'ouvre. */
export interface Decrochage {
  readonly groupe: CroyanceAutre;
  readonly trou_m: number;
  readonly ouverture_m_s: number;
}

/**
 * Il voit `a` décrocher (UF 5.5) : `a` laisse plus de `trouDecroche_m` entre les roues au coureur devant lui et le voit s'éloigner ; ce trou fait encore
 * moins de `trouRefermable_s` à la vitesse de `a` (au-delà, c'est un vrai trou, UF 5.6), et ce coureur-là est à portée. Celui qui fait signe de passer ne décroche
 * pas (il cède le relais, UF 4.5), et on ne prend pas pour le groupe quelqu'un qui le fait.
 */
/** Le coureur devant `a` : le plus proche devant lui, à moins d'un rang de côté, à portée de vue ; pas un coureur qui fait signe de passer (null : personne). */
export function devantDe(autres: readonly CroyanceAutre[], a: CroyanceAutre): CroyanceAutre | null {
  const b = autres
    .filter((x) => x !== a && !x.signeDePasser && x.ecartDevant_m > a.ecartDevant_m && Math.abs(x.ecartLateral_m - a.ecartLateral_m) <= PLACE.murMax_m)
    .sort((x, y) => x.ecartDevant_m - y.ecartDevant_m)[0];
  return b && b.ecartDevant_m - ABRI.longueurVelo_m <= PLACE.portee_m ? b : null;
}

export function decrochage(autres: readonly CroyanceAutre[], a: CroyanceAutre): Decrochage | null {
  const L = ABRI.longueurVelo_m;
  if (a.signeDePasser) return null;
  const groupe = devantDe(autres, a);
  if (!groupe) return null;
  const trou_m = groupe.ecartDevant_m - a.ecartDevant_m - L;
  // le trou s'ouvre à cette vitesse en moyenne les prochaines secondes, s'ils gardent l'accélération qu'il leur voit : celui qui accélère vers le groupe pour
  // refermer ne décroche pas
  const ouverture_m_s = groupe.vitesse_m_s - a.vitesse_m_s + (groupe.acceleration_m_s2 - a.acceleration_m_s2) * PLACE.ouvertureVue_s / 2;
  if (trou_m < PLACE.trouDecroche_m || ouverture_m_s < PLACE.ouvertureDecroche_m_s || trou_m > PLACE.trouRefermable_s * Math.max(1, a.vitesse_m_s)) return null;
  return { groupe, trou_m, ouverture_m_s };
}

/**
 * Les places qu'il voit : dans chaque couloir, derrière le coureur le plus proche devant lui (à l'écart qu'il tient d'une roue), si elle est libre et
 * qu'il peut l'atteindre : aucun vélo (autre que celui de devant) dans ce qu'il balaierait pour y aller, de là où il est jusqu'à la place, à moins d'une
 * emprise de côté et d'une marge devant ou derrière. Un couloir où personne n'est devant lui n'offre pas de place (il y serait au vent) ; une place à plus de `reculMax_m` derrière lui non plus.
 * Il vise le groupe, pas une roue (UF 5.5) : si le coureur de devant décroche, il voit aussi la place derrière le groupe, au-delà de lui (il faudra le passer) ;
 * un coureur qui décroche ne lui barre pas le chemin (il le passe), mais il sait qu'il doit le passer.
 */
export function placesVues(autres: readonly CroyanceAutre[], soi_m: number, utile_m: number): PlaceVue[] {
  const L = ABRI.longueurVelo_m;
  const decroches = new Map<CroyanceAutre, Decrochage>();
  for (const a of autres) {
    const d = a.ecartDevant_m > -L - PLACE.marge_m ? decrochage(autres, a) : null;
    if (d) decroches.set(a, d);
  }
  const places: PlaceVue[] = [];
  /**
   * La place derrière `devant`, dans le couloir `y`, sauf si un vélo la barre ; `passe` : un coureur qui décroche à passer pour y aller. `longe` (UF 5.7) :
   * une place le long de la file, à côté de ce coureur ; il y va en se décalant à sa hauteur, puis en remontant le couloir le long de la file : seul ce
   * chemin doit être libre.
   */
  const ajouter = (devant: CroyanceAutre, y: number, passe: CroyanceAutre | null, longe: CroyanceAutre | null = null): void => {
    const x = devant.ecartDevant_m - L - ROUE.ecartVise_m;
    if (x < -PLACE.reculMax_m) return;
    if (places.some((p) => p.devant === devant.id && Math.abs(p.decalage_m - (soi_m + y)) < PLACE.memeCouloir_m)) return;
    const sMin = Math.min(0, x) - L - PLACE.marge_m, sMax = Math.max(0, x) + L + PLACE.marge_m;
    const yMin = Math.min(0, y) - PLACE.emprise_m, yMax = Math.max(0, y) + PLACE.emprise_m;
    const dans = longe
      ? autres.filter((a) => a !== devant && a.ecartDevant_m > sMin && a.ecartDevant_m < sMax && Math.abs(a.ecartLateral_m - y) < PLACE.longeLibre_m)
      : autres.filter((a) => a !== devant && a.ecartDevant_m > sMin && a.ecartDevant_m < sMax && a.ecartLateral_m > yMin && a.ecartLateral_m < yMax);
    if (dans.some((a) => !decroches.has(a))) return;
    // se décaler, à sa hauteur : personne entre lui et le couloir
    if (longe && autres.some((a) => Math.abs(a.ecartDevant_m) < L + PLACE.marge_m && a.ecartLateral_m * Math.sign(y) > 0
      && Math.abs(a.ecartLateral_m) < Math.abs(y) + PLACE.longeLibre_m)) return;
    const aPasser = passe ?? (longe ? null : dans.filter((a) => a.ecartDevant_m > -L).sort((a, b) => b.ecartDevant_m - a.ecartDevant_m)[0] ?? null);
    const d = decroches.get(devant);
    const lui = devantDe(autres, devant);
    places.push({
      decalage_m: soi_m + y, ecartDevant_m: x, abri_ratio: abriEn(autres, x, y), devant: devant.id,
      ...(lui && { devantLui: { trou_m: lui.ecartDevant_m - devant.ecartDevant_m - L, vitesse_m_s: lui.vitesse_m_s, acceleration_m_s2: lui.acceleration_m_s2 } }),
      ...(d && { decroche: { trou_m: d.trou_m, ouverture_m_s: d.ouverture_m_s } }),
      ...(aPasser && { passe: aPasser.id }),
      ...(longe && { longe: longe.id }),
    });
  };
  for (const y of couloirs(autres, soi_m, utile_m)) {
    const devant = autres
      .filter((a) => a.ecartDevant_m > 0 && Math.abs(a.ecartLateral_m - y) < PLACE.emprise_m && a.ecartDevant_m - L <= PLACE.portee_m)
      .sort((a, b) => a.ecartDevant_m - b.ecartDevant_m)[0];
    if (!devant) continue;
    ajouter(devant, y, null);
    const d = decroches.get(devant);
    if (d && Math.abs(soi_m + d.groupe.ecartLateral_m) <= utile_m) ajouter(d.groupe, d.groupe.ecartLateral_m, devant);
  }
  // le long de la file (UF 5.7) : à côté de chaque coureur devant lui, à portée, qui tient dans l'axe la roue d'un autre ; de chaque côté, sur la chaussée
  // qu'il s'autorise. Vouloir ne les garde que si sa place est risquée, ou s'il y est déjà
  for (const k of autres) {
    if (k.ecartDevant_m <= -L || k.ecartDevant_m - L > PLACE.longePortee_m || k.signeDePasser || decroches.has(k)) continue;
    const j = devantDe(autres, k);
    if (!j || Math.abs(j.ecartLateral_m - k.ecartLateral_m) >= PLACE.longeAxe_m) continue;
    for (const cote of [1, -1]) {
      const y = j.ecartLateral_m + cote * PLACE.longeCote_m;
      if (Math.abs(soi_m + y) <= utile_m) ajouter(j, y, null, k);
    }
  }
  return places;
}
