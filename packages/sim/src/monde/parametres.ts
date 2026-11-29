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
  puissanceMax_w: 400, // limite d'exécution : la physique ne délivre pas plus
  energieLongue_j: 2_000_000, // réserve de fond (arbitraire, trivial au chantier 1)
  energieCourte_j: 20_000, // réserve explosive (non consommée au chantier 1)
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
