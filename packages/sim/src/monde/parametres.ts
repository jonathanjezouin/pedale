import type { ProfilCoureur } from '../contrats/index.ts';
// Paramètres chiffrés du monde. Chaque valeur : nom avec unité, source ou justification.
// Valeurs du coureur de référence ; les profils de coureurs (chantier 6) les feront varier.

export const PHYSIQUE = {
  gravite_m_s2: 9.81, // constante
  densiteAir_kg_m3: 1.225, // air standard au niveau de la mer, 15 °C
  surfaceAeroEfficace_m2: 0.3, // CdA d'un coureur en position de course (0,28 à 0,35 m² selon la position)
  resistanceRoulement_ratio: 0.0035, // Crr d'un bon pneu route sur asphalte (0,003 à 0,005)
  vitesseMax_m_s: 25, // plafond de vitesse sur route (90 km/h) : au-delà, le coureur freine ; la descente est limitée par la prudence, pas par la physique
  vitesseMiniPourForce_m_s: 1, // évite la division par zéro quand P/v à l'arrêt
  vitesseLateraleMax_m_s: 1, // un coureur ne se déplace pas latéralement plus vite
  accelerationLateraleMax_m_s2: 1.2, // ... et ne change pas sa vitesse latérale plus vite que cela : 1,2 m/s², soit la borne de la courbure des lignes (|d″| ≤ 0,003 à 20 m/s)
  accrochageLateral_m: 5e-4, // arrivé à un demi-millimètre de sa position visée...
  accrochageVitesseLaterale_m_s: 0.02, // ... et pratiquement à l'arrêt de côté, il s'y pose
  freinageCorps_g_ratio: 0.5, // freins serrés à fond : 0,5 g de décélération (route sèche) ; la commande de freinage en est une fraction
  pasDeTemps_s: 0.25, // pas fixe de la simulation
} as const;

export const COUREUR_REFERENCE = {
  masseAvecVelo_kg: 78, // 70 kg + 8 kg de vélo
  puissanceMax_w: 1_000, // sprint de 10 à 15 s d'un coureur fort ; la physique ne délivre jamais plus
  fond_j: 7_000_000, // fond : 6 h à 70 % du seuil en usent un peu plus de la moitié (voir FOND)
  sensibiliteFond_ratio: 0.08, // fond vide : seuil abaissé de 8 % ; 5 % après une longue étape normale
  seuil_w: 280, // puissance soutenable réelle : 4 W/kg pour 70 kg, un bon coureur
  force_j: 18_000, // W′ : 15 à 25 kJ chez un coureur entraîné
} as const;

/**
 * Les aptitudes de chaque profil (UF 6.10), rapportées au coureur de référence de même forme : le seuil ne change pas (« à forme égale »), ni la masse
 * (son modèle de lui la suppose ; le poids du grimpeur viendra plus tard). Le sprinteur a du sprint et de la force (W′), peu de fond ; le rouleur du fond,
 * moins de force ; le grimpeur et l'attaquant de la force pour les efforts courts. Il les connaît, comme sa forme.
 */
export const APTITUDES: Readonly<Record<ProfilCoureur, { readonly fond_ratio: number; readonly force_ratio: number; readonly sprint_ratio: number }>> = {
  polyvalent: { fond_ratio: 1, force_ratio: 1, sprint_ratio: 1 },
  rouleur: { fond_ratio: 1.1, force_ratio: 0.9, sprint_ratio: 0.95 },
  sprinteur: { fond_ratio: 0.95, force_ratio: 1.2, sprint_ratio: 1.25 },
  grimpeur: { fond_ratio: 1.05, force_ratio: 1.1, sprint_ratio: 0.85 },
  attaquant: { fond_ratio: 1, force_ratio: 1.1, sprint_ratio: 1 },
  opportuniste: { fond_ratio: 1, force_ratio: 1, sprint_ratio: 1.05 },
};

