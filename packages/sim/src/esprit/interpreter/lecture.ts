// Lire la course (UF 6.2) : ce qu'il retient de chaque autre coureur, et ce qu'il en conclut de sa force, par rapport à lui. Tout vient de ce qu'il voit
// (places, vitesses, le signe de peine) et de SON modèle de l'effort : jamais des vrais chiffres. Rien ne s'en sert encore pour décider (UF 6.4 et suivantes).
import type { CroyanceAutre, EchantillonRoute, EstimationAutre, MemoireAutre, PartageRecent, Verdict } from '../../contrats/index.ts';
import { ABRI, EFFORT, LECTURE } from '../parametres.ts';
import { abriEn } from './abri.ts';

/** La puissance (W) qu'il croit qu'il faut pour rouler à `v` avec `abri_ratio`, sur `pente`, dans le vent : son modèle de lui, prêté aux autres (même masse). */
export function puissanceCrue(v: number, pente: number, ventDeFace_m_s: number, ventDeTravers_m_s: number, abri_ratio: number): number {
  const a = v + ventDeFace_m_s;
  const resistance_N = EFFORT.masse_kg * EFFORT.gravite_m_s2 * (pente + EFFORT.resistanceRoulement_ratio)
    + (1 - abri_ratio) * 0.5 * EFFORT.densiteAir_kg_m3 * EFFORT.surfaceAero_m2 * Math.hypot(a, ventDeTravers_m_s) * a;
  return Math.max(0, v * resistance_N);
}

/** La pente là où est un coureur `devant_m` devant lui (derrière lui : la sienne), d'après la route qu'il voit. */
function penteEn(route: readonly EchantillonRoute[], devant_m: number): number {
  let p = route[0];
  for (const r of route) { if (r.devant_m > devant_m) break; p = r; }
  return p?.pente_ratio ?? 0;
}

/** Les coureurs qu'il voit, et lui-même (en 0, 0), triés du plus en arrière au plus en avant : de quoi trouver vite ceux qui entourent un autre. */
type Place = { readonly ecartDevant_m: number; readonly ecartLateral_m: number };
const MOI: Place = { ecartDevant_m: 0, ecartLateral_m: 0 };

/** L'abri qu'il croit qu'a un autre, `x`, d'après les coureurs qu'il voit autour de lui, et lui-même (`tries` : tout le monde, du plus en arrière au plus en avant). */
function abriDe(x: Place, tries: readonly Place[], derive_ratio: number): number {
  const haut = x.ecartDevant_m + ABRI.longueurVelo_m + ABRI.portee_m + ABRI.mur.decalageNul_m;
  const bas = x.ecartDevant_m - ABRI.mur.decalageNul_m;
  // le premier au-dessus de `bas` (dichotomie), puis jusqu'à `haut`
  let lo = 0, hi = tries.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if ((tries[mid] as Place).ecartDevant_m <= bas) lo = mid + 1; else hi = mid; }
  // (sur le côté, seuls comptent ceux dont le sillage peut l'atteindre : à quatre largeurs de sillage, plus ce qu'il dérive sous le vent, plus le mur)
  const bande_m = LECTURE.bandeLaterale_m + Math.abs(derive_ratio) * (haut - bas);
  const autour: Place[] = [];
  for (let i = lo; i < tries.length; i++) {
    const a = tries[i] as Place;
    if (a.ecartDevant_m >= haut) break;
    if (a !== x && Math.abs(a.ecartLateral_m - x.ecartLateral_m) < bande_m) autour.push(a);
  }
  return abriEn(autour, x.ecartDevant_m, x.ecartLateral_m, derive_ratio);
}

/** Ce qu'il voit de la course à cet instant, pour la relire. */
export interface Vue {
  readonly instant_s: number;
  readonly autres: readonly CroyanceAutre[];
  /** Les coureurs de son groupe (UF 5.9 ; vide : il est seul) et son allure. */
  readonly membres: readonly string[];
  readonly allureGroupe_m_s: number;
  /** Son seuil cru : les autres sont jugés par rapport à lui. */
  readonly seuil_w: number;
  readonly routeDevant: readonly EchantillonRoute[];
  readonly ventDeFace_m_s: number;
  readonly ventDeTravers_m_s: number;
  readonly derive_ratio: number;
  /** (UF 6.11) Il force : en tête de son groupe, en côte, au-dessus de son seuil (`LECTURE.forceVue_ratio`) ; qui décroche alors a coincé. */
  readonly jeForce?: boolean;
}

