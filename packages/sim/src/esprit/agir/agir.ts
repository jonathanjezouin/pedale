import type { Agir, GrandeurCadree, MemoireAgir, RoueTenue, TenueDeRoue, Volontes } from '../../contrats/index.ts';
import { ABRI, BALANCIER, CONDUITE, EFFORT, ROUE } from '../parametres.ts';

const ABRI_VELO_M = ABRI.longueurVelo_m;

const viseeDe = (v: Volontes, grandeur: GrandeurCadree, parDefaut: number): number =>
  v.manoeuvre.visees.find((x) => x.grandeur === grandeur)?.valeur ?? parDefaut;
const borner = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));
const m = (x: number): string => x.toFixed(1).replace('.', ',');

/**
 * Il se laisse rejoindre (UF 4.5) : la roue n'est pas encore devant lui, et elle est tout entière derrière lui ou à côté de lui. Des roues qui se
 * chevauchent dans son axe, ce n'est pas cela : il est trop près, et il freine s'il le faut.
 */
export const seLaisseRejoindre = (r: RoueTenue): boolean =>
  r.ecartRoues_m < 0 && (r.ecartRoues_m <= -2 * ABRI_VELO_M || Math.abs(r.ecartLateral_m) >= ROUE.ecartLateralRejoindre_m);

/**
 * La vitesse qu'il vise pour tenir la roue (UF 4.4) : celle de la roue, plus de quoi refermer l'écart en trop (ou le rouvrir s'il est trop près).
 * Près de la roue, proportionnellement à l'écart ; plus loin, au plus `vitesseApprocheMax_m_s`, et jamais plus que ce qui lui laisse ralentir de
 * `decelerationApproche_m_s2` avant d'y arriver : il revient sans arriver trop vite, donc sans passer la roue. Dans l'autre sens (UF 4.5), quand la roue
 * est derrière lui ou à sa hauteur (il se laisse rejoindre), il roule au plus `margeRejoindre_m_s` moins vite qu'elle, de moins en moins à mesure
 * qu'elle passe : elle arrive devant lui à sa vitesse. C'est la même loi : anticiper, pour ne pas avoir à relancer ni à freiner.
 */
export function vitesseDeTenue_m_s(r: RoueTenue): number {
  const e = r.ecartRoues_m - r.ecartVise_m;
  const relative = e >= 0
    ? Math.min(ROUE.gainEcart_par_s * e, ROUE.vitesseApprocheMax_m_s, Math.sqrt(2 * ROUE.decelerationApproche_m_s2 * e))
    : Math.max(ROUE.gainEcart_par_s * e, seLaisseRejoindre(r) ? -(r.margeRejoindre_m_s ?? ROUE.margeRejoindre_m_s) : -ROUE.vitesseApprocheMax_m_s);
  return Math.max(0, r.vitesseRoue_m_s + relative);
}

/** La résistance qu'il croit devoir vaincre à sa vitesse (pente, roulement, air moins son abri), d'après son idée de lui (`EFFORT`), plus l'erreur qu'il a constatée. */
function resistanceCrue_N(r: RoueTenue, ecartAcceleration_m_s2: number): number {
  const v = r.vitesse_m_s;
  return EFFORT.masse_kg * EFFORT.gravite_m_s2 * (r.pente_ratio + EFFORT.resistanceRoulement_ratio)
    + (1 - r.abri_ratio) * 0.5 * EFFORT.densiteAir_kg_m3 * EFFORT.surfaceAero_m2 * v * v + EFFORT.masse_kg * ecartAcceleration_m_s2;
}

interface Tenue { readonly puissance_w: number; readonly freinage_ratio: number; readonly tenue: TenueDeRoue }

/**
 * Tenir la roue : l'accélération qui le mène à sa vitesse de tenue en `tempsReponse_s`, bornée, puis l'effort que son modèle donne pour l'obtenir, borné
 * par ce qu'il s'accorde (`puissanceMax_w`) ; s'il doit ralentir plus que la roue libre ne le fait, il freine. Il compare l'accélération qu'il constate
 * à celle qu'il attendait au pas d'avant, et accompagne ce qu'il voit la roue faire (accélérer, ralentir), et corrige peu à peu son idée de l'effort (vent, erreur de modèle). Freiner pour un virage passe avant.
 */