/**
 * Fond : chaque joule de travail use le fond d'un poids qui croît avec l'intensité I = puissance / seuil nominal :
 * poids = (I / I_réf)^n, I plafonnée à 1 (au-dessus du seuil, c'est la force qui encaisse).
 * Valeurs choisies pour les ordres de grandeur d'une étape, pas tirées d'une publication : 1 h à 90 % du seuil use 4 fois plus
 * que 1 h à 55 % ; 6 h à 70 % en usent 60 % ; un régime d'étape normal ne vide jamais le fond.
 */
export const FOND = {
  intensiteReference_ratio: 0.7, // intensité d'un régime d'étape : poids 1
  exposant: 2, // à travail égal, 90 % du seuil pèse 2,7 fois 55 %
  intensiteMax_ratio: 1, // plafond de l'intensité qui compte
} as const;

/**
 * Force (W′) : au-dessus du seuil elle baisse de (P − seuil)·dt ; en dessous elle remonte au rythme
 * rendement × (seuil − P) × (maximum − niveau) / maximum (forme du modèle différentiel de W′, Skiba et al., 2015).
 * La recharge s'annule au seuil (continuité avec la dépense) et ne peut jamais dépasser ce qu'on économise : on ne gagne rien à osciller autour du seuil.
 */
export const FORCE = {
  rendementRecharge_ratio: 0.2, // part de l'écart au seuil qui se convertit en recharge ; 0,2 donne une constante de temps au repos d'environ 320 s
} as const;

/** Étape par défaut (UF 3.1) : une vraie route, assez longue pour ne jamais finir en test. */
export const ETAPE_PAR_DEFAUT = {
  type: 'plaine',
  longueur_m: 100_000,
} as const;

/** Vent par défaut : l'air est immobile. */
export const VENT_CALME = { vitesse_m_s: 0, provenance_rad: 0 } as const;

/** Reconnaissance de l'étape avant le départ (UF 3.8, 3b.2) : ce qu'elle rapporte du profil. */
export const RECONNAISSANCE = {
  pasTroncon_m: 200, // finesse du profil reconnu : la pente moyenne de chaque tronçon de 200 m
} as const;

export const OBSERVATION = {
  // Où la route est échantillonnée ; 0 = sous le coureur (pente, largeur ici). Tous les 10 m jusqu'à 100 m (un lacet fait plus de 30 m), puis plus espacé jusqu'à 250 m :
  // de quoi voir un virage à temps pour freiner à 25 m/s (90 m de freinage lisse).
  distancesRoute_m: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200, 250],
  visibilite_m: 150, // distance max à laquelle un autre coureur est vu
  // (UF 6.17) la course en direct : deux coureurs qui se suivent sont dans deux groupes s'il y a plus de 3 s entre eux (à la vitesse de celui de derrière)
  ecartGroupes_s: 3,
} as const;

/**
 * Le signe de peine (UF 6.2, décision du propriétaire : on ajoute ce que l'on voit sur un coureur quand l'estimation par ce qu'il fait seul est trop pauvre).
 * Ce que son visage et sa façon de pédaler montrent : son effort lissé sur 20 s (sa puissance sur son seuil du moment), en trois crans. À l'aise sous
 * 85 % de son seuil ; ça tire jusqu'à 102 % ; au-delà, à bloc. Grossier exprès : il ne dit ni les watts, ni la force qui reste.
 */
export const PEINE = {
  lissage_s: 20,
  tire_ratio: 0.85,
  bloc_ratio: 1.02,
} as const;

