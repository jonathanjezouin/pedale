// Banc d'essai (UF 3.4 ; chantier 3 bis : le coureur est autonome, on ne règle plus que l'étape, le vent et le temps) : réglages de l'essai, lus et écrits dans l'adresse (comme les vues Étape et Défilement). Pures et testables.
import { TYPES_ETAPE, formesTirees, profilsMeles, type DepartCoureur, type DepartEnPaquet, type TypeEtape } from '@pedale/sim';

/** Les huit directions d'où peut venir le vent, dans le repère de la carte : l'est est à 0 rad, le nord à π/2 (sens trigonométrique). */
export const DIRECTIONS_VENT = [
  { cle: 'E', nom: 'Est', rad: 0 },
  { cle: 'NE', nom: 'Nord-Est', rad: Math.PI / 4 },
  { cle: 'N', nom: 'Nord', rad: Math.PI / 2 },
  { cle: 'NO', nom: 'Nord-Ouest', rad: (3 * Math.PI) / 4 },
  { cle: 'O', nom: 'Ouest', rad: Math.PI },
  { cle: 'SO', nom: 'Sud-Ouest', rad: (5 * Math.PI) / 4 },
  { cle: 'S', nom: 'Sud', rad: (3 * Math.PI) / 2 },
  { cle: 'SE', nom: 'Sud-Est', rad: (7 * Math.PI) / 4 },
] as const;
export type CleDirection = (typeof DIRECTIONS_VENT)[number]['cle'];

export const MULTIPLICATEURS = [1, 4, 16, 64, 256, 1024] as const;
/**
 * Zooms de la scène, en multiples du zoom de base (6 px/m) : ½ et 1 montrent le marqueur de la vue éloignée, ×2 et au-delà la silhouette du coureur à l'échelle (UF 4.1).
 * 0 : le zoom automatique (écran d'essai, 2026-12-14), qui cadre le groupe du coureur suivi.
 */
export const ZOOMS = [0, 0.5, 1, 2, 4, 8] as const;
export const KM_MIN = 20, KM_MAX = 250, VENT_MAX_KMH = 60;
/** Deux coureurs (UF 4.2) : écart du second au départ (m, + devant le premier) et sa forme (%, par rapport au coureur de référence). */
export const NOMBRES_COUREURS = [1, 2, 4, 8, 20, 50] as const; // (50 : le peloton, UF 5.13)
/** À partir de 4 coureurs (UF 5.1) : un départ en paquet ; les formes sont identiques, ou tirées de la graine (±10 %). */
export const PAQUET_DES_N = 4;
export const FORMES = ['identiques', 'variees'] as const;
export type Formes = (typeof FORMES)[number];
/** À partir de 4 coureurs (UF 6.16) : tous polyvalents (le coureur de référence), ou des profils mêlés (rouleur, sprinteur, grimpeur, attaquant, opportuniste, polyvalent, chacun à son tour). */
export const PROFILS_BANC = ['polyvalents', 'meles'] as const;
export type ProfilsBanc = (typeof PROFILS_BANC)[number];
export const ECART_MAX_M = 200, FORME_SECOND_MAX_POURCENT = 20;
/** Le curseur du sillage (UF 4.5) : opacité du dessin, en %, par pas de 10 ; 0 = caché. */
export const SILLAGE_MAX_POURCENT = 100, PAS_SILLAGE_POURCENT = 10;

export interface ReglagesBanc {
  readonly type: TypeEtape;
  readonly km: number;
  readonly graine: number;
  /** Vitesse du vent en km/h (0 = air immobile). */
  readonly ventKmh: number;
  readonly direction: CleDirection;
  readonly multiplicateur: number;
  /** Zoom de la scène (multiple du zoom de base) : n'agit que sur l'affichage. */
  readonly zoom: number;
  /** Nombre de coureurs (UF 4.2) ; le premier est celui que l'on suit (caméra, courbes, lecture). */
  readonly coureurs: number;
  /** Où part le second par rapport au premier (m, + devant) ; celui de derrière part de la ligne. */
  readonly ecartSecond_m: number;
  /** Forme du second (%, +5 = 5 % plus fort que le coureur de référence ; le premier est le coureur de référence). */
  readonly formeSecond_pourcent: number;
  /** Opacité du dessin du sillage (UF 4.5, %, 0 = caché) : n'agit que sur l'affichage. */
  readonly sillage_pourcent: number;
  /** Formes des coureurs d'un paquet (UF 5.1). */
  readonly formes: Formes;
  /** Un coureur faible dans le paquet (UF 5.5) : son rang au départ (1 = le premier, celui que l'on suit), à −20 % de forme ; 0 : aucun. */
  readonly faible: number;
  /** Les profils des coureurs d'un paquet (UF 6.16). */
  readonly profils: ProfilsBanc;
}

export const REGLAGES_DEFAUT: ReglagesBanc = {
  type: 'vallonne', km: 60, graine: 1, ventKmh: 0, direction: 'E', multiplicateur: 64, zoom: 0, coureurs: 1, ecartSecond_m: 30, formeSecond_pourcent: 0, sillage_pourcent: 0, formes: 'identiques', faible: 0, profils: 'polyvalents',
};

export const provenanceRad = (cle: CleDirection): number => DIRECTIONS_VENT.find((d) => d.cle === cle)?.rad ?? 0;

const borner = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/** Ramène des valeurs quelconques à des réglages valides (bornes, valeurs connues). */
export type ReglagesPartiels = { readonly [K in keyof ReglagesBanc]?: ReglagesBanc[K] | undefined };