function tenirLaRoue(r: RoueTenue, instant_s: number, freinVirage_ratio: number, precedente: TenueDeRoue | null): Tenue {
  const v = r.vitesse_m_s;
  let ecart_m_s2 = precedente?.ecartAcceleration_m_s2 ?? 0;
  if (precedente && Number.isFinite(precedente.accelerationPrevue_m_s2) && instant_s > precedente.instant_s) {
    const constatee_m_s2 = (v - precedente.vitesse_m_s) / (instant_s - precedente.instant_s);
    ecart_m_s2 = borner(ecart_m_s2 + ROUE.apprentissage_ratio * (precedente.accelerationPrevue_m_s2 - constatee_m_s2), -ROUE.ecartAccelerationMax_m_s2, ROUE.ecartAccelerationMax_m_s2);
  }
  // il voit la roue accélérer ou ralentir (d'un pas à l'autre) et l'accompagne, au lieu d'attendre que l'écart change
  // (la même roue : s'il vient d'en changer, l'écart de vitesse entre l'ancienne et la nouvelle n'est pas une accélération, UF 5.7)
  // (une allure, UF 5.11, n'est pas une roue : il ne l'accompagne pas)
  const memeRoue = precedente !== null && (precedente.roue === undefined || precedente.roue === r.id) && !r.allure;
  const roueAccelere_m_s2 = precedente && memeRoue && instant_s > precedente.instant_s ? (r.vitesseRoue_m_s - precedente.vitesseRoue_m_s) / (instant_s - precedente.instant_s) : 0;
  // il se laisse rejoindre (la roue n'est pas encore devant lui) : il lève le pied en douceur, comme il arrive sur une roue par l'arrière
  const rejoint = seLaisseRejoindre(r);
  const decelerationMax_m_s2 = rejoint ? ROUE.decelerationApproche_m_s2 : ROUE.decelerationMax_m_s2;
  // une allure (UF 5.11), il la prend sans à-coup
  const accelerationMax_m_s2 = r.allure ? BALANCIER.accelerationAllure_m_s2 : ROUE.accelerationMax_m_s2;
  const brute_m_s2 = borner(roueAccelere_m_s2 + (vitesseDeTenue_m_s(r) - v) / (r.allure ? BALANCIER.reponseAllure_s : ROUE.tempsReponse_s), r.allure ? -Math.min(decelerationMax_m_s2, BALANCIER.accelerationAllure_m_s2) : -decelerationMax_m_s2, accelerationMax_m_s2);
  // dans une file (UF 5.4) : quand la roue ralentit, tant qu'il a de la marge, il ne ralentit pas plus fort qu'elle ; l'écart se resserre un peu,
  // mais le ralentissement ne grandit pas de roue en roue jusqu'en queue de la file (quand elle ne ralentit pas, en descente, il garde l'écart)
  const enFile = !rejoint && Math.abs(v - r.vitesseRoue_m_s) < ROUE.enFile_m_s && r.ecartRoues_m < r.ecartVise_m + ROUE.enFile_m;
  const marge = enFile && r.ecartRoues_m - Math.max(0, v - r.vitesseRoue_m_s) * ROUE.delaiFile_s > ROUE.ecartViseMin_m + ROUE.margeFile_m;
  const voulue_m_s2 = marge && roueAccelere_m_s2 < -ROUE.roueRalentit_m_s2 ? Math.max(brute_m_s2, roueAccelere_m_s2) : brute_m_s2;
  const resistance_N = resistanceCrue_N(r, ecart_m_s2);
  const vMin = Math.max(v, 1);
  const puissance_w = freinVirage_ratio > 0 ? 0 : borner(vMin * (EFFORT.masse_kg * voulue_m_s2 + resistance_N), 0, r.puissanceMax_w);
  const sansFrein_m_s2 = (puissance_w / vMin - resistance_N) / EFFORT.masse_kg;
  const manque_m_s2 = sansFrein_m_s2 - voulue_m_s2;
  // il se laisse rejoindre (la roue n'est pas encore devant lui) : roue libre, sans freiner
  // dans une roue, il ne freine que s'il le faut (UF 5.4) : quand, en roue libre, il ne cesserait pas de se rapprocher de la roue avant d'en être
  // à `ecartViseMin_m`, ou qu'il y est déjà ; sinon il se laisse rouler et l'écart se resserre un peu. Freiner pour un rien fait freiner toute la file derrière lui, de plus en plus fort
  const approche_m_s = v - r.vitesseRoue_m_s;
  const reste_m = Math.max(r.ecartRoues_m - ROUE.ecartViseMin_m - ROUE.margeFile_m, 0.01);
  const vaToucher = approche_m_s > 0 && (approche_m_s * approche_m_s) / (2 * reste_m) > ROUE.prudence_ratio * (roueAccelere_m_s2 - sansFrein_m_s2);
  const tropPres = r.ecartRoues_m < ROUE.ecartViseMin_m; // déjà trop près (la roue le retient) : il freine pour reprendre de l'air
  // (une allure, UF 5.11, il la laisse venir en roue libre : il ne freine pas pour elle)
  const freinRoue_ratio = puissance_w === 0 && !rejoint && !r.allure && (!enFile || vaToucher || tropPres) && manque_m_s2 > CONDUITE.decelerationNegligeable_m_s2 ? borner(manque_m_s2 / CONDUITE.freinageMaxCorps_m_s2, 0, 1) : 0;
  const freinage_ratio = Math.max(freinVirage_ratio, freinRoue_ratio);
  // il n'apprend rien d'un pas où il freine pour un virage : la route peut le retenir plus que ses freins (filet de sécurité du monde)
  const prevue_m_s2 = freinVirage_ratio > 0 ? NaN : sansFrein_m_s2 - freinage_ratio * CONDUITE.freinageMaxCorps_m_s2;
  return { puissance_w, freinage_ratio, tenue: { instant_s, vitesse_m_s: v, vitesseRoue_m_s: r.vitesseRoue_m_s, roue: r.id, accelerationPrevue_m_s2: prevue_m_s2, ecartAcceleration_m_s2: ecart_m_s2 } };
}

