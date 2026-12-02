import type { Croyances, PlanEffort, ProfilConnu } from '../../contrats/index.ts';
import { EFFORT } from '../parametres.ts';

// Planifier son effort (UF 3.8). Il connaît le profil du parcours ; il choisit la puissance à donner sur chaque tronçon pour finir le plus vite
// qu'il peut avec le fond qu'il lui reste. Tout est calculé avec SES croyances sur son corps et sa machine (`EFFORT`), pas avec la vérité du monde.
//
// Pour chaque tronçon, plus de puissance fait gagner du temps mais coûte du fond (un joule pèse plus cher à haute intensité). On cherche le « prix du fond »
// λ tel qu'en choisissant sur chaque tronçon la puissance qui minimise temps + λ·fond, la dépense totale est celle dont il dispose. Si le fond ne le contraint pas
// (étape courte), λ = 0 et il roule à son seuil partout. Sinon il économise là où le temps gagné par joule est le plus faible (sur le plat, avant une montée) et donne plus
// là où il est le plus grand (en côte). Dans la finale il roule à son seuil plus une surpuissance, qui vide son explosion.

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

/** Poids d'un joule à la puissance `p_w` : (I / I_réf)^n, I plafonnée à 1 (au-delà, c'est l'explosion qui encaisse). */
const poids = (p_w: number): number => Math.pow(Math.min(p_w / EFFORT.seuil_w, 1) / EFFORT.intensiteReference_ratio, EFFORT.exposant);

/** Nombre de tronçons que la table couvre : ceux du profil et de quoi suivre une arrivée crue plus loin que la vraie (du plat, au-delà du profil). */
const tronconsMax = (profil: ProfilConnu): number => Math.ceil(profil.pente_ratio.length * 1.5) + 10;

interface Table {
  readonly nbP: number;
  readonly puissances: readonly number[];
  readonly vit: Float64Array;
  readonly tempsParM: Float64Array;
  readonly coutParM: Float64Array;
}
const tables = new WeakMap<ProfilConnu, Table>();

