// La place qu'il prend dans le groupe et l'effort qu'il s'accorde pour la tenir (UF 5.2, UF 5.3) : la brique « décider » arbitre trois envies.
// Tout vient de ce qu'il CROIT (`croyances.places`, `croyances.autres`, son idée de l'effort), jamais du monde.
import type { Arbitrage, ChoixArbitre, CroyanceAutre, Croyances, PlaceChoisie, PlaceVue, Raison } from '../../contrats/index.ts';
import { ABRI, EFFORT, ENVIES, PLACE, PRIX_FORCE, ROUE } from '../parametres.ts';
import { decider, type ChoixNote, type Envie } from './decider.ts';
import { prixDeLaForce, puissanceNecessaire } from './planification.ts';

/** Ce que vaut une place pour son abri (UF 5.2) : l'abri qu'il y croit, moins ce que lui coûte de s'y déplacer (de côté, en avant, en arrière). */
export function valeurPlace(p: PlaceVue, soi_m: number): number {
  return p.abri_ratio - PLACE.coutLateral_par_m * Math.abs(p.decalage_m - soi_m)
    - PLACE.coutAvance_par_m * Math.max(0, p.ecartDevant_m) - PLACE.coutRecul_par_m * Math.max(0, -p.ecartDevant_m);
}

/** Un choix de la Manœuvre : une place, et l'effort qu'il s'accorde pour la tenir (une part de son seuil ; null : la puissance de son plan). */
export interface ChoixManoeuvre {
  readonly place: PlaceVue;
  readonly devant: CroyanceAutre;
  readonly pousse_ratio: number | null;
}

/** Ce qu'il prévoit d'ici l'horizon s'il fait ce choix : l'écart à la roue (entre les roues), la puissance moyenne et la force qu'il y laisserait. */
export interface Prevision {
  readonly ecartRoues_m: number;
  /** L'écart moyen à la roue d'ici l'horizon (entre les roues). */
  readonly ecartMoyen_m: number;
  readonly puissance_w: number;
  readonly force_j: number;
}

/** Ce qu'il sait de lui pour prévoir : son seuil, la puissance de son plan ici, la pente, le vent, ce qu'il lui reste de force, la puissance que son cadre lui permet. */
export interface Situation {
  readonly seuil_w: number;
  readonly plan_w: number;
  readonly pente_ratio: number;
  readonly ventDeFace_m_s: number;
  readonly ventDeTravers_m_s: number;
  readonly force_j: number;
  readonly puissanceMax_w: number;
  /** Ce qu'il croit de sa force (en part) et ce qu'elle vaut au plus (UF 5.10). */
  readonly force_ratio: number;
  readonly forceMax_j: number;
  /** Le besoin de force de son plan devant lui (UF 5.10 : `besoinDeForce`). */
  readonly besoin_ratio: number;
}

export function situation(c: Croyances, plan_w: number, puissanceMax_w: number, besoin_ratio = 0): Situation {
  return {
    seuil_w: c.soi.seuilCru_w,
    plan_w,
    pente_ratio: c.routeDevant[0]?.pente_ratio ?? 0,
    ventDeFace_m_s: c.soi.ventDeFace_m_s,
    ventDeTravers_m_s: c.soi.ventDeTravers_m_s,
    force_j: Math.max(0, c.soi.forceEstimee_ratio - EFFORT.plancherForce_ratio) * c.soi.forceMaxCru_j,
    puissanceMax_w,
    force_ratio: c.soi.forceEstimee_ratio,
    forceMax_j: c.soi.forceMaxCru_j,
    besoin_ratio,
  };
}

/** La puissance qu'il s'accorde pour un choix : la part de son seuil, jamais moins que son plan, jamais plus que son cadre. */
export const plafondDe = (ch: ChoixManoeuvre, s: Situation): number =>
  Math.min(s.puissanceMax_w, ch.pousse_ratio === null ? s.plan_w : Math.max(s.plan_w, ch.pousse_ratio * s.seuil_w));

