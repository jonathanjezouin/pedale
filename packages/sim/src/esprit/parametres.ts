// Paramètres chiffrés de l'esprit du coureur témoin (chantier 1). Valeurs triviales, à remplacer par
// les profils de coureurs au chantier 6.

export const TEMOIN = {
  vitesseCible_m_s: 10, // 36 km/h
  toleranceVitesse_m_s: 0.3, // en dessous de (cible - tolérance), il se juge « trop lent »
  puissanceEntretien_w: 225, // ordre de grandeur de la puissance qui tient 10 m/s sur le plat
  gainPuissance_w_par_m_s: 60, // watts ajoutés par m/s de retard sur la cible
  puissanceSoutenableBase_w: 250, // puissance qu'il croit tenir longtemps, réserve pleine (> entretien)
  partReserveSurSoutenable_ratio: 0.4, // part de la puissance soutenable qui dépend de la réserve
  margeCadrePuissance_ratio: 1.15, // le cadre autorise jusqu'à +15 % au-dessus du soutenable
} as const;

/** Cadence et seuils du Vouloir hiérarchique du témoin. */
export const VOULOIR = {
  cadenceIntention_s: 10, // l'intention se réévalue au plus tard toutes les 10 s
  seuilReserveBasse_ratio: 0.3, // événement « reserve_basse » : déclenche l'intention
  seuilReserveVide_ratio: 0.05, // en dessous : l'intention déclare qu'elle ne peut plus rien tenir
  seuilFinProche_m: 500, // événement « fin_de_piste_proche » : déclenche l'objectif
  plafondObjectifNormal_ratio: 1.3, // cadre de l'objectif : puissance <= soutenable x 1,30
  plafondObjectifEnForce_ratio: 1.5, // en finale
  plafondObjectifPrudent_ratio: 1.0, // quand la réserve est vide
} as const;

/** Ce que le témoin pense de la route devant (UF 3.7) : à partir de quelle courbure il y voit un virage. */
export const INTERPRETATION = {
  courbureVirage_par_m: 1 / 400, // un rayon de 400 m ou moins est un virage
} as const;

/**
 * Prudence, freinage et ligne du témoin (UF 3.7). Ce sont SES croyances sur lui-même, pas la vérité du monde : la route tient 3,0 m/s²
 * (`VIRAGE` de `monde/`), il s'en autorise 2,7 ; il freine à 2,5 m/s² quand la route le permet à 3,5. Le filet de sécurité de la physique ne sert donc que s'il s'est trompé.
 */
export const CONDUITE = {
  margeBordVoulue_m: 0.75, // reste à 0,75 m au moins du bord de la chaussée
  accelerationLateraleVoulue_m_s2: 2.7, // ce qu'il s'autorise en virage (≈ 0,28 g)
  freinageConfortable_m_s2: 2.5, // avec quoi il prépare un ralentissement
  margeVitesseFreinage_m_s: 0.5, // il commence à freiner dès qu'il est à moins de 0,5 m/s de la vitesse permise
  gainFreinage_par_s: 2, // décélération en plus par m/s au-dessus de la vitesse permise
  freinageMaxVoulu_m_s2: 4.5, // il ne demande pas plus à ses freins
  freinageMaxCorps_m_s2: 4.9, // ce qu'il croit que ses freins donnent à fond (0,5 g)
  decelerationNegligeable_m_s2: 0.05, // en dessous, il ne touche pas aux freins
  vitesseMaxCroyance_m_s: 25, // il ne se croit jamais capable de rouler plus vite
} as const;

/** Choix de la ligne par le témoin (UF 3.7) : la ligne de course dans un virage marqué, la médiane sinon. */
export const LIGNE = {
  rayonMaxVirageMarque_m: 250, // un virage plus ouvert ne vaut pas la peine de s'écarter de l'axe
  angleMinVirageMarque_rad: 0.5, // et il doit tourner d'au moins 29° sur ce qu'on voit
  angleMinDansLeVirage_rad: 0.15, // une fois dedans, on garde la ligne tant qu'il reste 9° à tourner
  vitesseMiniLigne_m_s: 4, // sous 14 km/h, la ligne ne change plus rien
  horizonMini_m: 40, // distance à laquelle il commence à se placer pour un virage : au moins 40 m...
  horizonTemps_s: 6, // ... et 6 secondes de route
  anticipationLaterale_s: 0.8, // il vise le décalage de la ligne 0,8 s devant lui (le temps de se déplacer de côté), au moins 10 m
  anticipationLateraleMini_m: 10,
  flaneriePeriodeLente_s: 120, // quand rien ne l'y oblige il ne reste pas rivé au centre : il dérive lentement de part et d'autre...
  flaneriePeriodeRapide_s: 70, // ... deux oscillations lentes se mêlent, pour que cela ne se voie pas comme une sinusoïde
  flanerieAmplitude_m: 0.9, // au plus 0,9 m de l'axe (la chaussée en fait au moins 5 m de large)
  flaneriePartRapide: 0.3,
} as const;
