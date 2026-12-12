import type { CoureurId, EchantillonRoute, ProfilConnu } from './commun.ts';

/** Ce que le coureur pense de lui-même. */
export interface CroyancesSoi {
  readonly vitesse_m_s: number;
  readonly fondEstime_ratio: number;
  readonly forceEstimee_ratio: number;
  /** Ce qu'il croit de ses capacités pour planifier son effort : son seuil, son fond et sa force, tels qu'il les estime (il peut se surestimer ou se sous-estimer, UF 3.8). */
  readonly seuilCru_w: number;
  readonly fondMaxCru_j: number;
  readonly forceMaxCru_j: number;
  /** Part de l'effort aérodynamique évitée grâce à l'abri : 0 = plein vent, 1 = totalement abrité. */
  readonly abriEstime_ratio: number;
  /** Où il se croit sur la chaussée : son décalage à l'axe de la route (UF 4.4 : pour se mettre dans l'axe d'une roue, vue par rapport à lui). */
  readonly decalage_m: number;
  /** Ce que ses jambes ont pris de l'effort récent (UF 4.5) : monte quand il roule fort au-dessus d'une part de son seuil, redescend quand il souffle ; à 1, il a « fait son tour ». */
  readonly chargeJambes_ratio: number;
  /** Depuis combien de temps il mène (UF 4.5) : personne devant lui à portée ; 0 s'il a quelqu'un devant. */
  readonly enTeteDepuis_s: number;
  /**
   * Le vent tel qu'il le croit (UF 5.2), tiré de l'air qu'il sent et de sa vitesse : sa part le long de sa route (+ : de face, − : dans le dos) et de
   * travers (+ : de la gauche). Pour savoir à quelle allure il irait seul ici.
   */
  readonly ventDeFace_m_s: number;
  readonly ventDeTravers_m_s: number;
}

/** Estimation du reste à parcourir (chantier 3, UF 3.8). */
export interface CroyancesReste {
  /** Distance qu'il croit avoir encore à parcourir (peut se tromper : voir `biaisReste_ratio`, UF 3.8). */
  readonly distance_m: number;
  /** Temps qu'il croit y mettre, en gardant sa vitesse du moment. */
  readonly tempsEstime_s: number;
  /** Le parcours tel qu'il le croit : celui qu'il a reconnu, ou plat s'il ne le connaît pas (null : il n'en a encore rien lu). */
  readonly profil: ProfilConnu | null;
  /** Où il se croit sur le parcours (distance depuis le départ) et où il croit que l'étape finit ; au-delà du profil connu il suppose du plat. */
  readonly position_m: number;
  readonly finCrue_m: number;
}

/** Ce que le coureur pense d'un autre coureur. */
export interface CroyanceAutre {
  readonly id: CoureurId;
  readonly ecartDevant_m: number;
  readonly ecartLateral_m: number;
  readonly vitesse_m_s: number;
  /** Comment il le voit accélérer (ou ralentir) : d'après sa vitesse d'une lecture à l'autre ; 0 la première fois qu'il le voit (UF 4.4). */
  readonly acceleration_m_s2: number;
  /** Il lui fait signe de passer (UF 4.5 : il cède le relais). */
  readonly signeDePasser: boolean;
  /** Fatigue qu'il lui prête (déduite de signes visibles, jamais lue directement). */
  readonly fatigueEstimee_ratio: number;
}

/** Un virage que le coureur croit voir devant lui (déduit de la courbure de la route, jamais lu tel quel). */
export interface CroyanceVirage {
  /** Distance jusqu'au début du virage ; 0 quand on y est déjà. */
  readonly devant_m: number;
  /** Longueur du virage vue d'ici (un virage long peut dépasser ce qu'on voit). */
  readonly longueurVue_m: number;
  /** Rayon le plus serré vu. */
  readonly rayon_m: number;
  readonly sens: 'gauche' | 'droite';
  /** Angle dont la route tourne sur la partie vue. */
  readonly angleVu_rad: number;
}

/**
 * La route qu'il a en tête autour de lui (UF 3b.3) : ce qu'il voit devant et ce dont il se souvient derrière, un point tous les `pas_m` mètres,
 * depuis `debut_m` (abscisse depuis le départ) jusqu'au plus loin qu'il voit. C'est sur elle qu'il trace sa ligne.
 */
export interface RouteConnue {
  readonly pas_m: number;
  readonly debut_m: number;
  /** Courbure de l'axe en chaque point (positive vers la gauche) ; 0 avant le départ. */
  readonly courbure_rad_m: readonly number[];
  /** Demi-largeur de la chaussée en chaque point (la plus étroite des deux moitiés). */
  readonly demiChaussee_m: readonly number[];
  /** Écart entre le point et l'endroit de la route où il l'a lu (il garde la lecture la plus juste) ; Infinity : point qu'il n'a pas lu, qu'il se figure entre ses voisins. */
  readonly ecartLecture_m: readonly number[];
}