/**
 * Aspiration (UF 4.3) : modèle en cloche de l'archive (`archives/v0.1.2/docs/v0.0.2-aspiration.md`, v0.0.3a). Derrière UN coureur, la traînée de l'air est réduite de
 *   r = base · e^(−x / longueur) · e^(−y² / 2σ(x)²),  σ(x) = σ0 + élargissement · x,
 * où x est la distance entre sa roue arrière et ma roue avant (m) et y mon décalage latéral à son axe. Nulle si x < 0 (roues qui se chevauchent, ou il est derrière)
 * ou si x dépasse la portée. Plusieurs coureurs devant : cumul multiplicatif de TOUS les sillages à portée, 1 − Π(1 − rᵢ), plafonné à 85 % (UF 5.1).
 * Au centre du sillage : 0,5 m ≈ 38 %, 1 m ≈ 32 %, 3 m ≈ 16 %, 6 m ≈ 6 %. Le sillage ne dérive pas encore avec le vent de côté (éventails, UF 5.5).
 * UF 5.2 : derrière deux coureurs côte à côte, le sillage est plus large (le mur, ci-dessous).
 * UF 5.1 (recalage de l'archive v0.1.2a, sans toucher à l'axe) : le sillage s'élargit deux fois plus vite en aval (0,06 m par m au lieu de 0,03) et tous les sillages
 * comptent : une file abrite à 38 / 49 / 54 / 57 % aux rangs 2, 3, 4 et 8 (littérature : ~50 % aux rangs 3 et 4), un bloc de 8 à 45 % en moyenne (62 % au mieux).
 */
/**
 * L'emprise d'un coureur sur la route (UF 5.2) : son vélo (1,75 m) et ses épaules ou son guidon (0,5 m). Deux emprises ne sont jamais l'une dans l'autre :
 * le coureur l'évite de lui-même (Vouloir) ; s'il s'y trompe, la physique le retient (`separer`) et le compte. Pas de chute.
 */
export const EMPRISE = {
  longueur_m: 1.75,
  largeur_m: 0.5,
} as const;

export const ASPIRATION = {
  base_ratio: 0.45,
  longueur_m: 3,
  sigma0_m: 0.35,
  elargissement_ratio: 0.06,
  portee_m: 14,
  plafond_ratio: 0.85,
  /**
   * Le mur (UF 5.2) : deux coureurs côte à côte font un obstacle plus large qu'un seul. Le sillage de chacun s'étend vers son voisin, d'une part
   * `remplissage_ratio` de l'écart entre leurs axes, d'autant moins qu'ils sont loin l'un de l'autre : pleinement jusqu'à 0,8 m d'axe à axe, plus du tout
   * au-delà de 1,3 m (0,85 m d'air entre les épaules) ; pleinement s'ils sont à la même hauteur à 0,5 m près, plus du tout à une longueur de vélo.
   * Derrière un coureur seul, rien ne change. Calé sur les formations (archive §3.2) : triangle inversé 55 % (littérature 55-60), losange 63 % (≈ 62),
   * bloc de 8 50 % en moyenne et 75 % au mieux (50-55 et 70-75).
   */
  mur: { remplissage_ratio: 0.25, lateralPlein_m: 0.8, lateralNul_m: 1.3, decalagePlein_m: 0.5, decalageNul_m: 1.75 },
  /**
   * L'abri décalé (UF 5.5) : le sillage part du corps du coureur de devant, pas de sa roue arrière. Roues qui se chevauchent (décalé : les emprises
   * l'imposent), on garde l'abri qu'il donne à sa roue arrière jusqu'à 0,5 m de chevauchement, puis de moins en moins, plus rien à 1,05 m (son corps
   * et le mien à la même hauteur). Calé sur la littérature : aligné 44 %, décalé et chevauché de 0 à 30 % (Kyle 1979, cité par Belloli et al. 2016) ;
   * l'écart de côté y pèse plus que l'écart en long ; côte à côte, rien. Ici, à mi-roue : 23 % décalé de 0,4 m, 16 % à 0,5 m, 10 % à 0,6 m.
   */
  chevauchement: { plein_m: 0.5, nul_m: 1.05 },
  /** Longueur du vélo, du pneu arrière au pneu avant : la position d'un coureur (s, d) est le milieu de son vélo. */
  longueurVelo_m: 1.75,
  /**
   * Le sillage dérive sous le vent de côté (UF 5.12) : il suit l'air apparent du coureur qui le fait. À une distance `ds` derrière lui (milieu à milieu),
   * son axe est décalé de `ds · tan β` sous le vent, β l'angle de l'air apparent à son avancement. Borné à 1,2 (50°) : au départ arrêté, l'air apparent
   * peut venir presque de côté, mais le sillage d'un coureur presque à l'arrêt ne compte guère.
   */
  deriveMax_ratio: 1.2,
} as const;

