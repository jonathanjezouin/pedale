// Vue « Banc d'essai » (UF 3.4) : un coureur seul roule sur une étape ; il choisit lui-même sa ligne, son freinage et sa puissance (chantier 3 bis : il est autonome,
// on ne règle que l'étape, le vent et le temps). On le voit sur la route et on lit, le long de l'étape, sa vitesse, sa puissance (réalisée et planifiée) et ses réserves.
import { TYPES_ETAPE, creerSimulation, type Instantane, type Percu, type PlanEffort, type Simulation, type Volontes } from '@pedale/sim';
import { biomeEffectif } from '../defilement/biomes.ts';
import { orientationEffective, versEcran } from '../defilement/camera.ts';
import { Rendu, type InfoImage } from '../defilement/rendu.ts';
import type { CoureurADessiner } from '../coureurs/dessin.ts';
import { dessinerSillages, etiquetteAbri } from '../coureurs/sillage.ts';
import { arbitrageLisible, couleurChaleur, groupeCruLisible, groupeLisible, intentionLisible, lectureLisible, lireGroupe } from './groupe.ts';
import { posture as postureDe } from '../coureurs/posture.ts';
import { NOMS_POSTURE, apparenceDe, phaseJambes, type Posture } from '../coureurs/silhouette.ts';
import {
  altitude, distance, duree, kmh, NOMS_TYPE_ETAPE, penteSignee, pourcent, positionKm, ventRessentiLisible, watts,
} from '../format.ts';
import { capDuVelo, positionAffichee } from './affichage.ts';
import { monterGraphiques } from './graphiques.ts';
import {
  DIRECTIONS_VENT, ECART_MAX_M, FORMES, FORME_SECOND_MAX_POURCENT, PAQUET_DES_N, KM_MAX, KM_MIN, MULTIPLICATEURS, NOMBRES_COUREURS, PAS_SILLAGE_POURCENT, SILLAGE_MAX_POURCENT, VENT_MAX_KMH, ZOOMS, departsDuBanc, ecrireReglages, lireReglages, normaliser, provenanceRad,
  type CleDirection, type ReglagesBanc, type ReglagesPartiels,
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

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texte?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
};

export interface VueBanc { readonly racine: HTMLElement; ouvrir(): void; fermer(): void }

