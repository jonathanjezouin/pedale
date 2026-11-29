// Le vent réel et ce que le coureur en ressent (UF 3.2). Repère : celui du plan de la route (cap_rad : 0 = est, positif vers la gauche).

/** Vent uniforme de l'étape : sa vitesse et la direction D'OÙ IL VIENT, dans le repère du plan (comme `cap_rad`). */
export interface VentReel {
  readonly vitesse_m_s: number;
  /** Direction d'où vient le vent. Un coureur dont le cap est égal à cette direction roule face au vent. */
  readonly provenance_rad: number;
}

/** Le vent tel qu'un coureur qui roule à `vitesse_m_s` dans la direction `cap_rad` le rencontre. */
export interface AirRelatif {
  /** Vitesse de l'air le long de l'avancement : positive quand l'air vient de face (vitesse + vent de face). */
  readonly enAvant_m_s: number;
  /** Vitesse de l'air perpendiculaire à l'avancement : positive quand il vient de la gauche. */
  readonly travers_m_s: number;
  /** Vitesse de l'air par rapport au coureur (norme). */
  readonly apparente_m_s: number;
  /** D'où vient l'air apparent, relativement à l'avancement (0 = de face, positif = de la gauche). */
  readonly provenanceApparente_rad: number;
}

export function airRelatif(vent: VentReel, cap_rad: number, vitesse_m_s: number): AirRelatif {
  const ecart = vent.provenance_rad - cap_rad;
  const enAvant_m_s = vitesse_m_s + vent.vitesse_m_s * Math.cos(ecart);
  const travers_m_s = vent.vitesse_m_s * Math.sin(ecart);
  return {
    enAvant_m_s,
    travers_m_s,
    apparente_m_s: Math.hypot(enAvant_m_s, travers_m_s),
    provenanceApparente_rad: Math.atan2(travers_m_s, enAvant_m_s),
  };
}
