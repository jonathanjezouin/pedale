// L'application : l'écran d'essai (2026-12-14). Un menu (« Nouvel essai », les options de la course), puis la course en plein écran.
// Les anciennes vues (Coureur, Étape, Défilement) ont été retirées à la demande du propriétaire : seul le banc d'essai servait.
// Une adresse « #banc?… » (un essai partagé, ou les mesures automatiques) lance directement l'essai qu'elle décrit.
import { monterVueBanc } from './banc/vue.ts';
import { monterMenu } from './banc/menu.ts';
import './style.css';

const app = document.getElementById('app');
if (!app) throw new Error('#app introuvable');

const banc = monterVueBanc(app, { menu: () => ouvrirMenu() });
const menu = monterMenu(app, {
  partir: (r) => { menu.fermer(); banc.lancer(r); },
  reprendre: () => { menu.fermer(); banc.ouvrir(); banc.pause(false); },
});

function ouvrirMenu(): void {
  if (banc.enCours) { banc.pause(true); banc.fermer(); }
  menu.ouvrir(banc.reglages, banc.enCours);
}

if (location.hash.startsWith('#banc?')) banc.ouvrir();
else menu.ouvrir(banc.reglages, false);
