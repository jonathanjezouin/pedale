// La roue qu'il choisit de tenir (UF 4.4). Tout vient de ce qu'il CROIT des autres (`croyances.autres`), jamais du monde.
import type { CoureurId, CroyanceAutre, Croyances, Raison, RelaisCede } from '../../contrats/index.ts';
import { ABRI, PLACE, RELAIS, ROUE } from '../parametres.ts';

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
export function choisirRoue(c: Croyances, allureSeul_m_s: number | null, tenue: CoureurId | null): ChoixRoue {
  if (allureSeul_m_s === null || c.soi.vitesse_m_s < ROUE.vitesseMiniTenue_m_s) return { roue: null, raison: null };
  const devant = c.autres.filter((a) => a.ecartDevant_m > 0).sort((a, b) => a.ecartDevant_m - b.ecartDevant_m);
  let tropLent: CroyanceAutre | null = null;
  for (const a of devant) {
    const deja = a.id === tenue;
    if (ecartRoues_m(a) > (deja ? ROUE.porteeLacher_m : ROUE.porteePrise_m)) break;
    // il me fait signe de passer (UF 4.5) : je ne reste pas dans sa roue, je vais prendre le relais
    if (a.signeDePasser) continue;
    // trop lent : sous son allure, sans se lancer (un coureur qui accélère, au départ ou en relançant, n'est jamais trop lent), et, pour une roue
    // qu'il ne tient pas encore, il le rattrape (on ne passe pas quelqu'un qui va plus vite que soi)
    const sousAllure = a.vitesse_m_s < (deja ? ROUE.vitesseMinLacher_ratio : ROUE.vitesseMinPrise_ratio) * allureSeul_m_s;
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
export function aPasser(c: Croyances): Passage | null {
  const proche = c.autres
    .filter((a) => a.ecartDevant_m > -ABRI.longueurVelo_m && ecartRoues_m(a) <= ROUE.porteeDepassement_m)
    .sort((a, b) => Math.abs(a.ecartDevant_m) - Math.abs(b.ecartDevant_m))[0];
  if (!proche) return null;
  // on ne cherche pas à passer quelqu'un qui va plus vite que soi, tant qu'il n'est pas déjà à sa hauteur, sauf s'il fait signe de passer (UF 4.5)
  if (proche.ecartDevant_m >= ABRI.longueurVelo_m && proche.vitesse_m_s >= c.soi.vitesse_m_s && !proche.signeDePasser) return null;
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

/** Celui qui est dans sa roue (UF 4.5) : derrière lui, à moins de 3 m entre les roues, dans son axe (null : personne). */
export function suiveurDansLaRoue(c: Croyances): CroyanceAutre | null {
  return c.autres.find((a) => a.ecartDevant_m < 0 && -a.ecartDevant_m - ABRI.longueurVelo_m <= RELAIS.porteeRoueSuivie_m
    && Math.abs(a.ecartLateral_m) < RELAIS.ecartLateralRoueSuivie_m) ?? null;
}

/** L'abri qu'il croit trouver dans une roue, à l'écart qu'il y tient (UF 5.4) : céder le relais n'a de sens que pour aller s'abriter. */
function abriDansUneRoue(): number {
  return ABRI.base_ratio * Math.exp(-ROUE.ecartVise_m / ABRI.longueur_m);
}

export interface ChoixRelais {
  readonly relais: RelaisCede | null;
  readonly raison: Raison | null;
}

/**
 * Sa dernière roue (UF 5.4) : la file derrière lui (et à côté de lui, une fois écarté), de roue en roue tant que deux coureurs qui se suivent sont à moins
 * de `trouFile_m` entre les roues ; le dernier. Null : personne derrière lui.
 * Dans un groupe à plusieurs colonnes (UF 5.7), c'est la colonne qu'il longe, la plus proche de lui de côté : de roue en roue dans cette colonne (à moins
 * de `colonne_m` de côté l'un de l'autre), pas la dernière roue du groupe entier, qui peut être dans une autre colonne.
 */
export function derniereRoue(c: Croyances): CroyanceAutre | null {
  const L = ABRI.longueurVelo_m;
  const derriere = c.autres.filter((a) => a.ecartDevant_m < L && !a.signeDePasser);
  const proches = derriere.filter((a) => L - a.ecartDevant_m - L <= RELAIS.trouFile_m);
  let dernier = proches.sort((x, y) => Math.abs(x.ecartLateral_m) - Math.abs(y.ecartLateral_m) || y.ecartDevant_m - x.ecartDevant_m)[0] ?? null;
  while (dernier) {
    const d: CroyanceAutre = dernier;
    const suivant = derriere
      .filter((a) => a.ecartDevant_m < d.ecartDevant_m && Math.abs(a.ecartLateral_m - d.ecartLateral_m) < RELAIS.colonne_m && d.ecartDevant_m - a.ecartDevant_m - L <= RELAIS.trouFile_m)
      .sort((x, y) => y.ecartDevant_m - x.ecartDevant_m)[0];
    if (!suivant) break;
    dernier = suivant;
  }
  return dernier;
}

/**
 * Où il glisse (UF 5.4) : à `ecartCote_m` de côté du coureur de la file le plus près de sa hauteur, du côté où il s'est écarté ; la file serpente, il
 * la longe. Personne à sa hauteur : le décalage où il s'était écarté.
 */
export function decalageLeLongDeLaFile(c: Croyances, relais: RelaisCede): number {
  const L = ABRI.longueurVelo_m;
  const voisins = c.autres.filter((a) => Math.abs(a.ecartDevant_m) < 2 * L && !a.signeDePasser);
  const voisin = [...voisins].sort((x, y) => Math.abs(x.ecartDevant_m) - Math.abs(y.ecartDevant_m))[0];
  if (!voisin) return relais.decalage_m;
  const cote = relais.decalage_m >= c.soi.decalage_m + voisin.ecartLateral_m ? 1 : -1;
  // à côté de plusieurs files (UF 5.7), il longe la plus extérieure de son côté
  const axe_m = c.soi.decalage_m + Math.max(...voisins.map((a) => cote * a.ecartLateral_m)) * cote;
  return axe_m + cote * RELAIS.ecartCote_m;
}

/**
 * Céder le relais (UF 4.5, UF 5.4) : il a fait son tour (ses jambes ont chargé) et quelqu'un est dans sa roue ; il lui fait signe et s'écarte du côté du
 * centre de la chaussée s'il y a la place (de l'autre sinon), **sans ralentir** : la file ne freine pas derrière lui. Une fois hors de la file, il glisse
 * le long d'elle jusqu'à sa dernière roue, et la prend quand elle arrive devant lui. Si celui à qui il cédait n'est pas venu, il reprend sa route.
 * `precedent` : le relais qu'il cédait au pas d'avant (il garde son côté).
 */
export function cederLeRelais(c: Croyances, precedent: RelaisCede | null, borner: (d_m: number) => number): ChoixRelais {
  const L = ABRI.longueurVelo_m;
  if (precedent) {
    const a = c.autres.find((x) => x.id === precedent.id);
    const glisse = precedent.glisse === true || Math.abs(c.soi.decalage_m - precedent.decalage_m) <= RELAIS.horsDeLaFile_m;
    if (!glisse) {
      if (a && a.ecartDevant_m < L && a.ecartDevant_m > -(L + RELAIS.porteeRelais_m)) {
        return { relais: { ...precedent, glisse: false }, raison: { code: 'ceder_le_relais', explication: `J'ai fait mon tour : je fais signe à ${a.id} de passer et je m'écarte, sans ralentir pour ne pas freiner la file.` } };
      }
      if (!a || a.ecartDevant_m <= -(L + RELAIS.porteeRelais_m)) {
        return { relais: null, raison: { code: 'relais_abandonne', explication: `${precedent.id} n'est pas venu prendre le relais : je reprends ma route.` } };
      }
    }
    const derniere = derniereRoue(c);
    if (derniere) {
      return {
        relais: { ...precedent, glisse: true, derniere: derniere.id },
        raison: { code: 'ceder_le_relais', explication: `J'ai fait mon tour : je glisse le long de la file jusqu'à sa dernière roue, celle de ${derniere.id}.` },
      };
    }
    const devant = precedent.derniere ? c.autres.find((x) => x.id === precedent.derniere) : a;
    return devant && devant.ecartDevant_m >= L
      ? { relais: null, raison: { code: 'relais_passe', explication: `Je suis au bout de la file : je prends la roue de ${devant.id}.` } }
      : { relais: null, raison: { code: 'relais_abandonne', explication: 'Plus personne derrière moi : je reprends ma route.' } };
  }
  if (c.soi.chargeJambes_ratio < RELAIS.chargeTour_ratio || c.soi.enTeteDepuis_s < RELAIS.tourMini_s
    || c.soi.vitesse_m_s + c.soi.ventDeFace_m_s < RELAIS.vitesseMinRelais_m_s || abriDansUneRoue() < RELAIS.abriUtile_ratio) return { relais: null, raison: null };
  const suiveur = suiveurDansLaRoue(c);
  if (!suiveur) return { relais: null, raison: null };
  const soi_m = c.soi.decalage_m;
  // d'autres files roulent à côté de la sienne (UF 5.7) : il s'écarte au-delà de la plus extérieure, pour glisser le long d'elle sans boucher une file ; du
  // côté du centre s'il y a la place, de l'autre sinon
  const dehors = (k: number): number => Math.max(0, ...c.autres.filter((a) => a.ecartDevant_m < L && a.ecartDevant_m > -RELAIS.porteeGlisse_m && !a.signeDePasser)
    .map((a) => k * a.ecartLateral_m));
  const vise = (k: number): number => soi_m + k * (dehors(k) + RELAIS.ecartCote_m);
  const tient = (k: number): boolean => Math.abs(borner(vise(k)) - vise(k)) < PLACE.memeCouloir_m;
  const prefere = soi_m > 0 ? -1 : 1;
  const cote = tient(prefere) || !tient(-prefere) ? prefere : -prefere;
  const premier = borner(vise(cote));
  const second = borner(vise(-cote));
  const decalage_m = Math.abs(premier - soi_m) >= ROUE.ecartLateralLibre_m || Math.abs(premier - soi_m) >= Math.abs(second - soi_m) ? premier : second;
  return {
    relais: { id: suiveur.id, decalage_m, derniere: null, glisse: false },
    raison: { code: 'ceder_le_relais', explication: `Mes jambes chargent : j'ai fait mon tour. Je fais signe à ${suiveur.id} de passer et je m'écarte par la ${decalage_m > soi_m ? 'gauche' : 'droite'}, sans ralentir.` },
  };
}

/**
 * Se laisser rejoindre (UF 4.5) : un coureur qui le passe (à moins de 10 m derrière lui entre les roues, ou à sa hauteur, décalé d'au moins 0,8 m,
 * plus rapide que lui), qui roule à son allure et pas plus vite qu'il ne pourrait aller seul à l'effort le plus fort qu'il s'accorde (`vitesseMax_m_s` :
 * au-delà, il ne l'aurait pas, il le laisse aller), il en fait la roue qu'il vise. Agir règle alors sa vitesse sur la sienne, un peu en dessous, et
 * la roue arrive devant lui à la même vitesse que lui : il la prend sans relance. `cible` : celui à qui il cède le relais (il le laisse passer, puis
 * prend sa roue), qu'il vise quelle que soit sa vitesse. Null : personne à laisser venir.
 */
export function seLaisserRejoindre(
  c: Croyances, allureSeul_m_s: number | null, tenue: CoureurId | null, cible: CoureurId | null, vitesseMax_m_s = Infinity,
): ChoixRoue {
  if (allureSeul_m_s === null || c.soi.vitesse_m_s < ROUE.vitesseMiniTenue_m_s) return { roue: null, raison: null };
  const L = ABRI.longueurVelo_m;
  const pasEncorePasse = (a: CroyanceAutre): boolean => a.ecartDevant_m < L && -a.ecartDevant_m - 2 * L <= ROUE.porteeRejoindre_m;
  const candidats = c.autres.filter((a) => (a.id === cible ? a.ecartDevant_m < L : pasEncorePasse(a)) && (a.id === cible || (
    Math.abs(a.ecartLateral_m) >= ROUE.ecartLateralRejoindre_m
    && (a.id === tenue || a.vitesse_m_s >= c.soi.vitesse_m_s + ROUE.vitesseRejoindre_m_s)
    && a.vitesse_m_s >= ROUE.vitesseMinPrise_ratio * allureSeul_m_s
    && a.vitesse_m_s <= vitesseMax_m_s)));
  const a = candidats.find((x) => x.id === cible) ?? candidats.sort((x, y) => y.ecartDevant_m - x.ecartDevant_m)[0];
  if (!a) return { roue: null, raison: null };
  const derriere_m = -a.ecartDevant_m - 2 * L;
  const ou = derriere_m > 0 ? `${m(derriere_m)} m derrière moi` : 'à ma hauteur';
  return {
    roue: a,
    raison: { code: 'se_laisser_rejoindre', explication: `${a.id} me passe (${ou}, à ${kmh(a.vitesse_m_s)} km/h) : je règle ma vitesse sur la sienne pour prendre sa roue quand elle passera.` },
  };
}
