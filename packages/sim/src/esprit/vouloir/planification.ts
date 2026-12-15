import type { Croyances, Penchant, PlanEffort, ProfilConnu } from '../../contrats/index.ts';
import { ALEAS, EFFORT, PRIX_FORCE } from '../parametres.ts';

// Planifier son effort (UF 3.8). Il connaît le profil du parcours ; il choisit la puissance à donner sur chaque tronçon pour finir le plus vite
// qu'il peut avec ce qu'il lui reste. Tout est calculé avec SES croyances sur son corps et sa machine (`soi.seuilCru_w`, `EFFORT`), pas avec la vérité du monde.
//
// Le principe est physique : un joule rapporte des secondes là où la vitesse est basse (en côte, presque tout l'effort va contre la pente), et presque rien là où
// elle est haute (en descente, c'est l'air qui freine ; plafonnée, plus rien). Il met donc son énergie là où elle rapporte le plus.
//  - L'FORCE (courte, se recharge sous le seuil) lui permet de sortir du seuil. Rouler sous le seuil la recharge, et cela coûte peu là où pédaler rapporte peu.
//    Ce choix dépend de l'état de sa force tout au long du parcours : c'est une programmation dynamique sur son niveau de force (tronçon par tronçon, de
//    l'arrivée vers lui), qui minimise le temps restant. Elle en déduit, sans règle ajoutée, qu'il faut lisser l'effort sur une montée (le gain d'un watt
//    décroît quand on pousse plus fort), récupérer dans les descentes, et arriver la force vide (en garder ne rapporte rien).
//  - Le FOND (long, ne se recharge pas) a un prix λ (secondes par joule de fond) : nul sur une étape courte, ajusté pour dépenser ce qu'il a sur une longue.

/** La résistance qu'il croit devoir vaincre à la vitesse `v` (pente, roulement, air moins son abri), dans son modèle. */
function resistanceCrue_N(v: number, pente: number, ventDeFace_m_s: number, ventDeTravers_m_s: number, abri_ratio: number): number {
  // l'air : son avancement composé avec le vent (UF 5.2 ; sans vent, comme avant), comme la physique le compte (air apparent × sa part de face)
  const a = v + ventDeFace_m_s;
  return EFFORT.masse_kg * EFFORT.gravite_m_s2 * (pente + EFFORT.resistanceRoulement_ratio)
    + (1 - abri_ratio) * 0.5 * EFFORT.densiteAir_kg_m3 * EFFORT.surfaceAero_m2 * Math.hypot(a, ventDeTravers_m_s) * a;
}

/** La puissance (W) qu'il croit qu'il faut pour rouler à `v` (UF 5.3), avec l'abri `abri_ratio` ; jamais négative. */
export function puissanceNecessaire(v: number, pente: number, ventDeFace_m_s = 0, ventDeTravers_m_s = 0, abri_ratio = 0): number {
  return Math.max(0, v * resistanceCrue_N(v, pente, ventDeFace_m_s, ventDeTravers_m_s, abri_ratio));
}

/** Vitesse d'équilibre (m/s) à la puissance `p_w` sur une pente `pente` (m/m), dans son modèle, bornée par `vitesseMaxPlan_m_s` ; `abri_ratio` : l'air qu'il évite (UF 5.3). */
export function vitesseEquilibre(p_w: number, pente: number, ventDeFace_m_s = 0, ventDeTravers_m_s = 0, abri_ratio = 0): number {
  const force = (v: number): number => resistanceCrue_N(v, pente, ventDeFace_m_s, ventDeTravers_m_s, abri_ratio);
  // v·F(v) croît avec v (au-delà de la vitesse où F s'annule) : on cherche v tel que v·F(v) = p
  let lo = 0.5, hi: number = EFFORT.vitesseMaxPlan_m_s;
  if (hi * force(hi) <= p_w) return hi;
  if (lo * force(lo) >= p_w) return lo;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (mid * force(mid) < p_w) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Poids d'un joule à la puissance `p_w` pour un seuil `seuil_w` : (I / I_réf)^n, I plafonnée à 1 (au-delà, c'est la force qui encaisse). */
