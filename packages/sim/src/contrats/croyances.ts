import type { CoureurId, EchantillonRoute, Peine, ProfilConnu } from './commun.ts';

/** Ce que le coureur pense de lui-même. */
export interface CroyancesSoi {
  readonly vitesse_m_s: number;
  readonly fondEstime_ratio: number;
  readonly forceEstimee_ratio: number;
  /** Ce qu'il croit de ses capacités pour planifier son effort : son seuil, son fond et sa force, tels qu'il les estime (il peut se surestimer ou se sous-estimer, UF 3.8). */
  readonly seuilCru_w: number;
  readonly fondMaxCru_j: number;
  readonly forceMaxCru_j: number;
  /** Sa pointe au sprint, telle qu'il la croit (UF 6.15 ; absente : `SPRINT.puissance_ratio` fois son seuil). */
  readonly puissanceMaxCrue_w?: number;
  /** Part de l'effort aérodynamique évitée grâce à l'abri : 0 = plein vent, 1 = totalement abrité. */
  readonly abriEstime_ratio: number;
  /** L'abri qu'il a eu ces dernières minutes (UF 6.3), lissé : ce qu'il peut compter avoir s'il reste où il est (absent : il ne s'en souvient pas, 0). */
  readonly abriVecu_ratio?: number;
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
  /**
   * De combien il croit que le sillage des autres dérive sur le côté, par mètre derrière eux (UF 5.12), d'après l'air qu'il sent : + vers sa gauche.
   * Sans vent de côté, 0 : le sillage est dans l'axe de la roue.
   */
  readonly deriveSillage_ratio: number;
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
  /** Le signe de peine qu'il lui voit (UF 6.2 ; absent : rien de lisible). */
  readonly peine?: Peine;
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
  /** Le groupe où il roule, tel qu'il le croit (UF 5.9) : son allure, son avance, les à-coups qu'il y subit, et la carte de chaleur autour de lui (null : il est seul). */
  readonly groupe: CroyancesGroupe | null;
  /** Ce qu'il croit des autres coureurs (UF 6.2), d'après ce qu'il a vu d'eux depuis le départ (absent : rien encore), du plus récemment vu au plus ancien. */
  readonly lecture?: readonly EstimationAutre[];
  /** Ce qu'il a donné ces dernières minutes (UF 6.5) : son temps en tête de son groupe, et son temps dans un groupe (absent : avant sa première lecture). */
  readonly partage?: PartageRecent;
  /** (UF 6.17) La course, telle que la télé et l'oreillette la lui donnent (absente : il ne sait que ce qu'il voit). */
  readonly course?: CroyancesCourse;
}

/**
 * Le travail de tête récent (UF 6.5) : le temps passé à mener son groupe, et le temps passé dans ce groupe, comptés ces dernières minutes (un temps
 * ancien compte de moins en moins : il s'efface en `LECTURE.partage_s`). Leur rapport est la part qu'on a prise ; c'est ce qu'il compare.
 */
export interface PartageRecent {
  readonly tete_s: number;
  readonly groupe_s: number;
}

/** Comment il juge un autre coureur, par rapport à lui (UF 6.2). */
export type Verdict = 'plus_fort' | 'egal' | 'plus_faible' | 'inconnu';

/**
 * Ce qu'il croit d'un autre coureur (UF 6.2) : son seuil, rapporté au sien, entre deux bornes tirées de ce qu'il l'a vu faire (la puissance qu'il lui
 * prête) et de la peine qu'il lui a vue (à l'aise à cette puissance : son seuil est au-dessus ; à bloc : en dessous) ; et son verdict. Jamais les vrais chiffres.
 */
export interface EstimationAutre {
  readonly id: CoureurId;
  readonly verdict: Verdict;
  /** Le seuil qu'il lui prête, rapporté au sien : au moins `bas_ratio`, au plus `haut_ratio` (null : rien ne le borne de ce côté). */
  readonly bas_ratio: number | null;
  readonly haut_ratio: number | null;
  /** Ce qu'il en a vu : combien de temps, combien en tête, ses décrochages (dont en côte), ses retours. */
  readonly vu_s: number;
  readonly tete_s: number;
  readonly decroches_n: number;
  readonly decrocheEnCote_n: number;
  readonly recolles_n: number;
  /** Ce qu'il l'a vu donner ces dernières minutes (UF 6.5) : son temps en tête de leur groupe, et son temps dans leur groupe. */
  readonly partage: PartageRecent;
  /** Il y a combien de temps il l'a vu pour la dernière fois. */
  readonly nonVuDepuis_s: number;
  /** Sa confiance dans ce verdict, de 0 à 1 : elle croît avec ce qu'il a vu, et s'efface quand il ne le voit plus. */
  readonly confiance_ratio: number;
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
  /** Ceux de son groupe (lui non compris), de devant à derrière (UF 5.11 : c'est à eux qu'il se compare). */
  readonly membres: readonly CoureurId[];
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
 * Un groupe de la course, tel qu'il le connaît (UF 6.17) : qui y est, et son écart à la tête de son propre groupe (positif : devant ; 0 : le sien),
 * en mètres et en secondes (devant : le temps qu'il faudrait à son groupe pour arriver où ils sont ; derrière : le temps qu'il leur faudrait).
 */
export interface GroupeConnu {
  readonly membres: readonly CoureurId[];
  readonly ecart_m: number;
  readonly ecart_s: number;
  /** Leur vitesse (UF 6.18 : la moyenne de leurs vitesses). */
  readonly vitesse_m_s: number;
}

/** La course, de la tête à la queue (UF 6.17), et la place de son groupe parmi les autres. */
export interface CroyancesCourse {
  readonly groupes: readonly GroupeConnu[];
  /** Combien de groupes devant le sien : l'index du sien dans `groupes` (0 : il est dans le groupe de tête). */
  readonly groupesDevant_n: number;
  /** Combien de coureurs devant son groupe, et derrière. */
  readonly devant_n: number;
  readonly derriere_n: number;
}
