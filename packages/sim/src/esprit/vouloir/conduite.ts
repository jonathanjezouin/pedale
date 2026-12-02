import type { Croyances, EchantillonRoute, NomLigne, Penchant, Raison } from '../../contrats/index.ts';
import { CONDUITE, LIGNE } from '../parametres.ts';

// Ce que le coureur décide en roulant (UF 3.7) : sur quelle ligne se placer, et à quelle vitesse aborder ce qu'il voit devant.
// Tout est calculé à partir de ses CROYANCES. Le modèle de virage ci-dessous est SON idée de ce que la route tient, pas la vérité du monde.

const kmh = (m_s: number): string => (m_s * 3.6).toFixed(0);

export interface ChoixLigne { readonly ligne: NomLigne; readonly raison: Raison }

/** La ligne de course dans un virage marqué (proche, serré, qui tourne assez), la médiane sinon ; la médiane aussi quand on roule trop lentement pour que la ligne compte. */
export function choisirLigne(c: Croyances): ChoixLigne {
  const v = c.soi.vitesse_m_s;
  if (v < LIGNE.vitesseMiniLigne_m_s) {
    return { ligne: 'mediane', raison: { code: 'ligne_mediane', explication: `Je roule à ${kmh(v)} km/h : la ligne ne changerait rien, je reste au centre.` } };
  }
  const horizon_m = Math.max(LIGNE.horizonMini_m, LIGNE.horizonTemps_s * v);
  const virage = c.virages.find((x) =>
    x.rayon_m <= LIGNE.rayonMaxVirageMarque_m && x.devant_m <= horizon_m
    && x.angleVu_rad >= (x.devant_m <= 1 ? LIGNE.angleMinDansLeVirage_rad : LIGNE.angleMinVirageMarque_rad));
  if (virage) {
    const ou = virage.devant_m <= 1 ? 'Je suis dans' : `J'aborde, dans ${virage.devant_m.toFixed(0)} m,`;
    return {
      ligne: 'course',
      raison: {
        code: 'ligne_course',
        explication: `${ou} un virage à ${virage.sens} de rayon ${virage.rayon_m.toFixed(0)} m qui tourne d'environ ${(virage.angleVu_rad * 180 / Math.PI).toFixed(0)}° : je le coupe par la ligne de course.`,
      },
    };
  }
  return { ligne: 'mediane', raison: { code: 'ligne_mediane', explication: `Pas de virage marqué à moins de ${horizon_m.toFixed(0)} m : je roule librement, sans m'écarter beaucoup du centre.` } };
}

/**
 * Où il se met quand rien ne l'y oblige (ligne médiane) : pas rivé au centre, il dérive lentement de part et d'autre (deux oscillations lentes mêlées,
 * de phases propres à lui). Déterministe : une fonction du temps et de son penchant. Nul quand il roule trop lentement pour que cela compte.
 */
export function flanerie(c: Croyances, penchant: Penchant): number {
  if (c.soi.vitesse_m_s < LIGNE.vitesseMiniLigne_m_s) return 0;
  const t = c.instant_s;
  const lente = Math.sin((2 * Math.PI * t) / LIGNE.flaneriePeriodeLente_s + penchant.phaseLente_rad);
  const rapide = Math.sin((2 * Math.PI * t) / LIGNE.flaneriePeriodeRapide_s + penchant.phaseRapide_rad);
  return LIGNE.flanerieAmplitude_m * ((1 - LIGNE.flaneriePartRapide) * lente + LIGNE.flaneriePartRapide * rapide);
}