/** Le travail de tête récent (UF 6.5), un `dt` plus tard : l'ancien s'efface (en `LECTURE.partage_s`), et `dt` compte s'il était dans le groupe, ou en tête. */
export function partagePlusTard(avant: PartageRecent | undefined, dt: number, enTete: boolean, dansLeGroupe: boolean): PartageRecent {
  const f = Math.exp(-Math.max(0, dt) / LECTURE.partage_s);
  return {
    tete_s: (avant?.tete_s ?? 0) * f + (enTete && dansLeGroupe ? dt : 0),
    groupe_s: (avant?.groupe_s ?? 0) * f + (dansLeGroupe ? dt : 0),
  };
}

/** Rapproche une borne de ce qu'une lecture indique, d'un tiers de l'écart, et seulement si elle la resserre (`vers` : +1 pour monter une borne basse, −1 pour descendre une haute). */
function rapprocher(borne: number | null, indique: number | null, vers: 1 | -1): number | null {
  if (indique === null) return borne;
  if (borne === null) return indique;
  return (indique - borne) * vers > 0 ? borne + (indique - borne) * LECTURE.rapprochement_ratio : borne;
}

/** Il relit la course : pour chaque coureur qu'il voit, ce qu'il en retient de plus ; les autres, il les garde tels qu'il s'en souvient. */
export function relireLaCourse(memoire: readonly MemoireAutre[], vue: Vue): MemoireAutre[] {
  const avant = new Map(memoire.map((m) => [m.id, m]));
  const membres = new Set(vue.membres);
  // celui qui mène son groupe : le plus en avant de son groupe (lui compris, en 0)
  let tete: string | null = null, teteDevant_m = 0;
  for (const a of vue.autres) if (membres.has(a.id) && a.ecartDevant_m > teteDevant_m) { tete = a.id; teteDevant_m = a.ecartDevant_m; }
  const tries: Place[] = [...vue.autres, MOI].sort((a, b) => a.ecartDevant_m - b.ecartDevant_m);
  const vus = new Set<string>();
  const sortie: MemoireAutre[] = [];
  for (const a of vue.autres) {
    vus.add(a.id);
    const m = avant.get(a.id);
    // (vu à sa lecture d'avant : le temps écoulé ; sinon, une cadence)
    const suivi = m !== undefined && vue.instant_s - m.dernierVu_s <= LECTURE.cadence_s * 1.5;
    const dt = suivi ? vue.instant_s - (m as MemoireAutre).dernierVu_s : LECTURE.cadence_s;
    const pente = penteEn(vue.routeDevant, a.ecartDevant_m);
    const dedans = membres.has(a.id);
    const abri = abriDe(a, tries, vue.derive_ratio);
    const acc = suivi && dt > 0 ? (a.vitesse_m_s - (m as MemoireAutre).vitesse_m_s) / dt : 0;
    const p_w = Math.max(0, puissanceCrue(a.vitesse_m_s, pente, vue.ventDeFace_m_s, vue.ventDeTravers_m_s, abri) + EFFORT.masse_kg * a.vitesse_m_s * acc);
    // (lissée comme se lit la peine ; la première fois, telle qu'il la voit)
    const lissee_w = suivi ? (m as MemoireAutre).puissanceLissee_w + (p_w - (m as MemoireAutre).puissanceLissee_w) * (1 - Math.exp(-dt / LECTURE.lissage_s)) : p_w;
    // ce que la peine lui dit de son seuil, à cette puissance (rapporté au sien) : à l'aise, au-dessus ; à bloc, au-dessous ; ça tire, entre les deux
    // (en descente, et le temps que sa lissée l'oublie, non : il y croit trop de puissance à qui roule en roue libre ou freine)
    const r = lissee_w / vue.seuil_w;
    const descente_s = pente < LECTURE.descente_ratio ? vue.instant_s : m?.descente_s ?? null;
    const lit = suivi && (descente_s === null || vue.instant_s - descente_s >= LECTURE.lissage_s);
    const bas = lit && a.peine !== undefined && a.peine !== 'bloc' ? r / (a.peine === 'aise' ? LECTURE.aiseMax_ratio : LECTURE.blocMin_ratio) : null;
    const haut = lit && (a.peine === 'bloc' || a.peine === 'tire') ? r / (a.peine === 'bloc' ? LECTURE.blocMin_ratio : LECTURE.aiseMax_ratio) : null;
    const pourRester_w = dedans ? puissanceCrue(vue.allureGroupe_m_s, pente, vue.ventDeFace_m_s, vue.ventDeTravers_m_s, abri) : m?.pourRester_w ?? 0;
    // il sort de son groupe, derrière lui, moins vite que le groupe, qui continue sans lui : un décrochage, s'il dure
    const sort = suivi && (m as MemoireAutre).dansMonGroupe && !dedans && a.ecartDevant_m < 0 && membres.size > 0 && a.vitesse_m_s < vue.allureGroupe_m_s;
    let enAttente = sort
      ? { depuis_s: vue.instant_s, pourRester_w: (m as MemoireAutre).pourRester_w, enCote: pente >= LECTURE.cote_ratio, ...(vue.jeForce ? { pendantMonEffort: true } : {}) }
      : dedans ? null : m?.sortie ?? null;
    const coince = enAttente?.pendantMonEffort === true && !dedans && vue.instant_s - enAttente.depuis_s >= LECTURE.confirme_s && a.ecartDevant_m < 0;
    let confirme = false;
    if (enAttente && !dedans && vue.instant_s - enAttente.depuis_s >= LECTURE.confirme_s) {
      confirme = a.ecartDevant_m < 0 && membres.size > 0;
      enAttente = null;
    }
    // revenu : il n'était pas dans son groupe, il y est, il arrive par l'arrière, plus vite que le groupe
    const recolle = m !== undefined && vue.instant_s - m.dernierVu_s <= LECTURE.recolle_s && !m.dansMonGroupe && dedans && a.vitesse_m_s > vue.allureGroupe_m_s && a.ecartDevant_m < 0;
    sortie.push({
      id: a.id,
      vu_s: (m?.vu_s ?? 0) + dt,
      dernierVu_s: vue.instant_s,
      tete_s: (m?.tete_s ?? 0) + (tete === a.id ? dt : 0),
      vitesse_m_s: a.vitesse_m_s,
      puissanceLissee_w: lissee_w,
      bas_ratio: rapprocher(m?.bas_ratio ?? null, bas, 1),
      // (UF 6.11 : il a coincé quand je forçais : il n'est pas plus fort que moi)
      haut_ratio: coince ? Math.min(rapprocher(m?.haut_ratio ?? null, haut, -1) ?? Infinity, LECTURE.coinceHaut_ratio) : rapprocher(m?.haut_ratio ?? null, haut, -1),
      dansMonGroupe: dedans,
      pourRester_w,
      sortie: enAttente,
      decroches_n: (m?.decroches_n ?? 0) + (confirme ? 1 : 0),
      decrocheEnCote_n: (m?.decrocheEnCote_n ?? 0) + (confirme && m?.sortie?.enCote ? 1 : 0),
      lache_w: confirme ? Math.min(m?.lache_w ?? Infinity, (m?.sortie as NonNullable<MemoireAutre['sortie']>).pourRester_w) : m?.lache_w ?? null,
      recolles_n: (m?.recolles_n ?? 0) + (recolle ? 1 : 0),
      descente_s,
      // ce qu'il l'a vu donner ces dernières minutes (UF 6.5) : le temps où il menait leur groupe, le temps où il y était
      partage: partagePlusTard(m?.partage, dt, tete === a.id, dedans),
    });
  }
  // ceux qu'il ne voit plus : il s'en souvient (ils ne sont plus dans son groupe)
  for (const m of memoire) if (!vus.has(m.id)) sortie.push(m.dansMonGroupe ? { ...m, dansMonGroupe: false } : m);
  return sortie;
}