/**
 * Ce qu'il prévoit d'ici l'horizon (`ENVIES.horizon_s`), dans son modèle, seconde par seconde : il vise la vitesse de la roue, plus de quoi refermer l'écart
 * (comme Agir), avec au plus la puissance qu'il s'accorde ; au-dessus de son seuil, sur sa force, tant qu'elle dure, puis à son seuil. La roue garde
 * l'accélération qu'il lui voit quelques secondes. Loin de la roue, il n'a que l'abri qu'il a ; près d'elle, celui de la place.
 */
export function prevoir(ch: ChoixManoeuvre, s: Situation, abriIci_ratio: number, vitesse_m_s: number): Prevision {
  // l'horizon (UF 5.6) : au moins `horizon_s` ; s'il lui faut du temps pour recoller, jusqu'à `apresContact_s` après ; jamais plus de `horizonMax_s`
  let H: number = ENVIES.horizon_s;
  const dt = 1;
  const plafond_w = plafondDe(ch, s);
  const aRoue = Math.max(-ROUE.decelerationMax_m_s2, Math.min(ROUE.accelerationMax_m_s2, ch.devant.acceleration_m_s2));
  let e = ch.devant.ecartDevant_m - ABRI.longueurVelo_m;
  let v = vitesse_m_s, vRoue = ch.devant.vitesse_m_s, reste_j = s.force_j, energie_j = 0, somme_m = 0;
  // la roue qui remonte sur le coureur devant elle (UF 5.5) ne roulera pas longtemps plus vite que lui : il ne prolonge pas son accélération au-delà
  const lui = ch.place.devantLui;
  const aLui = lui ? Math.max(-ROUE.decelerationMax_m_s2, Math.min(ROUE.accelerationMax_m_s2, lui.acceleration_m_s2)) : 0;
  let vLui = lui?.vitesse_m_s ?? Infinity;
  // et une roue qui le rattrape se cale sur lui une fois recollée (UF 5.6) : elle ne roulera pas toujours plus vite que le groupe qu'elle rejoint
  let trouLui_m = lui ? lui.trou_m : Infinity;
  let recolle = e - ROUE.ecartVise_m <= ENVIES.contactPlein_m, ePrecedent = e;
  for (let t = 0; t < H; t += dt) {
    if (!recolle && e - ROUE.ecartVise_m <= ENVIES.contactPlein_m) { recolle = true; H = Math.min(ENVIES.horizonMax_s, Math.max(H, t + ENVIES.apresContact_s)); }
    // tant qu'il se rapproche, il prévoit plus loin ; s'il ne se rapproche plus, la chasse ne rendra rien : il s'arrête là
    else if (!recolle && t + dt >= H && H < ENVIES.horizonMax_s && e < ePrecedent - ENVIES.rapprochementMin_m_s * dt) H += dt;
    ePrecedent = e;
    if (t < ENVIES.accelerationVue_s) {
      vLui = Math.max(0, vLui + aLui * dt);
      vRoue = Math.max(0, Math.min(vRoue + aRoue * dt, Math.max(vRoue, vLui)));
    }
    if (lui) {
      trouLui_m -= (vRoue - vLui) * dt;
      if (trouLui_m <= ROUE.ecartVise_m) vRoue = Math.min(vRoue, vLui);
    }
    const exces = e - ROUE.ecartVise_m;
    // loin de la roue, il garde l'abri qu'il a ; mais s'il remonte le long de la file (UF 5.7), il n'a que celui du couloir où il remonte
    const abri = exces > 3 ? (ch.place.longe ? Math.min(abriIci_ratio, ch.place.abri_ratio) : abriIci_ratio) : ch.place.abri_ratio;
    const vVisee = vRoue + (exces > 0 ? Math.min(ROUE.vitesseApprocheMax_m_s, ROUE.gainEcart_par_s * exces) : Math.max(-ROUE.vitesseApprocheMax_m_s, ROUE.gainEcart_par_s * exces));
    const vf = Math.max(v, 1);
    const resistance_N = puissanceNecessaire(vf, s.pente_ratio, s.ventDeFace_m_s, s.ventDeTravers_m_s, abri) / vf;
    const voulue_m_s2 = Math.max(-ROUE.decelerationMax_m_s2, Math.min(ROUE.accelerationMax_m_s2, (vVisee - v) / ROUE.tempsReponse_s));
    const max_w = reste_j > 0 ? plafond_w : Math.min(plafond_w, s.seuil_w);
    const p_w = Math.max(0, Math.min(max_w, vf * (EFFORT.masse_kg * voulue_m_s2 + resistance_N)));
    const a = Math.max(-ROUE.decelerationMax_m_s2, (p_w / vf - resistance_N) / EFFORT.masse_kg);
    const vSuivante = Math.max(0, Math.min(v + a * dt, Math.max(v, vVisee)));
    e += (vRoue - (v + vSuivante) / 2) * dt;
    v = vSuivante;
    reste_j = Math.max(0, reste_j - Math.max(0, p_w - s.seuil_w) * dt);
    energie_j += p_w * dt;
    somme_m += Math.max(ROUE.ecartVise_m, e) * dt;
  }
  return { ecartRoues_m: Math.max(ROUE.ecartVise_m, e), ecartMoyen_m: somme_m / H, puissance_w: energie_j / H, force_j: s.force_j - reste_j };
}