export function monterVueBanc(parent: HTMLElement): VueBanc {
  const racine = el('section', 'banc');
  racine.hidden = true;

  // — réglages de l'essai (étape et vent) —
  const form = el('form', 'etape-commandes');
  const champ = (texte: string, c: HTMLElement): HTMLLabelElement => { const l = el('label', 'champ'); l.append(texte, c); return l; };
  const selType = el('select'); for (const t of TYPES_ETAPE) selType.append(new Option(NOMS_TYPE_ETAPE[t] ?? t, t));
  const inKm = el('input'); inKm.type = 'number'; inKm.min = String(KM_MIN); inKm.max = String(KM_MAX); inKm.step = '5';
  const inGraine = el('input'); inGraine.type = 'number'; inGraine.min = '0'; inGraine.step = '1';
  const inVent = el('input'); inVent.type = 'number'; inVent.min = '0'; inVent.max = String(VENT_MAX_KMH); inVent.step = '5';
  const selDirection = el('select'); selDirection.title = 'D\'où vient le vent, sur la carte (nord en haut)';
  for (const d of DIRECTIONS_VENT) selDirection.append(new Option(d.nom, d.cle));
  const selCoureurs = el('select'); selCoureurs.title = 'Le premier est celui que l\'on suit (caméra, courbes, lecture)';
  for (const n of NOMBRES_COUREURS) selCoureurs.append(new Option(n === 1 ? 'Seul' : `${n} coureurs`, String(n)));
  const inEcart = el('input'); inEcart.type = 'number'; inEcart.min = String(-ECART_MAX_M); inEcart.max = String(ECART_MAX_M); inEcart.step = '5';
  inEcart.title = 'Où part le second par rapport au premier (m) : positif devant, négatif derrière';
  const inForme = el('input'); inForme.type = 'number'; inForme.min = String(-FORME_SECOND_MAX_POURCENT); inForme.max = String(FORME_SECOND_MAX_POURCENT); inForme.step = '1';
  inForme.title = 'Forme du second, par rapport au premier (%) : seuil, force, fond et sprint';
  const selFormes = el('select'); selFormes.title = 'Formes des coureurs d\'un paquet (à partir de 4) : identiques, ou tirées de la graine (±10 %)';
  for (const f of FORMES) selFormes.append(new Option(f === 'identiques' ? 'identiques' : 'variées (±10 %)', f));
  const majChampsSecond = (): void => {
    const n = Number(selCoureurs.value), aDeux = n === 2;
    inEcart.disabled = !aDeux; inForme.disabled = !aDeux; selFormes.disabled = n < PAQUET_DES_N;
  };
  selCoureurs.addEventListener('change', majChampsSecond);
  const bNouvel = el('button', undefined, 'Nouvel essai'); bNouvel.type = 'submit'; bNouvel.title = 'Repart du départ avec ces réglages (Entrée)';
  form.append(champ('Type', selType), champ('Longueur (km)', inKm), champ('Graine', inGraine), champ('Vent (km/h)', inVent), champ('Vent venant du', selDirection),
    champ('Coureurs', selCoureurs), champ('Second : écart (m)', inEcart), champ('Second : forme (%)', inForme), champ('Formes', selFormes), bNouvel);

  // — le temps —
  const pilotage = el('div', 'banc-pilotage');
  const selTemps = el('select'); selTemps.title = 'Secondes simulées par seconde réelle';
  for (const k of MULTIPLICATEURS) selTemps.append(new Option(`Temps ×${k}`, String(k)));
  const bPause = el('button', undefined, 'Pause'); bPause.type = 'button'; bPause.title = 'Espace';
  const bRecommencer = el('button', undefined, 'Recommencer'); bRecommencer.type = 'button'; bRecommencer.title = 'Repart du départ, mêmes réglages';
  const selZoom = el('select'); selZoom.title = 'Zoom de la scène (n\'agit que sur l\'affichage)';
  for (const z of ZOOMS) selZoom.append(new Option(z === 1 ? 'Zoom normal' : z < 1 ? 'Vue éloignée' : `Zoom ×${z}`, String(z)));
  // le curseur du sillage (UF 4.5) : l'opacité du cône d'air réduit derrière chaque coureur, et l'abri de chacun ; 0 : rien n'est dessiné
  const inSillage = el('input', 'banc-curseur-sillage'); inSillage.type = 'range'; inSillage.min = '0'; inSillage.max = String(SILLAGE_MAX_POURCENT); inSillage.step = String(PAS_SILLAGE_POURCENT);
  inSillage.title = 'Opacité du sillage dessiné derrière chaque coureur (n\'agit que sur l\'affichage) ; à 0, il est caché';
  const lSillage = el('label', 'champ banc-sillage'); lSillage.append('Sillage', inSillage);
  // la carte de chaleur du coureur suivi (UF 5.9) : ce qu'il croit trouver autour de lui ; n'agit que sur l'affichage
  const cbCarte = el('input'); cbCarte.type = 'checkbox'; cbCarte.checked = true;
  cbCarte.title = 'La carte de chaleur du coureur suivi : l\'abri qu\'il croit trouver autour de lui (gris : il ne pourrait pas y être sans toucher quelqu\'un)';
  const lCarte = el('label', 'champ banc-carte'); lCarte.append(cbCarte, 'Carte');
  // le coureur que l'on suit (caméra, courbes, lecture) : n'importe lequel du groupe ; aussi en cliquant sur lui dans la scène
  const selSuivi = el('select'); selSuivi.title = 'Le coureur que l\'on suit (caméra, courbes, lecture) ; on peut aussi cliquer sur un coureur dans la scène';
  const lSuivi = el('label', 'champ'); lSuivi.append('Suivre', selSuivi);
  const bGrand = el('button', undefined, 'Grande vue'); bGrand.type = 'button'; bGrand.title = 'Agrandit la scène à toute la largeur de la fenêtre (touche G)';
  pilotage.append(selTemps, selZoom, lSillage, lCarte, lSuivi, bPause, bRecommencer, bGrand);

  // — scène et lecture —
  const cvScene = el('canvas', 'cv-banc-scene'); cvScene.setAttribute('role', 'img'); cvScene.setAttribute('aria-label', 'Vue de dessus : le coureur sur la route');
  const scene = el('div', 'scene banc-scene'); scene.append(cvScene);
  const lecture = el('dl', 'lecture banc-lecture');
  const champsLecture = ['Distance', 'Temps', 'Vitesse', 'Limite de sécurité', 'Pente et altitude', 'Puissance', 'Seuil du moment', 'Force', 'Fond', 'Travail', 'Vent ressenti', 'Ligne choisie', 'Freinage décidé', 'Plan d\'effort', 'Effort planifié ici', 'Reste estimé', 'Posture (dessin)', 'L\'autre coureur', 'Abri', 'Roue', 'Abri de chacun', 'Relais', 'Groupe', 'Ce qu\'il croit du groupe', 'Intention', 'Envies', 'Ce qu\'il croit des autres'];
  const valeurs = new Map<string, HTMLElement>();
  for (const nom of champsLecture) { const dd = el('dd'); valeurs.set(nom, dd); lecture.append(el('dt', undefined, nom), dd); }
  const statut = el('p', 'banc-statut');
  statut.setAttribute('role', 'status');
  const diag = el('p', 'banc-diag');
  const haut = el('div', 'banc-haut'); haut.append(scene, lecture);

  const graphiques = monterGraphiques(racine);
  racine.insertBefore(form, graphiques.racine);
  racine.insertBefore(pilotage, graphiques.racine);
  racine.insertBefore(haut, graphiques.racine);
  racine.insertBefore(statut, graphiques.racine);
  racine.insertBefore(diag, graphiques.racine);
  parent.append(racine);

  // — état de l'essai —
  let reglages: ReglagesBanc = lireReglages('');
  let sim: Simulation | null = null;
  let rendu: Rendu | null = null;
  const serie = new Serie();
  let dernierInst: Instantane | null = null;
  /** Position et décalage de chaque coureur avant le dernier pas de simulation (par rang dans l'instantané ; le premier est celui que l'on suit) : servent à interpoler l'affichage (voir `affichage.ts`). */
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
  /** Le plan d'effort affiché devant le coureur (le dernier reçu). */
  let planAffiche: PlanEffort | null = null;
  /** Le chemin réellement parcouru (points du monde), tracé sur la route. */
  let chemin: { x: number; y: number; s: number }[] = [];
  let dernierS_chemin = -1e9;
  const LONGUEUR_CHEMIN_M = 400, PAS_CHEMIN_M = 1.5;
  let enPause = false;
  let arrive = false;
  let visible = false;
  let dernierT: number | null = null;
  let accumule_s = 0;
  let derniereLecture = 0;
  let derniereDiag = 0;
  const recents: number[] = [];
  /** Le coureur suivi (par son identifiant) ; le premier par défaut. */
  let suiviId = COUREUR;
  /** Où chaque coureur est dessiné à l'écran à la dernière image (pour le choisir d'un clic). */
  let ecrans: { id: string; x_m: number; y_m: number }[] = [];
  const indexSuivi = (i: Instantane): number => Math.max(0, i.coureurs.findIndex((c) => c.id === suiviId));
  const suivant = (i: Instantane): Instantane['coureurs'][number] | undefined => i.coureurs[indexSuivi(i)];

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

  function demarrer(r: ReglagesBanc): void {
    reglages = r;
    selType.value = r.type; inKm.value = String(r.km); inGraine.value = String(r.graine); inVent.value = String(r.ventKmh); selDirection.value = r.direction;
    selTemps.value = String(r.multiplicateur); selZoom.value = String(r.zoom); inSillage.value = String(r.sillage_pourcent);
    selCoureurs.value = String(r.coureurs); inEcart.value = String(r.ecartSecond_m); inForme.value = String(r.formeSecond_pourcent); selFormes.value = r.formes; majChampsSecond();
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
    serie.vider();
    arrive = false; enPause = false; accumule_s = 0; dernierT = null; derniereLecture = 0;
    bPause.textContent = 'Pause'; bPause.disabled = false; statut.textContent = '';
    dernierInst = instantane();
    sPrecedents = dernierInst.coureurs.map((c) => c.s_m); dPrecedents = dernierInst.coureurs.map((c) => c.d_m);
    const ids = dernierInst.coureurs.map((c) => c.id);
    if (!ids.includes(suiviId)) suiviId = ids[0] ?? COUREUR;
    selSuivi.replaceChildren(...ids.map((id, k) => new Option(k === 0 ? `${id} (le premier)` : id, id)));
    selSuivi.value = suiviId; selSuivi.disabled = ids.length < 2;
    serie.ajouter(echantillon(dernierInst), true);
    graphiques.definir({ serie, longueur_m: etape.longueur_m, profil: { s_m: ech.s_m, altitude_m: ech.altitude_m } });
    rendu = new Rendu(cvScene, etape, {
      orientation: orientationEffective('auto', r.multiplicateur), zoom_px_m: ZOOM_SCENE_PX_M * r.zoom, controle: false, biome: biomeEffectif('auto', r.type),
      surcouche: (ctx, cam) => {
        if (chemin.length >= 2) {
          ctx.save();
          ctx.beginPath();
          chemin.forEach((p, k) => { const e = versEcran(cam, p.x, p.y); if (k === 0) ctx.moveTo(e.x_px, e.y_px); else ctx.lineTo(e.x_px, e.y_px); });
          ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = '#ffd400'; ctx.stroke();
          ctx.lineWidth = 1; ctx.strokeStyle = '#1a1a1a'; ctx.stroke();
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
        // le coureur suivi, cerclé (dans un groupe, on le retrouve d'un coup d'œil)
        const lui = ecrans.find((e) => e.id === suiviId);
        if (lui && (dernierInst?.coureurs.length ?? 0) > 1) {
          const e = versEcran(cam, lui.x_m, lui.y_m);
          ctx.save(); ctx.beginPath(); ctx.arc(e.x_px, e.y_px, Math.max(9, 1.1 * cam.zoom_px_m), 0, 2 * Math.PI);
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'; ctx.stroke();
          ctx.lineWidth = 1.5; ctx.strokeStyle = '#d4145a'; ctx.stroke(); ctx.restore();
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
    majLecture(true);
  }

  function lireFormulaire(): ReglagesBanc {
    return normaliser({
      type: selType.value as ReglagesBanc['type'], km: Number(inKm.value), graine: Number(inGraine.value), ventKmh: Number(inVent.value),
      direction: selDirection.value as CleDirection, multiplicateur: Number(selTemps.value), zoom: Number(selZoom.value),
      coureurs: Number(selCoureurs.value), ecartSecond_m: Number(inEcart.value), formeSecond_pourcent: Number(inForme.value), formes: selFormes.value as ReglagesBanc['formes'],
    });
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); demarrer(lireFormulaire()); });
  bRecommencer.addEventListener('click', () => demarrer(reglages));
  selTemps.addEventListener('change', () => {
    reglages = { ...reglages, multiplicateur: Number(selTemps.value) };
    if (rendu) rendu.options = { ...rendu.options, orientation: orientationEffective('auto', reglages.multiplicateur) };
    history.replaceState(null, '', ecrireReglages(reglages));
  });
  inSillage.addEventListener('input', () => {
    reglages = normaliser({ ...reglages, sillage_pourcent: Number(inSillage.value) });
    history.replaceState(null, '', ecrireReglages(reglages));
  });
  selZoom.addEventListener('change', () => {
    reglages = normaliser({ ...reglages, zoom: Number(selZoom.value) });
    if (rendu) rendu.options = { ...rendu.options, zoom_px_m: ZOOM_SCENE_PX_M * reglages.zoom };
    history.replaceState(null, '', ecrireReglages(reglages));
  });
  /** Suit un autre coureur : la caméra, la lecture et les courbes passent à lui (les courbes repartent de cet instant). */
  function suivre(id: string): void {
    if (id === suiviId || !dernierInst?.coureurs.some((c) => c.id === id)) return;
    suiviId = id; selSuivi.value = id;
    chemin = []; dernierS_chemin = -1e9; planAffiche = null; graphiques.definirPlan(null);
    serie.vider(); serie.ajouter(echantillon(dernierInst), true); graphiques.marquerSale();
    majLecture(true);
  }
  selSuivi.addEventListener('change', () => suivre(selSuivi.value));
  cvScene.addEventListener('click', (ev) => {
    const cam = derniereInfo?.camera;
    if (!cam) return;
    const b = cvScene.getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top;
    let meilleur: string | null = null, d2 = (Math.max(14, 1.5 * cam.zoom_px_m)) ** 2;
    for (const e of ecrans) { const p = versEcran(cam, e.x_m, e.y_m); const d = (p.x_px - x) ** 2 + (p.y_px - y) ** 2; if (d < d2) { d2 = d; meilleur = e.id; } }
    if (meilleur) suivre(meilleur);
  });
  const basculerGrand = (): void => {
    const grand = racine.classList.toggle('banc-grand');
    bGrand.textContent = grand ? 'Vue normale' : 'Grande vue';
    graphiques.marquerSale();
  };
  bGrand.addEventListener('click', basculerGrand);
  const basculerPause = (): void => { if (arrive) return; enPause = !enPause; dernierT = null; bPause.textContent = enPause ? 'Reprendre' : 'Pause'; };
  bPause.addEventListener('click', basculerPause);
  addEventListener('keydown', (e) => {
    if (!visible) return;
    const c = e.target as HTMLElement;
    if (c.tagName === 'INPUT' || c.tagName === 'SELECT' || c.tagName === 'TEXTAREA') return;
    if (e.key === ' ' && c.tagName !== 'BUTTON') { e.preventDefault(); basculerPause(); }
    if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey && !e.metaKey && !e.altKey) basculerGrand();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => rendu?.rafraichirPalette());

  /** Avance la simulation de `dtSim_s` secondes simulées, en enregistrant les courbes ; s'arrête à l'arrivée. */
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
      // Budget de temps : on regarde l'horloge à chaque pas (UF 5.13 : à 50 coureurs, un pas peut prendre une dizaine de ms ; avant, tous les 16 pas) ;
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
        const q = sim.etape.versMonde(c0.s_m, c0.d_m);
        chemin.push({ x: q.x_m, y: q.y_m, s: c0.s_m }); dernierS_chemin = c0.s_m;
        while (chemin.length > 0 && c0.s_m - (chemin[0] as { s: number }).s > LONGUEUR_CHEMIN_M) chemin.shift();
      }
      if (i.instant_s - (serie.dernier?.t_s ?? -Infinity) >= serie.pasCourant_s - 1e-9) serie.ajouter(echantillon(i));
      if ((i.coureurs[0]?.arrivee_s ?? null) !== null || (i.coureurs[0]?.s_m ?? 0) >= longueur) { terminer(); break; }
    }
    graphiques.marquerSale();
  }

  function echecSimulation(i: Instantane): void {
    enPause = true; bPause.textContent = 'Arrêté'; bPause.disabled = true;
    statut.textContent = 'La simulation s\'est arrêtée : une valeur n\'est plus un nombre fini. Cliquez sur « Recommencer ». (Détail dans la console du navigateur.)';
    console.error('[banc] valeur non finie', JSON.stringify({ reglages, t_s: i.instant_s, coureur: i.coureurs[0] }));
  }

  function terminer(): void {
    arrive = true; enPause = true;
    const i = dernierInst as Instantane;
    serie.ajouter(echantillon(i), true);
    bPause.textContent = 'Arrivée'; bPause.disabled = true;
    const c = i.coureurs[0];
    statut.textContent = c
      ? `Arrivée en ${duree(c.arrivee_s ?? i.instant_s)} (moyenne ${kmh(Math.min(c.s_m, sim?.etape.longueur_m ?? c.s_m) / Math.max(1, c.arrivee_s ?? i.instant_s))}), travail ${Math.round(c.travail_j / 1000).toLocaleString('fr-FR')} kJ, fond restant ${pourcent(c.fond_ratio)}, force ${pourcent(c.force_ratio)}.`
      : '';
    const autre = i.coureurs[1];
    if (c && autre) {
      statut.textContent += autre.arrivee_s !== null
        ? ` L'autre coureur est arrivé ${autre.arrivee_s < (c.arrivee_s ?? i.instant_s) ? 'avant' : 'après'} lui, en ${duree(autre.arrivee_s)}.`
        : ` L'autre coureur est à ${distance(Math.max(0, (sim?.etape.longueur_m ?? 0) - autre.s_m))} de l'arrivée.`;
    }
    majLecture(true);
  }

  /** Ce que le coureur suivi croit de l'autre (ses croyances, donc ce qu'il perçoit), et l'écart vrai entre parenthèses (UF 4.2). */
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
    poser('Abri de chacun', i.coureurs.map((x) => `${x.id} : ${x.abri_ratio < 0.005 ? 'au vent' : pourcent(x.abri_ratio)}`).join(' · '));
    poser('Groupe', i.coureurs.length < 2 ? 'Seul.' : groupeLisible(lireGroupe(i.coureurs, c.id), c.id));
    poser('Ce qu\'il croit du groupe', t?.interpreter.produit.etage === 'croyances' ? groupeCruLisible(t.interpreter.produit.groupe) : '–');
    poser('Vent ressenti', dernierPercu ? ventRessentiLisible(dernierPercu.vent.vitesse_m_s, dernierPercu.vent.provenance_rad) : '–');
  }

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

  function dessinerScene(): void {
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
    rendu.options.coureurs = coureurs;
    derniereInfo = rendu.dessiner(sAffichee);
  }

  function image(t: number): void {
    requestAnimationFrame(image);
    // Ni simulation ni dessin hors de la vue : ce serait du travail (et de la mémoire) pris sur les autres vues.
    if (!visible || !sim) { dernierT = null; return; }
    const intervalle_ms = dernierT === null ? 0 : t - dernierT;
    const dt = dernierT === null ? 0 : Math.min(intervalle_ms / 1000, 0.1);
    dernierT = t;
    if (intervalle_ms > IMAGE_LENTE_MS) {
      console.warn('[banc] image lente', Math.round(intervalle_ms), 'ms', JSON.stringify({ reglages, s_m: Math.round(dernierInst?.coureurs[0]?.s_m ?? 0), points: serie.longueur_n, pasDerniereImage, budgetAtteint }));
    }
    recents.push(intervalle_ms); if (recents.length > 60) recents.shift();
    if (!enPause && !arrive) avancer(dt * reglages.multiplicateur);
    dessinerScene();
    if (enregistre && derniereInfo) { enregistrement.intervalle_ms.push(intervalle_ms); enregistrement.dessin_ms.push(derniereInfo.dessin_ms); enregistrement.coureurs_ms.push(derniereInfo.coureurs_ms); }
    graphiques.dessiner();
    majLecture();
    if (t - derniereDiag > 500) {
      derniereDiag = t;
      const moy = recents.length > 1 ? recents.slice(1).reduce((a, b) => a + b, 0) / (recents.length - 1) : 0;
      const texte = `image ${moy ? moy.toFixed(0) : '–'} ms · ${pasDerniereImage} pas simulés par image${budgetAtteint ? ' · limite de temps atteinte : la simulation ralentit' : ''}`;
      if (diag.textContent !== texte) diag.textContent = texte;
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
      if (r.multiplicateur !== undefined) { selTemps.value = String(r.multiplicateur); selTemps.dispatchEvent(new Event('change')); }
      if (r.zoom !== undefined) { selZoom.value = String(r.zoom); selZoom.dispatchEvent(new Event('change')); }
      if (r.sillage_pourcent !== undefined) { inSillage.value = String(r.sillage_pourcent); inSillage.dispatchEvent(new Event('input')); }
      if (relancer) demarrer(normaliser({ ...reglages, ...r }));
    },
    pause(valeur: boolean): void { if (enPause !== valeur) basculerPause(); },
    /** Fait avancer la simulation de `duree_s` secondes simulées, sans attendre le temps réel (comme le ferait la boucle). */
    simuler(duree_s: number): void { avancer(duree_s, Infinity, Infinity); graphiques.dessiner(true); majLecture(true); },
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
    lecture: (): Record<string, string> => Object.fromEntries([...valeurs].map(([k, v]) => [k, v.textContent ?? ''])),
  };
  (window as unknown as { __banc: typeof hooks }).__banc = hooks;

  return {
    racine,
    ouvrir() {
      racine.hidden = false; visible = true;
      if (!sim) demarrer(lireReglages(location.hash));
      dernierT = null;
      graphiques.marquerSale();
    },
    fermer() { racine.hidden = true; visible = false; },
  };
}
