// Briques communes aux contrats. Convention : toute grandeur numérique porte son unité (SI)
// en suffixe : _m, _s, _w, _j, _kg, _rad, _m_s (vitesse), _m_s2, _rad_m (courbure),
// _ratio (sans unité, souvent 0..1, ou une pente en m/m), _n (un nombre d'éléments).

/** Identifiant d'un coureur (stable pendant toute la course). */
export type CoureurId = string;

/** Les quatre étages de la chaîne, dans l'ordre d'appel. */
export type NomEtage = 'percevoir' | 'interpreter' | 'vouloir' | 'agir';

/** Une raison nommée : le « pourquoi » lisible d'un choix. */
export interface Raison {
  /** Nom court et stable (ex. « reserve_vide »), utile aux tests et aux statistiques. */
  readonly code: string;
  /** Phrase lisible par le joueur (ex. « Ma réserve est presque vide »). */
  readonly explication: string;
}

/** Position d'un coureur sur la route, dans le repère (s, d) du chantier 2. */
export interface PositionRoute {
  /** Distance parcourue le long de l'axe de la route depuis le départ. */
  readonly s_m: number;
  /** Décalage latéral par rapport à l'axe (positif = à gauche dans le sens de la marche). */
  readonly d_m: number;
  /** Angle entre la direction du coureur et celle de la route. */
  readonly capRelatif_rad: number;
}

/** Ce que le coureur ressent de son propre corps. */
export interface Corps {
  readonly vitesse_m_s: number;
  readonly puissanceDelivree_w: number;
  /** Fond (usure de la journée) ressenti : 1 = plein, 0 = vide. Il ne remonte pas pendant l'étape. */
  readonly fond_ratio: number;
  /** Force (W′, ce qu'il reste à dépenser au-dessus du seuil) ressentie : 1 = pleine, 0 = vide. */
  readonly force_ratio: number;
}

/** Les trois lignes qu'un coureur peut suivre sur la chaussée (UF 3.5). */
export type NomLigne = 'exterieure' | 'mediane' | 'course';

/** La route à une distance donnée devant le coureur. */
export interface EchantillonRoute {
  readonly devant_m: number;
  /** Pente en mètres de dénivelé par mètre parcouru (0,05 = 5 %). */
  readonly pente_ratio: number;
  /** Courbure de l'axe : positive vers la gauche. */
  readonly courbure_rad_m: number;
  readonly demiLargeurGauche_m: number;
  readonly demiLargeurDroite_m: number;
}

/**
 * Ce qu'un coureur sait du parcours avant de partir (reconnaissance de l'étape) : la pente moyenne de chaque tronçon de `pas_m` mètres,
 * depuis le départ. Le monde le lui expose dans l'Observation ; il n'en voit pas plus de la route pour autant : il ne dit rien des virages ni de la largeur.
 */
export interface ProfilConnu {
  readonly pas_m: number;
  readonly longueur_m: number;
  readonly pente_ratio: readonly number[];
}

/**
 * Le profil d'un coureur (UF 6.10) : ce qu'il aime faire en course, ce qu'il vise, et ses aptitudes. « polyvalent » : le coureur de référence, sans
 * préférence (tous les coureurs jusqu'à la 0.6.9).
 */
export type ProfilCoureur = 'polyvalent' | 'rouleur' | 'sprinteur' | 'grimpeur' | 'attaquant' | 'opportuniste';

/** Vent tel que le coureur le ressent. */
export interface VentRessenti {
  /** Vitesse du vent par rapport au coureur. */
  readonly vitesse_m_s: number;
  /** Direction d'où vient le vent, relative au cap du coureur (0 = de face). */
  readonly provenance_rad: number;
}

/** Un autre coureur, vu depuis le coureur observateur. */
export interface CoureurVisible {
  readonly id: CoureurId;
  /** Écart le long de la route : positif = devant moi. */
  readonly ecartDevant_m: number;
  /** Écart latéral : positif = à ma gauche. */
  readonly ecartLateral_m: number;
  readonly vitesse_m_s: number;
  /** Il fait signe de passer (UF 4.5 : il cède le relais). Absent : pas de signe vu. */
  readonly signeDePasser?: boolean;
  /** Le signe de peine qu'il montre (UF 6.2) : à l'aise, ça tire, à bloc. Absent : rien de lisible. */
  readonly peine?: Peine;
}

/** Le signe de peine d'un coureur (UF 6.2), tel qu'on le voit : son visage, sa façon de pédaler. */
export type Peine = 'aise' | 'tire' | 'bloc';

/**
 * Un groupe de la course (UF 6.17), tel que la télé et l'oreillette le donnent à chaque coureur, exact et immédiat (décision du propriétaire du
 * 2026-12-15) : qui y est, et où sont sa tête et sa queue par rapport à lui (positif : devant lui), à quelle vitesse il va.
 */
export interface GroupeEnCourse {
  readonly membres: readonly CoureurId[];
  readonly teteDevant_m: number;
  readonly queueDevant_m: number;
  readonly vitesse_m_s: number;
}

/** Ce qui est vu de la route, du vent et des autres : même forme avant et après le bruit de perception. */
export interface Scene {
  readonly instant_s: number;
  readonly corps: Corps;
  readonly position: PositionRoute;
  readonly distanceArrivee_m: number;
  readonly routeDevant: readonly EchantillonRoute[];
  readonly vent: VentRessenti;
  readonly coureursVisibles: readonly CoureurVisible[];
  /**
   * Le profil de l'étape que le coureur a reconnu avant le départ (null : il ne l'a pas reconnu). Le monde l'expose à chaque pas,
   * toujours le même objet (rien n'est recopié) ; Interpréter le garde en mémoire à sa première lecture (UF 3b.2).
   */
  readonly parcoursReconnu: ProfilConnu | null;
  /** (UF 6.17) La course en direct : tous les groupes encore en course, de la tête à la queue (absent : il ne sait rien de ce qu'il ne voit pas). */
  readonly course?: readonly GroupeEnCourse[];
}
