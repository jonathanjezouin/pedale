import type { Croyances, Penchant, PlanEffort, ProfilConnu } from '../../contrats/index.ts';
import { ALEAS, EFFORT } from '../parametres.ts';

// Planifier son effort (UF 3.8). Il connaît le profil du parcours ; il choisit la puissance à donner sur chaque tronçon pour finir le plus vite
// qu'il peut avec ce qu'il lui reste. Tout est calculé avec SES croyances sur son corps et sa machine (`soi.seuilCru_w`, `EFFORT`), pas avec la vérité du monde.
//
// Le principe est physique : un joule rapporte des secondes là où la vitesse est basse (en côte, presque tout l'effort va contre la pente), et presque rien là où
// elle est haute (en descente, c'est l'air qui freine ; plafonnée, plus rien). Il met donc son énergie là où elle rapporte le plus.
//  - L'EXPLOSION (courte, se recharge sous le seuil) lui permet de sortir du seuil. Rouler sous le seuil la recharge, et cela coûte peu là où pédaler rapporte peu.
//    Ce choix dépend de l'état de son explosion tout au long du parcours : c'est une programmation dynamique sur son niveau d'explosion (tronçon par tronçon, de
//    l'arrivée vers lui), qui minimise le temps restant. Elle en déduit, sans règle ajoutée, qu'il faut lisser l'effort sur une montée (le gain d'un watt
//    décroît quand on pousse plus fort), récupérer dans les descentes, et arriver l'explosion vide (en garder ne rapporte rien).
//  - Le FOND (long, ne se recharge pas) a un prix λ (secondes par joule de fond) : nul sur une étape courte, ajusté pour dépenser ce qu'il a sur une longue.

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
 * Il part de ce qu'il ressent (fond, explosion) et de où il se croit. `precedent` : son plan d'avant, dont il reprend le prix du fond comme point de départ.
 */