const rampe = (x: number, plein: number, nul: number): number => (x <= plein ? 1 : x >= nul ? 0 : (nul - x) / (nul - plein));

/**
 * L'écart au groupe qu'il prévoit à l'horizon pour une place (UF 5.5) : l'écart à la roue ; derrière un coureur qui décroche, plus ce vélo et le trou qu'il
 * laisse au groupe, ouvert à la vitesse où il le voit s'ouvrir.
 */
export function ecartAuGroupe(place: PlaceVue, p: Prevision): number {
  const d = place.decroche;
  return d ? p.ecartRoues_m + ABRI.longueurVelo_m + d.trou_m + d.ouverture_m_s * ENVIES.horizon_s : p.ecartRoues_m;
}

/**
 * Les maillons devant une place (UF 5.7) : les coureurs devant elle, dans son groupe (de proche en proche, sans trou d'une seconde ou plus), qui roulent
 * seuls sur leur ligne (personne à côté d'eux, lui compris s'il était à cette place). `x_m`, `y_m` : la place, par rapport à lui. Celui qui fait signe de
 * passer glisse le long de la file : il n'en est pas un maillon, et il n'est le voisin de personne.
 */
export function maillonsDevant(autres: readonly CroyanceAutre[], x_m: number, y_m: number, vitesse_m_s: number): number {
  const L = ABRI.longueurVelo_m;
  const { devant, seuls } = lignes(autres);
  const aCote = (a: CroyanceAutre): boolean => Math.abs(x_m - a.ecartDevant_m) < L
    && Math.abs(y_m - a.ecartLateral_m) >= PLACE.murMin_m && Math.abs(y_m - a.ecartLateral_m) <= PLACE.murMax_m;
  const trou_m = ENVIES.risque.trouGroupe_s * Math.max(vitesse_m_s, 3);
  let n = 0, prec = x_m;
  for (const a of devant) {
    if (a.ecartDevant_m <= x_m + L / 2) continue;
    if (a.ecartDevant_m - prec - L >= trou_m) break;
    prec = a.ecartDevant_m;
    if (seuls.has(a) && !aCote(a)) n++;
  }
  return n;
}

/** Ceux qu'il voit, de l'arrière vers l'avant, et ceux qui roulent seuls sur leur ligne (sans lui) : calculé une fois par ce qu'il voit. */
const lignesVues = new WeakMap<readonly CroyanceAutre[], { devant: CroyanceAutre[]; seuls: Set<CroyanceAutre> }>();
function lignes(autres: readonly CroyanceAutre[]): { devant: CroyanceAutre[]; seuls: Set<CroyanceAutre> } {
  let r = lignesVues.get(autres);
  if (r) return r;
  const L = ABRI.longueurVelo_m;
  const vus = autres.filter((a) => !a.signeDePasser);
  const seuls = new Set(vus.filter((a) => !vus.some((b) => Math.abs(b.ecartDevant_m - a.ecartDevant_m) < L
    && Math.abs(b.ecartLateral_m - a.ecartLateral_m) >= PLACE.murMin_m && Math.abs(b.ecartLateral_m - a.ecartLateral_m) <= PLACE.murMax_m)));
  r = { devant: [...vus].sort((a, b) => a.ecartDevant_m - b.ecartDevant_m), seuls };
  lignesVues.set(autres, r);
  return r;
}