const poids = (p_w: number, seuil_w: number): number => Math.pow(Math.min(p_w / seuil_w, 1) / EFFORT.intensiteReference_ratio, EFFORT.exposant);

/** Nombre de tronçons que la table couvre : ceux du profil et de quoi suivre une arrivée crue plus loin que la vraie (du plat, au-delà du profil). */
const tronconsMax = (profil: ProfilConnu): number => Math.ceil(profil.pente_ratio.length * 1.5) + 10;

interface Table {
  /** Les puissances envisagées : de 0 à son seuil (les `nbSous` premières), puis au-dessus par pas de `pasSurpuissance_ratio` du seuil. */
  readonly nbP: number;
  readonly nbSous: number;
  readonly puissances: readonly number[];
  readonly tempsParM: Float64Array;
  readonly coutParM: Float64Array;
}
const tables = new WeakMap<ProfilConnu, Map<number, Table>>();

/** Pour chaque tronçon du profil et chaque puissance envisagée : le temps et le coût en fond par mètre. Calculé une fois par profil et par seuil cru. */
function tableDe(profil: ProfilConnu, seuil_w: number): Table {
  let parSeuil = tables.get(profil);
  if (!parSeuil) { parSeuil = new Map(); tables.set(profil, parSeuil); }
  const cle = Math.round(seuil_w * 4);
  const connue = parSeuil.get(cle);
  if (connue) return connue;
  const nbSous = Math.floor(seuil_w / EFFORT.pasPuissance_w) + 1;
  const puissances = Array.from({ length: nbSous }, (_, i) => Math.min(i * EFFORT.pasPuissance_w, seuil_w));
  puissances[nbSous - 1] = seuil_w;
  const nbSur = Math.round(EFFORT.surpuissanceMax_ratio / EFFORT.pasSurpuissance_ratio);
  for (let k = 1; k <= nbSur; k++) puissances.push(seuil_w * (1 + k * EFFORT.pasSurpuissance_ratio));
  const nbP = puissances.length;
  const n = tronconsMax(profil);
  const tempsParM = new Float64Array(n * nbP), coutParM = new Float64Array(n * nbP);
  for (let k = 0; k < n; k++) {
    const pente = k < profil.pente_ratio.length ? (profil.pente_ratio[k] as number) : 0;
    for (let j = 0; j < nbP; j++) {
      const p = puissances[j] as number;
      const v = vitesseEquilibre(p, pente);
      tempsParM[k * nbP + j] = 1 / v; coutParM[k * nbP + j] = p * poids(p, seuil_w) / v;
    }
  }
  const t: Table = { nbP, nbSous, puissances, tempsParM, coutParM };
  parSeuil.set(cle, t);
  return t;
}

/**
 * Ce qu'il sait d'avance d'une étape, pour un seuil, une force et une arrivée crue donnés (UF 3b.5) : pour chaque tronçon entier (repéré depuis le départ),
 * la durée, le coût en fond et l'effet sur la force de chaque puissance envisagée, et les puissances qui valent d'être essayées (une puissance qui ne fait pas
 * gagner de temps sur une plus basse coûte plus de fond et de force : elle n'est jamais meilleure). Et, pour chaque prix du fond déjà essayé, le temps
 * qu'il lui faudra de chaque tronçon à l'arrivée selon sa force (la programmation dynamique) : elle ne dépend pas de l'endroit où il est, il la reprend
 * d'un plan à l'autre et ne la prolonge que vers lui. Les résultats sont exactement ceux d'un calcul complet.
 */
interface Grille {
  readonly dernier: number; // indice (depuis le départ) du dernier tronçon, celui où il croit finir
  readonly duree: Float64Array; readonly fond: Float64Array; readonly effet: Float64Array; // [k·nbP + j], k depuis le départ
  readonly candidats: Int32Array; readonly nbCandidats: Int32Array; // [k·nbP + m] : les puissances utiles du tronçon k, dans l'ordre croissant
  rempliDepuis: number; // premier tronçon dont les lignes sont remplies
  readonly parPrix: Map<number, { calculeDepuis: number; readonly V: Float64Array }>;
}
const grilles = new WeakMap<ProfilConnu, Map<string, Grille>>();

