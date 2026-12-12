// La carte de chaleur et le groupe tels qu'il les croit (UF 5.9) : tout vient de ce qu'il voit des autres (positions relatives à lui), avec SON idée du sillage.
// Ni places, ni roue à viser : ce qu'il trouverait s'il était un peu ailleurs, et ce que sa place lui fait payer.
import type { CroyanceAutre, CroyancesGroupe, PointCarte } from '../../contrats/index.ts';
import { ABRI, CARTE } from '../parametres.ts';
import { abrisEn } from './abri.ts';

/**
 * Son groupe : ceux qui se suivent avec lui, de proche en proche, sans trou de `CARTE.trou_s` entre les roues (à sa vitesse), devant comme derrière lui.
 * Celui qui fait signe de passer en est encore (il recule dans le groupe).
 */
export function groupeDe(autres: readonly CroyanceAutre[], vitesse_m_s: number): CroyanceAutre[] {
  const trou_m = CARTE.trou_s * Math.max(vitesse_m_s, 3);
  const L = ABRI.longueurVelo_m;
  const devant = autres.filter((a) => a.ecartDevant_m >= 0).sort((a, b) => a.ecartDevant_m - b.ecartDevant_m);
  const derriere = autres.filter((a) => a.ecartDevant_m < 0).sort((a, b) => b.ecartDevant_m - a.ecartDevant_m);
  const membres: CroyanceAutre[] = [];
  let bord = 0;
  for (const a of devant) { if (a.ecartDevant_m - bord - L >= trou_m) break; membres.push(a); bord = a.ecartDevant_m; }
  bord = 0;
  for (const a of derriere) { if (bord - a.ecartDevant_m - L >= trou_m) break; membres.push(a); bord = a.ecartDevant_m; }
  return membres;
}

/** La part de son groupe (`membres`) qu'il aurait derrière lui s'il était `devant_m` plus loin : 0 derrière le dernier, 1 devant le premier. */
export function avanceEn(membres: readonly CroyanceAutre[], devant_m: number): number {
  if (membres.length === 0) return 1;
  let derriere = 0;
  for (const a of membres) if (a.ecartDevant_m < devant_m) derriere++;
  return derriere / membres.length;
}

/** Il pourrait être là sans que son emprise touche celle d'un autre (milieu à milieu). */
export function libreEn(autres: readonly CroyanceAutre[], devant_m: number, gauche_m: number): boolean {
  return !autres.some((a) => Math.abs(a.ecartDevant_m - devant_m) < CARTE.libreDevant_m && Math.abs(a.ecartLateral_m - gauche_m) < CARTE.libreCote_m);
}

/**
 * La carte de chaleur : pour chaque point autour de lui (`CARTE.devant_m` × `CARTE.gauche_m`), l'abri qu'il y croit, son avance dans le groupe et s'il y
 * serait libre. Son propre point (0, 0) est toujours libre : il y est. Les points hors de la chaussée qu'il s'autorise (`soi_m`, `utile_m`) n'y sont pas.
 */
export function carteDeChaleur(
  autres: readonly CroyanceAutre[], membres: readonly CroyanceAutre[], soi_m: number, utile_m: number, derive_ratio = 0,
): PointCarte[] {
  const lieux: { devant_m: number; gauche_m: number }[] = [];
  const cote = Math.abs(derive_ratio) > CARTE.sousLeVent.derive_ratio ? Math.sign(derive_ratio) : 0;
  const lateraux = cote === 0 ? CARTE.gauche_m : [...CARTE.gauche_m, ...CARTE.sousLeVent.gauche_m.map((g) => cote * g)].sort((a, b) => a - b);
  for (const devant_m of CARTE.devant_m) {
    for (const gauche_m of lateraux) if (gauche_m === 0 || Math.abs(soi_m + gauche_m) <= utile_m) lieux.push({ devant_m, gauche_m });
  }
  const abris = abrisEn(autres, lieux, derive_ratio);
  // (son avance ne dépend que de la hauteur ; être libre, que des coureurs tout près : le même résultat, sans parcourir tout le peloton à chaque point)
  const avances = new Map<number, number>(CARTE.devant_m.map((d) => [d, avanceEn(membres, d)]));
  const L = Math.max(...CARTE.devant_m.map(Math.abs)) + CARTE.libreDevant_m;
  const pres = autres.filter((a) => Math.abs(a.ecartDevant_m) < L);
  return lieux.map(({ devant_m, gauche_m }, k) => ({
    devant_m, gauche_m,
    abri_ratio: abris[k] as number,
    avance_ratio: avances.get(devant_m) as number,
    libre: (devant_m === 0 && gauche_m === 0) || libreEn(pres, devant_m, gauche_m),
  }));
}

/**
 * Les à-coups qu'il ressent après cette lecture : la moyenne glissante (sur `CARTE.acoupsTemps_s`) de ses propres accélérations au-delà de celles qu'il voit
 * aux coureurs de son groupe devant lui. En tête (personne devant), il n'en subit pas : c'est lui qui donne l'allure.
 */
export function ressentirAcoups(acoups_m_s2: number, acceleration_m_s2: number, membres: readonly CroyanceAutre[], dt_s: number): number {
  if (dt_s <= 0) return acoups_m_s2;
  const devant = membres.filter((a) => a.ecartDevant_m > 0);
  const subi_m_s2 = devant.length === 0 ? 0 : Math.max(0, acceleration_m_s2 - devant.reduce((s, a) => s + a.acceleration_m_s2, 0) / devant.length);
  const k = Math.min(1, dt_s / CARTE.acoupsTemps_s);
  return acoups_m_s2 + k * (subi_m_s2 - acoups_m_s2);
}

/** Le groupe tel qu'il le croit (null : il est seul), et les à-coups qu'il garde en mémoire. */
export function croireGroupe(
  autres: readonly CroyanceAutre[], vitesse_m_s: number, acceleration_m_s2: number, acoupsPrecedents_m_s2: number, dt_s: number, soi_m: number, utile_m: number,
  derive_ratio = 0,
): { readonly groupe: CroyancesGroupe | null; readonly acoups_m_s2: number } {
  const membres = groupeDe(autres, vitesse_m_s);
  const acoups_m_s2 = ressentirAcoups(acoupsPrecedents_m_s2, acceleration_m_s2, membres, dt_s);
  if (membres.length === 0) return { groupe: null, acoups_m_s2 };
  const devant_n = membres.filter((a) => a.ecartDevant_m >= 0).length;
  return {
    groupe: {
      membres: [...membres].sort((a, b) => b.ecartDevant_m - a.ecartDevant_m).map((a) => a.id),
      devant_n,
      derriere_n: membres.length - devant_n,
      avance_ratio: avanceEn(membres, 0),
      allure_m_s: membres.reduce((s, a) => s + a.vitesse_m_s, 0) / membres.length,
      acoups_m_s2,
      carte: carteDeChaleur(autres, membres, soi_m, utile_m, derive_ratio),
    },
    acoups_m_s2,
  };
}
