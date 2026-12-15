// Écran d'essai (2026-12-14) : le menu. Un écran d'accueil (« Nouvel essai », « Reprendre ») et le choix des options de la course :
// l'étape, le vent, les coureurs. Il ne fait que produire des réglages ; c'est l'essai qui les lance.
import { TYPES_ETAPE } from '@pedale/sim';
import { NOMS_TYPE_ETAPE } from '../format.ts';
import {
  DIRECTIONS_VENT, ECART_MAX_M, FORME_SECOND_MAX_POURCENT, KM_MAX, KM_MIN, NOMBRES_COUREURS, PAQUET_DES_N, VENT_MAX_KMH, normaliser,
  type CleDirection, type ReglagesBanc,
} from './reglages.ts';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texte?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
};

export interface Menu {
  readonly racine: HTMLElement;
  /** Ouvre le menu sur ces réglages ; `enCours` : un essai tourne derrière (on peut le reprendre). */
  ouvrir(r: ReglagesBanc, enCours: boolean): void;
  fermer(): void;
  readonly ouvert: boolean;
}

export function monterMenu(parent: HTMLElement, actions: { partir(r: ReglagesBanc): void; reprendre(): void }): Menu {
  const racine = el('section', 'menu');
  racine.hidden = true;
  const carte = el('div', 'menu-carte');
  const titre = el('h1', 'menu-titre', 'Pédale');
  const sousTitre = el('p', 'menu-sous-titre', 'Banc d\'essai : des coureurs autonomes sur une étape');

  // — l'accueil —
  const accueil = el('div', 'menu-accueil');
  const bNouvel = el('button', 'menu-bouton principal', 'Nouvel essai');
  const bReprendre = el('button', 'menu-bouton', 'Reprendre l\'essai');
  accueil.append(bNouvel, bReprendre);

  // — les options de la course —
  const form = el('form', 'menu-options');
  form.hidden = true;
  const ligne = (texte: string, ...c: HTMLElement[]): HTMLLabelElement => { const l = el('label', 'menu-champ'); l.append(el('span', 'menu-nom', texte), ...c); return l; };
  const segments = <T extends string>(valeurs: readonly T[], nom: (v: T) => string): { racine: HTMLElement; valeur: () => T; poser: (v: T) => void } => {
    const r = el('div', 'segments');
    let courant = valeurs[0] as T;
    const boutons = valeurs.map((v) => {
      const b = el('button', undefined, nom(v)); b.type = 'button';
      b.addEventListener('click', () => { poser(v); r.dispatchEvent(new Event('change')); });
      r.append(b);
      return b;
    });
    const poser = (v: T): void => { courant = v; boutons.forEach((b, k) => { b.ariaPressed = String(valeurs[k] === v); }); };
    return { racine: r, valeur: () => courant, poser };
  };

  const sType = segments(TYPES_ETAPE, (t) => NOMS_TYPE_ETAPE[t] ?? t);
  const inKm = el('input'); inKm.type = 'number'; inKm.min = String(KM_MIN); inKm.max = String(KM_MAX); inKm.step = '5';
  const inGraine = el('input'); inGraine.type = 'number'; inGraine.min = '0'; inGraine.step = '1';
  inGraine.title = 'La graine tire la route, le décor et les formes : une même graine redonne la même course';
  const bHasard = el('button', 'menu-petit', 'Au hasard'); bHasard.type = 'button';
  bHasard.addEventListener('click', () => { inGraine.value = String(Math.floor(Math.random() * 10_000)); });

  const inVent = el('input'); inVent.type = 'range'; inVent.min = '0'; inVent.max = String(VENT_MAX_KMH); inVent.step = '5';
  const valVent = el('span', 'menu-valeur');
  const selDirection = el('select'); selDirection.title = 'D\'où vient le vent, sur la carte (nord en haut)';
  for (const d of DIRECTIONS_VENT) selDirection.append(new Option(`du ${d.nom.toLowerCase()}`, d.cle));
  const majVent = (): void => { valVent.textContent = Number(inVent.value) === 0 ? 'pas de vent' : `${inVent.value} km/h`; selDirection.disabled = Number(inVent.value) === 0; };
  inVent.addEventListener('input', majVent);

  const sCoureurs = segments(NOMBRES_COUREURS.map(String), (n) => (n === '1' ? 'Seul' : n));
  const sFormes = segments(['identiques', 'variees'] as const, (f) => (f === 'identiques' ? 'Identiques' : 'Variées (±10 %)'));
  const sProfils = segments(['polyvalents', 'meles'] as const, (f) => (f === 'polyvalents' ? 'Tous polyvalents' : 'Mêlés'));
  const sFaible = segments(['0', 'suivi', 'autre'] as const, (f) => (f === '0' ? 'Aucun' : f === 'suivi' ? 'Celui que je suis' : 'Un autre'));
  const inEcart = el('input'); inEcart.type = 'number'; inEcart.min = String(-ECART_MAX_M); inEcart.max = String(ECART_MAX_M); inEcart.step = '5';
  const inForme = el('input'); inForme.type = 'number'; inForme.min = String(-FORME_SECOND_MAX_POURCENT); inForme.max = String(FORME_SECOND_MAX_POURCENT); inForme.step = '1';

  const lFormes = ligne('Formes', sFormes.racine);
  const lFaible = ligne('Un coureur faible (−20 %)', sFaible.racine);
  const lProfils = ligne('Profils', sProfils.racine);
  sProfils.racine.title = 'Mêlés : rouleur, sprinteur, grimpeur, attaquant, opportuniste, polyvalent, chacun à son tour';
  const lEcart = ligne('Le second part à (m, + devant)', inEcart);
  const lForme = ligne('Forme du second (%)', inForme);
  const majCoureurs = (): void => {
    const n = Number(sCoureurs.valeur());
    lFormes.hidden = n < PAQUET_DES_N; lFaible.hidden = n < PAQUET_DES_N; lProfils.hidden = n < PAQUET_DES_N; lEcart.hidden = n !== 2; lForme.hidden = n !== 2;
  };
  sCoureurs.racine.addEventListener('change', majCoureurs);

  const groupe = (nom: string, ...lignes: HTMLElement[]): HTMLFieldSetElement => { const f = el('fieldset', 'menu-groupe'); f.append(el('legend', undefined, nom), ...lignes); return f; };
  const graine = el('span', 'menu-ligne'); graine.append(inGraine, bHasard);
  const vent = el('span', 'menu-ligne'); vent.append(inVent, valVent, selDirection);
  const bPartir = el('button', 'menu-bouton principal', 'Partir'); bPartir.type = 'submit';
  const bRetour = el('button', 'menu-bouton', 'Retour'); bRetour.type = 'button';
  const pied = el('div', 'menu-pied'); pied.append(bRetour, bPartir);
  form.append(
    groupe('L\'étape', ligne('Terrain', sType.racine), ligne('Longueur (km)', inKm), ligne('Graine', graine)),
    groupe('Le vent', ligne('Force et direction', vent)),
    groupe('Les coureurs', ligne('Nombre', sCoureurs.racine), lFormes, lProfils, lFaible, lEcart, lForme),
    pied,
  );

  carte.append(titre, sousTitre, accueil, form);
  racine.append(carte);
  parent.append(racine);

  let base: ReglagesBanc | null = null;
  let enCours = false;

  function remplir(r: ReglagesBanc): void {
    sType.poser(r.type); inKm.value = String(r.km); inGraine.value = String(r.graine);
    inVent.value = String(r.ventKmh); selDirection.value = r.direction; majVent();
    sCoureurs.poser(String(r.coureurs)); sFormes.poser(r.formes); sProfils.poser(r.profils);
    sFaible.poser(r.faible === 0 ? '0' : r.faible === 1 ? 'suivi' : 'autre');
    inEcart.value = String(r.ecartSecond_m); inForme.value = String(r.formeSecond_pourcent);
    majCoureurs();
  }

  function lire(): ReglagesBanc {
    const n = Number(sCoureurs.valeur());
    const faible = sFaible.valeur() === '0' ? 0 : sFaible.valeur() === 'suivi' ? 1 : Math.ceil(n / 2) + 1;
    return normaliser({
      ...(base ?? {}),
      type: sType.valeur(), km: Number(inKm.value), graine: Number(inGraine.value), ventKmh: Number(inVent.value), direction: selDirection.value as CleDirection,
      coureurs: n, formes: sFormes.valeur(), profils: sProfils.valeur(), faible, ecartSecond_m: Number(inEcart.value), formeSecond_pourcent: Number(inForme.value),
    });
  }

  const montrerOptions = (oui: boolean): void => {
    accueil.hidden = oui; form.hidden = !oui;
    (oui ? bPartir : bNouvel).focus();
  };
  bNouvel.addEventListener('click', () => montrerOptions(true));
  bRetour.addEventListener('click', () => montrerOptions(false));
  bReprendre.addEventListener('click', () => actions.reprendre());
  form.addEventListener('submit', (e) => { e.preventDefault(); actions.partir(lire()); });
  racine.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (!form.hidden) montrerOptions(false); else if (enCours) actions.reprendre();
  });

  const menu: Menu = {
    racine,
    get ouvert() { return !racine.hidden; },
    ouvrir(r, essai) {
      base = r; enCours = essai;
      remplir(r);
      bReprendre.hidden = !essai;
      racine.classList.toggle('par-dessus', essai);
      racine.hidden = false;
      montrerOptions(false);
    },
    fermer() { racine.hidden = true; },
  };
  return menu;
}