/** Durée, coût en fond et effet sur la force de chaque puissance sur un tronçon de `longueur_m` (indice k depuis le départ), et ses puissances utiles. */
function remplirTroncon(
  table: Table, k: number, longueur_m: number, seuil: number, M: number,
  duree: Float64Array, fond: Float64Array, effet: Float64Array, candidats: Int32Array, nbCandidats: Int32Array, ligne: number,
): void {
  const { nbP, nbSous, puissances, tempsParM, coutParM } = table;
  let meilleure = Infinity, m = 0;
  for (let j = 0; j < nbP; j++) {
    const d = longueur_m * (tempsParM[k * nbP + j] as number), p = puissances[j] as number;
    duree[ligne * nbP + j] = d;
    fond[ligne * nbP + j] = longueur_m * (coutParM[k * nbP + j] as number);
    effet[ligne * nbP + j] = j >= nbSous ? (p - seuil) * d : Math.exp(-EFFORT.rendementRechargeForce_ratio * (seuil - p) * d / M);
    if (d < meilleure) { meilleure = d; candidats[ligne * nbP + m] = j; m++; }
  }
  nbCandidats[ligne] = m;
}

function grilleDe(profil: ProfilConnu, table: Table, seuil: number, M: number, fin: number, dernier: number, plancher_ratio: number): Grille {
  let parCle = grilles.get(profil);
  if (!parCle) { parCle = new Map(); grilles.set(profil, parCle); }
  const cle = `${seuil}|${M}|${fin}|${plancher_ratio}`;
  let g = parCle.get(cle);
  if (!g) {
    if (parCle.size >= EFFORT.grillesGardees_n) parCle.delete(parCle.keys().next().value as string);
    const n = (dernier + 1) * table.nbP;
    g = {
      dernier, duree: new Float64Array(n), fond: new Float64Array(n), effet: new Float64Array(n),
      candidats: new Int32Array(n), nbCandidats: new Int32Array(dernier + 1), rempliDepuis: dernier + 1, parPrix: new Map(),
    };
    parCle.set(cle, g);
  }
  return g;
}

/**
 * Remplit V[k·K + niveau] pour k de `depuis` à `jusqua` exclu (en descendant) : le temps qu'il lui faudra du tronçon k à l'arrivée avec sa force
 * à ce niveau, pour un prix du fond λ, à partir de la ligne k + 1. Fonction à part, sur des tableaux : c'est la boucle qui coûte.
 */
function lignesV(
  V: Float64Array, depuis: number, jusqua: number, K: number, nbP: number, nbSous: number, g: Grille,
  lambda: number, M: number, plancher: number, pasW: number,
): void {
  const { candidats, nbCandidats, duree, fond, effet } = g;
  const dernierNiv = K - 1, etendue = (M - plancher) / pasW;
  for (let k = depuis; k > jusqua; k--) {
    const nbC = nbCandidats[k] as number, ligne = k * nbP, suite = (k + 1) * K, ici = k * K, vPlein = V[suite + dernierNiv] as number;
    V.fill(Infinity, ici, ici + K);
    for (let m = 0; m < nbC; m++) {
      const j = candidats[ligne + m] as number, ef = effet[ligne + j] as number;
      const base = (duree[ligne + j] as number) + lambda * (fond[ligne + j] as number);
      // Sa force après le tronçon, en niveaux : x = a + b·niveau (au-dessus du seuil, elle baisse de l'effet ; en dessous, elle remonte vers le plein).
      let a: number, b: number, niv0 = 0;
      if (j >= nbSous) { a = -ef / pasW; b = 1; niv0 = Math.max(0, Math.ceil(-a - 1e-9 / pasW)); } // sous son plancher : il ne compte pas y descendre
      else { a = etendue * (1 - ef); b = ef; }
      for (let niv = niv0; niv < K; niv++) {
        const x = a + b * niv;
        let v: number;
        if (x >= dernierNiv) v = vPlein;
        else if (x <= 0) v = V[suite] as number;
        else { const i = x | 0, va = V[suite + i] as number; v = va + ((V[suite + i + 1] as number) - va) * (x - i); }
        const tot = base + v;
        if (tot < (V[ici + niv] as number)) V[ici + niv] = tot;
      }
    }
  }
}