/**
 * Le risque d'une place (UF 5.7) : la part de « rester dans le groupe » qu'il lui retire, selon ses maillons, tant qu'il a encore de la force pour remonter
 * (`force_ratio` : ce qu'il croit lui rester de sa force).
 */
export const risqueDe = (maillons_n: number): number => {
  const R = ENVIES.risque;
  return R.part_ratio * (1 - rampe(maillons_n, R.maillonsSansRisque_n, R.maillonsPlein_n));
};

/** Les envies de la Manœuvre : m'abriter, rester dans le groupe, suivre mon plan (UF 5.3) ; ménager ma force (UF 5.10). */
export function enviesManoeuvre(c: Croyances, s: Situation): Envie<ChoixManoeuvre>[] {
  const P = ENVIES.poids;
  const cache = new Map<ChoixManoeuvre, Prevision>();
  const prevu = (ch: ChoixManoeuvre): Prevision => {
    let p = cache.get(ch);
    if (!p) { p = prevoir(ch, s, c.soi.abriEstime_ratio, c.soi.vitesse_m_s); cache.set(ch, p); }
    return p;
  };
  // ce que lui coûte l'air, à la vitesse du coureur qu'il suivrait, sans abri (UF 5.7)
  const air_w = (v: number): number => puissanceNecessaire(v, s.pente_ratio, s.ventDeFace_m_s, s.ventDeTravers_m_s, 0)
    - puissanceNecessaire(v, s.pente_ratio, s.ventDeFace_m_s, s.ventDeTravers_m_s, 1);
  const risques = new Map<PlaceVue, number>();
  const risque = (p: PlaceVue): number => {
    let r = risques.get(p);
    if (r === undefined) {
      r = risqueDe(maillonsDevant(c.autres, p.ecartDevant_m, p.decalage_m - c.soi.decalage_m, c.soi.vitesse_m_s));
      risques.set(p, r);
    }
    return r;
  };
  return [
    // m'abriter : ce que la place lui épargne en watts (UF 5.7), rapporté à son seuil : son abri, moins ce que coûte d'y aller (UF 5.2) ; et d'autant moins
    // qu'il resterait loin de la roue (le sillage s'éteint en quelques mètres : sa longueur dans son idée de l'abri)
    {
      nom: "m'abriter", poids: P.abri, noter: (ch) => valeurPlace(ch.place, c.soi.decalage_m) * air_w(ch.devant.vitesse_m_s) / (ENVIES.abriPlein_ratio * s.seuil_w)
        * Math.exp(-Math.max(0, prevu(ch).ecartMoyen_m - ROUE.ecartVise_m) / ABRI.longueur_m),
    },
    // rester dans le groupe : garder le contact du groupe d'ici l'horizon ; derrière un coureur qui décroche (UF 5.5), c'est le groupe devant lui qui
    // compte : il en serait d'autant plus loin que le trou s'ouvre ; et, au fond d'une file, la moindre cassure devant lui l'en décrocherait (UF 5.7) ;
    // ce risque-là ne compte que tant qu'il est au contact : lâché, il n'est plus au fond de la file, il est derrière, et il veut d'abord y revenir
    {
      nom: 'rester dans le groupe', poids: P.groupe,
      noter: (ch) => rampe(ecartAuGroupe(ch.place, prevu(ch)), ENVIES.contactPlein_m, ENVIES.contactNul_m)
        * (1 - risque(ch.place) * rampe(ch.devant.ecartDevant_m - ABRI.longueurVelo_m, ENVIES.contactPlein_m, ENVIES.contactNul_m)),
    },
    // suivre mon plan : ne pas dépenser plus que prévu
    {
      nom: 'suivre mon plan', poids: P.plan, noter: (ch) => 1 - Math.min(1, Math.max(0, prevu(ch).puissance_w - s.plan_w) / s.seuil_w / ENVIES.excesPlanNul_ratio),
    },
    // ménager ma force (UF 5.10) : ce qu'il en laisserait, au prix qu'elle a pour lui : presque rien quand elle est pleine, beaucoup près de zéro, et plus
    // quand son plan en aura besoin plus loin
    {
      nom: 'ménager ma force', poids: P.force, noter: (ch) =>
        1 - Math.min(1, prixDeLaForce(s.force_ratio, s.force_ratio - prevu(ch).force_j / Math.max(1, s.forceMax_j), s.besoin_ratio) / PRIX_FORCE.nul),
    },
  ];
}

