// La place qu'il choisit dans le groupe (UF 5.2). Tout vient de ce qu'il CROIT (`croyances.places`), jamais du monde.
import type { CroyanceAutre, Croyances, PlaceChoisie, PlaceVue, Raison } from '../../contrats/index.ts';
import { PLACE } from '../parametres.ts';

/** Ce que vaut une place pour lui : l'abri qu'il y croit, moins ce que lui coûte d'y aller. */
export function valeurPlace(p: PlaceVue, soi_m: number): number {
  return p.abri_ratio - PLACE.coutLateral_par_m * Math.abs(p.decalage_m - soi_m)
    - PLACE.coutAvance_par_m * Math.max(0, p.ecartDevant_m) - PLACE.coutRecul_par_m * Math.max(0, -p.ecartDevant_m);
}

/** La place qu'il avait, telle qu'il la revoit : derrière le même coureur, dans le couloir le plus proche de celui d'avant. */
function retrouver(places: readonly PlaceVue[], precedente: PlaceChoisie): PlaceVue | null {
  let meilleure: PlaceVue | null = null;
  for (const p of places) {
    if (p.devant !== precedente.devant || Math.abs(p.decalage_m - precedente.decalage_m) >= PLACE.emprise_m) continue;
    if (!meilleure || Math.abs(p.decalage_m - precedente.decalage_m) < Math.abs(meilleure.decalage_m - precedente.decalage_m)) meilleure = p;
  }
  return meilleure;
}

export interface ChoixPlace {
  readonly place: PlaceChoisie | null;
  readonly vue: PlaceVue | null;
  readonly raison: Raison | null;
}

const pc = (r: number): string => `${Math.round(r * 100)} %`;

/**
 * Il choisit sa place (UF 5.2) : la meilleure de celles qu'il voit ; il garde la sienne tant qu'il la voit encore, qu'il ne l'a pas tenue `tenueMini_s`,
 * ou qu'aucune autre ne vaut nettement mieux (pas de saut de place d'un pas à l'autre). `roue` : la roue qu'il aurait prise sans chercher de place
 * (sa place par défaut, si aucune n'est vue).
 */
export function choisirPlace(c: Croyances, precedente: PlaceChoisie | null, roue: CroyanceAutre | null): ChoixPlace {
  const soi_m = c.soi.decalage_m;
  const t = c.instant_s;
  let meilleure: PlaceVue | null = null;
  // celui qui fait signe de passer s'écarte : on ne se met pas derrière lui
  const places = c.places.filter((p) => !c.autres.some((a) => a.id === p.devant && a.signeDePasser));
  for (const p of places) if (!meilleure || valeurPlace(p, soi_m) > valeurPlace(meilleure, soi_m)) meilleure = p;
  const gardee = precedente ? retrouver(places, precedente) : null;
  if (gardee && precedente && (t - precedente.depuis_s < PLACE.tenueMini_s || !meilleure
    || valeurPlace(meilleure, soi_m) < valeurPlace(gardee, soi_m) + PLACE.gainChangement_ratio)) {
    return { place: { decalage_m: gardee.decalage_m, devant: gardee.devant, abri_ratio: gardee.abri_ratio, depuis_s: precedente.depuis_s }, vue: gardee, raison: null };
  }
  if (!meilleure) return { place: null, vue: null, raison: null };
  const nouvelle: PlaceChoisie = { decalage_m: meilleure.decalage_m, devant: meilleure.devant, abri_ratio: meilleure.abri_ratio, depuis_s: t };
  // il le dit quand ce n'est pas simplement la roue droit devant : une autre roue, ou entre deux coureurs
  const axeDevant_m = soi_m + (c.autres.find((a) => a.id === meilleure.devant)?.ecartLateral_m ?? 0);
  const entreDeux = Math.abs(meilleure.decalage_m - axeDevant_m) >= PLACE.memeCouloir_m;
  const autreQueLaRoue = entreDeux || meilleure.devant !== roue?.id;
  const cote = meilleure.decalage_m > soi_m + PLACE.memeCouloir_m ? 'sur ma gauche' : meilleure.decalage_m < soi_m - PLACE.memeCouloir_m ? 'sur ma droite' : 'devant moi';
  return {
    place: nouvelle,
    vue: meilleure,
    raison: precedente || autreQueLaRoue
      ? {
        code: 'changer_de_place',
        explication: entreDeux
          ? `Je me mets ${cote}, dans le creux de ceux qui roulent côte à côte devant moi, derrière ${meilleure.devant} : j'y crois trouver ${pc(meilleure.abri_ratio)} d'air en moins.`
          : `Je prends la place derrière ${meilleure.devant}, ${cote} : j'y crois trouver ${pc(meilleure.abri_ratio)} d'air en moins.`,
      }
      : null,
  };
}
