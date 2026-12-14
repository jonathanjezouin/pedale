// L'écran d'essai (UF 3.4, refait en écran de jeu le 2026-12-14) : des coureurs autonomes sur une étape, vus de dessus, en plein écran. Par-dessus la
// scène, peu de choses : la course (l'étape, le temps, les groupes et leurs écarts), le coureur suivi (sa vitesse, sa puissance, ses réserves, son
// rôle dans le groupe) et les commandes. Les courbes et le détail de ce que pense le coureur restent à portée, dans deux tiroirs fermés par défaut.
// On choisit l'essai dans le menu (`menu.ts`) ; l'adresse garde les réglages, comme avant.
import { creerSimulation, type Instantane, type Percu, type PlanEffort, type Simulation, type Volontes } from '@pedale/sim';
import { biomeEffectif } from '../defilement/biomes.ts';
import { orientationEffective, versEcran } from '../defilement/camera.ts';
import { Rendu, type InfoImage } from '../defilement/rendu.ts';
import type { CoureurADessiner } from '../coureurs/dessin.ts';
import { dessinerSillages, etiquetteAbri } from '../coureurs/sillage.ts';
import { arbitrageLisible, couleurChaleur, groupeCruLisible, groupeLisible, intentionLisible, lectureLisible, lireGroupe } from './groupe.ts';
import { posture as postureDe } from '../coureurs/posture.ts';
import { NOMS_POSTURE, TENUES, apparenceDe, phaseJambes, type Posture } from '../coureurs/silhouette.ts';
import {
  altitude, distance, duree, kmh, NOMS_TYPE_ETAPE, penteSignee, pourcent, positionKm, ventRessentiLisible, watts,
} from '../format.ts';
import { capDuVelo, positionAffichee } from './affichage.ts';
import {
  ecartLisible as ecartTemps, groupesSurLaRoute, intentionCourte, mecontentementCourt, nomDuGroupe, roleDuCoureur, zoomAuto, type GroupeSurLaRoute,
} from './course.ts';
import { monterGraphiques } from './graphiques.ts';
import {
  DIRECTIONS_VENT, MULTIPLICATEURS, PAS_SILLAGE_POURCENT, SILLAGE_MAX_POURCENT, ZOOMS, departsDuBanc, ecrireReglages, lireReglages, normaliser, provenanceRad,
  type ReglagesBanc, type ReglagesPartiels,
} from './reglages.ts';
import { Serie, type Echantillon } from './serie.ts';

const COUREUR = 'coureur';
const ZOOM_SCENE_PX_M = 6;
/** Au-delà de ce multiplicateur, les jambes ne tournent plus : elles feraient plusieurs tours par image (effet stroboscopique). */
const MULTIPLICATEUR_MAX_PEDALAGE = 4;
/** Au plus ce nombre de pas de simulation par image : au-delà, on ralentit plutôt que de figer l'écran. */
const PAS_MAX_PAR_IMAGE = 4_000;
/** Temps maximal passé à simuler à chaque image (ms) : au-delà, la simulation ralentit (le temps en trop est abandonné) au lieu de bloquer le navigateur. */
const BUDGET_SIMULATION_MS = 8;
/** Une image plus longue que cela est signalée dans la console du navigateur, avec les réglages et la position, pour pouvoir cerner un ralentissement. */
const IMAGE_LENTE_MS = 300;
/** Les lectures par-dessus la scène sont rafraîchies au plus toutes les … ms (l'œil n'en lit pas plus). */
const RAFRAICHIR_HUD_MS = 200;

/** Résultat d'une mesure : l'état lu à un instant, pour les contrôles automatiques. */
export interface EtatBanc {
  readonly t_s: number; readonly s_m: number; readonly longueur_m: number;
  readonly vitesse_m_s: number; readonly puissance_w: number; readonly seuil_w: number;
  readonly force_ratio: number; readonly fond_ratio: number; readonly travail_j: number;
  readonly pointsSerie: number; readonly pasSerie_s: number; readonly capaciteSerie: number;
  readonly enPause: boolean; readonly arrive: boolean; readonly visible: boolean;
  readonly reglages: ReglagesBanc;
  /** Tous les coureurs de l'essai (UF 4.2), le premier étant celui que l'on suit. */
  readonly coureurs: readonly { readonly id: string; readonly s_m: number; readonly d_m: number; readonly vitesse_m_s: number; readonly arrivee_s: number | null; readonly abri_ratio: number; readonly signeDePasser: boolean }[];
}

const ecartLisible = (x_m: number): string => (Math.abs(x_m) < 0.5 ? 'à sa hauteur' : `${Math.round(Math.abs(x_m))} m ${x_m > 0 ? 'devant' : 'derrière'}`);
/** « coureur » → « Coureur 1 », « coureur-7 » → « Coureur 7 ». */
export const nomLisible = (id: string): string => { const m = /-(\d+)$/.exec(id); return `Coureur ${m ? m[1] : '1'}`; };
const couleurDe = (id: string): string => TENUES[apparenceDe(id).tenue]?.maillot ?? '#888';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texte?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
};
const poserTexte = (e: HTMLElement, t: string): void => { if (e.textContent !== t) e.textContent = t; };

export interface VueBanc {
  readonly racine: HTMLElement;
  /** Montre l'essai ; sans essai en cours, il part des réglages de l'adresse. */
  ouvrir(): void;
  fermer(): void;
  /** Lance un nouvel essai avec ces réglages. */
  lancer(r: ReglagesBanc): void;
  readonly reglages: ReglagesBanc;
  readonly enCours: boolean;
  pause(valeur: boolean): void;
}