/** Pour chaque tronçon du profil et chaque puissance envisagée : la vitesse, le temps et le coût en fond par mètre. Calculé une fois par profil. */
function tableDe(profil: ProfilConnu): Table {
  const connue = tables.get(profil);
  if (connue) return connue;
  const nbP = Math.floor(EFFORT.seuil_w / EFFORT.pasPuissance_w) + 1;
  const puissances = Array.from({ length: nbP }, (_, i) => Math.min(i * EFFORT.pasPuissance_w, EFFORT.seuil_w));
  puissances[nbP - 1] = EFFORT.seuil_w;
  const n = tronconsMax(profil);
  const vit = new Float64Array(n * nbP), tempsParM = new Float64Array(n * nbP), coutParM = new Float64Array(n * nbP);
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < nbP; j++) {
      const p = puissances[j] as number;
      const v = vitesseEquilibre(p, k < profil.pente_ratio.length ? (profil.pente_ratio[k] as number) : 0);
      vit[k * nbP + j] = v; tempsParM[k * nbP + j] = 1 / v; coutParM[k * nbP + j] = p * poids(p) / v;
    }
  }
  const t: Table = { nbP, puissances, vit, tempsParM, coutParM };
  tables.set(profil, t);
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

  // Les puissances qu'il envisage : de 0 à son seuil. Pour chacune, sur chaque tronçon : vitesse, temps et coût en fond (par mètre, mis en cache par profil).
  const { nbP, puissances, vit, tempsParM, coutParM } = tableDe(c.resteAParcourir.profil as ProfilConnu);
  const temps = new Float64Array(n * nbP), cout = new Float64Array(n * nbP);
  for (let i = 0; i < n; i++) {
    const tr = troncons[i] as Troncon, ligne = tr.premier * nbP;
    for (let j = 0; j < nbP; j++) {
      temps[i * nbP + j] = tr.longueur_m * (tempsParM[ligne + j] as number);
      cout[i * nbP + j] = tr.longueur_m * (coutParM[ligne + j] as number);
    }
  }
  const vitDe = (i: number, j: number): number => vit[(troncons[i] as Troncon).premier * nbP + j] as number;
  const budget = Math.max(0, c.soi.fondEstime_ratio - EFFORT.margeFondArrivee_ratio) * EFFORT.fondMax_j;

  const choisir = (lambda: number, choix: Int32Array): { cout: number; temps: number } => {
    let ct = 0, tt = 0;
    for (let i = 0; i < n; i++) {
      let meilleur = 0, valeur = Infinity;
      for (let j = 0; j < nbP; j++) {
        const x = (temps[i * nbP + j] as number) + lambda * (cout[i * nbP + j] as number);
        if (x < valeur) { valeur = x; meilleur = j; }
      }
      choix[i] = meilleur; ct += cout[i * nbP + meilleur] as number; tt += temps[i * nbP + meilleur] as number;
    }
    return { cout: ct, temps: tt };
  };

  const choix = new Int32Array(n);
  let lambda = 0;
  let bilan = choisir(0, choix);
  if (bilan.cout > budget) {
    // Le fond le contraint : on cherche le prix λ (par dichotomie sur son logarithme) pour tomber sur le budget.
    let bas = 1e-9, haut = 1;
    while (choisir(haut, choix).cout > budget && haut < 1e6) haut *= 4;
    for (let i = 0; i < 40; i++) {
      const mil = Math.sqrt(bas * haut);
      if (choisir(mil, choix).cout > budget) bas = mil; else haut = mil;
    }
    lambda = haut;
    bilan = choisir(lambda, choix);
  }

  const puissance_w = Array.from(choix, (j) => puissances[j] as number);
  const vitesse_m_s = Array.from(choix, (j, i) => vitDe(i, j));

  // Finale : son explosion est faite pour être dépensée avant la ligne. Il ajoute une part de son seuil sur le dernier bout, d'une durée telle qu'il la vide.
  const surplus_w = EFFORT.surpuissanceFinale_ratio * EFFORT.seuil_w;
  const duree_s = Math.max(0, c.soi.explosionEstimee_ratio) * EFFORT.explosionMax_j / surplus_w;
  let reste_s = duree_s;
  for (let i = n - 1; i >= 0 && reste_s > 0; i--) {
    if ((puissance_w[i] as number) < EFFORT.puissanceMiniFinale_w) continue; // il ne dépense pas son explosion en roue libre
    const dur = (troncons[i] as Troncon).longueur_m / (vitesse_m_s[i] as number);
    const part = Math.min(1, reste_s / dur);
    // sur un tronçon à demi couvert, la part correspondante : dans la finale il roule à son seuil plus la surpuissance, même si son fond l'avait fait économiser jusque-là
    puissance_w[i] = (puissance_w[i] as number) + (EFFORT.seuil_w + surplus_w - (puissance_w[i] as number)) * part;
    vitesse_m_s[i] = vitesseEquilibre(puissance_w[i] as number, (troncons[i] as Troncon).pente);
    reste_s -= dur;
  }

  let tempsRestant_s = 0, fond_j = 0;
  for (let i = 0; i < n; i++) {
    const tr = troncons[i] as Troncon;
    const v = vitesse_m_s[i] as number, p = puissance_w[i] as number;
    tempsRestant_s += tr.longueur_m / v;
    fond_j += Math.min(p, EFFORT.seuil_w) * poids(Math.min(p, EFFORT.seuil_w)) * (tr.longueur_m / v);
  }
  return {
    planifieA_s: c.instant_s, pas_m, premierTroncon_n: premier, depart_m: c.resteAParcourir.position_m, fin_m: c.resteAParcourir.finCrue_m,
    puissance_w, vitesse_m_s, tempsRestant_s, fondADepenser_j: fond_j, prixDuFond_ratio: lambda,
  };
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
