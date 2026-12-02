// Banc d'essai (UF 3.4) : réglages de l'essai, lus et écrits dans l'adresse (comme les vues Étape et Défilement). Pures et testables.
import { LIGNES, TYPES_ETAPE, type Ligne, type TypeEtape } from '@pedale/sim';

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
export const PUISSANCE_MAX_W = 1_000;
export const KM_MIN = 20, KM_MAX = 250, VENT_MAX_KMH = 60, ERREUR_RESTE_MAX_PROCENT = 40;

/** « auto » : le coureur choisit lui-même sa ligne et son freinage (UF 3.7) ; seule la puissance reste réglée à la main. */
export type LigneBanc = Ligne | 'auto';
export const LIGNES_BANC: readonly LigneBanc[] = ['auto', ...LIGNES];

export interface ReglagesBanc {
  readonly type: TypeEtape;
  readonly km: number;
  readonly graine: number;
  /** Vitesse du vent en km/h (0 = air immobile). */
  readonly ventKmh: number;
  readonly direction: CleDirection;
  readonly puissance_w: number;
  readonly multiplicateur: number;
  /** La ligne que suit le coureur sur la chaussée (UF 3.6). */
  readonly ligne: LigneBanc;
  /** Qui règle la puissance : « main » (le curseur) ou « coureur » (il dose son effort d'après son plan, UF 3.8 ; seulement avec la ligne « Le coureur choisit »). */
  readonly effort: 'main' | 'coureur';
  /** Erreur du coureur sur ce qui lui reste à parcourir, en % (−10 : il croit qu'il lui reste 10 % de moins). */
  readonly erreurResteProcent: number;
}

export const REGLAGES_DEFAUT: ReglagesBanc = {
  type: 'vallonne', km: 60, graine: 1, ventKmh: 0, direction: 'E', puissance_w: 250, multiplicateur: 64, ligne: 'mediane', effort: 'main', erreurResteProcent: 0,
};

export const NOMS_LIGNE: Readonly<Record<LigneBanc, string>> = { auto: 'Le coureur choisit', exterieure: 'Extérieure', mediane: 'Médiane', course: 'De course' };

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
    puissance_w: borner(entier(r.puissance_w, d.puissance_w), 0, PUISSANCE_MAX_W),
    multiplicateur: (MULTIPLICATEURS as readonly number[]).includes(r.multiplicateur ?? 0) ? (r.multiplicateur as number) : d.multiplicateur,
    ligne: (LIGNES_BANC as readonly string[]).includes(r.ligne ?? '') ? (r.ligne as LigneBanc) : d.ligne,
    effort: r.effort === 'coureur' ? 'coureur' : d.effort,
    erreurResteProcent: borner(entier(r.erreurResteProcent, d.erreurResteProcent), -ERREUR_RESTE_MAX_PROCENT, ERREUR_RESTE_MAX_PROCENT),
  };
}

/** Lit les réglages dans le fragment d'adresse : #banc?type=montagne&km=60&graine=3&vent=20&dir=E&p=250&k=64. */
export function lireReglages(hash: string): ReglagesBanc {
  const p = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
  const nombre = (cle: string): number | undefined => { const v = p.get(cle); return v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined; };
  return normaliser({
    type: (p.get('type') ?? undefined) as TypeEtape | undefined, km: nombre('km'), graine: nombre('graine'), ventKmh: nombre('vent'),
    direction: (p.get('dir') ?? undefined) as CleDirection | undefined, puissance_w: nombre('p'), multiplicateur: nombre('k'),
    ligne: (p.get('l') ?? undefined) as LigneBanc | undefined, effort: (p.get('g') ?? undefined) as 'main' | 'coureur' | undefined, erreurResteProcent: nombre('e'),
  });
}

export function ecrireReglages(r: ReglagesBanc): string {
  return `#banc?type=${r.type}&km=${r.km}&graine=${r.graine}&vent=${r.ventKmh}&dir=${r.direction}&p=${r.puissance_w}&k=${r.multiplicateur}&l=${r.ligne}&g=${r.effort}&e=${r.erreurResteProcent}`;
}