/**
 * Le meilleur plan pour un prix du fond λ, une fois V connu : de tronçon en tronçon depuis sa force réelle `w0`, la puissance qui minimise
 * temps + λ·fond + V de la suite. `premierTroncon` : son tronçon entamé (calculé à part), les suivants viennent de la grille.
 */
function cheminDepuis(
  V: Float64Array, lambda: number, w0: number, premier: number, n: number, nbP: number, nbSous: number, K: number, M: number, plancher: number, pasW: number,
  premierTroncon: { duree: Float64Array; fond: Float64Array; effet: Float64Array; candidats: Int32Array; nb: number }, g: Grille,
): { choix: Int32Array; fond_j: number; temps_s: number } {
  const choix = new Int32Array(n), plancherBas = plancher - 1e-9, dernierNiv = K - 1;
  let w = w0, fond_j = 0, temps_s = 0;
  for (let i = 0; i < n; i++) {
    const k = premier + i, entame = i === 0;
    const duree = entame ? premierTroncon.duree : g.duree, fond = entame ? premierTroncon.fond : g.fond, effet = entame ? premierTroncon.effet : g.effet;
    const candidats = entame ? premierTroncon.candidats : g.candidats;
    const ligne = entame ? 0 : k * nbP, nbC = entame ? premierTroncon.nb : (g.nbCandidats[k] as number), suite = (k + 1) * K;
    let meilleur = Infinity, jm = 0;
    for (let m = 0; m < nbC; m++) {
      const j = candidats[ligne + m] as number, ef = effet[ligne + j] as number;
      const w2 = j >= nbSous ? w - ef : M - (M - w) * ef;
      if (j >= nbSous && w2 < plancherBas) continue; // sous son plancher, il ne peut que récupérer
      const x = (Math.max(w2, plancher) - plancher) / pasW;
      let v: number;
      if (x >= dernierNiv) v = V[suite + dernierNiv] as number;
      else { const a = Math.floor(x), va = V[suite + a] as number; v = va + ((V[suite + a + 1] as number) - va) * (x - a); }
      const tot = (duree[ligne + j] as number) + lambda * (fond[ligne + j] as number) + v;
      if (tot < meilleur) { meilleur = tot; jm = j; } // à égalité, la puissance la plus basse (ex. : descente à vitesse plafonnée)
    }
    choix[i] = jm;
    const ef = effet[ligne + jm] as number;
    w = jm >= nbSous ? w - ef : M - (M - w) * ef;
    fond_j += fond[ligne + jm] as number; temps_s += duree[ligne + jm] as number;
  }
  return { choix, fond_j, temps_s };
}

/**
 * Son plan d'effort pour le reste de l'étape, ou null s'il ne sait rien du parcours.
 * Il part de ce qu'il ressent (fond, force) et de où il se croit. `precedent` : son plan d'avant, dont il reprend le prix du fond comme point de départ.
 */
