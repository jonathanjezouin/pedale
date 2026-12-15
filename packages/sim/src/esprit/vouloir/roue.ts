// La roue qu'il choisit de tenir (UF 4.4). Tout vient de ce qu'il CROIT des autres (`croyances.autres`), jamais du monde.
import type { CoureurId, CroyanceAutre, Croyances, Raison } from '../../contrats/index.ts';
import { ABRI, RELAIS, ROUE } from '../parametres.ts';

const kmh = (m_s: number): string => (m_s * 3.6).toFixed(1).replace('.', ',');
const m = (x: number): string => x.toFixed(1).replace('.', ',');

/** Écart entre roues avec un coureur qu'il voit devant lui (milieu de vélo à milieu de vélo, moins une longueur de vélo). */
export const ecartRoues_m = (autre: CroyanceAutre): number => autre.ecartDevant_m - ABRI.longueurVelo_m;

export interface ChoixRoue {
  readonly roue: CroyanceAutre | null;
  readonly raison: Raison | null;
}

/**
 * Le coureur le plus proche devant lui, à portée (30 m entre les roues ; 40 m pour celui qu'il tient déjà), qui roule assez vite pour son plan
 * (90 % de l'allure qu'il aurait seul ici, à la puissance de son plan et sur cette pente ; 85 % pour celui qu'il tient). Un coureur qu'il voit se lancer
 * (accélérer), ou qu'il ne rattrape pas, n'est pas trop lent, quelle que soit son allure : au départ, tout le monde est sous son allure. Sans plan, ou presque à l'arrêt, il ne prend pas de roue.
 */
export function choisirRoue(c: Croyances, allureSeul_m_s: number | null, tenue: CoureurId | null, prendRelais = true, seul = false): ChoixRoue {
  // (UF 6.6 : celui qui finit seul ne prend que la roue d'un coureur qui va au moins à son allure)
  const prise_ratio = seul ? ROUE.vitesseMinPriseSeul_ratio : ROUE.vitesseMinPrise_ratio, lacher_ratio = seul ? ROUE.vitesseMinLacherSeul_ratio : ROUE.vitesseMinLacher_ratio;
  if (allureSeul_m_s === null || c.soi.vitesse_m_s < ROUE.vitesseMiniTenue_m_s) return { roue: null, raison: null };
  const devant = c.autres.filter((a) => a.ecartDevant_m > 0).sort((a, b) => a.ecartDevant_m - b.ecartDevant_m);
  let tropLent: CroyanceAutre | null = null;
  for (const a of devant) {
    const deja = a.id === tenue;
    if (ecartRoues_m(a) > (deja ? ROUE.porteeLacher_m : ROUE.porteePrise_m)) break;
    // il me fait signe de passer (UF 4.5) : je ne reste pas dans sa roue, je vais prendre le relais (sauf si je ne relaie pas, UF 6.4)
    // (UF 6.19 : celui qui ne relaie pas ne passe pas, mais il ne suit pas non plus sur le côté celui qui s'écarte : il reste dans la file)
    if (a.signeDePasser && (prendRelais || Math.abs(a.ecartLateral_m) >= RELAIS.ecartCote_m / 2)) continue;
    // trop lent : sous son allure, sans se lancer (un coureur qui accélère, au départ ou en relançant, n'est jamais trop lent), et, pour une roue
    // qu'il ne tient pas encore, il le rattrape (on ne passe pas quelqu'un qui va plus vite que soi)
    const sousAllure = a.vitesse_m_s < (deja ? lacher_ratio : prise_ratio) * allureSeul_m_s;
    const seLance = a.acceleration_m_s2 > ROUE.accelerationLancee_m_s2;
    if (sousAllure && !seLance && (deja || a.vitesse_m_s <= c.soi.vitesse_m_s)) { tropLent ??= a; continue; }
    const ou = `${m(Math.max(0, ecartRoues_m(a)))} m devant moi, à ${kmh(a.vitesse_m_s)} km/h`;
    return {
      roue: a,
      raison: deja
        ? { code: 'tenir_la_roue', explication: `Je reste dans la roue de ${a.id}, ${ou}.` }
        : { code: 'prendre_la_roue', explication: `Je prends la roue de ${a.id}, ${ou} : il roule à mon allure, je m'abrite derrière lui.` },
    };
  }
  if (tropLent) {
    return { roue: null, raison: { code: 'trop_lent', explication: `${tropLent.id} roule à ${kmh(tropLent.vitesse_m_s)} km/h, trop lentement pour moi (seul, j'irais ici à ${kmh(allureSeul_m_s)} km/h) : je ne prends pas sa roue.` } };
  }
  if (tenue !== null) return { roue: null, raison: { code: 'lacher_la_roue', explication: `Je ne suis plus dans la roue de ${tenue} : je reprends mon plan.` } };
  return { roue: null, raison: null };
}

