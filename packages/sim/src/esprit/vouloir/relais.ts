// Prendre un relais (UF 6.4) : celui qui mène et collabore tient l'allure du groupe (son plan, abrité, UF 6.3), au-dessus de son seuil s'il le faut, sur sa
// force ; quand ses jambes ont chargé (`chargeJambes_ratio`, UF 4.5), il a fait son tour : il fait signe à celui qui est dans sa roue, s'écarte, et se laisse
// passer. Celui qui ne collabore pas (« suivre sans relayer ») ne passe pas quand on lui fait signe ; devant, il roule son plan. Aucune règle de rotation :
// chacun décide de son tour.
import type { CroyanceAutre, Croyances, Raison, RelaisCede } from '../../contrats/index.ts';
import { ABRI, CHASSE, EFFORT, RELAIS, ROUE } from '../parametres.ts';

/**
 * Où il se croit dans son groupe (UF 6.4, d'après sa lecture, UF 6.2) : parmi ceux qu'il voit et qu'il a jugés, la part des plus forts que lui moins la part des
 * plus faibles. De −1 (il se croit le plus fort de tous) à 1 (le plus faible) ; 0 s'il ne sait pas. Il en tire la longueur de ses tours, et s'il en prend.
 */
/** Les buts de l'Intention où il reste dans le groupe sans relayer (UF 6.4, 6.5) : il ne passe pas celui qui lui fait signe, et cède la tête dès qu'il s'y trouve. */
export const SANS_RELAYER: readonly string[] = ['rester_dans_le_groupe', 'ne_plus_rouler'];

export function faiblesseCrue(c: Croyances): number {
  const vus = new Set(c.autres.map((a) => a.id));
  const juges = (c.lecture ?? []).filter((e) => vus.has(e.id) && e.verdict !== 'inconnu');
  if (juges.length === 0) return 0;
  const forts = juges.filter((e) => e.verdict === 'plus_fort').length;
  const faibles = juges.filter((e) => e.verdict === 'plus_faible').length;
  return (forts - faibles) / juges.length;
}

/** Celui qui est dans sa roue : juste derrière lui (à moins de 3 m entre les roues), dans son axe. */
export function suiveurDansLaRoue(c: Croyances): CroyanceAutre | null {
  // (UF 6.7 : sous un vent de côté, son sillage dérive : celui qui s'y abrite est décalé sous le vent, d'autant plus qu'il est loin, UF 5.12)
  return c.autres.find((a) => a.ecartDevant_m < 0 && -a.ecartDevant_m - ABRI.longueurVelo_m <= RELAIS.porteeRoueSuivie_m
    && Math.abs(a.ecartLateral_m - c.soi.deriveSillage_ratio * -a.ecartDevant_m) < RELAIS.ecartLateralRoueSuivie_m) ?? null;
}

export interface ChoixRelais {
  readonly relais: RelaisCede | null;
  readonly raison: Raison | null;
  /** Il s'est écarté : il lève le pied et se laisse passer (avant, il roule comme en tête, pour ne pas freiner celui qui est dans sa roue). */
  readonly ecarte: boolean;
  /** La dernière fois qu'il a fait signe sans être relayé (undefined : jamais). */
  readonly refuse_s?: number;
}

/**
 * Son relais : le continuer, le finir, ou le céder. `collabore` : son Intention a choisi de collaborer (il mène son tour, jusqu'à ce que ses jambes aient
 * chargé) ; sinon il ne cède rien. `enTete` : il mène son groupe (personne devant, quelqu'un derrière). `borner` : la chaussée qu'il s'autorise.
 */