const meme = (a: ChoixManoeuvre, b: ChoixManoeuvre): boolean =>
  a.place.devant === b.place.devant && Math.abs(a.place.decalage_m - b.place.decalage_m) < PLACE.emprise_m && a.pousse_ratio === b.pousse_ratio;

const pc = (r: number): string => `${Math.round(r * 100)} %`;
const virgule = (x: number): string => x.toFixed(2).replace('.', ',');

/** Le choix en mots : où, et quel effort. */
function lisible(ch: ChoixManoeuvre, c: Croyances): string {
  const soi_m = c.soi.decalage_m;
  const axe_m = soi_m + ch.devant.ecartLateral_m;
  const ou = ch.place.longe ? `le long de la file, à côté de ${ch.place.longe}` : Math.abs(ch.place.decalage_m - axe_m) >= PLACE.memeCouloir_m
    ? `dans le creux derrière ${ch.devant.id} et son voisin`
    : `derrière ${ch.devant.id}`;
  const effort = ch.pousse_ratio === null ? 'à la puissance de mon plan' : `jusqu'à ${pc(ch.pousse_ratio)} de mon seuil`;
  const passe = ch.place.passe ? `, en passant ${ch.place.passe} qui décroche` : ch.place.decroche ? ` (il décroche)` : '';
  return `${ou}${passe}, ${effort}`;
}

const trace = (n: ChoixNote<ChoixManoeuvre>, c: Croyances): ChoixArbitre => ({
  choix: lisible(n.choix, c), notes: n.notes.map((x) => ({ nom: x.nom, poids_ratio: x.poids, note_ratio: x.note })), total_ratio: n.total,
});

/** Ce qu'il dit de son arbitrage : le choix, et, s'il renonce à mieux pour une envie, laquelle l'emporte et ce qu'il sacrifie. */
function raisonArbitrage(r: ChoixNote<ChoixManoeuvre>, autre: ChoixNote<ChoixManoeuvre> | null, s: Situation, c: Croyances): Raison {
  const groupe = r.notes.find((n) => n.nom === 'rester dans le groupe')?.note ?? 1;
  const pousse = r.choix.pousse_ratio !== null && plafondDe(r.choix, s) > s.plan_w + 1;
  const autreGroupe = autre?.notes.find((n) => n.nom === 'rester dans le groupe')?.note ?? 0;
  if (groupe < 0.5) {
    return {
      code: 'laisser_filer',
      explication: autre && autreGroupe > groupe + 0.2
        ? `Je laisse filer : pour garder la roue de ${r.choix.devant.id}, il faudrait un effort que je ne tiendrais pas (${lisible(autre.choix, c)}).`
        : `Je laisse filer : même en poussant, je ne garderais pas la roue de ${r.choix.devant.id}.`,
    };
  }
  if (r.choix.place.passe) {
    return {
      code: 'viser_le_groupe',
      explication: `${r.choix.place.passe} décroche : je le passe pour rester dans le groupe (${lisible(r.choix, c)}).`,
    };
  }
  if (pousse && groupe >= 0.5) {
    return { code: 'pousser_pour_rester', explication: `Je m'accorde ${pc(r.choix.pousse_ratio ?? 1)} de mon seuil pour ne pas perdre le groupe (${lisible(r.choix, c)}).` };
  }
  const notes = r.notes.map((n) => `${n.nom} ${virgule(n.note)}`).join(', ');
  return { code: 'ma_place', explication: `Je me mets ${lisible(r.choix, c)} : ${notes}.` };
}