/**
 * Le coureur à chasser (UF 5.6) : quand personne n'est à portée de roue devant lui (hors ceux qui font signe de passer), le plus proche qu'il voit devant,
 * plus loin. Null : personne en vue, ou quelqu'un à portée (la prise de roue s'en occupe).
 */
export function cibleAChasser(c: Croyances): CroyanceAutre | null {
  const devant = c.autres.filter((a) => a.ecartDevant_m > 0 && !a.signeDePasser).sort((a, b) => a.ecartDevant_m - b.ecartDevant_m);
  const proche = devant[0];
  return proche && ecartRoues_m(proche) > ROUE.porteePrise_m ? proche : null;
}

/** Un coureur à passer : qui, et les deux décalages où il peut se mettre pour le passer (le côté du centre de la chaussée d'abord). */
export interface Passage {
  readonly autre: CroyanceAutre;
  readonly cotes_m: readonly [number, number];
}

/**
 * Un coureur devant lui, tout près, dont il ne prend pas la roue (trop lent) et qu'il rattrape, ou un coureur encore à sa
 * hauteur : il ne lui roule pas dedans, il se tient à côté, jusqu'à l'avoir passé d'une longueur de vélo (null : personne à passer).
 */
export function aPasser(c: Croyances, prendRelais = true): Passage | null {
  const proche = c.autres
    .filter((a) => a.ecartDevant_m > -ABRI.longueurVelo_m && ecartRoues_m(a) <= ROUE.porteeDepassement_m)
    .sort((a, b) => Math.abs(a.ecartDevant_m) - Math.abs(b.ecartDevant_m))[0];
  if (!proche) return null;
  // on ne cherche pas à passer quelqu'un qui va plus vite que soi, tant qu'il n'est pas déjà à sa hauteur, sauf s'il fait signe de passer (UF 4.5)
  if (proche.ecartDevant_m >= ABRI.longueurVelo_m && proche.vitesse_m_s >= c.soi.vitesse_m_s && !(proche.signeDePasser && prendRelais)) return null;
  return passer(c, proche);
}

/** Les deux côtés où il peut passer `autre` : de son côté à lui s'il est déjà décalé ; sinon du côté du centre de la chaussée. */
export function passer(c: Croyances, autre: CroyanceAutre): Passage {
  const sonDecalage_m = c.soi.decalage_m + autre.ecartLateral_m;
  const cote = autre.ecartLateral_m > 0 ? -1 : autre.ecartLateral_m < 0 ? 1 : sonDecalage_m > 0 ? -1 : 1;
  return { autre, cotes_m: [sonDecalage_m + cote * ROUE.ecartDepassement_m, sonDecalage_m - cote * ROUE.ecartDepassement_m] };
}

/** Le décalage où il passe : le premier côté s'il y a la place (`borner` le ramène sur la chaussée qu'il s'autorise), l'autre sinon. */
export function cotePassage(p: Passage, borner: (d_m: number) => number): number {
  const [premier, second] = p.cotes_m;
  const sonDecalage_m = (premier + second) / 2;
  const place = (d: number): number => Math.abs(borner(d) - sonDecalage_m);
  return borner(place(premier) >= ROUE.ecartLateralLibre_m || place(premier) >= place(second) ? premier : second);
}

/** Pourquoi il se décale : « je passe X par la gauche » (ou il attend derrière lui d'avoir la place). */
export function raisonPassage(p: Passage, decalage_m: number, soi_m: number, attend: boolean): Raison {
  const cote = decalage_m > soi_m + p.autre.ecartLateral_m ? 'gauche' : 'droite';
  if (p.autre.signeDePasser) {
    return attend
      ? { code: 'attendre_pour_relayer', explication: `${p.autre.id} me fait signe de passer : je reste derrière lui le temps qu'il s'écarte.` }
      : { code: 'prendre_le_relais', explication: `${p.autre.id} me fait signe de passer : je le passe par la ${cote} et je prends le relais.` };
  }
  return attend
    ? { code: 'attendre_pour_passer', explication: `Je veux passer ${p.autre.id} par la ${cote} : je reste derrière lui le temps de me décaler.` }
    : { code: 'depasser', explication: `Je passe ${p.autre.id} par la ${cote}, à ${m(ROUE.ecartDepassement_m)} m de côté.` };
}