export function deciderRelais(
  c: Croyances, collabore: boolean, enTete: boolean, precedent: RelaisCede | null, borner: (d_m: number) => number, refuse_s?: number, exige = false,
  neVeutPasMener = false,
): ChoixRelais {
  const L = ABRI.longueurVelo_m;
  const AUCUN: ChoixRelais = { relais: null, raison: null, ecarte: false, ...(refuse_s === undefined ? {} : { refuse_s }) };
  if (precedent) {
    const a = precedent.id === null ? undefined : c.autres.find((x) => x.id === precedent.id);
    const ecarte = Math.abs(c.soi.decalage_m - precedent.decalage_m) <= RELAIS.horsDeLaFile_m;
    // (celui qu'il a invité est passé ; ou un autre, plus vite : on l'a relayé)
    const passe = a && a.ecartDevant_m >= L ? a : c.autres.find((x) => x.ecartDevant_m >= L && x.ecartDevant_m <= RELAIS.porteeEnTete_m);
    if (passe) {
      return { ...AUCUN, raison: { code: 'relais_passe', explication: `${passe.id} a pris le relais : je me remets à l'abri.` } };
    }
    if (!a || a.ecartDevant_m <= -(L + RELAIS.porteeRelais_m) || c.instant_s - (precedent.depuis_s ?? c.instant_s) >= RELAIS.attenteRelais_s) {
      return { relais: null, raison: { code: 'relais_abandonne', explication: `${precedent.id ?? 'Personne'} n'est pas venu prendre le relais : je reprends ma route.` }, ecarte: false, refuse_s: c.instant_s };
    }
    return {
      relais: precedent.depuis_s === undefined ? { ...precedent, depuis_s: c.instant_s } : precedent,
      raison: {
        code: 'ceder_le_relais',
        explication: ecarte
          ? `J'ai fait mon tour : je lève le pied et je laisse passer ${a.id}.`
          : `J'ai fait mon tour : je fais signe à ${a.id} de passer et je m'écarte, sans ralentir pour ne pas le freiner.`,
      },
      ecarte,
      ...(refuse_s === undefined ? {} : { refuse_s }),
    };
  }
  // son tour : s'il collabore, jusqu'à ce que ses jambes aient chargé (au moins `tourMini_s`) ; s'il ne relaie pas et se retrouve devant, il fait signe
  // tout de suite (il ne mène pas : à qui a déjà mené) ; si personne n'est venu la dernière fois, il attend `relanceRefus_s` avant de refaire signe, et roule son plan
  if (!enTete) return AUCUN;
  if (!collabore && refuse_s !== undefined && c.instant_s - refuse_s < RELAIS.relanceRefus_s) return AUCUN;
  // (UF 6.4) celui qui se croit plus faible que les autres fait des tours plus courts ; le plus fort, plus longs
  const f = faiblesseCrue(c);
  const fait = !collabore || (c.soi.chargeJambes_ratio >= RELAIS.chargeTour_ratio * (1 - RELAIS.tourSelonForce_ratio * f)
    && c.soi.enTeteDepuis_s >= RELAIS.tourMini_s * (1 - RELAIS.tourSelonForce_ratio * f));
  // (en montée, sous 25 km/h d'air, l'abri ne vaut presque rien : chacun monte à son train ; et céder n'a de sens que pour trouver de l'abri dans une roue)
  if (!fait || c.soi.vitesse_m_s + c.soi.ventDeFace_m_s < RELAIS.vitesseMinRelais_m_s || abriDansUneRoue() < RELAIS.abriUtile_ratio) return AUCUN;
  const suiveur = suiveurDansLaRoue(c);
  if (!suiveur) return AUCUN;
  // (celui qui ne relaie pas ne fait signe qu'à un suiveur qu'il a déjà vu mener, d'après sa lecture (UF 6.2) : à celui qui ne mène jamais non plus, il ne
  // demande rien)
  // (UF 6.5 : celui qui ne roule plus pour les autres, `exige`, le demande à qui est dans sa roue, qu'il l'ait vu mener ou non)
  // (UF 6.10 : celui dont l'objectif ne veut pas partager l'effort, `neVeutPasMener` (le sprinteur), quand il a mené un tour sans le vouloir, `tourMini_s`,
  // le demande à qui est dans sa roue : sinon, parti devant, il y resterait jusqu'à en être mécontent)
  if (!collabore && !exige && !(neVeutPasMener && c.soi.enTeteDepuis_s >= RELAIS.tourMini_s) && ((c.lecture ?? []).find((e) => e.id === suiveur.id)?.tete_s ?? 0) < RELAIS.tourMini_s) return AUCUN;
  // il s'écarte du côté du centre de la chaussée s'il y a la place, de l'autre sinon
  const soi_m = c.soi.decalage_m;
  const prefere = soi_m > 0 ? -1 : 1;
  const vise = (k: number): number => soi_m + k * RELAIS.ecartCote_m;
  const tient = (k: number): boolean => Math.abs(borner(vise(k)) - vise(k)) < ROUE.ecartLateralLibre_m / 2;
  const cote = tient(prefere) || !tient(-prefere) ? prefere : -prefere;
  const decalage_m = borner(vise(cote));
  return {
    relais: { id: suiveur.id, decalage_m, depuis_s: c.instant_s, allure_m_s: c.soi.vitesse_m_s },
    ...(refuse_s === undefined ? {} : { refuse_s }),
    raison: !collabore ? {
      code: 'ceder_le_relais',
      explication: `${exige ? 'Je ne roule plus pour les autres' : 'Je ne relaie pas'} : je fais signe à ${suiveur.id} de passer et je m'écarte par la ${decalage_m > soi_m ? 'gauche' : 'droite'}.`,
    } : {
      code: 'ceder_le_relais',
      explication: `Mes jambes ont chargé : j'ai fait mon tour (${Math.round(c.soi.enTeteDepuis_s)} s). Je fais signe à ${suiveur.id} de passer et je m'écarte par la ${decalage_m > soi_m ? 'gauche' : 'droite'}.`,
    },
    ecarte: false,
  };
}

