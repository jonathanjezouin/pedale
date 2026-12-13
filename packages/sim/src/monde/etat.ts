import type { CoureurId, PositionRoute, ProfilConnu } from '../contrats/index.ts';
import type { Etape } from './etape.ts';
import type { VentReel } from './vent.ts';

/** Vérité sur un coureur. Les champs « cachés » ne sont jamais exposés par l'Observation. */
export interface CoureurReel {
  readonly id: CoureurId;
  readonly position: PositionRoute;
  readonly vitesse_m_s: number;
  readonly puissanceDelivree_w: number;
  /** Vitesse latérale (m/s, positive à gauche) : le déplacement de côté a une inertie (UF 3.7). */
  readonly vitesseLaterale_m_s: number;
  /** Vitesse de sécurité au dernier pas (UF 3.6) : pour les diagnostics ; le coureur ne la connaît pas, la physique la lui applique. */
  readonly limiteVirage_m_s: number;
  /** Vitesse que la sécurité a retirée au dernier pas (m/s) : 0 quand le coureur a freiné de lui-même comme il fallait (UF 3.7). */
  readonly ralentiParSecurite_m_s: number;
  /** Fond : usure de la journée, en joules pondérés par l'intensité (UF 3.3b). Ne se recharge pas pendant l'étape. */
  readonly fond_j: number;
  readonly fondMax_j: number;
  /** Force (W′) : ce qu'on peut dépenser au-dessus du seuil, avant d'être ramené au seuil (UF 3.3a). */
  readonly force_j: number;
  readonly forceMax_j: number;
  /** Travail mécanique fourni depuis le départ, ∑ P·dt. Ne se recharge jamais ; distinct du fond (UF 3.3a). */
  readonly travail_j: number;
  /** Le profil de l'étape qu'il a reconnu avant le départ (null : il ne l'a pas reconnu) ; exposé tel quel par l'Observation (UF 3b.2). */
  readonly parcoursReconnu: ProfilConnu | null;
  /**
   * Instant où il a franchi la ligne d'arrivée (interpolé dans le pas) ; null tant qu'il court (UF 4.2). Un coureur arrivé ne court plus : il reste
   * sur la ligne, n'observe ni ne décide plus, et les autres ne le voient plus.
   */
  readonly arrivee_s: number | null;
  /** Part de la traînée de l'air évitée au dernier pas grâce au sillage des coureurs devant (UF 4.3) : 0 = plein vent. Pour les diagnostics ; le coureur ne la lit pas. */
  readonly abri_ratio: number;
  /** Le signe qu'il fait au dernier pas (UF 4.5 : il cède le relais) ; un geste, que les autres voient. */
  readonly signeDePasser: boolean;
  /** Fois où la physique l'a retenu de rentrer dans un autre (UF 5.2) : depuis le départ ; 0 tant qu'il évite les autres de lui-même. */
  readonly contacts_n: number;
  /**
   * Son effort, lissé sur `PEINE.lissage_s` : sa puissance sur son seuil du moment (UF 6.2). C'est ce que son visage et sa façon de pédaler montrent :
   * l'Observation n'en expose qu'un signe grossier, en trois crans (`peineVue`).
   */
  readonly effortLisse_ratio: number;
  // — cachés —
  readonly masse_kg: number;
  /** Puissance maximale de sprint : la physique ne délivre jamais plus. */
  readonly puissanceMax_w: number;
  /** Puissance soutenable (seuil, « puissance critique ») : au-dessus, la force se vide ; en dessous, elle se recharge. */
  readonly seuil_w: number;
  /** Part du seuil perdue quand le fond est vide (0 = le fond n'agit pas sur le seuil). */
  readonly sensibiliteFond_ratio: number;
}

/** Vérité du monde à un instant. */
export interface EtatMonde {
  readonly instant_s: number;
  /** La route : lue (jamais écrite) par la physique et par l'Observation. */
  readonly etape: Etape;
  /** Vent uniforme sur toute l'étape (UF 3.2). */
  readonly vent: VentReel;
  readonly coureurs: readonly CoureurReel[];
}
