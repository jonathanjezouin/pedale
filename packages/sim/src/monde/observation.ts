import type {
  CoureurId, CoureurVisible, EchantillonRoute, Observation, Peine,
} from '../contrats/index.ts';
import type { CoureurReel, EtatMonde } from './etat.ts';
import { OBSERVATION, PEINE } from './parametres.ts';
import { airRelatif } from './vent.ts';

/** Le signe de peine qu'on lit sur un coureur (UF 6.2) : son effort lissé, en trois crans. */
export function peineVue(effortLisse_ratio: number): Peine {
  return effortLisse_ratio >= PEINE.bloc_ratio ? 'bloc' : effortLisse_ratio >= PEINE.tire_ratio ? 'tire' : 'aise';
}

function trouver(monde: EtatMonde, id: CoureurId): CoureurReel {
  const c = monde.coureurs.find((x) => x.id === id);
  if (!c) throw new Error(`Coureur inconnu : ${id}`);
  return c;
}

/**
 * Construit ce que le monde EXPOSE au coureur `id`. Seul point de lecture de la vérité par un coureur :
 * tout ce qui n'est pas copié ici (masse, puissance maximale réelle…) lui reste invisible.
 */
export function observer(monde: EtatMonde, id: CoureurId): Observation {
  const moi = trouver(monde, id);
  const distanceArrivee_m = Math.max(0, monde.etape.longueur_m - moi.position.s_m);

  const routeDevant: EchantillonRoute[] = OBSERVATION.distancesRoute_m
    .filter((devant_m) => devant_m <= distanceArrivee_m)
    .map((devant_m) => {
      const s_m = Math.min(moi.position.s_m + devant_m, monde.etape.longueur_m);
      const r = monde.etape.lire(s_m);
      return {
        devant_m,
        pente_ratio: r.pente_ratio,
        courbure_rad_m: r.courbure_rad_m,
        // Route symétrique autour de l'axe ; la chaussée seule (l'accotement n'est pas une route).
        demiLargeurGauche_m: r.largeurChaussee_m / 2,
        demiLargeurDroite_m: r.largeurChaussee_m / 2,
        // Pas de ligne : le coureur trace la sienne sur ce qu'il voit (UF 3b.3). Les lignes de l'étape servent à l'affichage et de référence aux tests.
      };
    });

  // Le vent ressenti est l'air apparent : avancement et vent réel composés, relativement au cap du coureur.
  const cap_rad = monde.etape.lire(Math.min(moi.position.s_m, monde.etape.longueur_m)).cap_rad + moi.position.capRelatif_rad;
  const air = airRelatif(monde.vent, cap_rad, moi.vitesse_m_s);
  const ventRessenti = { vitesse_m_s: air.apparente_m_s, provenance_rad: air.provenanceApparente_rad };

  const coureursVisibles: CoureurVisible[] = monde.coureurs
    // Les autres coureurs encore en course, à portée de vue (devant ou derrière) : leur position relative (milieu du vélo à milieu du vélo) et leur vitesse (UF 4.2).
    .filter((c) => c.id !== id && c.arrivee_s === null && Math.abs(c.position.s_m - moi.position.s_m) <= OBSERVATION.visibilite_m)
    .map((c) => ({
      id: c.id,
      ecartDevant_m: c.position.s_m - moi.position.s_m,
      ecartLateral_m: c.position.d_m - moi.position.d_m,
      vitesse_m_s: c.vitesse_m_s,
      signeDePasser: c.signeDePasser,
      peine: peineVue(c.effortLisse_ratio),
    }));

  return {
    etage: 'observation',
    instant_s: monde.instant_s,
    corps: {
      vitesse_m_s: moi.vitesse_m_s,
      puissanceDelivree_w: moi.puissanceDelivree_w,
      fond_ratio: moi.fond_j / moi.fondMax_j,
      force_ratio: moi.force_j / moi.forceMax_j,
    },
    position: { ...moi.position },
    distanceArrivee_m,
    routeDevant,
    vent: ventRessenti,
    coureursVisibles,
    parcoursReconnu: moi.parcoursReconnu,
  };
}
