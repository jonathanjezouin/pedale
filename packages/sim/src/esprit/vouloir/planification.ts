import type { Croyances, Penchant, PlanEffort, ProfilConnu } from '../../contrats/index.ts';
import { ALEAS, EFFORT } from '../parametres.ts';

// Planifier son effort (UF 3.8). Il connaît le profil du parcours ; il choisit la puissance à donner sur chaque tronçon pour finir le plus vite
// qu'il peut avec ce qu'il lui reste. Tout est calculé avec SES croyances sur son corps et sa machine (`soi.seuilCru_w`, `EFFORT`), pas avec la vérité du monde :
// chaque coureur s'estime à sa façon (voir `ALEAS`), c'est ce qui fait que l'un se crame et que l'autre finit frais.
//
// Deux réserves, deux leviers :
//  - Le FOND (long, ne se recharge pas) fixe ce qu'il peut donner EN DESSOUS de son seuil. Pour chaque tronçon, plus de puissance fait gagner du temps mais coûte du fond
//    (un joule pèse plus cher à haute intensité). On cherche le « prix du fond » λ tel qu'en choisissant sur chaque tronçon la puissance qui minimise temps + λ·fond, la dépense
//    totale est celle dont il dispose. Si le fond ne le contraint pas (étape courte), λ = 0 et il roule à son seuil partout.
//  - L'EXPLOSION (courte, se recharge sous le seuil) lui permet de SORTIR du seuil. Elle rapporte le plus là où un watt de plus fait gagner le plus de temps (en côte, à vitesse basse).
//    Il la dépense par ordre de rentabilité, en simulant sa recharge le long du plan : il ne la dépense que si elle ne lui manque pas plus loin, et il n'en laisse pas à l'arrivée.

/** Vitesse d'équilibre (m/s) à la puissance `p_w` sur une pente `pente` (m/m), dans son modèle, bornée par `vitesseMaxPlan_m_s`. */
export function vitesseEquilibre(p_w: number, pente: number): number {
  const poids = EFFORT.masse_kg * EFFORT.gravite_m_s2;
  const force = (v: number): number => poids * (pente + EFFORT.resistanceRoulement_ratio) + 0.5 * EFFORT.densiteAir_kg_m3 * EFFORT.surfaceAero_m2 * v * v;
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

/** Poids d'un joule à la puissance `p_w` pour un seuil `seuil_w` : (I / I_réf)^n, I plafonnée à 1 (au-delà, c'est l'explosion qui encaisse). */
const poids = (p_w: number, seuil_w: number): number => Math.pow(Math.min(p_w / seuil_w, 1) / EFFORT.intensiteReference_ratio, EFFORT.exposant);

/** Nombre de tronçons que la table couvre : ceux du profil et de quoi suivre une arrivée crue plus loin que la vraie (du plat, au-delà du profil). */
const tronconsMax = (profil: ProfilConnu): number => Math.ceil(profil.pente_ratio.length * 1.5) + 10;

interface Table {
  readonly nbP: number;
  readonly puissances: readonly number[];
  readonly vit: Float64Array;
  readonly tempsParM: Float64Array;
  readonly coutParM: Float64Array;
  /** Vitesse de chaque tronçon à son seuil plus la surpuissance maximale. */
  readonly vitSurpuissance: Float64Array;
}
const tables = new WeakMap<ProfilConnu, Map<number, Table>>();

/** Pour chaque tronçon du profil et chaque puissance envisagée : la vitesse, le temps et le coût en fond par mètre. Calculé une fois par profil et par seuil cru. */
function tableDe(profil: ProfilConnu, seuil_w: number): Table {
  let parSeuil = tables.get(profil);
  if (!parSeuil) { parSeuil = new Map(); tables.set(profil, parSeuil); }
  const cle = Math.round(seuil_w * 4);
  const connue = parSeuil.get(cle);
  if (connue) return connue;
  const nbP = Math.floor(seuil_w / EFFORT.pasPuissance_w) + 1;
  const puissances = Array.from({ length: nbP }, (_, i) => Math.min(i * EFFORT.pasPuissance_w, seuil_w));
  puissances[nbP - 1] = seuil_w;
  const n = tronconsMax(profil);
  const vit = new Float64Array(n * nbP), tempsParM = new Float64Array(n * nbP), coutParM = new Float64Array(n * nbP), vitSurpuissance = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const pente = k < profil.pente_ratio.length ? (profil.pente_ratio[k] as number) : 0;
    for (let j = 0; j < nbP; j++) {
      const p = puissances[j] as number;
      const v = vitesseEquilibre(p, pente);
      vit[k * nbP + j] = v; tempsParM[k * nbP + j] = 1 / v; coutParM[k * nbP + j] = p * poids(p, seuil_w) / v;
    }
    vitSurpuissance[k] = vitesseEquilibre(seuil_w * (1 + EFFORT.surpuissanceMax_ratio), pente);
  }
  const t: Table = { nbP, puissances, vit, tempsParM, coutParM, vitSurpuissance };
  parSeuil.set(cle, t);
  return t;
}