export function monterVueBanc(parent: HTMLElement, actions: { menu(): void }): VueBanc {
  const racine = el('section', 'banc');
  racine.hidden = true;

  // — la scène, en plein écran —
  const cvScene = el('canvas', 'cv-banc-scene'); cvScene.setAttribute('role', 'img'); cvScene.setAttribute('aria-label', 'Vue de dessus : les coureurs sur la route');

  // — en haut à gauche : la course —
  const hudCourse = el('div', 'hud hud-course');
  const courseTitre = el('div', 'hud-titre');
  const courseLigne = el('div', 'hud-ligne');
  const cvProfil = el('canvas', 'cv-profil-course'); cvProfil.title = 'Le profil de l\'étape : les groupes (traits blancs) et le coureur suivi (rond)';
  hudCourse.append(courseTitre, courseLigne, cvProfil);

  // — en haut à droite : les commandes —
  const hudCommandes = el('div', 'hud hud-commandes');
  const bouton = (texte: string, titre: string): HTMLButtonElement => { const b = el('button', undefined, texte); b.type = 'button'; b.title = titre; return b; };
  const bPause = bouton('Pause', 'Pause (Espace)');
  const selTemps = el('select'); selTemps.title = 'Secondes simulées par seconde réelle ( [ et ] )';
  for (const k of MULTIPLICATEURS) selTemps.append(new Option(`×${k}`, String(k)));
  const selZoom = el('select'); selZoom.title = 'Zoom (– et +) ; « Auto » cadre le groupe du coureur suivi';
  for (const z of ZOOMS) selZoom.append(new Option(z === 0 ? 'Zoom auto' : z === 1 ? 'Zoom ×1' : z < 1 ? 'Zoom ½' : `Zoom ×${z}`, String(z)));
  const bRecommencer = bouton('Recommencer', 'Repart du départ, mêmes réglages');
  const bCourbes = bouton('Courbes', 'Les courbes du coureur suivi le long de l\'étape (C)');
  const bDetails = bouton('Détails', 'Tout ce que pense le coureur suivi, et les réglages de l\'affichage (D)');
  const bMenu = bouton('Menu', 'Le menu : nouvel essai (Échap)');
  hudCommandes.append(bPause, selTemps, selZoom, bRecommencer, bCourbes, bDetails, bMenu);

  // — à droite : les groupes —
  const hudGroupes = el('div', 'hud hud-groupes');
  const listeGroupes = el('ol', 'groupes');
  hudGroupes.append(listeGroupes);

  // — en bas à gauche : le coureur suivi —
  const hudCoureur = el('div', 'hud hud-coureur');
  const cTete = el('div', 'coureur-tete');
  const cPastille = el('span', 'pastille');
  const cNom = el('span', 'coureur-nom');
  const cRole = el('span', 'role');
  cTete.append(cPastille, cNom, cRole);
  const cChiffres = el('div', 'coureur-chiffres');
  const chiffre = (unite: string): HTMLElement => { const d = el('div', 'chiffre'); const v = el('span', 'chiffre-valeur'); d.append(v, el('span', 'chiffre-unite', unite)); cChiffres.append(d); return v; };
  const vVitesse = chiffre('km/h'), vPuissance = chiffre('W'), vPente = chiffre('pente');
  const jauge = (nom: string): HTMLElement => {
    const l = el('div', 'jauge'); const barre = el('span', 'jauge-barre'); const plein = el('span', 'jauge-plein'); barre.append(plein);
    l.append(el('span', 'jauge-nom', nom), barre); cJauges.append(l); return plein;
  };
  const cJauges = el('div', 'coureur-jauges');
  const jForce = jauge('Force'), jFond = jauge('Fond');
  const cPlace = el('div', 'coureur-ligne');
  const cTete2 = el('div', 'coureur-ligne discret');
  hudCoureur.append(cTete, cChiffres, cJauges, cPlace, cTete2);

  // — l'arrivée —
  const hudArrivee = el('div', 'hud hud-arrivee'); hudArrivee.hidden = true;
  const arriveeTitre = el('h2', undefined, 'Arrivée');
  const statut = el('p', 'banc-statut'); statut.setAttribute('role', 'status');
  const classement = el('ol', 'classement');
  const arriveeBoutons = el('div', 'arrivee-boutons');
  const bRecommencer2 = bouton('Recommencer', 'Repart du départ, mêmes réglages');
  const bNouvel = bouton('Nouvel essai', 'Le menu : d\'autres réglages');
  bNouvel.classList.add('principal');
  arriveeBoutons.append(bRecommencer2, bNouvel);
  hudArrivee.append(arriveeTitre, statut, classement, arriveeBoutons);

  // — l'infobulle d'un coureur survolé —
  const bulle = el('div', 'hud bulle'); bulle.hidden = true;

  // — tiroir : les courbes —
  const tiroirCourbes = el('div', 'tiroir tiroir-courbes'); tiroirCourbes.hidden = true;
  const graphiques = monterGraphiques(tiroirCourbes);

  // — tiroir : le détail —
  const tiroirDetails = el('aside', 'tiroir tiroir-details'); tiroirDetails.hidden = true;
  const selSuivi = el('select'); selSuivi.title = 'Le coureur que l\'on suit (caméra, courbes, lecture) ; on peut aussi cliquer sur un coureur dans la scène';
  const lSuivi = el('label', 'champ'); lSuivi.append('Suivre', selSuivi);
  // le curseur du sillage (UF 4.5) : l'opacité du cône d'air réduit derrière chaque coureur, et l'abri de chacun ; 0 : rien n'est dessiné
  const inSillage = el('input', 'banc-curseur-sillage'); inSillage.type = 'range'; inSillage.min = '0'; inSillage.max = String(SILLAGE_MAX_POURCENT); inSillage.step = String(PAS_SILLAGE_POURCENT);
  inSillage.title = 'Opacité du sillage dessiné derrière chaque coureur (n\'agit que sur l\'affichage) ; à 0, il est caché';
  const lSillage = el('label', 'champ'); lSillage.append('Sillage', inSillage);
  // la carte de chaleur du coureur suivi (UF 5.9) : ce qu'il croit trouver autour de lui ; n'agit que sur l'affichage
  const cbCarte = el('input'); cbCarte.type = 'checkbox'; cbCarte.checked = false;
  cbCarte.title = 'La carte de chaleur du coureur suivi : l\'abri qu\'il croit trouver autour de lui (gris : il ne pourrait pas y être sans toucher quelqu\'un)';
  const lCarte = el('label', 'champ champ-case'); lCarte.append(cbCarte, 'Carte de chaleur');
  const reglagesAffichage = el('div', 'details-reglages'); reglagesAffichage.append(lSuivi, lSillage, lCarte);
  const lecture = el('dl', 'lecture banc-lecture');
  const champsLecture = ['Distance', 'Temps', 'Vitesse', 'Limite de sécurité', 'Pente et altitude', 'Puissance', 'Seuil du moment', 'Force', 'Fond', 'Travail', 'Vent ressenti', 'Ligne choisie', 'Freinage décidé', 'Plan d\'effort', 'Effort planifié ici', 'Reste estimé', 'Posture (dessin)', 'L\'autre coureur', 'Abri', 'Roue', 'Abri de chacun', 'Relais', 'Groupe', 'Ce qu\'il croit du groupe', 'Objectif', 'Intention', 'Envies', 'Ce qu\'il croit des autres'];
  const valeurs = new Map<string, HTMLElement>();
  for (const nom of champsLecture) { const dd = el('dd'); valeurs.set(nom, dd); lecture.append(el('dt', undefined, nom), dd); }
  const diag = el('p', 'banc-diag');
  tiroirDetails.append(reglagesAffichage, lecture, diag);

  racine.append(cvScene, hudCourse, hudCommandes, hudGroupes, hudCoureur, bulle, tiroirCourbes, tiroirDetails, hudArrivee);
  parent.append(racine);

  // — état de l'essai —
  let reglages: ReglagesBanc = lireReglages('');
  let sim: Simulation | null = null;
  let rendu: Rendu | null = null;
  const serie = new Serie();
  let dernierInst: Instantane | null = null;
  /** Position et décalage de chaque coureur avant le dernier pas de simulation (par rang dans l'instantané) : servent à interpoler l'affichage (voir `affichage.ts`). */
  let sPrecedents: number[] = [];
  let dPrecedents: number[] = [];
  /** Ce que l'affichage retient d'une image à l'autre, pour chaque coureur : la posture (hystérésis) et l'angle des jambes (figé aux grands multiplicateurs). */
  let posturesAffichees: (Posture | undefined)[] = [];
  let phasesAffichees: number[] = [];
  let postureAffichee: Posture | undefined;
  /** Coureurs ajoutés pour mesurer le coût du dessin (aucun hors mesure) : copies du coureur, placées derrière lui en file de trois. */
  let figurants = 0;
  let derniereInfo: InfoImage | null = null;
  let enregistre = false;
  let enregistrement: { intervalle_ms: number[]; dessin_ms: number[]; coureurs_ms: number[] } = { intervalle_ms: [], dessin_ms: [], coureurs_ms: [] };
  let dernierDessine: CoureurADessiner | null = null;
  /** Où chaque coureur est dessiné à cette image (position interpolée sur la route) et l'abri que la physique lui compte : pour son sillage et son étiquette (UF 4.5). */
  let placesAffichees: { s_m: number; d_m: number; abri_ratio: number; deriveSillage_ratio: number }[] = [];
  /** Où le coureur suivi est dessiné à cette image (pour sa carte de chaleur, UF 5.9). */
  let placeSuivi: { s_m: number; d_m: number } | null = null;
  let dernierPercu: Percu | null = null;
  /** Le plan d'effort affiché dans les courbes (le dernier reçu). */
  let planAffiche: PlanEffort | null = null;
  /** Le chemin réellement parcouru par le coureur suivi (points du monde), tracé sur la route. */
  let chemin: { x: number; y: number; s: number }[] = [];
  let dernierS_chemin = -1e9;
  const LONGUEUR_CHEMIN_M = 400, PAS_CHEMIN_M = 1.5;
  let enPause = false;
  let arrive = false;
  let visible = false;
  let dernierT: number | null = null;
  let accumule_s = 0;
  let derniereLecture = 0;
  let dernierHud = 0;
  let derniereDiag = 0;
  const recents: number[] = [];
  /** Le coureur suivi (par son identifiant) ; le premier par défaut. */
  let suiviId = COUREUR;
  /** Où chaque coureur est dessiné à l'écran à la dernière image (pour le choisir d'un clic). */
  let ecrans: { id: string; x_m: number; y_m: number }[] = [];
  /** Les groupes sur la route, relus avec les lectures par-dessus la scène. */
  let groupes: GroupeSurLaRoute[] = [];
  /** Zoom automatique : la caméra vise le milieu du groupe du coureur suivi, et le zoom le cadre (lissés d'une image à l'autre). */
  let zoomCourant_px_m = ZOOM_SCENE_PX_M;
  let decalageCamera_m = 0;
  /** Le profil de l'étape, échantillonné au départ (pour la petite carte du profil). */
  let profil: { s_m: readonly number[]; altitude_m: readonly number[] } = { s_m: [], altitude_m: [] };
  let survol: { id: string; x: number; y: number } | null = null;
  const indexSuivi = (i: Instantane): number => Math.max(0, i.coureurs.findIndex((c) => c.id === suiviId));
  const suivant = (i: Instantane): Instantane['coureurs'][number] | undefined => i.coureurs[indexSuivi(i)];
  const zoomAutomatique = (): boolean => reglages.zoom === 0;

  function echantillon(i: Instantane): Echantillon {
    const c = suivant(i);
    const s = c ? sim?.etape.lire(Math.min(c.s_m, sim.etape.longueur_m)) : undefined;
    if (!c || !s) throw new Error('Pas de coureur');
    const volontes = sim?.journal.derniere(c.id)?.vouloir.produit;
    const voulue = volontes?.etage === 'volontes' ? volontes.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur : undefined;
    return {
      planifiee_w: voulue ?? null,
      t_s: i.instant_s, s_m: c.s_m, vitesse_m_s: c.vitesse_m_s, puissance_w: c.puissance_w, seuil_w: c.seuil_w, limite_m_s: c.limite_m_s, force_ratio: c.force_ratio,
      fond_ratio: c.fond_ratio, travail_j: c.travail_j, altitude_m: s.altitude_m, pente_ratio: s.pente_ratio,
    };
  }

  function instantane(): Instantane { return (sim as Simulation).instantane(); }
  const volontesDe = (id: string): Volontes | null => { const p = sim?.journal.derniere(id)?.vouloir.produit; return p?.etage === 'volontes' ? p : null; };
  const zoomFixe = (): number => ZOOM_SCENE_PX_M * reglages.zoom;

  function demarrer(r: ReglagesBanc): void {
    reglages = r;
    selTemps.value = String(r.multiplicateur); selZoom.value = String(r.zoom); inSillage.value = String(r.sillage_pourcent);
    postureAffichee = undefined; posturesAffichees = []; phasesAffichees = [];
    sim = creerSimulation(r.graine, {
      capaciteJournal_n: 50,
      parcours: { type: r.type, longueur_m: r.km * 1000, vent: { vitesse_m_s: r.ventKmh / 3.6, provenance_rad: provenanceRad(r.direction) } },
      coureurs: departsDuBanc(r),
    });
    const etape = sim.etape;
    chemin = []; dernierS_chemin = -1e9;
    planAffiche = null; graphiques.definirPlan(null);
    sim.avancer(1);
    const ech = etape.echantillonner(Math.max(20, etape.longueur_m / 1500));
    profil = { s_m: ech.s_m, altitude_m: ech.altitude_m };
    serie.vider();
    arrive = false; enPause = false; accumule_s = 0; dernierT = null; derniereLecture = 0; dernierHud = 0;
    bPause.textContent = 'Pause'; bPause.disabled = false; statut.textContent = ''; hudArrivee.hidden = true;
    dernierInst = instantane();
    sPrecedents = dernierInst.coureurs.map((c) => c.s_m); dPrecedents = dernierInst.coureurs.map((c) => c.d_m);
    const ids = dernierInst.coureurs.map((c) => c.id);
    if (!ids.includes(suiviId)) suiviId = ids[0] ?? COUREUR;
    selSuivi.replaceChildren(...ids.map((id) => new Option(nomLisible(id), id)));
    selSuivi.value = suiviId; selSuivi.disabled = ids.length < 2;
    hudGroupes.hidden = ids.length < 2;
    serie.ajouter(echantillon(dernierInst), true);
    graphiques.definir({ serie, longueur_m: etape.longueur_m, profil });
    groupes = groupesSurLaRoute(dernierInst.coureurs);
    zoomCourant_px_m = zoomAutomatique() ? zoomCible() : zoomFixe(); decalageCamera_m = 0;
    rendu = new Rendu(cvScene, etape, {
      orientation: orientationEffective('auto', r.multiplicateur), zoom_px_m: zoomCourant_px_m, controle: false, biome: biomeEffectif('auto', r.type),
      surcouche: (ctx, cam) => {
        if (chemin.length >= 2) {
          ctx.save();
          ctx.beginPath();
          chemin.forEach((p, k) => { const e = versEcran(cam, p.x, p.y); if (k === 0) ctx.moveTo(e.x_px, e.y_px); else ctx.lineTo(e.x_px, e.y_px); });
          ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255, 212, 0, 0.75)'; ctx.stroke();
          ctx.restore();
        }
        // le sillage de chacun (UF 4.5), par-dessus le chemin, sous les coureurs
        dessinerSillages(ctx, placesAffichees, reglages.sillage_pourcent / 100, (s, d) => { const q = etape.versMonde(s, d); return versEcran(cam, q.x_m, q.y_m); });
        // la carte de chaleur du coureur suivi (UF 5.9), telle qu'il la croit à sa dernière lecture, autour de l'endroit où il est dessiné
        const croyances = cbCarte.checked && dernierInst ? sim?.journal.derniere(suiviId)?.interpreter.produit : undefined;
        if (croyances?.etage === 'croyances' && croyances.groupe && placeSuivi) {
          const r_px = Math.max(3, 0.28 * cam.zoom_px_m);
          ctx.save();
          for (const p of croyances.groupe.carte) {
            const q = etape.versMonde(placeSuivi.s_m + p.devant_m, placeSuivi.d_m + p.gauche_m);
            const e = versEcran(cam, q.x_m, q.y_m);
            ctx.beginPath(); ctx.arc(e.x_px, e.y_px, r_px, 0, 2 * Math.PI);
            ctx.fillStyle = couleurChaleur(p.abri_ratio, p.libre); ctx.fill();
          }
          ctx.restore();
        }
      },
      surcoucheCoureurs: (ctx, cam) => {
        // le coureur suivi, cerclé et nommé (dans un groupe, on le retrouve d'un coup d'œil)
        const lui = ecrans.find((e) => e.id === suiviId);
        if (lui && (dernierInst?.coureurs.length ?? 0) > 1) {
          const e = versEcran(cam, lui.x_m, lui.y_m);
          const r = Math.max(9, 1.1 * cam.zoom_px_m);
          ctx.save(); ctx.beginPath(); ctx.arc(e.x_px, e.y_px, r, 0, 2 * Math.PI);
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'; ctx.stroke();
          ctx.lineWidth = 1.5; ctx.strokeStyle = '#d4145a'; ctx.stroke();
          const nom = nomLisible(suiviId);
          ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineJoin = 'round';
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20, 23, 29, 0.85)'; ctx.strokeText(nom, e.x_px, e.y_px - r - 3);
          ctx.fillStyle = '#ffffff'; ctx.fillText(nom, e.x_px, e.y_px - r - 3);
          ctx.restore();
        }
        if (reglages.sillage_pourcent <= 0) return;
        // l'abri de chacun, à côté de lui (UF 4.5) : l'air en moins que la physique lui compte
        ctx.save();
        ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        for (const p of placesAffichees) {
          const texte = etiquetteAbri(p.abri_ratio);
          if (!texte) continue;
          const q = etape.versMonde(p.s_m, p.d_m);
          const e = versEcran(cam, q.x_m, q.y_m);
          const x = e.x_px + Math.max(10, 0.8 * cam.zoom_px_m);
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'; ctx.strokeText(texte, x, e.y_px);
          ctx.fillStyle = '#0b4f7c'; ctx.fillText(texte, x, e.y_px);
        }
        ctx.restore();
      },
    });
    history.replaceState(null, '', ecrireReglages(r));
    majHud(true);
    majLecture(true);
  }

  const ecrireAdresse = (): void => history.replaceState(null, '', ecrireReglages(reglages));
  bRecommencer.addEventListener('click', () => demarrer(reglages));
  bRecommencer2.addEventListener('click', () => demarrer(reglages));
  bNouvel.addEventListener('click', () => actions.menu());
  bMenu.addEventListener('click', () => actions.menu());
  selTemps.addEventListener('change', () => {
    reglages = { ...reglages, multiplicateur: Number(selTemps.value) };
    if (rendu) rendu.options = { ...rendu.options, orientation: orientationEffective('auto', reglages.multiplicateur) };
    ecrireAdresse();
  });
  inSillage.addEventListener('input', () => { reglages = normaliser({ ...reglages, sillage_pourcent: Number(inSillage.value) }); ecrireAdresse(); });
  selZoom.addEventListener('change', () => {
    reglages = normaliser({ ...reglages, zoom: Number(selZoom.value) });
    if (!zoomAutomatique()) { zoomCourant_px_m = zoomFixe(); decalageCamera_m = 0; }
    if (rendu) rendu.options = { ...rendu.options, zoom_px_m: zoomCourant_px_m };
    ecrireAdresse();
  });
  const pasDans = <T>(liste: readonly T[], courant: T, delta: number): T => liste[Math.min(liste.length - 1, Math.max(0, liste.indexOf(courant) + delta))] as T;
  const changerSelect = (sel: HTMLSelectElement, valeur: number): void => { if (sel.value !== String(valeur)) { sel.value = String(valeur); sel.dispatchEvent(new Event('change')); } };

  /** Suit un autre coureur : la caméra, la lecture et les courbes passent à lui (les courbes repartent de cet instant). */
  function suivre(id: string): void {
    if (id === suiviId || !dernierInst?.coureurs.some((c) => c.id === id)) return;
    suiviId = id; selSuivi.value = id;
    chemin = []; dernierS_chemin = -1e9; planAffiche = null; graphiques.definirPlan(null);
    serie.vider(); serie.ajouter(echantillon(dernierInst), true); graphiques.marquerSale();
    majHud(true); majLecture(true);
  }
  selSuivi.addEventListener('change', () => suivre(selSuivi.value));
  /** Le coureur dessiné le plus près d'un point de l'écran (pixels CSS de la scène), s'il y en a un assez près. */
  function coureurSous(x: number, y: number): string | null {
    const cam = derniereInfo?.camera;
    if (!cam) return null;
    let meilleur: string | null = null, d2 = (Math.max(14, 1.5 * cam.zoom_px_m)) ** 2;
    for (const e of ecrans) { const p = versEcran(cam, e.x_m, e.y_m); const d = (p.x_px - x) ** 2 + (p.y_px - y) ** 2; if (d < d2) { d2 = d; meilleur = e.id; } }
    return meilleur;
  }
  cvScene.addEventListener('click', (ev) => {
    const b = cvScene.getBoundingClientRect();
    const id = coureurSous(ev.clientX - b.left, ev.clientY - b.top);
    if (id) suivre(id);
  });
  cvScene.addEventListener('mousemove', (ev) => {
    const b = cvScene.getBoundingClientRect();
    const id = coureurSous(ev.clientX - b.left, ev.clientY - b.top);
    survol = id ? { id, x: ev.clientX - b.left, y: ev.clientY - b.top } : null;
    cvScene.style.cursor = id ? 'pointer' : 'default';
    majBulle();
  });
  cvScene.addEventListener('mouseleave', () => { survol = null; majBulle(); });

  const basculerTiroir = (t: HTMLElement, b: HTMLButtonElement): void => {
    t.hidden = !t.hidden; b.ariaPressed = String(!t.hidden);
    if (t === tiroirCourbes) graphiques.dessiner(true);
    if (t === tiroirDetails) majLecture(true);
  };
  bCourbes.addEventListener('click', () => basculerTiroir(tiroirCourbes, bCourbes));
  bDetails.addEventListener('click', () => basculerTiroir(tiroirDetails, bDetails));
  const basculerPause = (): void => { if (arrive) return; enPause = !enPause; dernierT = null; bPause.textContent = enPause ? 'Reprendre' : 'Pause'; };
  bPause.addEventListener('click', basculerPause);
  addEventListener('keydown', (e) => {
    if (!visible || racine.classList.contains('sous-menu')) return;
    const c = e.target as HTMLElement;
    if (c.tagName === 'INPUT' || c.tagName === 'SELECT' || c.tagName === 'TEXTAREA') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' && c.tagName !== 'BUTTON') { e.preventDefault(); basculerPause(); }
    else if (e.key === 'Escape') { e.preventDefault(); actions.menu(); }
    else if (e.key === 'c' || e.key === 'C') basculerTiroir(tiroirCourbes, bCourbes);
    else if (e.key === 'd' || e.key === 'D') basculerTiroir(tiroirDetails, bDetails);
    else if (e.key === '+' || e.key === '=') changerSelect(selZoom, reglages.zoom === 0 ? 2 : pasDans(ZOOMS, reglages.zoom, 1));
    else if (e.key === '-') changerSelect(selZoom, reglages.zoom === 0 ? 0.5 : pasDans(ZOOMS.filter((z) => z > 0), reglages.zoom, -1));
    else if (e.key === ']') changerSelect(selTemps, pasDans(MULTIPLICATEURS, reglages.multiplicateur, 1));
    else if (e.key === '[') changerSelect(selTemps, pasDans(MULTIPLICATEURS, reglages.multiplicateur, -1));
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => rendu?.rafraichirPalette());

  /** Avance la simulation de `dtSim_s` secondes simulées, en enregistrant les courbes ; s'arrête quand tous sont arrivés. */
  let pasDerniereImage = 0;
  let budgetAtteint = false;
  function avancer(dtSim_s: number, plafond = PAS_MAX_PAR_IMAGE, budget_ms = BUDGET_SIMULATION_MS): void {
    pasDerniereImage = 0; budgetAtteint = false;
    if (!sim || arrive) return;
    accumule_s += dtSim_s;
    const pas_s = (dernierInst as Instantane).pas_s;
    let n = Math.floor(accumule_s / pas_s);
    accumule_s -= n * pas_s;
    if (n > plafond) n = plafond; // on ralentit plutôt que de figer l'écran (le temps en trop est abandonné, pas rattrapé)
    const longueur = sim.etape.longueur_m;
    const debut_ms = performance.now();
    for (let k = 0; k < n; k++) {
      // Budget de temps : on regarde l'horloge à chaque pas (UF 5.13 : à 50 coureurs, un pas peut prendre une dizaine de ms) ;
      // si on l'a dépassé, on s'arrête là et le temps simulé restant est abandonné.
      if (k > 0 && performance.now() - debut_ms > budget_ms) { budgetAtteint = true; accumule_s = 0; break; }
      if (dernierInst) { sPrecedents = dernierInst.coureurs.map((c) => c.s_m); dPrecedents = dernierInst.coureurs.map((c) => c.d_m); }
      sim.avancer(1);
      pasDerniereImage++;
      const i = instantane();
      dernierInst = i;
      // Garde : une valeur non finie ne doit jamais atteindre le dessin (une position infinie ou indéfinie peut faire boucler le rendu).
      const c0 = suivant(i);
      if (!c0 || !i.coureurs.every((c) => Number.isFinite(c.s_m + c.vitesse_m_s + c.d_m))) { echecSimulation(i); return; }
      if (c0.s_m - dernierS_chemin >= PAS_CHEMIN_M || c0.s_m < dernierS_chemin) {
        const q = sim.etape.versMonde(Math.min(c0.s_m, longueur), c0.d_m);
        chemin.push({ x: q.x_m, y: q.y_m, s: c0.s_m }); dernierS_chemin = c0.s_m;
        while (chemin.length > 0 && c0.s_m - (chemin[0] as { s: number }).s > LONGUEUR_CHEMIN_M) chemin.shift();
      }
      if (c0.arrivee_s === null && i.instant_s - (serie.dernier?.t_s ?? -Infinity) >= serie.pasCourant_s - 1e-9) serie.ajouter(echantillon(i));
      // l'essai s'arrête quand tous sont arrivés
      if (i.coureurs.every((c) => c.arrivee_s !== null || c.s_m >= longueur)) { terminer(); break; }
    }
    graphiques.marquerSale();
  }

  function echecSimulation(i: Instantane): void {
    enPause = true; bPause.textContent = 'Arrêté'; bPause.disabled = true;
    statut.textContent = 'La simulation s\'est arrêtée : une valeur n\'est plus un nombre fini. Cliquez sur « Recommencer ». (Détail dans la console du navigateur.)';
    arriveeTitre.textContent = 'Arrêt'; classement.replaceChildren(); hudArrivee.hidden = false;
    console.error('[banc] valeur non finie', JSON.stringify({ reglages, t_s: i.instant_s, coureur: i.coureurs[0] }));
  }

  function terminer(): void {
    arrive = true; enPause = true;
    const i = dernierInst as Instantane;
    bPause.textContent = 'Arrivée'; bPause.disabled = true;
    const c = suivant(i);
    const longueur = sim?.etape.longueur_m ?? 0;
    const arrivees = i.coureurs.map((x) => ({ id: x.id, t: x.arrivee_s ?? i.instant_s })).sort((a, b) => a.t - b.t);
    const rang = arrivees.findIndex((x) => x.id === suiviId) + 1;
    statut.textContent = c
      ? `${nomLisible(c.id)}${i.coureurs.length > 1 ? ` : ${rang === 1 ? '1er' : `${rang}e`} sur ${i.coureurs.length},` : ' :'} en ${duree(c.arrivee_s ?? i.instant_s)} (moyenne ${kmh(Math.min(c.s_m, longueur) / Math.max(1, c.arrivee_s ?? i.instant_s))}), `
        + `travail ${Math.round(c.travail_j / 1000).toLocaleString('fr-FR')} kJ, fond restant ${pourcent(c.fond_ratio)}, force ${pourcent(c.force_ratio)}.`
      : '';
    arriveeTitre.textContent = 'Arrivée';
    const premier = arrivees[0]?.t ?? 0;
    const lignes = arrivees.map((x, k) => ({ ...x, k })).filter((x) => x.k < 10 || x.id === suiviId);
    classement.replaceChildren(...lignes.map((x) => {
      const li = el('li', x.id === suiviId ? 'suivi' : undefined);
      li.value = x.k + 1;
      const p = el('span', 'pastille'); p.style.background = couleurDe(x.id);
      li.append(p, el('span', 'classement-nom', nomLisible(x.id)), el('span', 'classement-temps', x.k === 0 ? duree(x.t) : `+ ${ecartTemps(x.t - premier)}`));
      return li;
    }));
    classement.hidden = i.coureurs.length < 2;
    hudArrivee.hidden = false;
    serie.ajouter(echantillon(i), true);
    majHud(true); majLecture(true);
  }

  // — les lectures par-dessus la scène —

  function majHud(force = false): void {
    const i = dernierInst;
    if (!i || !sim) return;
    const maintenant = performance.now();
    if (!force && maintenant - dernierHud < RAFRAICHIR_HUD_MS) return;
    dernierHud = maintenant;
    const longueur = sim.etape.longueur_m;
    const c = suivant(i);
    if (!c) return;
    groupes = groupesSurLaRoute(i.coureurs);

    // la course
    const vent = reglages.ventKmh > 0 ? ` · vent ${reglages.ventKmh} km/h du ${(DIRECTIONS_VENT.find((d) => d.cle === reglages.direction)?.nom ?? '').toLowerCase()}` : '';
    poserTexte(courseTitre, `${NOMS_TYPE_ETAPE[reglages.type] ?? reglages.type} · ${reglages.km} km${vent}`);
    const tete = groupes[0];
    const resteTete = tete ? Math.max(0, longueur - tete.s_m) : 0;
    poserTexte(courseLigne, `${duree(i.instant_s)} · ${arrive ? 'course finie' : `la tête à ${distance(resteTete)} de l'arrivée`}`);
    dessinerProfil();

    // les groupes
    if (i.coureurs.length > 1) {
      const lignes = groupes.slice(0, 6).map((g, k) => {
        const li = el('li', g.ids.includes(suiviId) ? 'suivi' : undefined);
        const nom = el('span', 'groupe-nom', nomDuGroupe(groupes, k));
        const taille = el('span', 'groupe-taille', g.ids.length > 1 ? `${g.ids.length}` : '');
        const ecart = el('span', 'groupe-ecart', k === 0 ? '' : `+ ${ecartTemps(g.ecart_s)}`);
        const meneur = el('span', 'groupe-meneur');
        const p = el('span', 'pastille'); p.style.background = couleurDe(g.tete);
        meneur.append(p, g.ids.length > 1 ? `mené par ${nomLisible(g.tete)}` : nomLisible(g.tete));
        li.append(nom, taille, ecart, meneur);
        li.title = 'Suivre celui qui mène ce groupe';
        li.addEventListener('click', () => suivre(g.tete));
        return li;
      });
      const reste = groupes.length - 6;
      if (reste > 0) lignes.push(el('li', 'groupes-reste', `et ${reste} autre${reste > 1 ? 's' : ''} plus loin`));
      const arrives = i.coureurs.filter((x) => x.arrivee_s !== null).length;
      if (arrives > 0) lignes.unshift(el('li', 'groupes-reste', `${arrives} arrivé${arrives > 1 ? 's' : ''}`));
      listeGroupes.replaceChildren(...lignes);
    }

    // le coureur suivi
    cPastille.style.background = couleurDe(c.id);
    poserTexte(cNom, nomLisible(c.id));
    const kGroupe = groupes.findIndex((g) => g.ids.includes(c.id));
    const g = groupes[kGroupe];
    const rang = g ? g.ids.indexOf(c.id) + 1 : 0;
    const v = volontesDe(c.id);
    const role = roleDuCoureur({ arrive: c.arrivee_s !== null, volontes: v, rang_n: rang, taille_n: g?.ids.length ?? 1 });
    poserTexte(cRole, role.texte); cRole.dataset['ton'] = role.ton;
    poserTexte(vVitesse, (c.vitesse_m_s * 3.6).toFixed(1).replace('.', ','));
    poserTexte(vPuissance, String(Math.round(c.puissance_w)));
    const lieu = sim.etape.lire(Math.min(c.s_m, longueur));
    poserTexte(vPente, penteSignee(lieu.pente_ratio));
    jForce.style.width = `${Math.round(100 * Math.max(0, Math.min(1, c.force_ratio)))}%`;
    jFond.style.width = `${Math.round(100 * Math.max(0, Math.min(1, c.fond_ratio)))}%`;
    jForce.dataset['bas'] = String(c.force_ratio < 0.25); jFond.dataset['bas'] = String(c.fond_ratio < 0.25);
    let place = c.arrivee_s !== null ? `Arrivé en ${duree(c.arrivee_s)}` : `${distance(Math.max(0, longueur - c.s_m))} de l'arrivée`;
    if (g && i.coureurs.length > 1 && c.arrivee_s === null) {
      const nomG = nomDuGroupe(groupes, kGroupe);
      place += g.ids.length > 1 ? ` · ${rang === 1 ? '1er' : `${rang}e`} sur ${g.ids.length}, ${nomG.toLowerCase()}` : ` · ${nomG.toLowerCase()}`;
      if (kGroupe > 0) place += `, à ${ecartTemps(g.ecart_s)}`;
    }
    poserTexte(cPlace, place);
    // ce qu'il veut et ce qu'il croit des autres, en une ligne
    const t = sim.journal.derniere(c.id);
    const lecture = t?.interpreter.produit.etage === 'croyances' ? t.interpreter.produit.lecture : null;
    const forts = lecture?.filter((e) => e.verdict === 'plus_fort').length ?? 0, faibles = lecture?.filter((e) => e.verdict === 'plus_faible').length ?? 0;
    const juge = lecture && lecture.length > 0 && forts + faibles > 0 ? ` · juge ${forts} plus fort${forts > 1 ? 's' : ''}, ${faibles} plus faible${faibles > 1 ? 's' : ''}` : '';
    const mecontent = mecontentementCourt(v?.intention.raisons);
    poserTexte(cTete2, i.coureurs.length > 1 && c.arrivee_s === null ? `${intentionCourte(v?.intention.but)}${mecontent ? ` · ${mecontent}` : ''}${juge}` : '');
    cTete2.hidden = cTete2.textContent === '';
    majBulle();
  }

  function majBulle(): void {
    const i = dernierInst;
    if (!survol || !i || !sim) { bulle.hidden = true; return; }
    const c = i.coureurs.find((x) => x.id === survol?.id);
    if (!c) { bulle.hidden = true; return; }
    const g = groupes.find((x) => x.ids.includes(c.id));
    const role = roleDuCoureur({ arrive: c.arrivee_s !== null, volontes: volontesDe(c.id), rang_n: g ? g.ids.indexOf(c.id) + 1 : 0, taille_n: g?.ids.length ?? 1 });
    const texte = `${nomLisible(c.id)} · ${role.texte}\n${kmh(c.vitesse_m_s)} · ${watts(c.puissance_w)} · force ${pourcent(c.force_ratio)}`;
    poserTexte(bulle, texte);
    bulle.style.left = `${survol.x + 14}px`; bulle.style.top = `${survol.y + 14}px`;
    bulle.hidden = false;
  }

  function dessinerProfil(): void {
    const i = dernierInst;
    if (!i || !sim || profil.s_m.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(10, cvProfil.clientWidth), h = Math.max(10, cvProfil.clientHeight);
    if (cvProfil.width !== Math.round(w * dpr) || cvProfil.height !== Math.round(h * dpr)) { cvProfil.width = Math.round(w * dpr); cvProfil.height = Math.round(h * dpr); }
    const ctx = cvProfil.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const L = sim.etape.longueur_m;
    let amin = Infinity, amax = -Infinity;
    for (const a of profil.altitude_m) { amin = Math.min(amin, a); amax = Math.max(amax, a); }
    const ecart = Math.max(40, amax - amin);
    const X = (s: number): number => 2 + (w - 4) * (Math.min(L, Math.max(0, s)) / L);
    const Y = (a: number): number => h - 3 - (h - 8) * ((a - amin) / ecart);
    ctx.beginPath(); ctx.moveTo(X(0), h);
    profil.s_m.forEach((s, k) => ctx.lineTo(X(s), Y(profil.altitude_m[k] ?? amin)));
    ctx.lineTo(X(L), h); ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'; ctx.stroke();
    const altitudeEn = (s: number): number => sim?.etape.lire(Math.min(Math.max(0, s), L)).altitude_m ?? amin;
    for (const g of groupes) { const x = X(g.s_m); ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, Y(altitudeEn(g.s_m)) - 6, 2, 8); }
    const c = suivant(i);
    if (c) { ctx.beginPath(); ctx.arc(X(c.s_m), Y(altitudeEn(c.s_m)) - 2, 4, 0, 2 * Math.PI); ctx.fillStyle = '#ff4f8b'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; ctx.stroke(); }
  }

  // — le tiroir « Détails » : la lecture complète du coureur suivi (inchangée) —

  /** Ce qu'il fait des autres (UF 4.4, 4.5) : la roue qu'il tient (ou dont il se laisse rejoindre) et ce qu'Agir en fait, celui qu'il passe, ou pourquoi il ne prend pas de roue. */
  function roueLisible(v: Volontes, agir: string): string {
    const m = v.manoeuvre;
    if (v.roue && ['prendre_la_roue', 'tenir_la_roue', 'se_laisser_rejoindre', 'ceder_le_relais'].includes(m.but)) return agir;
    const r = m.raisons.find((x) => ['depasser', 'attendre_pour_passer', 'prendre_le_relais', 'attendre_pour_relayer', 'ceder_le_relais', 'trop_lent', 'lacher_la_roue'].includes(x.code));
    return r?.explication ?? 'Il ne tient aucune roue : il suit son plan.';
  }

  /** Le relais (UF 4.5) : ce qu'il en fait (il cède, il prend, ou on lui fait signe), la charge de ses jambes et depuis quand il mène. */
  function relaisLisible(i: Instantane, v: Volontes, croyances: unknown): string {
    const c = croyances as { etage?: string; soi?: { chargeJambes_ratio: number; enTeteDepuis_s: number }; autres?: readonly { id: string; signeDePasser: boolean }[] } | undefined;
    if (c?.etage !== 'croyances' || !c.soi) return '–';
    const jambes = `jambes chargées à ${pourcent(c.soi.chargeJambes_ratio)}${c.soi.enTeteDepuis_s > 0 ? `, il mène depuis ${duree(c.soi.enTeteDepuis_s)}` : ''}`;
    if (i.coureurs.length < 2) return `Seul : personne avec qui se relayer (${jambes}).`;
    // par ordre de priorité : céder passe avant « il me passe » (qui le dit aussi, puisqu'il se laisse rejoindre par celui à qui il cède)
    const r = ['ceder_le_relais', 'prendre_le_relais', 'attendre_pour_relayer', 'relais_passe', 'relais_abandonne', 'se_laisser_rejoindre']
      .map((code) => v.manoeuvre.raisons.find((x) => x.code === code)).find((x) => x !== undefined);
    const signe = c.autres?.find((x) => x.signeDePasser);
    const texte = r?.explication ?? (signe ? `${signe.id} lui fait signe de passer.` : v.roue ? 'Il est dans la roue : il récupère.' : 'Il mène.');
    return `${texte} (${jambes})`;
  }

  function autreLisible(i: Instantane, croyances: unknown): string {
    const moi = suivant(i), autre = i.coureurs.find((x) => x !== moi);
    if (!autre || !moi) return 'aucun (essai en solitaire)';
    const vrai = autre.arrivee_s !== null ? 'arrivé' : `vrai : ${ecartLisible(autre.s_m - moi.s_m)}`;
    const c = croyances as { etage?: string; autres?: readonly { id: string; ecartDevant_m: number; ecartLateral_m: number; vitesse_m_s: number }[] } | undefined;
    const vu = c?.etage === 'croyances' ? c.autres?.find((x) => x.id === autre.id) : undefined;
    if (!vu) return `hors de vue (${vrai})`;
    const cote = Math.abs(vu.ecartLateral_m) < 0.2 ? 'dans son axe' : `${Math.abs(vu.ecartLateral_m).toFixed(1).replace('.', ',')} m sur sa ${vu.ecartLateral_m > 0 ? 'gauche' : 'droite'}`;
    return `${ecartLisible(vu.ecartDevant_m)}, ${cote}, à ${kmh(vu.vitesse_m_s)} (${vrai})`;
  }

  function majLecture(force = false): void {
    const i = dernierInst;
    if (!i || !sim) return;
    // le tiroir fermé, rien à lire (sauf pour une mesure, qui force)
    if (tiroirDetails.hidden && !force) return;
    const maintenant = performance.now();
    if (!force && maintenant - derniereLecture < 100) return;
    derniereLecture = maintenant;
    const c = suivant(i);
    if (!c) return;
    const lieu = sim.etape.lire(Math.min(c.s_m, sim.etape.longueur_m));
    const poser = (nom: string, texte: string): void => { const dd = valeurs.get(nom); if (dd && dd.textContent !== texte) dd.textContent = texte; };
    poser('Distance', `${positionKm(c.s_m)} sur ${positionKm(sim.etape.longueur_m)}`);
    poser('Temps', duree(i.instant_s));
    poser('Vitesse', kmh(c.vitesse_m_s));
    poser('Limite de sécurité', c.limite_m_s >= 24.99 ? 'aucune (ligne droite)' : kmh(c.limite_m_s));
    poser('Pente et altitude', `${penteSignee(lieu.pente_ratio)} · ${altitude(lieu.altitude_m)}`);
    poser('Puissance', watts(c.puissance_w));
    poser('Seuil du moment', watts(c.seuil_w));
    poser('Force', pourcent(c.force_ratio));
    poser('Fond', pourcent(c.fond_ratio));
    poser('Travail', `${Math.round(c.travail_j / 1000).toLocaleString('fr-FR')} kJ`);
    const t = sim.journal.derniere(c.id);
    if (t?.vouloir.produit.etage === 'volontes') {
      const m = t.vouloir.produit.manoeuvre;
      poser('Ligne choisie', (m.raisons.find((r) => ['ligne_course', 'ligne_mediane', 'ligne_roue', 'depasser', 'attendre_pour_passer', 'prendre_le_relais', 'attendre_pour_relayer', 'ceder_le_relais', 'ligne_rejoindre'].includes(r.code))?.explication) ?? '–');
      poser('Roue', roueLisible(t.vouloir.produit, t.agir.resume));
      poser('Relais', relaisLisible(i, t.vouloir.produit, t.interpreter.produit));
      poser('Objectif', intentionLisible(t.vouloir.produit.objectif, i.instant_s)); // (UF 6.9 : l'Objectif passe aussi par « décider »)
      poser('Intention', intentionLisible(t.vouloir.produit.intention, i.instant_s));
      if (t.interpreter.produit.etage === 'croyances') poser('Ce qu\'il croit des autres', lectureLisible(t.interpreter.produit.lecture));
      poser('Envies', arbitrageLisible(t.vouloir.produit.arbitrage, m.raisons.find((r) => ['laisser_filer', 'pousser_pour_rester', 'ma_roue', 'viser_le_groupe', 'chasser_le_groupe'].includes(r.code) || r.code.startsWith('balancier_'))?.explication ?? null));
      const decel = m.visees.find((x) => x.grandeur === 'decelerationVisee_m_s2')?.valeur ?? 0;
      poser('Freinage décidé', decel > 0 ? (m.raisons.find((r) => r.code === 'freinage_virage')?.explication ?? `Je freine à ${decel.toFixed(1)} m/s².`) : 'Je ne freine pas.');
      if (t.percevoir.produit.etage === 'percu') dernierPercu = t.percevoir.produit;
    }
    const volontes = t?.vouloir.produit;
    const plan = volontes?.etage === 'volontes' ? volontes.plan : null;
    if (plan !== planAffiche) {
      planAffiche = plan;
      graphiques.definirPlan(plan ? { s_m: plan.puissance_w.map((_, k) => (plan.premierTroncon_n + k + 0.5) * plan.pas_m), puissance_w: plan.puissance_w } : null);
    }
    if (plan && volontes?.etage === 'volontes') {
      poser('Plan d\'effort', t?.vouloir.raisons.find((r) => r.code === 'objectif:plan_effort')?.explication.replace(/^\[objectif\] /, '') ?? '–');
      const voulue = volontes.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur ?? 0;
      poser('Effort planifié ici', `${watts(voulue)} (réalisée : ${watts(c.puissance_w)})`);
      const crue = t?.interpreter.produit.etage === 'croyances' ? t.interpreter.produit.resteAParcourir.distance_m : plan.fin_m - c.s_m;
      poser('Reste estimé', `${distance(crue)} en ${duree(plan.tempsRestant_s)} (vrai : ${distance(Math.max(0, sim.etape.longueur_m - c.s_m))})`);
    } else {
      poser('Plan d\'effort', 'Pas de plan : il ne lui reste rien à parcourir'); poser('Effort planifié ici', '–'); poser('Reste estimé', '–');
    }
    poser('Posture (dessin)', postureAffichee ? NOMS_POSTURE[postureAffichee] : '–');
    poser('L\'autre coureur', autreLisible(i, t?.interpreter.produit));
    const cru = t?.interpreter.produit.etage === 'croyances' ? t.interpreter.produit.soi.abriEstime_ratio : null;
    poser('Abri', c.abri_ratio < 0.005 && (cru ?? 0) < 0.005 ? 'au vent' : `${pourcent(c.abri_ratio)} d'air en moins${cru !== null ? ` (il se croit à ${pourcent(cru)})` : ''}`);
    poser('Abri de chacun', i.coureurs.length > 8 ? `${i.coureurs.length} coureurs : voir le sillage (curseur ci-dessus)` : i.coureurs.map((x) => `${x.id} : ${x.abri_ratio < 0.005 ? 'au vent' : pourcent(x.abri_ratio)}`).join(' · '));
    poser('Groupe', i.coureurs.length < 2 ? 'Seul.' : groupeLisible(lireGroupe(i.coureurs, c.id), c.id));
    poser('Ce qu\'il croit du groupe', t?.interpreter.produit.etage === 'croyances' ? groupeCruLisible(t.interpreter.produit.groupe) : '–');
    poser('Vent ressenti', dernierPercu ? ventRessentiLisible(dernierPercu.vent.vitesse_m_s, dernierPercu.vent.provenance_rad) : '–');
  }

  // — le dessin —

  let sAffichee = 0;
  /**
   * Le coureur tel qu'on le dessine (UF 4.1) : position interpolée entre les deux derniers pas, cap du vélo, posture et jambes.
   * Tout est déduit de l'instantané et de la route ; rien n'est renvoyé à la simulation.
   */
  function coureurAffiche(k: number): CoureurADessiner | null {
    const c = dernierInst?.coureurs[k];
    if (!sim || !dernierInst || !c) return null;
    const fige = enPause || arrive || c.arrivee_s !== null;
    const sP = sPrecedents[k] ?? c.s_m, dP = dPrecedents[k] ?? c.d_m;
    const sA = positionAffichee(sP, c.s_m, accumule_s, dernierInst.pas_s, fige);
    const dA = positionAffichee(dP, c.d_m, accumule_s, dernierInst.pas_s, fige);
    if (c.id === suiviId || (k === 0 && !dernierInst.coureurs.some((x) => x.id === suiviId))) sAffichee = sA;
    placesAffichees.push({ s_m: sA, d_m: dA, abri_ratio: c.abri_ratio, deriveSillage_ratio: c.deriveSillage_ratio });
    const sLu = Math.min(Math.max(0, sA), sim.etape.longueur_m);
    const lieu = sim.etape.lire(sLu);
    const q = sim.etape.versMonde(sLu, dA);
    ecrans.push({ id: c.id, x_m: q.x_m, y_m: q.y_m });
    const posture = postureDe({ ...c, pente_ratio: lieu.pente_ratio }, posturesAffichees[k]);
    posturesAffichees[k] = posture;
    if (reglages.multiplicateur <= MULTIPLICATEUR_MAX_PEDALAGE && !fige) phasesAffichees[k] = phaseJambes(sA);
    const a = apparenceDe(c.id);
    // il fait signe de passer (UF 5.4) : il lève le coude du côté où l'autre passe, à l'opposé du centre de la chaussée vers lequel il s'écarte
    const coude = c.signeDePasser ? (c.d_m >= 0 ? 1 : -1) : 0;
    return {
      x_m: q.x_m, y_m: q.y_m, cap_rad: capDuVelo(lieu.cap_rad, sP, c.s_m, dP, c.d_m),
      posture, phase_rad: phasesAffichees[k] ?? 0, tenue: a.tenue, peau: a.peau, coude,
    };
  }

  /** La marge entre le milieu du groupe et le bord de l'écran, dans le sens de la route (px) : le zoom automatique met le milieu du groupe au centre de l'écran. */
  function margeCamera_px(): number {
    const w = Math.max(10, cvScene.clientWidth), h = Math.max(10, cvScene.clientHeight);
    return orientationEffective('auto', reglages.multiplicateur) === 'cap' ? 0.5 * h : 0.5 * Math.min(w, h);
  }
  /** En « route vers le haut », le point visé par la caméra est aux 7/10 de la hauteur : pour mettre le milieu du groupe au centre, on vise un peu derrière lui (m). */
  function avanceCamera_m(): number {
    const h = Math.max(10, cvScene.clientHeight);
    return orientationEffective('auto', reglages.multiplicateur) === 'cap' ? (0.2 * h) / Math.max(1, zoomCourant_px_m) : 0;
  }
  /** Le zoom qui cadre le groupe du coureur suivi. */
  function zoomCible(): number {
    const g = groupes.find((x) => x.ids.includes(suiviId));
    return zoomAuto(g ? g.s_m - g.queue_m + 1.75 : 1.75, margeCamera_px());
  }

  function dessinerScene(dt_s: number): void {
    if (!rendu || !dernierInst || !sim) return;
    const coureurs: CoureurADessiner[] = [];
    placesAffichees = []; ecrans = [];
    // les autres d'abord, le coureur suivi par-dessus
    const ks = indexSuivi(dernierInst);
    for (let k = dernierInst.coureurs.length - 1; k >= 0; k--) { if (k === ks) continue; const d = coureurAffiche(k); if (d) coureurs.push(d); }
    const dSuivi = coureurAffiche(ks); if (dSuivi) coureurs.push(dSuivi);
    placeSuivi = dSuivi ? placesAffichees[placesAffichees.length - 1] ?? null : null;
    const c = coureurs[coureurs.length - 1] ?? null;
    dernierDessine = c;
    postureAffichee = posturesAffichees[ks];
    if (c && figurants > 1) {
      const etape = sim.etape;
      for (let k = 1; k < figurants; k++) {
        const s = Math.max(0, sAffichee - 2.2 * Math.ceil(k / 3)), d = ((k % 3) - 1) * 1.2;
        const q = etape.versMonde(s, d);
        coureurs.unshift({ ...c, x_m: q.x_m, y_m: q.y_m, cap_rad: etape.lire(s).cap_rad, tenue: k % 8, peau: k % 4, phase_rad: c.phase_rad + k });
      }
    }
    // zoom automatique : la caméra glisse vers le milieu du groupe du coureur suivi, et le zoom vers celui qui le cadre
    if (zoomAutomatique() && figurants <= 1) {
      const g = groupes.find((x) => x.ids.includes(suiviId));
      const suivi = suivant(dernierInst);
      // le milieu du groupe, sans jamais perdre le coureur suivi de l'écran (un long peloton déborde)
      const h = Math.max(10, cvScene.clientHeight), demi_m = (0.36 * h) / Math.max(1, zoomCourant_px_m);
      const milieu = g && suivi && suivi.arrivee_s === null ? (g.s_m + g.queue_m) / 2 - suivi.s_m : 0;
      const cible = Math.max(-demi_m, Math.min(demi_m, milieu)) - avanceCamera_m();
      const a = dt_s > 0 ? Math.min(1, dt_s * 2.5) : 1;
      decalageCamera_m += (cible - decalageCamera_m) * a;
      zoomCourant_px_m += (zoomCible() - zoomCourant_px_m) * a;
      rendu.options.zoom_px_m = zoomCourant_px_m;
    } else decalageCamera_m = 0;
    rendu.options.coureurs = coureurs;
    derniereInfo = rendu.dessiner(Math.min(sim.etape.longueur_m, Math.max(0, sAffichee + decalageCamera_m)));
  }

  function image(t: number): void {
    requestAnimationFrame(image);
    // Ni simulation ni dessin hors de la vue.
    if (!visible || !sim) { dernierT = null; return; }
    const intervalle_ms = dernierT === null ? 0 : t - dernierT;
    const dt = dernierT === null ? 0 : Math.min(intervalle_ms / 1000, 0.1);
    dernierT = t;
    if (intervalle_ms > IMAGE_LENTE_MS) {
      console.warn('[banc] image lente', Math.round(intervalle_ms), 'ms', JSON.stringify({ reglages, s_m: Math.round(dernierInst?.coureurs[0]?.s_m ?? 0), points: serie.longueur_n, pasDerniereImage, budgetAtteint }));
    }
    recents.push(intervalle_ms); if (recents.length > 60) recents.shift();
    if (!enPause && !arrive) avancer(dt * reglages.multiplicateur);
    dessinerScene(dt);
    if (enregistre && derniereInfo) { enregistrement.intervalle_ms.push(intervalle_ms); enregistrement.dessin_ms.push(derniereInfo.dessin_ms); enregistrement.coureurs_ms.push(derniereInfo.coureurs_ms); }
    if (!tiroirCourbes.hidden) graphiques.dessiner();
    majHud();
    majLecture();
    if (t - derniereDiag > 500) {
      derniereDiag = t;
      const moy = recents.length > 1 ? recents.slice(1).reduce((a, b) => a + b, 0) / (recents.length - 1) : 0;
      const texte = `image ${moy ? moy.toFixed(0) : '–'} ms · ${pasDerniereImage} pas simulés par image${budgetAtteint ? ' · limite de temps atteinte : la simulation ralentit' : ''}`;
      if (diag.textContent !== texte) diag.textContent = texte;
      racine.classList.toggle('ralenti', budgetAtteint);
    }
  }
  requestAnimationFrame(image);

  // — crochets pour la mesure automatique (navigateur piloté) —
  const hooks = {
    etat(): EtatBanc {
      const i = dernierInst as Instantane;
      const c = i.coureurs[0];
      return {
        t_s: i.instant_s, s_m: c?.s_m ?? 0, longueur_m: sim?.etape.longueur_m ?? 0, vitesse_m_s: c?.vitesse_m_s ?? 0, puissance_w: c?.puissance_w ?? 0, seuil_w: c?.seuil_w ?? 0,
        force_ratio: c?.force_ratio ?? 0, fond_ratio: c?.fond_ratio ?? 0, travail_j: c?.travail_j ?? 0,
        pointsSerie: serie.longueur_n, pasSerie_s: serie.pasCourant_s, capaciteSerie: serie.capacite_n, enPause, arrive, visible, reglages,
        coureurs: i.coureurs.map((x) => ({ id: x.id, s_m: x.s_m, d_m: x.d_m, vitesse_m_s: x.vitesse_m_s, arrivee_s: x.arrivee_s, abri_ratio: x.abri_ratio, signeDePasser: x.signeDePasser })),
      };
    },
    /** Modifie le multiplicateur de temps, le zoom de la scène, le curseur du sillage, et/ou relance un essai avec d'autres réglages. */
    regler(r: ReglagesPartiels, relancer = false): void {
      if (r.multiplicateur !== undefined) changerSelect(selTemps, r.multiplicateur);
      if (r.zoom !== undefined) changerSelect(selZoom, r.zoom);
      if (r.sillage_pourcent !== undefined) { inSillage.value = String(r.sillage_pourcent); inSillage.dispatchEvent(new Event('input')); }
      if (relancer) demarrer(normaliser({ ...reglages, ...r }));
    },
    pause(valeur: boolean): void { if (enPause !== valeur) basculerPause(); },
    /** Ouvre ou ferme les tiroirs des courbes et du détail. */
    tiroirs(courbes: boolean, details: boolean): void {
      if (tiroirCourbes.hidden === courbes) basculerTiroir(tiroirCourbes, bCourbes);
      if (tiroirDetails.hidden === details) basculerTiroir(tiroirDetails, bDetails);
    },
    /** Fait avancer la simulation de `duree_s` secondes simulées, sans attendre le temps réel (comme le ferait la boucle). */
    simuler(duree_s: number): void { avancer(duree_s, Infinity, Infinity); graphiques.dessiner(true); majHud(true); majLecture(true); },
    echantillons: (): readonly Echantillon[] => serie.tous,
    /** Position (m) à laquelle la scène a été dessinée à la dernière image. */
    positionAffichee: (): number => sAffichee,
    couleurs: () => graphiques.couleurs(),
    geometrie: () => graphiques.geometrie(),
    dessins: () => graphiques.dessins(),
    diagnostic: () => diag.textContent ?? '',
    /** Le coureur tel qu'il a été dessiné à la dernière image, le zoom et le coût du dessin (UF 4.1). */
    scene: () => ({ coureur: dernierDessine, dessines: rendu?.options.coureurs?.length ?? 0, coudes: rendu?.options.coureurs?.filter((c) => (c.coude ?? 0) !== 0).length ?? 0, zoom_px_m: rendu?.options.zoom_px_m ?? 0, coureurs_ms: derniereInfo?.coureurs_ms ?? 0, dessin_ms: derniereInfo?.dessin_ms ?? 0 }),
    /**
     * Mesure du coût du dessin (UF 4.1) dans la vraie boucle d'images : `n` coureurs (le coureur et n − 1 copies derrière lui, en file de trois),
     * et enregistrement, image par image, de l'intervalle entre images, de la durée du dessin et de la part des coureurs (ms). `n` = 1 : rien n'est ajouté.
     */
    figurants(n: number): void { figurants = Math.max(1, Math.round(n)); },
    enregistrerImages(actif: boolean): void { enregistrement = actif ? { intervalle_ms: [], dessin_ms: [], coureurs_ms: [] } : enregistrement; enregistre = actif; },
    images: () => enregistrement,
    lecture: (): Record<string, string> => { majLecture(true); return Object.fromEntries([...valeurs].map(([k, v]) => [k, v.textContent ?? ''])); },
    /** Ce qu'on lit par-dessus la scène : la course, les groupes, le coureur suivi. */
    hud: () => ({
      course: `${courseTitre.textContent} · ${courseLigne.textContent}`,
      groupes: Array.from(listeGroupes.children).map((li) => li.textContent ?? ''),
      coureur: [cNom.textContent, cRole.textContent, cPlace.textContent, cTete2.textContent].join(' | '),
      arrivee: hudArrivee.hidden ? null : `${statut.textContent} ${Array.from(classement.children).map((li) => li.textContent).join(' / ')}`,
    }),
  };
  (window as unknown as { __banc: typeof hooks }).__banc = hooks;

  return {
    racine,
    get reglages() { return reglages; },
    get enCours() { return sim !== null; },
    ouvrir() {
      racine.hidden = false; visible = true;
      racine.classList.remove('sous-menu');
      if (!sim) demarrer(lireReglages(location.hash));
      dernierT = null;
      graphiques.marquerSale();
    },
    fermer() { racine.classList.add('sous-menu'); },
    lancer(r) { racine.hidden = false; visible = true; racine.classList.remove('sous-menu'); demarrer(r); },
    pause(valeur) { if (enPause !== valeur) basculerPause(); },
  };
}