/** L'abri qu'il croit trouver dans une roue, à l'écart qu'il y tient (UF 5.4) : céder le relais n'a de sens que pour aller s'abriter. */
export function abriDansUneRoue(): number {
  return ABRI.base_ratio * Math.exp(-ROUE.ecartVise_m / ABRI.longueur_m);
}

/**
 * Ceux qui relaient dans son groupe (UF 6.19), lui compris : ceux de son groupe qu'il a vus mener au moins un tour ces dernières minutes (UF 6.5), et lui.
 */
export function relayeurs_n(c: Croyances): number {
  const membres = new Set(c.groupe?.membres ?? []);
  return 1 + (c.lecture ?? []).filter((e) => membres.has(e.id) && e.partage.tete_s >= RELAIS.tourMini_s).length;
}

/**
 * La puissance de son tour (UF 6.4, 6.19) : un relais reste un relais ; c'est son intensité qui change, selon ce qu'il veut. En collaborant, il s'accorde
 * au plus `forceParTour_ratio` de sa force par tour. En chasse, il mène le tour qu'il croit pouvoir tenir aussi longtemps qu'il faudra, à `n` relayeurs :
 * la force qu'il vide en tête, il la refait dans les roues pendant que les `n − 1` autres mènent (son idée de la recharge, une part de ce qu'il roule
 * sous son seuil, d'autant plus qu'il en a vidé) ; plus ils sont, plus il se repose entre deux tours, plus il peut appuyer. Il y ajoute sa force au-dessus de `CHASSE.garde_ratio`, qu'il
 * accepte de laisser dans la chasse sur `CHASSE.horizon_s` (il n'en mène que sa part) ; jusqu'à `CHASSE.tourMax_ratio` de son seuil.
 */
export function tourTenable_ratio(n: number, vide_ratio: number): number {
  const r = EFFORT.rendementRechargeForce_ratio * Math.max(0, Math.min(1, vide_ratio)) * Math.max(0, n - 1);
  // en tête à P (au-dessus du seuil S) pendant un tour ; dans les roues, (1 − abri) P, sous S, pendant n − 1 tours ; il refait sa force d'autant plus
  // vite qu'il en a vidé (`vide_ratio`) : (P − S) = r (S − (1 − abri) P)
  return (1 + r) / (1 + r * (1 - abriDansUneRoue()));
}

/** (voir `tourTenable_ratio`) */
export function puissanceDuTour_w(c: Croyances, but: string): number {
  const force_j = c.soi.forceEstimee_ratio * c.soi.forceMaxCru_j;
  const tour_w = c.soi.seuilCru_w + RELAIS.forceParTour_ratio * force_j / RELAIS.tourMini_s;
  if (but !== 'chasser') return tour_w;
  const enChasse_j = Math.max(0, force_j - CHASSE.garde_ratio * c.soi.forceMaxCru_j);
  const n = relayeurs_n(c);
  const chasse_w = c.soi.seuilCru_w * tourTenable_ratio(n, 1 - c.soi.forceEstimee_ratio) + enChasse_j * n / CHASSE.horizon_s;
  return Math.max(tour_w, Math.min(chasse_w, CHASSE.tourMax_ratio * c.soi.seuilCru_w));
}
