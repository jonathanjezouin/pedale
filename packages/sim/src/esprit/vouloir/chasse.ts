// La roue qu'il prend ou chasse hors de son groupe (UF 4.4, 5.3, 5.5, 5.6) et l'effort qu'il s'accorde pour la tenir : la brique « décider » arbitre ses envies.
// Dans son groupe, c'est le balancier qui décide (UF 5.11, `balancier.ts`). Tout vient de ce qu'il CROIT (`croyances.autres`, son idée de l'effort), jamais du monde.
import type { Arbitrage, ChoixArbitre, Chasse, CroyanceAutre, Croyances, Raison } from '../../contrats/index.ts';
import { ABRI, EFFORT, ENVIES, PLACE, PRIX_FORCE, ROUE } from '../parametres.ts';
import { decider, type ChoixNote, type Envie } from './decider.ts';
import { prixDeLaForce, puissanceNecessaire } from './planification.ts';

/** Ce qu'il sait de lui pour prévoir : son seuil, la puissance de son plan ici, la pente, le vent, ce qu'il lui reste de force, la puissance que son cadre lui permet. */
export interface Situation {
  readonly seuil_w: number;
  readonly plan_w: number;
  readonly pente_ratio: number;
  readonly ventDeFace_m_s: number;
  readonly ventDeTravers_m_s: number;
  /** La force qu'il peut encore entamer (au-dessus de son plancher). */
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

/** Ce que lui coûte l'air à cette vitesse, sans abri (UF 5.7) : c'est ce que l'abri peut lui épargner. */
export const air_w = (v_m_s: number, s: Situation): number =>
  puissanceNecessaire(v_m_s, s.pente_ratio, s.ventDeFace_m_s, s.ventDeTravers_m_s, 0) - puissanceNecessaire(v_m_s, s.pente_ratio, s.ventDeFace_m_s, s.ventDeTravers_m_s, 1);

/** Ménager ma force (UF 5.10) : ce qu'il laisserait de sa force, au prix qu'elle a pour lui ; 1 : rien, 0 : trop cher. */
export const noteForce = (force_j: number, s: Situation): number =>
  1 - Math.min(1, prixDeLaForce(s.force_ratio, s.force_ratio - force_j / Math.max(1, s.forceMax_j), s.besoin_ratio) / PRIX_FORCE.nul);

export const rampe = (x: number, plein: number, nul: number): number => (x <= plein ? 1 : x >= nul ? 0 : (nul - x) / (nul - plein));

/** Écart entre roues avec un coureur qu'il voit devant lui (milieu de vélo à milieu de vélo, moins une longueur de vélo). */
const ecartRoues_m = (a: CroyanceAutre): number => a.ecartDevant_m - ABRI.longueurVelo_m;

/** Le coureur devant `a` : le plus proche devant lui, à moins d'un rang de côté, à portée de vue ; pas un coureur qui fait signe de passer (null : personne). */
export function devantDe(autres: readonly CroyanceAutre[], a: CroyanceAutre): CroyanceAutre | null {
  let b: CroyanceAutre | null = null;
  for (const x of autres) {
    if (x === a || x.signeDePasser || x.ecartDevant_m <= a.ecartDevant_m || Math.abs(x.ecartLateral_m - a.ecartLateral_m) > PLACE.murMax_m) continue;
    if (!b || x.ecartDevant_m < b.ecartDevant_m) b = x;
  }
  return b && b.ecartDevant_m - a.ecartDevant_m - ABRI.longueurVelo_m <= PLACE.portee_m ? b : null;
}

/** Un coureur qui décroche (UF 5.5) : le trou qu'il laisse au coureur devant lui, et à quelle vitesse il s'ouvre. */
export interface Decrochage {
  readonly trou_m: number;
  readonly ouverture_m_s: number;
}

/**
 * Il voit `a` décrocher (UF 5.5) : `a` laisse plus de `trouDecroche_m` entre les roues au coureur devant lui et le voit s'éloigner ; ce trou fait encore
 * moins de `trouRefermable_s` à la vitesse de `a` (au-delà, c'est un vrai trou, UF 5.6). Celui qui fait signe de passer ne décroche pas.
 */
export function decrochage(autres: readonly CroyanceAutre[], a: CroyanceAutre): Decrochage | null {
  if (a.signeDePasser) return null;
  const g = devantDe(autres, a);
  if (!g) return null;
  const trou_m = g.ecartDevant_m - a.ecartDevant_m - ABRI.longueurVelo_m;
  // le trou s'ouvre à cette vitesse en moyenne les prochaines secondes, s'ils gardent l'accélération qu'il leur voit : celui qui accélère pour refermer ne décroche pas
  const ouverture_m_s = g.vitesse_m_s - a.vitesse_m_s + (g.acceleration_m_s2 - a.acceleration_m_s2) * PLACE.ouvertureVue_s / 2;
  if (trou_m < PLACE.trouDecroche_m || ouverture_m_s < PLACE.ouvertureDecroche_m_s || trou_m > PLACE.trouRefermable_s * Math.max(1, a.vitesse_m_s)) return null;
  return { trou_m, ouverture_m_s };
}

/** Un choix de chasse : la roue, et l'effort qu'il s'accorde pour la prendre (une part de son seuil ; null : la puissance de son plan). */
export interface ChoixChasse {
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

/** La puissance qu'il s'accorde pour un choix : la part de son seuil, jamais moins que son plan, jamais plus que son cadre. */
export const plafondDe = (ch: ChoixChasse, s: Situation): number =>
  Math.min(s.puissanceMax_w, ch.pousse_ratio === null ? s.plan_w : Math.max(s.plan_w, ch.pousse_ratio * s.seuil_w));

/**
 * Ce qu'il prévoit d'ici l'horizon (`ENVIES.horizon_s`), dans son modèle, seconde par seconde : il vise la vitesse de la roue, plus de quoi refermer l'écart
 * (comme Agir), avec au plus la puissance qu'il s'accorde ; au-dessus de son seuil, sur sa force, tant qu'elle dure, puis à son seuil. La roue garde
 * l'accélération qu'il lui voit quelques secondes. Loin de la roue, il n'a que l'abri qu'il a ; près d'elle, celui qu'il croit trouver dans une roue.
 */
export function prevoir(ch: ChoixChasse, s: Situation, autres: readonly CroyanceAutre[], abriIci_ratio: number, vitesse_m_s: number): Prevision {
  // l'horizon (UF 5.6) : au moins `horizon_s` ; s'il lui faut du temps pour recoller, jusqu'à `apresContact_s` après ; jamais plus de `horizonMax_s`
  let H: number = ENVIES.horizon_s;
  const dt = 1;
  const plafond_w = plafondDe(ch, s);
  const abriRoue_ratio = Math.max(abriIci_ratio, ABRI.base_ratio * Math.exp(-ROUE.ecartVise_m / ABRI.longueur_m));
  const aRoue = Math.max(-ROUE.decelerationMax_m_s2, Math.min(ROUE.accelerationMax_m_s2, ch.devant.acceleration_m_s2));
  let e = ecartRoues_m(ch.devant);
  let v = vitesse_m_s, vRoue = ch.devant.vitesse_m_s, reste_j = s.force_j, energie_j = 0, somme_m = 0;
  // la roue qui remonte sur le coureur devant elle (UF 5.5) ne roulera pas longtemps plus vite que lui ; et une roue qui le rattrape se cale sur lui une fois recollée (UF 5.6)
  const lui = devantDe(autres, ch.devant);
  const aLui = lui ? Math.max(-ROUE.decelerationMax_m_s2, Math.min(ROUE.accelerationMax_m_s2, lui.acceleration_m_s2)) : 0;
  let vLui = lui?.vitesse_m_s ?? Infinity;
  let trouLui_m = lui ? lui.ecartDevant_m - ch.devant.ecartDevant_m - ABRI.longueurVelo_m : Infinity;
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
    const abri = exces > 3 ? abriIci_ratio : abriRoue_ratio;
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

/**
 * L'écart au groupe qu'il prévoit à l'horizon (UF 5.5) : l'écart à la roue ; derrière un coureur qui décroche, plus ce vélo et le trou qu'il laisse au
 * groupe, ouvert à la vitesse où il le voit s'ouvrir.
 */
export function ecartAuGroupe(d: Decrochage | null, ecartRoues_m_: number, horizon_s: number = ENVIES.horizon_s): number {
  return d ? ecartRoues_m_ + ABRI.longueurVelo_m + d.trou_m + d.ouverture_m_s * horizon_s : ecartRoues_m_;
}

/** Les envies de la chasse : m'abriter, rester dans le groupe, suivre mon plan (UF 5.3) ; ménager ma force (UF 5.10). */
export function enviesChasse(c: Croyances, s: Situation): Envie<ChoixChasse>[] {
  const P = ENVIES.poids;
  const cache = new Map<ChoixChasse, Prevision>();
  const prevu = (ch: ChoixChasse): Prevision => {
    let p = cache.get(ch);
    if (!p) { p = prevoir(ch, s, c.autres, c.soi.abriEstime_ratio, c.soi.vitesse_m_s); cache.set(ch, p); }
    return p;
  };
  const decroche = new Map<CroyanceAutre, Decrochage | null>();
  const dec = (a: CroyanceAutre): Decrochage | null => {
    if (!decroche.has(a)) decroche.set(a, decrochage(c.autres, a));
    return decroche.get(a) ?? null;
  };
  const abriRoue_ratio = Math.max(c.soi.abriEstime_ratio, ABRI.base_ratio * Math.exp(-ROUE.ecartVise_m / ABRI.longueur_m));
  return [
    // m'abriter : ce que la roue lui épargne en watts (UF 5.7), rapporté à son seuil ; d'autant moins qu'il resterait loin d'elle
    {
      nom: "m'abriter", poids: P.abri, noter: (ch) => abriRoue_ratio * air_w(ch.devant.vitesse_m_s, s) / (ENVIES.abriPlein_ratio * s.seuil_w)
        * Math.exp(-Math.max(0, prevu(ch).ecartMoyen_m - ROUE.ecartVise_m) / ABRI.longueur_m),
    },
    // rester dans le groupe : garder le contact d'ici l'horizon ; derrière un coureur qui décroche (UF 5.5), c'est le groupe devant lui qui compte
    { nom: 'rester dans le groupe', poids: P.groupe, noter: (ch) => rampe(ecartAuGroupe(dec(ch.devant), prevu(ch).ecartRoues_m), ENVIES.contactPlein_m, ENVIES.contactNul_m) },
    // suivre mon plan : ne pas dépenser plus que prévu
    { nom: 'suivre mon plan', poids: P.plan, noter: (ch) => 1 - Math.min(1, Math.max(0, prevu(ch).puissance_w - s.plan_w) / s.seuil_w / ENVIES.excesPlanNul_ratio) },
    // ménager ma force (UF 5.10)
    { nom: 'ménager ma force', poids: P.force, noter: (ch) => noteForce(prevu(ch).force_j, s) },
  ];
}

const pc = (r: number): string => `${Math.round(r * 100)} %`;
const virgule = (x: number): string => x.toFixed(2).replace('.', ',');

/** Le choix en mots : quelle roue, quel effort. */
function lisible(ch: ChoixChasse): string {
  return `derrière ${ch.devant.id}, ${ch.pousse_ratio === null ? 'à la puissance de mon plan' : `jusqu'à ${pc(ch.pousse_ratio)} de mon seuil`}`;
}

export const trace = <C>(n: ChoixNote<C>, lisible_: (c: C) => string): ChoixArbitre => ({
  choix: lisible_(n.choix), notes: n.notes.map((x) => ({ nom: x.nom, poids_ratio: x.poids, note_ratio: x.note })), total_ratio: n.total,
});

/** Ce qu'il dit de son arbitrage : il laisse filer, il pousse pour rester, ou il tient la roue. */
function raisonArbitrage(r: ChoixNote<ChoixChasse>, autre: ChoixNote<ChoixChasse> | null, s: Situation): Raison {
  const groupe = r.notes.find((n) => n.nom === 'rester dans le groupe')?.note ?? 1;
  const pousse = r.choix.pousse_ratio !== null && plafondDe(r.choix, s) > s.plan_w + 1;
  const autreGroupe = autre?.notes.find((n) => n.nom === 'rester dans le groupe')?.note ?? 0;
  if (groupe < 0.5) {
    return {
      code: 'laisser_filer',
      explication: autre && autreGroupe > groupe + 0.2
        ? `Je laisse filer : pour garder la roue de ${r.choix.devant.id}, il faudrait un effort que je ne tiendrais pas (${lisible(autre.choix)}).`
        : `Je laisse filer : même en poussant, je ne garderais pas la roue de ${r.choix.devant.id}.`,
    };
  }
  if (pousse) return { code: 'pousser_pour_rester', explication: `Je m'accorde ${pc(r.choix.pousse_ratio ?? 1)} de mon seuil pour ne pas perdre le groupe (${lisible(r.choix)}).` };
  const notes = r.notes.map((n) => `${n.nom} ${virgule(n.note)}`).join(', ');
  return { code: 'ma_roue', explication: `Je me mets ${lisible(r.choix)} : ${notes}.` };
}

export interface DecisionChasse {
  readonly choix: ChoixChasse | null;
  readonly chasse: Chasse | null;
  readonly arbitrage: Arbitrage | null;
  readonly raison: Raison | null;
  readonly puissanceMax_w: number;
}

/**
 * La chasse décide (UF 5.3, 5.6) : la roue qu'il prendrait, avec les efforts qu'il envisage ; son cadre borne l'effort ; « décider » arbitre m'abriter,
 * rester dans le groupe, suivre mon plan et ménager ma force.
 */
export function deciderChasse(c: Croyances, precedente: Chasse | null, roue: CroyanceAutre, s: Situation): DecisionChasse {
  const choix: ChoixChasse[] = [null, ...ENVIES.efforts_ratio].map((pousse_ratio) => ({ devant: roue, pousse_ratio }));
  const prec = precedente && precedente.devant === roue.id ? { choix: { devant: roue, pousse_ratio: precedente.pousse_ratio }, depuis_s: precedente.depuis_s } : null;
  const d = decider(choix, enviesChasse(c, s), c.instant_s, prec, (a, b) => a.pousse_ratio === b.pousse_ratio, ENVIES.stabilite);
  if (!d) return { choix: null, chasse: null, arbitrage: null, raison: null, puissanceMax_w: s.puissanceMax_w };
  const r = d.retenu.choix;
  return {
    choix: r,
    chasse: { devant: roue.id, pousse_ratio: r.pousse_ratio, depuis_s: d.garde && precedente ? precedente.depuis_s : c.instant_s },
    arbitrage: { niveau: 'manoeuvre', retenu: trace(d.retenu, lisible), autre: d.autre ? trace(d.autre, lisible) : null, garde: d.garde },
    raison: raisonArbitrage(d.retenu, d.autre, s),
    puissanceMax_w: plafondDe(r, s),
  };
}