export function planifier(c: Croyances, precedent: PlanEffort | null = null, garde_ratio = 0): PlanEffort | null {
  const profil = c.resteAParcourir.profil;
  if (!profil) return null;
  const pas = profil.pas_m, s = c.resteAParcourir.position_m, fin = c.resteAParcourir.finCrue_m;
  if (fin - s < 1) return null;
  const seuil = c.soi.seuilCru_w, M = c.soi.forceMaxCru_j;
  const table = tableDe(profil, seuil);
  const { nbP, nbSous, puissances } = table;
  const premier = Math.floor(s / pas);
  // Le dernier tronçon : celui où il croit finir (au-delà du profil, du plat ; la table en couvre assez).
  let dernier = premier;
  while ((dernier + 1) * pas < fin && dernier + 1 < tronconsMax(profil)) dernier++;
  const n = dernier - premier + 1; // nombre de tronçons du plan
  const longueur = (k: number): number => Math.max(0, Math.min((k + 1) * pas, fin) - Math.max(k * pas, k === premier ? s : 0));

  // Les tronçons entiers (après le sien) : repris de sa grille, remplis vers lui si besoin.
  // (UF 6.20 : `garde_ratio`, la part de sa force qu'il garde pour ce qui compte : son plan n'y touche pas)
  const plancher_ratio = Math.max(EFFORT.plancherForce_ratio, garde_ratio);
  const g = grilleDe(profil, table, seuil, M, fin, dernier, plancher_ratio);
  for (let k = Math.min(g.rempliDepuis, dernier + 1) - 1; k > premier; k--) {
    remplirTroncon(table, k, longueur(k), seuil, M, g.duree, g.fond, g.effet, g.candidats, g.nbCandidats, k);
  }
  g.rempliDepuis = Math.min(g.rempliDepuis, premier + 1);
  // Le sien, entamé : calculé à part.
  const d0 = new Float64Array(nbP), f0 = new Float64Array(nbP), e0 = new Float64Array(nbP), c0 = new Int32Array(nbP), nb0 = new Int32Array(1);
  remplirTroncon(table, premier, longueur(premier), seuil, M, d0, f0, e0, c0, nb0, 0);
  const duree = (k: number, j: number): number => (k === premier ? d0[j] : g.duree[k * nbP + j]) as number;
  const fondDe = (k: number, j: number): number => (k === premier ? f0[j] : g.fond[k * nbP + j]) as number;

  // Niveaux de force de la programmation dynamique : de son plancher à plein.
  const K = EFFORT.niveauxForce_n;
  const plancher = plancher_ratio * M, pasW = (M - plancher) / (K - 1);
  /**
   * V[k·K + niveau] : le temps qu'il lui faudra du tronçon k (depuis le départ) à l'arrivée, avec la force à ce niveau, pour un prix du fond λ ;
   * 0 après le dernier tronçon. Seuls les tronçons entiers servent : il les reprend de sa grille et ne calcule que ceux qui manquent, de l'arrivée vers lui.
   */
  const tableauV = (lambda: number): Float64Array => {
    let e = g.parPrix.get(lambda);
    if (!e) {
      if (g.parPrix.size >= EFFORT.prixGardes_n) g.parPrix.delete(g.parPrix.keys().next().value as number);
      e = { calculeDepuis: dernier + 1, V: new Float64Array((dernier + 2) * K) };
      g.parPrix.set(lambda, e);
    }
    lignesV(e.V, e.calculeDepuis - 1, premier, K, nbP, nbSous, g, lambda, M, plancher, pasW);
    e.calculeDepuis = Math.min(e.calculeDepuis, premier + 1);
    return e.V;
  };

  /** Le meilleur plan pour un prix du fond λ (s/J) : la programmation dynamique (reprise ou complétée), puis le chemin depuis sa force réelle. */
  const optimiser = (lambda: number): { choix: Int32Array; fond_j: number; temps_s: number } =>
    cheminDepuis(tableauV(lambda), lambda, Math.max(0, c.soi.forceEstimee_ratio) * M, premier, n, nbP, nbSous, K, M, plancher, pasW,
      { duree: d0, fond: f0, effet: e0, candidats: c0, nb: nb0[0] as number }, g);

  /** Première idée du prix du fond, vite trouvée : celui qui ferait dépenser le budget sans sortir du seuil et sans penser à la force (dichotomie, sans programmation dynamique). */
  const prixDuFondSousLeSeuil = (budget_j: number): number => {
    const depense = (lambda: number): number => {
      let total = 0;
      for (let k = premier; k <= dernier; k++) {
        let meilleur = Infinity, f = 0;
        for (let j = 0; j < nbSous; j++) {
          const x = duree(k, j) + lambda * fondDe(k, j);
          if (x < meilleur) { meilleur = x; f = fondDe(k, j); }
        }
        total += f;
      }
      return total;
    };
    if (depense(0) <= budget_j) return 0;
    let bas = 1e-9, haut = 1;
    while (depense(haut) > budget_j && haut < 1e6) haut *= 4;
    for (let k = 0; k < 40; k++) { const mil = Math.sqrt(bas * haut); if (depense(mil) > budget_j) bas = mil; else haut = mil; }
    return haut;
  };

  // Le prix du fond : celui qui fait dépenser ce qu'il a (à `toleranceFond_ratio` près ; le plan est refait toutes les 30 s, ce qui corrige le reste).
  const budget = Math.max(0, c.soi.fondEstime_ratio - EFFORT.margeFondArrivee_ratio) * c.soi.fondMaxCru_j;
  const tol = EFFORT.toleranceFond_ratio * Math.max(budget, 1);
  // Il ne raisonne que sur des prix « ronds » : une échelle géométrique (pas de `pasPrixFond_ratio`) à partir de `prixFondMini_s_par_j`, et 0.
  // D'un plan à l'autre, son prix ne bouge que d'un ou deux crans : le calcul de ces prix-là est déjà fait (UF 3b.5).
  const lnPas = Math.log(1 + EFFORT.pasPrixFond_ratio);
  const prixDe = (i: number): number => (i <= 0 ? 0 : EFFORT.prixFondMini_s_par_j * Math.exp((i - 1) * lnPas));
  const cranDe = (lambda: number): number => (lambda < EFFORT.prixFondMini_s_par_j ? 0 : 1 + Math.round(Math.log(lambda / EFFORT.prixFondMini_s_par_j) / lnPas));
  const tropCher = (x: { fond_j: number }): boolean => x.fond_j > budget + tol;
  const juste = (x: { fond_j: number }): boolean => Math.abs(x.fond_j - budget) <= tol;
  let cran = cranDe(precedent?.prixDuFond_ratio ?? prixDuFondSousLeSeuil(budget));
  let r = optimiser(prixDe(cran)), appels = 1;
  if (tropCher(r) || (cran > 0 && !juste(r))) {
    // encadrer son prix en s'éloignant d'un cran, puis 2, 4…, puis le resserrer par dichotomie, en au plus `appelsPrixFond_n` optimisations ;
    // `haut` : le plus petit prix essayé qui ne fait pas dépenser trop, `bas` : le plus grand qui fait dépenser trop (-1 : aucun)
    let bas: number, haut: number, rHaut = r;
    if (tropCher(r)) {
      bas = cran; haut = cran;
      for (let saut = 1; ; saut *= 2) {
        haut = bas + saut; rHaut = optimiser(prixDe(haut)); appels++;
        if (!tropCher(rHaut) || appels >= EFFORT.appelsPrixFond_n) break;
        bas = haut;
      }
    } else {
      bas = -1; haut = cran;
      for (let saut = 1; haut > 0 && appels < EFFORT.appelsPrixFond_n; saut *= 2) {
        const essai = Math.max(0, haut - saut), re = optimiser(prixDe(essai)); appels++;
        if (tropCher(re)) { bas = essai; break; }
        haut = essai; rHaut = re;
        if (juste(re)) break;
      }
    }
    while (appels < EFFORT.appelsPrixFond_n && !juste(rHaut) && haut - bas > 1 && bas >= 0) {
      const mil = (bas + haut) >> 1, rm = optimiser(prixDe(mil)); appels++;
      if (tropCher(rm)) bas = mil; else { haut = mil; rHaut = rm; }
    }
    cran = haut; r = rHaut;
  }
  const lambda = prixDe(cran);

  const puissance_w = Array.from(r.choix, (j) => puissances[j] as number);
  const vitesse_m_s = Array.from(r.choix, (j, i) => longueur(premier + i) / duree(premier + i, j));
  return {
    planifieA_s: c.instant_s, pas_m: profil.pas_m, premierTroncon_n: premier, depart_m: c.resteAParcourir.position_m, fin_m: c.resteAParcourir.finCrue_m,
    puissance_w, vitesse_m_s, tempsRestant_s: r.temps_s, fondADepenser_j: r.fond_j, prixDuFond_ratio: lambda,
  };
}