export interface DecisionManoeuvre {
  readonly choix: ChoixManoeuvre | null;
  readonly place: PlaceChoisie | null;
  readonly arbitrage: Arbitrage | null;
  readonly raison: Raison | null;
  readonly puissanceMax_w: number;
}

/**
 * La Manœuvre décide (UF 5.3) : les places qu'il voit (sinon, la roue droit devant), chacune avec les efforts qu'il envisage ; les règles dures ont
 * déjà retiré les places prises ou barrées (Interpréter, UF 5.2) et son cadre borne l'effort ; « décider » arbitre m'abriter, rester dans le groupe et suivre
 * mon plan. `roue` : la roue qu'il aurait prise (sa place par défaut). Il ne se met pas derrière quelqu'un qui fait signe de passer.
 */
export function deciderManoeuvre(c: Croyances, precedente: PlaceChoisie | null, roue: CroyanceAutre, s: Situation): DecisionManoeuvre {
  const L = ABRI.longueurVelo_m;
  // les places le long de la file (UF 5.7) : seulement si la sienne est risquée, ou s'il y est déjà (dans son couloir) ; et pas plus loin qu'il n'en a
  // besoin : à côté de la tête de la file, il n'y a plus de risque, mais plus d'abri non plus (il y serait au vent)
  const risquee = risqueDe(maillonsDevant(c.autres, 0, 0, c.soi.vitesse_m_s)) > 0;
  // (une place à sa hauteur, qui ne le fait pas remonter, ne vaut que si elle l'abrite : sinon, il roulerait au vent à côté de la file)
  const utileDeRemonter = (p: PlaceVue): boolean =>
    (p.ecartDevant_m >= L || p.abri_ratio >= ENVIES.risque.abriACote_ratio)
    && (risquee || Math.abs(p.decalage_m - c.soi.decalage_m) < PLACE.longeLibre_m)
    && maillonsDevant(c.autres, p.ecartDevant_m, p.decalage_m - c.soi.decalage_m, c.soi.vitesse_m_s) > ENVIES.risque.maillonsSansRisque_n;
  const vues = c.places.filter((p) => !c.autres.some((a) => a.id === p.devant && a.signeDePasser) && (!p.longe || utileDeRemonter(p)));
  const places: PlaceVue[] = vues.length > 0 ? vues : [{
    decalage_m: c.soi.decalage_m + roue.ecartLateral_m, ecartDevant_m: roue.ecartDevant_m - L - ROUE.ecartVise_m, abri_ratio: c.soi.abriEstime_ratio, devant: roue.id,
  }];
  const efforts: (number | null)[] = [null, ...ENVIES.efforts_ratio];
  const choix: ChoixManoeuvre[] = [];
  for (const place of places) {
    const devant = c.autres.find((a) => a.id === place.devant);
    if (!devant) continue;
    for (const pousse_ratio of efforts) choix.push({ place, devant, pousse_ratio });
  }
  const prec = precedente && choix.length > 0
    ? { choix: { place: { ...precedente, ecartDevant_m: 0 }, devant: choix[0]?.devant as CroyanceAutre, pousse_ratio: precedente.pousse_ratio ?? null }, depuis_s: precedente.depuis_s }
    : null;
  const d = decider(choix, enviesManoeuvre(c, s), c.instant_s, prec, meme, ENVIES.stabilite);
  if (!d) return { choix: null, place: null, arbitrage: null, raison: null, puissanceMax_w: s.puissanceMax_w };
  const r = d.retenu.choix;
  const memePlace = precedente !== null && r.place.devant === precedente.devant && Math.abs(r.place.decalage_m - precedente.decalage_m) < PLACE.emprise_m;
  return {
    choix: r,
    place: { decalage_m: r.place.decalage_m, devant: r.place.devant, abri_ratio: r.place.abri_ratio, depuis_s: d.garde && precedente ? precedente.depuis_s : c.instant_s, pousse_ratio: r.pousse_ratio },
    arbitrage: { niveau: 'manoeuvre', retenu: trace(d.retenu, c), autre: d.autre ? trace(d.autre, c) : null, garde: d.garde || memePlace },
    raison: raisonArbitrage(d.retenu, d.autre, s, c),
    puissanceMax_w: plafondDe(r, s),
  };
}