/** Ce qu'il en conclut de chacun, par rapport à lui, du plus récemment vu au plus ancien. */
export function estimerLesAutres(memoire: readonly MemoireAutre[], instant_s: number): EstimationAutre[] {
  const M = LECTURE.marge_ratio;
  return [...memoire].sort((a, b) => b.dernierVu_s - a.dernierVu_s || (a.id < b.id ? -1 : 1)).map((m) => {
    const { bas_ratio, haut_ratio } = m;
    // (deux bornes qui se croisent : il ne sait plus, il les tient pour égales en leur milieu)
    const croisees = bas_ratio !== null && haut_ratio !== null && bas_ratio > haut_ratio;
    const b = croisees ? ((bas_ratio as number) + (haut_ratio as number)) / 2 : bas_ratio;
    const h = croisees ? b : haut_ratio;
    const verdict: Verdict = b !== null && b >= 1 + M ? 'plus_fort'
      : h !== null && h <= 1 - M ? 'plus_faible'
        : b !== null && h !== null && b >= 1 - M && h <= 1 + M ? 'egal' : 'inconnu';
    const nonVuDepuis_s = instant_s - m.dernierVu_s;
    return {
      id: m.id, verdict, bas_ratio: b, haut_ratio: h, vu_s: m.vu_s, tete_s: m.tete_s, decroches_n: m.decroches_n, decrocheEnCote_n: m.decrocheEnCote_n,
      recolles_n: m.recolles_n, partage: m.partage ?? { tete_s: 0, groupe_s: 0 }, nonVuDepuis_s,
      confiance_ratio: (1 - Math.pow(0.5, m.vu_s / LECTURE.confiance_s)) * Math.pow(0.5, nonVuDepuis_s / LECTURE.oubli_s),
    };
  });
}