export function normaliser(r: ReglagesPartiels): ReglagesBanc {
  const d = REGLAGES_DEFAUT;
  const entier = (x: unknown, defaut: number): number => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : defaut);
  return {
    type: (TYPES_ETAPE as readonly string[]).includes(r.type ?? '') ? (r.type as TypeEtape) : d.type,
    km: borner(entier(r.km, d.km), KM_MIN, KM_MAX),
    graine: Math.max(0, entier(r.graine, d.graine)),
    ventKmh: borner(entier(r.ventKmh, d.ventKmh), 0, VENT_MAX_KMH),
    direction: DIRECTIONS_VENT.some((x) => x.cle === r.direction) ? (r.direction as CleDirection) : d.direction,
    multiplicateur: (MULTIPLICATEURS as readonly number[]).includes(r.multiplicateur ?? 0) ? (r.multiplicateur as number) : d.multiplicateur,
    zoom: r.zoom !== undefined && (ZOOMS as readonly number[]).includes(r.zoom) ? r.zoom : d.zoom,
    coureurs: (NOMBRES_COUREURS as readonly number[]).includes(r.coureurs ?? 0) ? (r.coureurs as number) : d.coureurs,
    ecartSecond_m: borner(entier(r.ecartSecond_m, d.ecartSecond_m), -ECART_MAX_M, ECART_MAX_M),
    formeSecond_pourcent: borner(entier(r.formeSecond_pourcent, d.formeSecond_pourcent), -FORME_SECOND_MAX_POURCENT, FORME_SECOND_MAX_POURCENT),
    sillage_pourcent: borner(Math.round(entier(r.sillage_pourcent, d.sillage_pourcent) / PAS_SILLAGE_POURCENT) * PAS_SILLAGE_POURCENT, 0, SILLAGE_MAX_POURCENT),
    formes: (FORMES as readonly string[]).includes(r.formes ?? '') ? (r.formes as Formes) : d.formes,
    faible: (r.coureurs ?? d.coureurs) >= PAQUET_DES_N ? borner(entier(r.faible, d.faible), 0, r.coureurs ?? d.coureurs) : 0,
    profils: (r.coureurs ?? d.coureurs) >= PAQUET_DES_N && r.profils === 'meles' ? 'meles' : 'polyvalents',
  };
}

/** La forme du coureur faible du paquet (UF 5.5). */
export const FORME_FAIBLE_RATIO = -0.2;

/** Lit les réglages dans le fragment d'adresse : #banc?type=montagne&km=60&graine=3&vent=20&dir=E&k=64&z=2&sillage=60&n=8&formes=v&faible=4&profils=m (les anciens paramètres p, l et g sont ignorés). */
export function lireReglages(hash: string): ReglagesBanc {
  const p = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
  const nombre = (cle: string): number | undefined => { const v = p.get(cle); return v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined; };
  return normaliser({
    type: (p.get('type') ?? undefined) as TypeEtape | undefined, km: nombre('km'), graine: nombre('graine'), ventKmh: nombre('vent'),
    direction: (p.get('dir') ?? undefined) as CleDirection | undefined, multiplicateur: nombre('k'), zoom: nombre('z'),
    coureurs: nombre('n'), ecartSecond_m: nombre('ecart'), formeSecond_pourcent: nombre('forme'), sillage_pourcent: nombre('sillage'),
    formes: p.get('formes') === 'v' ? 'variees' : undefined, faible: nombre('faible'), profils: p.get('profils') === 'm' ? 'meles' : undefined,
  });
}

export function ecrireReglages(r: ReglagesBanc): string {
  const n = r.coureurs >= PAQUET_DES_N ? `&n=${r.coureurs}${r.formes === 'variees' ? '&formes=v' : ''}${r.faible > 0 ? `&faible=${r.faible}` : ''}${r.profils === 'meles' ? '&profils=m' : ''}` : r.coureurs > 1 ? `&n=${r.coureurs}&ecart=${r.ecartSecond_m}&forme=${r.formeSecond_pourcent}` : '';
  return `#banc?type=${r.type}&km=${r.km}&graine=${r.graine}&vent=${r.ventKmh}&dir=${r.direction}&k=${r.multiplicateur}&z=${r.zoom}${n}${r.sillage_pourcent > 0 ? `&sillage=${r.sillage_pourcent}` : ''}`;
}

/**
 * Les départs des coureurs de l'essai (UF 4.2). Seul : le coureur de référence sur la ligne. À deux : celui de derrière part de la ligne, l'autre
 * `ecartSecond_m` mètres devant ; le premier à droite de l'axe (−1 m), le second à gauche (+1 m) ; seul le second a une forme réglable.
 * À partir de 4 (UF 5.1) : un paquet en rangs serrés (le moteur le place), formes identiques ou tirées de la graine.
 */
export function departsDuBanc(r: ReglagesBanc): DepartCoureur[] | DepartEnPaquet {
  if (r.coureurs >= PAQUET_DES_N) {
    const formes = r.formes === 'variees' ? formesTirees(r.graine, r.coureurs) : Array<number>(r.coureurs).fill(0);
    if (r.faible > 0) formes[r.faible - 1] = FORME_FAIBLE_RATIO;
    return { paquet_n: r.coureurs, formes: r.formes === 'variees' || r.faible > 0 ? formes : [], ...(r.profils === 'meles' ? { profils: profilsMeles(r.coureurs) } : {}) };
  }
  if (r.coureurs < 2) return [{}];
  const e = r.ecartSecond_m;
  return [
    { s_m: Math.max(0, -e), d_m: -1 },
    { s_m: Math.max(0, e), d_m: 1, forme_ratio: r.formeSecond_pourcent / 100 },
  ];
}