/** Décalage d'une ligne à `devant_m` devant, lu par interpolation entre les points de la route qu'il voit. */
export function decalageDeLaLigne(route: readonly EchantillonRoute[], ligne: NomLigne, devant_m: number): number {
  if (ligne === 'mediane' || route.length === 0) return 0;
  const premier = route[0] as EchantillonRoute, dernier = route[route.length - 1] as EchantillonRoute;
  if (devant_m <= premier.devant_m) return premier.lignes[ligne];
  if (devant_m >= dernier.devant_m) return dernier.lignes[ligne];
  let i = 0;
  while (i + 1 < route.length && (route[i + 1] as EchantillonRoute).devant_m < devant_m) i++;
  const a = route[i] as EchantillonRoute, b = route[i + 1] as EchantillonRoute;
  const u = (devant_m - a.devant_m) / (b.devant_m - a.devant_m);
  return a.lignes[ligne] * (1 - u) + b.lignes[ligne] * u;
}

export interface PlanFreinage {
  /** Vitesse la plus haute qu'il se permet maintenant, pour pouvoir ralentir à temps jusqu'à tout ce qu'il voit devant (Infinity : rien ne l'y oblige). */
  readonly vitessePermise_m_s: number;
  /** Décélération qu'il veut maintenant (0 : il ne freine pas). */
  readonly decelerationVisee_m_s2: number;
  /** Ce qui le limite : distance et rayon de ce qu'il a vu de plus contraignant. */
  readonly contrainte: { readonly devant_m: number; readonly rayonEffectif_m: number; readonly vitesseSure_m_s: number } | null;
}

/**
 * Anticipation d'un virage. En chaque point de la route devant lui, il estime la vitesse sûre sur son rayon (à son décalage prévu sur la ligne choisie),
 * puis la plus haute vitesse qu'il peut avoir maintenant pour ralentir sans à-coup jusque-là : √(v_sûre² + 2·a·distance). Il tient à cette enveloppe en freinant
 * dès qu'il s'en approche, et plus fort s'il la dépasse. Chaque point compte pour ses voisins (le virage peut commencer entre deux points) et sa distance
 * est celle du point précédent : il reste du côté prudent.
 */
export function planifierFreinage(c: Croyances, ligne: NomLigne): PlanFreinage {
  const route = c.routeDevant;
  const n = route.length;
  const courbureEff = route.map((p) => {
    const k = p.courbure_rad_m, d = p.lignes[ligne];
    return Math.abs(k) / Math.max(1 - k * d, 0.05);
  });
  let permise = Infinity;
  let contrainte: PlanFreinage['contrainte'] = null;
  for (let i = 0; i < n; i++) {
    const k = Math.max(courbureEff[i] as number, i > 0 ? (courbureEff[i - 1] as number) : 0, i + 1 < n ? (courbureEff[i + 1] as number) : 0);
    if (k < 1e-9) continue;
    const sure = Math.min(CONDUITE.vitesseMaxCroyance_m_s, Math.sqrt(CONDUITE.accelerationLateraleVoulue_m_s2 / k));
    const distance = i > 0 ? (route[i - 1] as EchantillonRoute).devant_m : 0;
    const v = Math.sqrt(sure * sure + 2 * CONDUITE.freinageConfortable_m_s2 * distance);
    if (v < permise) { permise = v; contrainte = { devant_m: (route[i] as EchantillonRoute).devant_m, rayonEffectif_m: 1 / k, vitesseSure_m_s: sure }; }
  }
  if (!Number.isFinite(permise)) return { vitessePermise_m_s: Infinity, decelerationVisee_m_s2: 0, contrainte: null };
  const v = c.soi.vitesse_m_s;
  const approche = Math.min(1, Math.max(0, (v - (permise - CONDUITE.margeVitesseFreinage_m_s)) / CONDUITE.margeVitesseFreinage_m_s));
  const decel = Math.min(CONDUITE.freinageMaxVoulu_m_s2, CONDUITE.freinageConfortable_m_s2 * approche + CONDUITE.gainFreinage_par_s * Math.max(0, v - permise));
  return { vitessePermise_m_s: permise, decelerationVisee_m_s2: decel < CONDUITE.decelerationNegligeable_m_s2 ? 0 : decel, contrainte };
}