/**
 * Trajectoire : le décalage latéral d(s) qu'un coureur suit sur la chaussée (UF 3.5).
 * Chaque ligne est une cible (côté extérieur, centre, ou « course » : extérieur à l'entrée, intérieur au milieu du virage, extérieur à la sortie)
 * lissée par un noyau gaussien dont l'échelle se déduit des bornes de pente et de courbure du décalage : ces bornes sont tenues par construction.
 */
export const TRAJECTOIRE = {
  pas_m: 2, // pas d'échantillonnage de d(s) ; très inférieur à l'échelle de lissage (plusieurs dizaines de mètres)
  margeBord_m: 0.75, // le coureur reste à au moins 0,75 m du bord de la chaussée (guidon et épaules, marge de sécurité)
  penteMax_ratio: 0.05, // |d′| ≤ 5 cm de décalage par mètre : 1 m/s de vitesse latérale à 20 m/s, la limite de la physique
  courbureDecalageMax_par_m: 0.003, // |d″| ≤ 0,003 m⁻¹ : accélération latérale du décalage de 1,2 m/s² à 20 m/s (72 km/h)
  courbureNegligeable_par_m: 1 / 3000, // en deçà (rayon > 3 km), le virage est une droite : aucune ligne à choisir
  courbureComplete_par_m: 1 / 300, // au-delà (rayon < 300 m), le virage appelle toute l'amplitude de la ligne ; entre les deux, proportionnellement
  // Ligne de course, en part de la longueur du virage : le coureur prépare le virage à l'extérieur (avant l'entrée), reste à l'extérieur jusqu'à 5 %
  // du virage, rentre en douceur jusqu'à 20 % (apex tenu jusqu'à 80 %), puis ressort à l'extérieur, symétriquement.
  // Valeurs choisies en comparant des formes sur 146 virages réels (voir chantiers.md, UF 3.5) : cette forme est la plus rapide que la médiane dans tous.
  anticipationLigneCourse_ratio: 0.1, // longueur de route, avant l'entrée et après la sortie, où il se place à l'extérieur
  anticipationLigneCourseMax_m: 80, // plafond de cette longueur (un très long virage n'appelle pas 300 m de préparation)
  exterieurEntreeLigneCourse_ratio: 0.05,
  apexLigneCourse_ratio: 0.2,
  securiteEchelle_ratio: 1.05, // marge sur l'échelle de lissage (noyau tronqué et échantillonné)
  noyauEcartsTypes: 4, // le noyau gaussien est tronqué à ± 4 écarts types
  fenetreAmplitudeEcartsTypes: 3, // l'amplitude permise est la demi-largeur utile la plus étroite à ± 3 écarts types (ce que le lissage mélange vraiment)
} as const;

/**
 * Virages : la vitesse de sécurité (UF 3.6). Le coureur ne dépasse jamais la vitesse que lui permet l'accélération latérale qu'il s'autorise (la prudence)
 * sur le rayon qu'il décrit, et il freine à l'avance pour y arriver. L'adhérence est ce que la route tient : la sortie de chaussée commence au-delà.
 */
export const VIRAGE = {
  accelerationLateralePrudence_m_s2: 3.0, // ≈ 0,3 g, environ 17° d'inclinaison : un rayon de 20 m (lacet) se prend à 28 km/h, 100 m à 62 km/h
  accelerationLateraleAdherence_m_s2: 4.5, // ≈ 0,46 g, environ 25° d'inclinaison, sur route sèche ; la marge couvre ce que la limite de prudence néglige
  freinageAnticipe_m_s2: 3.5, // freinage avec lequel le coureur prépare un ralentissement : lisse, avant le virage
  freinageMaximal_m_s2: 6.0, // freinage maximal, sec : la physique ne ralentit jamais plus vite
  pasAnticipation_m: 5, // la route devant est examinée tous les 5 m
  margeAnticipation_m: 10, // distance ajoutée à la distance de freinage pour regarder devant
  anticipationMax_m: 250, // on ne regarde jamais plus loin
} as const;