/** Sortie d'INTERPRÉTER : ce que le coureur en conclut. */
export interface Croyances {
  readonly etage: 'croyances';
  readonly instant_s: number;
  readonly soi: CroyancesSoi;
  readonly resteAParcourir: CroyancesReste;
  readonly routeDevant: readonly EchantillonRoute[];
  /** La route qu'il a en tête autour de lui (vue devant, retenue derrière) : de quoi tracer sa ligne (UF 3b.3). */
  readonly routeConnue: RouteConnue;
  /** Les virages marqués qu'il voit devant (du plus proche au plus lointain). */
  readonly virages: readonly CroyanceVirage[];
  readonly autres: readonly CroyanceAutre[];
  /** Les places qu'il voit dans le groupe autour de lui, et l'abri qu'il croit y trouver (UF 5.2). Vide quand il ne voit personne devant. */
  readonly places: readonly PlaceVue[];
  /** Le groupe où il roule, tel qu'il le croit (UF 5.9) : son allure, son avance, les à-coups qu'il y subit, et la carte de chaleur autour de lui (null : il est seul). */
  readonly groupe: CroyancesGroupe | null;
}

/**
 * Un point de la carte de chaleur (UF 5.9) : ce qu'il croit qu'il trouverait s'il était `devant_m` plus loin et `gauche_m` plus à gauche qu'il n'est,
 * les autres restant où il les voit.
 */
export interface PointCarte {
  readonly devant_m: number;
  readonly gauche_m: number;
  /** L'abri qu'il croit y trouver (son idée du sillage, du mur et de l'abri décalé). */
  readonly abri_ratio: number;
  /** La part de son groupe qu'il aurait derrière lui : 0 derrière le dernier, 1 devant le premier. */
  readonly avance_ratio: number;
  /** Il peut y être sans que son emprise touche celle d'un autre (une règle dure : un point qui n'est pas libre ne se choisit pas). */
  readonly libre: boolean;
}

/** Le groupe où il roule (UF 5.9) : ceux qui se suivent avec lui sans trou d'une seconde entre les roues, devant comme derrière. */
export interface CroyancesGroupe {
  /** Combien sont devant lui et derrière lui dans son groupe (lui non compris). */
  readonly devant_n: number;
  readonly derriere_n: number;
  /** Son avance : la part de son groupe qu'il a derrière lui (0 : dernier, 1 : en tête). */
  readonly avance_ratio: number;
  /** L'allure du groupe : la vitesse moyenne des autres coureurs de son groupe. C'est à elle qu'il compare son effort. */
  readonly allure_m_s: number;
  /**
   * Les à-coups qu'il subit (m/s²) : ce que sa place lui fait payer en relances, ressenti sur les dernières dizaines de secondes : ses propres accélérations
   * au-delà de celles qu'il voit aux coureurs de son groupe devant lui. En queue d'une file qui accordéonne, beaucoup ; en tête, rien.
   */
  readonly acoups_m_s2: number;
  /** La carte de chaleur : quelques points autour de lui, du plus en arrière au plus en avant, de droite à gauche. */
  readonly carte: readonly PointCarte[];
}

/**
 * Une place dans le groupe (UF 5.2) : un couloir de la chaussée, et où il y serait, à l'écart voulu derrière le coureur qu'il aurait devant lui dans ce couloir
 * (ou là où il est, s'il n'y a personne devant dans ce couloir). Seules les places libres (personne n'y est déjà) et qu'il peut atteindre (aucun coureur à sa
 * hauteur ne lui barre le chemin) sont vues.
 */
export interface PlaceVue {
  /** Le couloir : son décalage à l'axe de la route (m, + à gauche). */
  readonly decalage_m: number;
  /** Où serait le milieu de son vélo, par rapport à lui (m, + devant). */
  readonly ecartDevant_m: number;
  /** L'abri qu'il croit y trouver. */
  readonly abri_ratio: number;
  /** Le coureur qu'il aurait devant lui dans ce couloir, dont il tiendrait l'écart (null : personne). */
  readonly devant: CoureurId | null;
  /**
   * Ce qu'il voit devant ce coureur (UF 5.5) : le coureur le plus proche devant lui, à moins d'un rang de côté et à portée ; le trou entre les roues,
   * sa vitesse et son accélération (absent : personne).
   */
  readonly devantLui?: { readonly trou_m: number; readonly vitesse_m_s: number; readonly acceleration_m_s2: number };
  /** Ce coureur décroche (UF 5.5) : le trou entre les roues qu'il laisse au groupe devant lui, et à quelle vitesse il le voit s'ouvrir (absent : il ne décroche pas). */
  readonly decroche?: { readonly trou_m: number; readonly ouverture_m_s: number };
  /** Une place derrière le groupe, au-delà d'un coureur qui décroche (UF 5.5) : il faut d'abord passer celui-là (absent : rien à passer). */
  readonly passe?: CoureurId;
  /** Une place le long de la file (UF 5.7) : à côté de ce coureur, qui tient la même roue dans l'axe (absent : une place dans un couloir). */
  readonly longe?: CoureurId;
}
