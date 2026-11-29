// Paramètres chiffrés du monde. Chaque valeur : nom avec unité, source ou justification.
// Valeurs de départ pour le coureur témoin (chantier 1) ; le chantier 3 les affinera.

export const PHYSIQUE = {
  gravite_m_s2: 9.81, // constante
  densiteAir_kg_m3: 1.225, // air standard au niveau de la mer, 15 °C
  surfaceAeroEfficace_m2: 0.3, // CdA d'un coureur en position de course (0,28 à 0,35 m² selon la position)
  resistanceRoulement_ratio: 0.0035, // Crr d'un bon pneu route sur asphalte (0,003 à 0,005)
  vitesseMax_m_s: 25, // plafond de vitesse sur route (90 km/h) : au-delà, le coureur freine ; la descente est limitée par la prudence, pas par la physique
  vitesseMiniPourForce_m_s: 1, // évite la division par zéro quand P/v à l'arrêt
  vitesseLateraleMax_m_s: 1, // un coureur ne se déplace pas latéralement plus vite
  pasDeTemps_s: 0.25, // pas fixe de la simulation
} as const;

export const COUREUR_TEMOIN = {
  masseAvecVelo_kg: 78, // 70 kg + 8 kg de vélo
  puissanceMax_w: 1_000, // sprint de 10 à 15 s d'un coureur fort ; la physique ne délivre jamais plus
  fond_j: 7_000_000, // fond : 6 h à 70 % du seuil en usent un peu plus de la moitié (voir FOND)
  sensibiliteFond_ratio: 0.08, // fond vide : seuil abaissé de 8 % ; 5 % après une longue étape normale
  seuil_w: 280, // puissance soutenable réelle : 4 W/kg pour 70 kg, un bon coureur
  explosion_j: 18_000, // W′ : 15 à 25 kJ chez un coureur entraîné
} as const;

/**
 * Fond : chaque joule de travail use le fond d'un poids qui croît avec l'intensité I = puissance / seuil nominal :
 * poids = (I / I_réf)^n, I plafonnée à 1 (au-dessus du seuil, c'est l'explosion qui encaisse).
 * Valeurs choisies pour les ordres de grandeur d'une étape, pas tirées d'une publication : 1 h à 90 % du seuil use 4 fois plus
 * que 1 h à 55 % ; 6 h à 70 % en usent 60 % ; un régime d'étape normal ne vide jamais le fond.
 */
export const FOND = {
  intensiteReference_ratio: 0.7, // intensité d'un régime d'étape : poids 1
  exposant: 2, // à travail égal, 90 % du seuil pèse 2,7 fois 55 %
  intensiteMax_ratio: 1, // plafond de l'intensité qui compte
} as const;

/**
 * Explosion (W′) : au-dessus du seuil elle baisse de (P − seuil)·dt ; en dessous elle remonte au rythme
 * rendement × (seuil − P) × (maximum − niveau) / maximum (forme du modèle différentiel de W′, Skiba et al., 2015).
 * La recharge s'annule au seuil (continuité avec la dépense) et ne peut jamais dépasser ce qu'on économise : on ne gagne rien à osciller autour du seuil.
 */
export const EXPLOSION = {
  rendementRecharge_ratio: 0.2, // part de l'écart au seuil qui se convertit en recharge ; 0,2 donne une constante de temps au repos d'environ 320 s
} as const;

/** Étape par défaut du coureur témoin (UF 3.1) : une vraie route, assez longue pour ne jamais finir en test. */
export const ETAPE_TEMOIN = {
  type: 'plaine',
  longueur_m: 100_000,
} as const;

/** Vent par défaut : l'air est immobile. */
export const VENT_CALME = { vitesse_m_s: 0, provenance_rad: 0 } as const;

export const OBSERVATION = {
  distancesRoute_m: [0, 10, 50, 100, 200], // où la route est échantillonnée ; 0 = sous le coureur (pente, largeur ici)
  visibilite_m: 150, // distance max à laquelle un autre coureur est vu
} as const;