/** Son effort n'est pas d'une régularité parfaite : un facteur lent autour de 1, propre à lui (tantôt un peu trop fort, tantôt un peu trop faible). */
export function irregularite(instant_s: number, penchant: Penchant): number {
  const lente = Math.sin((2 * Math.PI * instant_s) / ALEAS.periodeEffortLente_s + penchant.phaseEffortLente_rad);
  const rapide = Math.sin((2 * Math.PI * instant_s) / ALEAS.periodeEffortRapide_s + penchant.phaseEffortRapide_rad);
  return 1 + penchant.irregularite_ratio * ((1 - ALEAS.partEffortRapide) * lente + ALEAS.partEffortRapide * rapide);
}

/**
 * La puissance que le plan prévoit à `position_m`, adoucie entre le milieu d'un tronçon et celui du suivant (pas de marche d'escalier).
 * Au-delà de la fin du plan (arrivée crue dépassée) : la dernière valeur.
 */
export function puissancePlanifiee(plan: PlanEffort, position_m: number): number {
  const u = position_m / plan.pas_m - 0.5 - plan.premierTroncon_n;
  const n = plan.puissance_w.length;
  if (n === 0) return 0;
  const i = Math.floor(u), f = u - i;
  const a = plan.puissance_w[Math.min(Math.max(i, 0), n - 1)] as number;
  const b = plan.puissance_w[Math.min(Math.max(i + 1, 0), n - 1)] as number;
  return a + (b - a) * Math.min(Math.max(f, 0), 1);
}