export function planifier(c: Croyances, precedent: PlanEffort | null = null): PlanEffort | null {
  const t = tronconsDe(c);
  if (!t) return null;
  const { troncons, premier } = t;
  const n = troncons.length;
  const profil = c.resteAParcourir.profil as ProfilConnu;
  const seuil = c.soi.seuilCru_w, M = c.soi.explosionMaxCru_j;
  const { nbP, nbSous, puissances, tempsParM, coutParM } = tableDe(profil, seuil);

  // Pour chaque tronçon et chaque puissance : durée, coût en fond, et effet sur l'explosion (au-dessus du seuil : ce qu'elle perd ; en dessous : le facteur
  // de son manque après le tronçon, sa recharge étant proportionnelle à ce qui lui manque : W′ ← M − (M − W)·facteur).
  const duree = new Float64Array(n * nbP), fond = new Float64Array(n * nbP), effet = new Float64Array(n * nbP);
  for (let i = 0; i < n; i++) {
    const tr = troncons[i] as Troncon, ligne = tr.premier * nbP;
    for (let j = 0; j < nbP; j++) {
      const d = tr.longueur_m * (tempsParM[ligne + j] as number), p = puissances[j] as number;
      duree[i * nbP + j] = d;
      fond[i * nbP + j] = tr.longueur_m * (coutParM[ligne + j] as number);
      effet[i * nbP + j] = j >= nbSous ? (p - seuil) * d : Math.exp(-EFFORT.rendementRechargeExplosion_ratio * (seuil - p) * d / M);
    }
  }

  // Niveaux d'explosion de la programmation dynamique : de son plancher à plein.
  const K = EFFORT.niveauxExplosion_n;
  const plancher = EFFORT.plancherExplosion_ratio * M, pasW = (M - plancher) / (K - 1);
  const V = new Float64Array((n + 1) * K); // V[i·K + k] : le temps qu'il lui faudra du tronçon i à l'arrivée, avec l'explosion au niveau k ; à l'arrivée, 0
  const valeur = (i: number, w: number): number => {
    const x = (Math.max(w, plancher) - plancher) / pasW;
    if (x >= K - 1) return V[i * K + K - 1] as number;
    const k = Math.floor(x), f = x - k, a = V[i * K + k] as number;
    return a + ((V[i * K + k + 1] as number) - a) * f;
  };
  const apres = (i: number, j: number, w: number): number =>
    j >= nbSous ? w - (effet[i * nbP + j] as number) : M - (M - w) * (effet[i * nbP + j] as number);

  /** Le meilleur plan pour un prix du fond λ (s/J) : programmation dynamique de l'arrivée vers lui, puis le chemin depuis son explosion réelle. */
  const optimiser = (lambda: number): { choix: Int32Array; fond_j: number; temps_s: number } => {
    for (let i = n - 1; i >= 0; i--) {
      for (let k = 0; k < K; k++) {
        const w = plancher + k * pasW;
        let meilleur = Infinity;
        for (let j = 0; j < nbP; j++) {
          const w2 = apres(i, j, w);
          if (w2 < plancher - 1e-9) continue; // il ne compte pas descendre sous son plancher
          const x = (duree[i * nbP + j] as number) + lambda * (fond[i * nbP + j] as number) + valeur(i + 1, w2);
          if (x < meilleur) meilleur = x;
        }
        V[i * K + k] = meilleur;
      }
    }
    const choix = new Int32Array(n);
    let w = Math.max(0, c.soi.explosionEstimee_ratio) * M, fond_j = 0, temps_s = 0;
    for (let i = 0; i < n; i++) {
      let meilleur = Infinity, jm = 0;
      for (let j = 0; j < nbP; j++) {
        const w2 = apres(i, j, w);
        if (j >= nbSous && w2 < plancher - 1e-9) continue; // sous son plancher, il ne peut que récupérer
        const x = (duree[i * nbP + j] as number) + lambda * (fond[i * nbP + j] as number) + valeur(i + 1, w2);
        if (x < meilleur) { meilleur = x; jm = j; } // à égalité, la puissance la plus basse (ex. : descente à vitesse plafonnée)
      }
      choix[i] = jm; w = apres(i, jm, w);
      fond_j += fond[i * nbP + jm] as number; temps_s += duree[i * nbP + jm] as number;
    }
    return { choix, fond_j, temps_s };
  };

  /** Première idée du prix du fond, vite trouvée : celui qui ferait dépenser le budget sans sortir du seuil et sans penser à l'explosion (dichotomie, sans programmation dynamique). */
  const prixDuFondSousLeSeuil = (budget_j: number): number => {
    const depense = (lambda: number): number => {
      let total = 0;
      for (let i = 0; i < n; i++) {
        let meilleur = Infinity, f = 0;
        for (let j = 0; j < nbSous; j++) {
          const x = (duree[i * nbP + j] as number) + lambda * (fond[i * nbP + j] as number);
          if (x < meilleur) { meilleur = x; f = fond[i * nbP + j] as number; }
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
  let lambda = precedent?.prixDuFond_ratio ?? prixDuFondSousLeSeuil(budget);
  let r = optimiser(lambda);
  const tropCher = (x: { fond_j: number }): boolean => x.fond_j > budget + tol;
  if (tropCher(r) || (lambda > 0 && r.fond_j < budget - tol)) {
    // encadrer λ, puis le resserrer (en progression géométrique), en au plus `appelsPrixFond_n` optimisations
    let appels = 1, bas = 0, haut = 0, rHaut = r;
    if (tropCher(r)) {
      bas = lambda; haut = Math.max(lambda * 2, EFFORT.prixFondMini_s_par_j);
      while (appels < EFFORT.appelsPrixFond_n && tropCher(rHaut = optimiser(haut))) { bas = haut; haut *= 4; appels++; }
      appels++;
    } else {
      haut = lambda; bas = lambda / 2;
      for (;;) {
        const rb = optimiser(bas); appels++;
        if (tropCher(rb) || bas < EFFORT.prixFondMini_s_par_j) break;
        haut = bas; rHaut = rb; bas /= 4;
        if (appels >= EFFORT.appelsPrixFond_n) break;
      }
      if (bas < EFFORT.prixFondMini_s_par_j) bas = 0;
    }
    while (appels < EFFORT.appelsPrixFond_n && Math.abs(rHaut.fond_j - budget) > tol) {
      const mil = bas > 0 ? Math.sqrt(bas * haut) : haut / 4;
      const rm = optimiser(mil); appels++;
      if (tropCher(rm)) bas = mil; else { haut = mil; rHaut = rm; }
    }
    lambda = haut; r = rHaut;
  }

  const puissance_w = Array.from(r.choix, (j) => puissances[j] as number);
  const vitesse_m_s = Array.from(r.choix, (j, i) => (troncons[i] as Troncon).longueur_m / (duree[i * nbP + j] as number));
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