interface Troncon { readonly premier: number; readonly longueur_m: number; readonly pente: number }

/** Les tronçons de sa position jusqu'à l'arrivée qu'il croit (au-delà du profil connu : du plat). */
function tronconsDe(c: Croyances): { troncons: Troncon[]; premier: number } | null {
  const profil = c.resteAParcourir.profil;
  if (!profil) return null;
  const pas = profil.pas_m, s = c.resteAParcourir.position_m, fin = c.resteAParcourir.finCrue_m;
  if (fin - s < 1) return null;
  const premier = Math.floor(s / pas);
  const troncons: Troncon[] = [];
  for (let k = premier; k * pas < fin && k < tronconsMax(profil); k++) {
    const debut = Math.max(k * pas, s), bout = Math.min((k + 1) * pas, fin);
    if (bout - debut <= 0) continue;
    troncons.push({ premier: k, longueur_m: bout - debut, pente: k < profil.pente_ratio.length ? (profil.pente_ratio[k] as number) : 0 });
  }
  return { troncons, premier };
}

/**
 * Son plan d'effort pour le reste de l'étape, ou null s'il ne sait rien du parcours.
 * Il part de ce qu'il ressent (fond, explosion) et de où il se croit.
 */
export function planifier(c: Croyances): PlanEffort | null {
  const t = tronconsDe(c);
  if (!t) return null;
  const { troncons, premier } = t;
  const n = troncons.length;
  const pas_m = (c.resteAParcourir.profil as { pas_m: number }).pas_m;
  const seuil = c.soi.seuilCru_w, explMax = c.soi.explosionMaxCru_j;

  // Les puissances qu'il envisage sous son seuil : de 0 à son seuil. Pour chacune, sur chaque tronçon : vitesse, temps et coût en fond (par mètre, mis en cache par profil).
  const table = tableDe(c.resteAParcourir.profil as ProfilConnu, seuil);
  const { nbP, puissances, vit, tempsParM, coutParM } = table;
  const temps = new Float64Array(n * nbP), cout = new Float64Array(n * nbP);
  for (let i = 0; i < n; i++) {
    const tr = troncons[i] as Troncon, ligne = tr.premier * nbP;
    for (let j = 0; j < nbP; j++) {
      temps[i * nbP + j] = tr.longueur_m * (tempsParM[ligne + j] as number);
      cout[i * nbP + j] = tr.longueur_m * (coutParM[ligne + j] as number);
    }
  }
  const vitDe = (i: number, j: number): number => vit[(troncons[i] as Troncon).premier * nbP + j] as number;
  const budget = Math.max(0, c.soi.fondEstime_ratio - EFFORT.margeFondArrivee_ratio) * c.soi.fondMaxCru_j;

  // Les tronçons `fixes` (surpuissance) sont hors du choix : leur coût est déjà compté.
  const fixe = new Uint8Array(n);
  const choisir = (lambda: number, choix: Int32Array): number => {
    let ct = 0;
    for (let i = 0; i < n; i++) {
      if (fixe[i]) continue;
      let meilleur = 0, valeur = Infinity;
      for (let j = 0; j < nbP; j++) {
        const x = (temps[i * nbP + j] as number) + lambda * (cout[i * nbP + j] as number);
        if (x < valeur) { valeur = x; meilleur = j; }
      }
      choix[i] = meilleur; ct += cout[i * nbP + meilleur] as number;
    }
    return ct;
  };
  /** Le prix du fond (0 s'il ne le contraint pas) et le choix correspondant, pour un budget donné. */
  const resoudre = (budget_j: number, choix: Int32Array): number => {
    if (choisir(0, choix) <= budget_j) return 0;
    // Le fond le contraint : on cherche le prix λ (par dichotomie sur son logarithme) pour tomber sur le budget.
    let bas = 1e-9, haut = 1;
    while (choisir(haut, choix) > budget_j && haut < 1e6) haut *= 4;
    for (let i = 0; i < 40; i++) {
      const mil = Math.sqrt(bas * haut);
      if (choisir(mil, choix) > budget_j) bas = mil; else haut = mil;
    }
    choisir(haut, choix);
    return haut;
  };

  const choix = new Int32Array(n);
  let lambda = resoudre(budget, choix);
  const puissance_w = Array.from(choix, (j) => puissances[j] as number);
  const vitesse_m_s = Array.from(choix, (j, i) => vitDe(i, j));

  // L'explosion : où la dépenser ? Il simule sa recharge le long du plan (elle remonte sous le seuil, plus vite à l'arrêt) pour ne pas la dépenser là où elle lui manquerait plus loin.
  const plancher = EFFORT.plancherExplosion_ratio * explMax;
  const duree = (i: number): number => (troncons[i] as Troncon).longueur_m / (vitesse_m_s[i] as number);
  const pas = (w: number, p_w: number, d_s: number): number =>
    p_w > seuil ? w - (p_w - seuil) * d_s : explMax - (explMax - w) * Math.exp(-EFFORT.rendementRechargeExplosion_ratio * (seuil - p_w) * d_s / explMax);
  const avant = new Float64Array(n + 1), essai = new Float64Array(n + 1);
  const recalculer = (depuis: number): void => {
    for (let i = depuis; i < n; i++) avant[i + 1] = pas(avant[i] as number, puissance_w[i] as number, duree(i));
  };
  avant[0] = Math.max(0, c.soi.explosionEstimee_ratio) * explMax;
  recalculer(0);
  /** Peut-on mettre le tronçon i à la puissance `p_w` (vitesse `v_m_s`) sans que son explosion tombe sous le plancher plus loin ? Si oui, `essai` garde la suite. */
  const passe = (i: number, p_w: number, v_m_s: number): boolean => {
    let w = pas(avant[i] as number, p_w, (troncons[i] as Troncon).longueur_m / v_m_s);
    if (w < plancher) return false;
    essai[i + 1] = w;
    for (let k = i + 1; k < n; k++) {
      w = pas(w, puissance_w[k] as number, duree(k));
      if (w < plancher) return false;
      essai[k + 1] = w;
    }
    return true;
  };
  const surpuissance = new Uint8Array(n);
  if (avant[0] > plancher) {
    // Candidats : les tronçons où il pédale, du plus rentable (secondes gagnées par joule d'explosion) au moins rentable.
    const xMax = seuil * EFFORT.surpuissanceMax_ratio;
    const rentabilite = new Float64Array(n);
    const candidats: number[] = [];
    for (let i = 0; i < n; i++) {
      if ((puissance_w[i] as number) < EFFORT.puissanceMiniSurpuissance_w) continue;
      const k = (troncons[i] as Troncon).premier;
      const aSeuil = vit[k * nbP + nbP - 1] as number, plusFort = table.vitSurpuissance[k] as number;
      rentabilite[i] = (1 / aSeuil - 1 / plusFort) / (xMax / plusFort);
      candidats.push(i);
    }
    candidats.sort((a, b) => (rentabilite[b] as number) - (rentabilite[a] as number));
    let refuses = 0;
    for (const i of candidats) {
      if (refuses >= EFFORT.candidatsRefuses_n) break;
      let pris = false;
      for (const part of [1, 0.5, 0.25]) {
        const p = seuil + xMax * part, v = vitesseEquilibre(p, (troncons[i] as Troncon).pente);
        if (!passe(i, p, v)) continue;
        puissance_w[i] = p; vitesse_m_s[i] = v; surpuissance[i] = 1; fixe[i] = 1;
        for (let k = i + 1; k <= n; k++) avant[k] = essai[k] as number;
        pris = true;
        break;
      }
      refuses = pris ? 0 : refuses + 1;
    }
  }

  // Ce que la surpuissance coûte en fond : le monde compte la puissance entière à l'intensité du seuil (voir `usureFond_j`), donc plus qu'au seuil ; les autres tronçons s'en ressentent (il économise un peu plus ailleurs).
  if (surpuissance.some((x) => x === 1)) {
    let fixes_j = 0;
    for (let i = 0; i < n; i++) if (surpuissance[i]) fixes_j += (puissance_w[i] as number) * poids(seuil, seuil) * duree(i);
    lambda = resoudre(Math.max(0, budget - fixes_j), choix);
    for (let i = 0; i < n; i++) if (!surpuissance[i]) { puissance_w[i] = puissances[choix[i] as number] as number; vitesse_m_s[i] = vitDe(i, choix[i] as number); }
  }

  let tempsRestant_s = 0, fond_j = 0;
  for (let i = 0; i < n; i++) {
    const v = vitesse_m_s[i] as number, p = puissance_w[i] as number, d = (troncons[i] as Troncon).longueur_m / v;
    tempsRestant_s += d;
    fond_j += p * poids(p, seuil) * d; // au-dessus du seuil l'intensité est plafonnée, pas la puissance
  }
  return {
    planifieA_s: c.instant_s, pas_m, premierTroncon_n: premier, depart_m: c.resteAParcourir.position_m, fin_m: c.resteAParcourir.finCrue_m,
    puissance_w, vitesse_m_s, tempsRestant_s, fondADepenser_j: fond_j, prixDuFond_ratio: lambda,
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
