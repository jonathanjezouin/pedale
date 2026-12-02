// Banc d'essai (UF 3.4) : mémoire bornée des courbes. Pure : aucune dépendance au navigateur, testable sans écran.

/** Un point des courbes : l'état du coureur et de la route à un instant. */
export interface Echantillon {
  readonly t_s: number;
  readonly s_m: number;
  readonly vitesse_m_s: number;
  readonly puissance_w: number;
  readonly seuil_w: number;
  /** Vitesse de sécurité du moment (m/s) : la plus haute vitesse que la route devant permet. */
  readonly limite_m_s: number;
  readonly explosion_ratio: number;
  readonly fond_ratio: number;
  readonly travail_j: number;
  readonly altitude_m: number;
  readonly pente_ratio: number;
  /** Puissance que le coureur voulait à cet instant d'après son plan d'effort (absente quand la puissance est réglée à la main : pas de plan suivi). */
  readonly planifiee_w?: number | null;
}

/** Pas d'échantillonnage de départ, en secondes simulées. */
export const PAS_ECHANTILLON_S = 1;
export const CAPACITE_SERIE = 4_000;

/**
 * Courbes d'un essai. On échantillonne à pas de temps régulier ; quand la mémoire est pleine, on garde un point sur deux et on double le pas,
 * de sorte qu'un essai de n'importe quelle durée tient dans `capacite_n` points, du départ jusqu'à l'instant courant.
 */
export class Serie {
  private points: Echantillon[] = [];
  private pas_s = PAS_ECHANTILLON_S;

  constructor(readonly capacite_n: number = CAPACITE_SERIE) {
    if (capacite_n < 4) throw new Error('Une série garde au moins 4 points');
  }

  get longueur_n(): number { return this.points.length; }
  get pasCourant_s(): number { return this.pas_s; }
  lire(i: number): Echantillon | undefined { return this.points[i]; }
  get dernier(): Echantillon | undefined { return this.points[this.points.length - 1]; }
  get tous(): readonly Echantillon[] { return this.points; }

  /**
   * Propose un point. Il est gardé s'il tombe un pas après le précédent, ou si `forcer` (départ, arrivée, pause).
   * Rend vrai si le point a été gardé.
   */
  ajouter(e: Echantillon, forcer = false): boolean {
    const d = this.dernier;
    if (d && !forcer && e.t_s - d.t_s < this.pas_s - 1e-9) return false;
    if (d && forcer && e.t_s - d.t_s < 1e-9) { this.points[this.points.length - 1] = e; return true; }
    this.points.push(e);
    if (this.points.length > this.capacite_n) this.alleger();
    return true;
  }

  /** Un point sur deux (le premier et le dernier restent), et le pas double. */
  private alleger(): void {
    const dernier = this.points[this.points.length - 1];
    this.points = this.points.filter((_, i) => i % 2 === 0);
    if (dernier && this.points[this.points.length - 1] !== dernier) this.points.push(dernier);
    this.pas_s *= 2;
  }

  /** Indice du point le plus proche de la distance `s_m` (la distance ne décroît jamais), ou -1 si la série est vide. */
  plusProche(s_m: number): number {
    const p = this.points;
    if (p.length === 0) return -1;
    let bas = 0, haut = p.length - 1;
    while (bas < haut) {
      const milieu = (bas + haut) >> 1;
      if ((p[milieu] as Echantillon).s_m < s_m) bas = milieu + 1; else haut = milieu;
    }
    if (bas > 0 && Math.abs((p[bas - 1] as Echantillon).s_m - s_m) <= Math.abs((p[bas] as Echantillon).s_m - s_m)) return bas - 1;
    return bas;
  }

  vider(): void { this.points = []; this.pas_s = PAS_ECHANTILLON_S; }
}