/** La puissance planifiée la plus haute sur les `devant_m` mètres qui viennent. */
export function puissanceMaxDevant(plan: PlanEffort, position_m: number, devant_m: number): number {
  let m = 0;
  const k0 = Math.floor(position_m / plan.pas_m) - plan.premierTroncon_n;
  const k1 = Math.floor((position_m + devant_m) / plan.pas_m) - plan.premierTroncon_n;
  for (let k = Math.max(k0, 0); k <= Math.min(k1, plan.puissance_w.length - 1); k++) m = Math.max(m, plan.puissance_w[k] as number);
  return Math.max(m, puissancePlanifiee(plan, position_m));
}

/** La vitesse que le plan prévoit à `position_m` (la valeur du tronçon). */
export function vitessePlanifiee(plan: PlanEffort, position_m: number): number {
  const n = plan.vitesse_m_s.length;
  if (n === 0) return 0;
  const k = Math.min(Math.max(Math.floor(position_m / plan.pas_m) - plan.premierTroncon_n, 0), n - 1);
  return plan.vitesse_m_s[k] as number;
}

/**
 * Le besoin de force de son plan devant lui (UF 5.10) : ce que le plan prévoit de dépenser au-dessus de son seuil, chaque joule pesé par
 * exp(−t / `PRIX_FORCE.besoinTemps_s`) (t : le temps qu'il compte mettre pour y arriver), rapporté à sa force. 0 : son plan ne sort pas du seuil d'ici là.
 */
export function besoinDeForce(plan: PlanEffort, position_m: number, seuil_w: number, forceMax_j: number): number {
  if (forceMax_j <= 0) return 0;
  const tau = PRIX_FORCE.besoinTemps_s;
  let t = 0, besoin_j = 0;
  const k0 = Math.max(0, Math.floor(position_m / plan.pas_m) - plan.premierTroncon_n);
  for (let k = k0; k < plan.puissance_w.length && t < 5 * tau; k++) {
    const p = plan.puissance_w[k] as number;
    const d = plan.pas_m / Math.max(plan.vitesse_m_s[k] as number, 0.5);
    if (p > seuil_w) besoin_j += (p - seuil_w) * d * Math.exp(-t / tau);
    t += d;
  }
  return besoin_j / forceMax_j;
}

/** Le prix d'entamer sa force de `f0` à `f1` (en part de sa force, UF 5.10), avec le besoin de son plan. 0 s'il n'en entame pas. */
export function prixDeLaForce(f0: number, f1: number, besoin_ratio: number): number {
  const a = Math.min(1, Math.max(0, f0)), b = Math.min(a, Math.max(0, f1));
  const n = PRIX_FORCE.exposant;
  return (1 + PRIX_FORCE.besoinPoids * Math.min(PRIX_FORCE.besoinMax, Math.max(0, besoin_ratio))) * ((1 - b) ** n - (1 - a) ** n);
}