/**
 * Étage 4 : traduit la Manœuvre en Commandes. Ne décide rien de nouveau. Une décélération voulue devient un freinage, d'après ce qu'il croit que ses freins donnent.
 * Quand la manœuvre tient une roue (UF 4.4), c'est Agir qui règle l'effort pour tenir l'écart voulu, dans la borne qu'elle lui donne.
 */
export const agir: Agir = (volontes, memoire) => {
  const decelerationVisee_m_s2 = viseeDe(volontes, 'decelerationVisee_m_s2', 0);
  const freinVirage_ratio = Math.min(1, Math.max(0, decelerationVisee_m_s2 / CONDUITE.freinageMaxCorps_m_s2));
  const r = volontes.roue;
  const t = r ? tenirLaRoue(r, volontes.instant_s, freinVirage_ratio, memoire.tenue) : null;
  const puissanceVisee_w = t ? t.puissance_w : viseeDe(volontes, 'puissanceVisee_w', 0);
  const freinage_ratio = t ? t.freinage_ratio : freinVirage_ratio;
  const memoireSuivante: MemoireAgir = { dernierInstant_s: volontes.instant_s, tenue: t ? t.tenue : null };
  const derriere_m = r ? -r.ecartRoues_m - 2 * ABRI_VELO_M : 0;
  const resume = r && seLaisseRejoindre(r)
    ? `Je me laisse rejoindre par ${r.id} (${derriere_m > 0 ? `${m(derriere_m)} m derrière moi` : 'à ma hauteur'}, à ${(r.vitesseRoue_m_s * 3.6).toFixed(1).replace('.', ',')} km/h) : `
      + `${freinage_ratio > 0 ? `je freine à ${(freinage_ratio * 100).toFixed(0)} %` : `je pédale à ${puissanceVisee_w.toFixed(0)} W`}.`
    : r?.allure
    ? `${r.allure === 'tete' ? 'Je mène' : 'Je roule avec le groupe'}, à ${(r.vitesseRoue_m_s * 3.6).toFixed(1).replace('.', ',')} km/h : ${freinage_ratio > 0 ? `je freine à ${(freinage_ratio * 100).toFixed(0)} %` : `je pédale à ${puissanceVisee_w.toFixed(0)} W`}.`
    : r
    ? `Je tiens la roue de ${r.id} (${m(r.ecartRoues_m)} m, je vise ${m(r.ecartVise_m)} m) : ${freinage_ratio > 0 ? `je freine à ${(freinage_ratio * 100).toFixed(0)} %` : `je pédale à ${puissanceVisee_w.toFixed(0)} W`}.`
    : freinage_ratio > 0 ? `Je freine à ${(freinage_ratio * 100).toFixed(0)} %.` : `Je pédale à ${puissanceVisee_w.toFixed(0)} W.`;
  const resumeComplet = volontes.relais ? `${resume} Je fais signe à ${volontes.relais.id} de passer.` : resume;
  return {
    sortie: {
      etage: 'commandes',
      instant_s: volontes.instant_s,
      puissanceVisee_w,
      positionLateraleVisee_m: viseeDe(volontes, 'positionLateraleVisee_m', 0),
      freinage_ratio,
      // il cède le relais (UF 4.5) : il fait signe à celui qui est dans sa roue de passer
      ...(volontes.relais ? { signeDePasser: true } : {}),
    },
    memoire: memoireSuivante,
    resume: resumeComplet,
    raisons: [
      r?.allure
        ? { code: 'tenir_l_allure', explication: `Je règle mon effort pour rouler à ${(r.vitesseRoue_m_s * 3.6).toFixed(1).replace('.', ',')} km/h, sans dépasser ${r.puissanceMax_w.toFixed(0)} W.` }
        : r
        ? { code: 'tenir_la_roue', explication: `Je règle mon effort pour rester à ${m(r.ecartVise_m)} m de sa roue, sans dépasser ${r.puissanceMax_w.toFixed(0)} W.` }
        : { code: 'traduction_manoeuvre', explication: freinage_ratio > 0 ? 'Je traduis ma manœuvre en freinage (et je ne pédale pas).' : 'Je traduis ma manœuvre en effort sur les pédales.' },
    ],
  };
};
