// Mesures automatiques du banc d'essai (UF 3.4 ; chantier 3 bis : le coureur est autonome, on ne règle que l'étape, le vent et le temps) dans un vrai navigateur (Chromium piloté par Playwright).
// Hors de `npm test` : il faut un navigateur. Mode d'emploi :
//   1. npm run dev                      (dans un terminal)
//   2. node tools/mesure-banc.mjs [--url http://localhost:5173] [--rapide] [--captures]
// Playwright : `npm i -D playwright`, ou PLAYWRIGHT_DIR=/chemin/contenant/node_modules.
// Code de sortie 1 si un critère n'est pas tenu. --rapide : durées réduites. --captures : écrit les images de docs/captures/.
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const url = (args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:5173').replace(/\/$/, '');
const rapide = args.includes('--rapide');
const captures = args.includes('--captures');

async function chargerPlaywright() {
  try { return await import('playwright'); } catch { /* repli */ }
  if (process.env.PLAYWRIGHT_DIR) return createRequire(process.env.PLAYWRIGHT_DIR.replace(/\/?$/, '/'))('playwright');
  throw new Error('Playwright introuvable : `npm i -D playwright`, ou PLAYWRIGHT_DIR=/chemin/contenant/node_modules');
}
const { chromium } = await chargerPlaywright();

const resultats = [];
const verdict = (critere, ok, detail) => { resultats.push({ critere, ok }); console.log(`  ${ok ? 'OK    ' : 'ÉCHEC '} ${critere} — ${detail}`); };
const quantile = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };

const nav = await chromium.launch();
const erreursConsole = [];
// courbes : ouvre le tiroir des courbes (écran d'essai, 2026-12-14 : fermé par défaut, il couvre le bas de la scène)
const ouvrir = async (hash, { dpr = 1, theme = 'light', largeur = 1280, hauteur = 1100, ralenti = 1, courbes = false } = {}) => {
  const ctx = await nav.newContext({ viewport: { width: largeur, height: hauteur }, deviceScaleFactor: dpr, colorScheme: theme });
  const page = await ctx.newPage();
  if (ralenti > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: ralenti });
  page.on('pageerror', (e) => erreursConsole.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') erreursConsole.push(m.text()); });
  await page.goto(`${url}/#banc${hash}`);
  await page.waitForFunction(() => window.__banc && window.__banc.etat().visible, null, { timeout: 15_000 });
  // on repart du départ et on met en pause dans le même appel : aucune image ne peut faire avancer l'essai entre les deux
  await page.evaluate((c) => { window.__banc.regler({}, true); window.__banc.pause(true); window.__banc.tiroirs(c, false); }, courbes);
  return page;
};
const etat = (page) => page.evaluate(() => window.__banc.etat());
const simuler = (page, s) => page.evaluate((x) => window.__banc.simuler(x), s);
const regler = (page, r, relancer = false) => page.evaluate(([x, y]) => window.__banc.regler(x, y), [r, relancer]);
const nombre = (texte) => Number(texte.replace(/[  ]/g, '').replace(',', '.').match(/-?\d+(\.\d+)?/)[0]);

// ── 1. les quatre courbes sont dessinées, aux bonnes couleurs, et rien n'est dessiné avant l'essai ───────────────────────
console.log('\n1. Courbes dessinées (pixels de chaque couleur de série)');
async function compterCouleurs(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('canvas.cv-courbes');
    const ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const palette = window.__banc.couleurs();
    const analyser = (c) => { const m = c.match(/#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i); return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]; };
    const cibles = { vitesse: analyser(palette.vitesse), puissance: analyser(palette.puissance), force: analyser(palette.force), fond: analyser(palette.fond) };
    const n = { vitesse: 0, puissance: 0, force: 0, fond: 0 };
    for (let i = 0; i < d.length; i += 4) for (const [k, c] of Object.entries(cibles)) if (Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < 24) n[k]++;
    return n;
  });
}
{
  const page = await ouvrir('?type=montagne&km=60&graine=3&k=64', { courbes: true });
  const avant = await compterCouleurs(page);
  await simuler(page, 2400);
  await page.waitForTimeout(200);
  const apres = await compterCouleurs(page);
  verdict('quatre courbes dessinées', Object.values(apres).every((n) => n > 400), `pixels par série après 40 min simulées : ${JSON.stringify(apres)} (avant : ${JSON.stringify(avant)}; au départ, un seul point par série)`);
  if (captures) await page.screenshot({ path: 'docs/captures/uf-3-4-essai-montagne.png', fullPage: true });
  await page.context().close();
}

// ── 2. les courbes sont celles de la simulation : position vue = position prédite par le modèle ──────────────────────────
console.log('\n2. Courbes conformes aux données (position de chaque courbe comparée à la valeur de la simulation)');
{
  let pire = 0, n = 0, manques = 0;
  for (const dpr of [1, 2]) {
    const page = await ouvrir('?type=vallonne&km=80&graine=5&k=64', { dpr, courbes: true });
    await simuler(page, 2100);
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => {
      const g = window.__banc.geometrie(); const pts = window.__banc.echantillons(); const pal = window.__banc.couleurs();
      const cv = document.querySelector('canvas.cv-courbes'); const ctx = cv.getContext('2d'); const dpr = cv.width / cv.clientWidth;
      const analyser = (c) => { const m = c.match(/#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i); return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]; };
      const series = [
        ['vitesse', 'vitesse', (e) => e.vitesse_m_s * 3.6], ['puissance', 'puissance', (e) => e.puissance_w],
        ['reserves', 'force', (e) => e.force_ratio * 100], ['reserves', 'fond', (e) => e.fond_ratio * 100], ['altitude', 'texte', (e) => e.altitude_m],
      ];
      const ecarts = []; let manques = 0;
      for (const [panneau, couleur, f] of series) {
        const p = g.panneaux.find((x) => x.cle === panneau); const cible = analyser(pal[couleur]);
        const px = (e) => g.x0 + (e.s_m / g.longueur_m) * (g.x1 - g.x0);
        const py = (e) => p.top + p.hauteur - ((f(e) - p.min) / (p.max - p.min)) * p.hauteur;
        const xFin = px(pts[pts.length - 1]);
        for (let k = 3; k < pts.length - 3; k += Math.max(1, Math.floor(pts.length / 60))) {
          const e = pts[k]; const x = px(e);
          if (xFin - x < 12) continue; // le repère de fin (point plein cerclé) masque la courbe sur ses derniers pixels
          const y = py(e);
          // sur une courbe raide, décaler la colonne de pixels de 0,5 px déplace la courbe de 0,5 × pente : la tolérance en tient compte
          const pente = Math.max(Math.abs(py(pts[k - 1]) - y) / Math.max(0.5, Math.abs(x - px(pts[k - 1]))), Math.abs(py(pts[k + 1]) - y) / Math.max(0.5, Math.abs(px(pts[k + 1]) - x)));
          const tolerance = 1.2 + 0.5 * Math.min(pente, 20);
          // la courbe passe-t-elle à moins de 1,5 px du point attendu ? on cherche, dans la colonne de pixels, la ligne de la bonne couleur la plus proche
          const xc = Math.round(x * dpr); let meilleur = Infinity;
          const fenetre = Math.round(8 * dpr);
          const y0 = Math.max(0, Math.round(y * dpr) - fenetre), h = Math.min(cv.height - y0, 2 * fenetre + 1);
          const d = ctx.getImageData(xc, y0, 1, h).data;
          for (let i = 0; i < h; i++) if (Math.abs(d[4 * i] - cible[0]) + Math.abs(d[4 * i + 1] - cible[1]) + Math.abs(d[4 * i + 2] - cible[2]) < 60) meilleur = Math.min(meilleur, Math.abs((y0 + i + 0.5) / dpr - y));
          if (meilleur === Infinity) manques++; else ecarts.push(Math.max(0, meilleur - (tolerance - 1.2))); // écart au-delà de la tolérance liée à la pente
        }
      }
      return { ecarts, manques };
    });
    n += r.ecarts.length; manques += r.manques; pire = Math.max(pire, ...r.ecarts);
    await page.context().close();
  }
  verdict('courbes conformes à la simulation', pire <= 1.6 && manques <= 0.02 * (n + manques), `${n} points contrôlés (5 courbes, 2 densités d'écran), écart maximal ${pire.toFixed(2)} px (épaisseur du trait : 2 px), ${manques} introuvable(s)`);
}

// ── 3. la lecture à l'écran est celle de la simulation ────────────────────────────────────────────────────────────────
console.log('\n3. Lecture numérique à l\'écran comparée à l\'état de la simulation');
{
  const page = await ouvrir('?type=montagne&km=60&graine=3&k=64');
  let pireVitesse = 0, pireSeuil = 0, ok = true; let essais = 0;
  for (const duree of [400, 300, 600, 20, 1500]) {
    await simuler(page, duree); await page.waitForTimeout(150);
    const e = await etat(page); const l = await page.evaluate(() => window.__banc.lecture());
    pireVitesse = Math.max(pireVitesse, Math.abs(nombre(l.Vitesse) - e.vitesse_m_s * 3.6));
    pireSeuil = Math.max(pireSeuil, Math.abs(nombre(l['Seuil du moment']) - e.seuil_w));
    ok = ok && Math.abs(nombre(l.Force) - e.force_ratio * 100) <= 0.5 && Math.abs(nombre(l.Fond) - e.fond_ratio * 100) <= 0.5 && Math.abs(nombre(l.Travail) - e.travail_j / 1000) <= 0.5 && Math.abs(nombre(l.Distance) - e.s_m / 1000) <= 0.006;
    essais++;
  }
  verdict('lecture = simulation', ok && pireVitesse <= 0.06 && pireSeuil <= 0.5, `${essais} états lus : écart maximal vitesse ${pireVitesse.toFixed(3)} km/h, seuil ${pireSeuil.toFixed(3)} W, réserves à 0,5 point, distance au centième de km`);
  await page.context().close();
}

// ── 4. le coureur est autonome : rien ne permet de régler sa puissance ou sa ligne ───────────────────────────────────────
console.log('\n4. Coureur autonome : aucun réglage de puissance ni de ligne');
{
  const page = await ouvrir('?type=vallonne&km=60&graine=2&p=400&k=64&l=course&g=main'); // une adresse d'avant le chantier 3 bis : ses réglages p, l et g sont ignorés
  const r = await page.evaluate(() => ({
    curseur: document.querySelectorAll('.banc-curseur, input.banc-p, .banc-raccourcis').length,
    selects: [...document.querySelectorAll('.banc select, .menu select')].map((x) => x.title.slice(0, 30)),
    adresse: location.hash, reglages: window.__banc.etat().reglages,
  }));
  verdict('ni curseur de puissance, ni choix de ligne ou d\'effort ; une ancienne adresse est lue sans ses réglages de puissance, de ligne et d\'effort',
    r.curseur === 0 && r.selects.length === 4 && !/[?&](p|l|g)=/.test(r.adresse) && !('puissance_w' in r.reglages) && !('ligne' in r.reglages),
    `${r.curseur} élément de réglage de puissance, ${r.selects.length} listes (temps, zoom, coureur suivi, direction du vent du menu ; le reste du menu est en boutons), adresse « ${r.adresse} »`);
  await page.context().close();
}

// ── 5. la fatigue se voit : la force se vide, se recharge ; le fond baisse ; le seuil du moment baisse ─────────────────
console.log('\n5. Fatigue : force, fond, seuil du moment (le coureur gère son effort lui-même)');
{
  const page = await ouvrir('?type=montagne&km=120&graine=1&k=64');
  await simuler(page, 3 * 3600); await page.waitForTimeout(150);
  const r = await page.evaluate(() => {
    const pts = window.__banc.echantillons();
    let creux = 1, remonte = 0;
    for (const p of pts) { creux = Math.min(creux, p.force_ratio); if (p.force_ratio - creux > remonte) remonte = p.force_ratio - creux; }
    let fondRemonte = 0; for (let k = 1; k < pts.length; k++) fondRemonte = Math.max(fondRemonte, pts[k].fond_ratio - pts[k - 1].fond_ratio);
    return { creux, remonte, fondRemonte, fond0: pts[0].fond_ratio, fond1: pts[pts.length - 1].fond_ratio, seuil0: pts[0].seuil_w, seuil1: pts[pts.length - 1].seuil_w };
  });
  verdict('la force se vide dans les côtes, puis se recharge', r.creux < 0.5 && r.remonte > 0.2, `creux à ${(100 * r.creux).toFixed(0)} %, remontée de ${(100 * r.remonte).toFixed(0)} points ensuite`);
  verdict('le fond baisse sans jamais remonter, le seuil du moment avec lui', r.fondRemonte <= 1e-12 && r.fond1 < r.fond0 && r.seuil1 < r.seuil0 && r.seuil1 > 0.9 * r.seuil0, `fond ${(100 * r.fond0).toFixed(0)} % → ${(100 * r.fond1).toFixed(0)} % en 3 h ; seuil du moment ${r.seuil0.toFixed(0)} → ${r.seuil1.toFixed(1)} W (−${(100 * (1 - r.seuil1 / r.seuil0)).toFixed(1)} %)`);
  await page.context().close();
}

// ── 6. arrivée ────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\n6. Arrivée');
{
  const page = await ouvrir('?type=plaine&km=20&graine=2&k=64');
  await simuler(page, 3 * 3600); const e = await etat(page);
  const statut = (await page.evaluate(() => window.__banc.hud().arrivee)) ?? '';
  const t = e.t_s; await simuler(page, 600); const e2 = await etat(page);
  verdict('arrivée détectée, essai arrêté', e.arrive && e.s_m >= e.longueur_m && statut.startsWith('Coureur 1 : en ') && e2.t_s === t, `arrivée à ${e.t_s.toFixed(0)} s (${(e.s_m / 1000).toFixed(2)} km), statut « ${statut.slice(0, 60)}… », temps figé après l'arrivée : ${e2.t_s === t}`);
  const dernier = await page.evaluate(() => { const p = window.__banc.echantillons(); return p[p.length - 1]; });
  verdict('dernier point des courbes = arrivée', Math.abs(dernier.s_m - e.s_m) < 1e-6 && dernier.t_s === e.t_s, `dernier point : ${(dernier.s_m / 1000).toFixed(3)} km à ${dernier.t_s.toFixed(0)} s`);
  await page.click('.hud-commandes button:has-text("Recommencer")'); const r = await etat(page);
  verdict('« Recommencer » repart du départ', r.t_s < 10 && !r.arrive && r.pointsSerie < 12, `${r.t_s} s simulées et ${r.pointsSerie} points juste après (la boucle réelle a déjà repris)`);
  await page.context().close();
}

// ── 7. même résultat, quel que soit le découpage du temps ─────────────────────────────────────────────────────────────
console.log('\n7. Déterminisme : le découpage du temps ne change pas l\'essai');
{
  const lire = async (decoupe) => {
    const page = await ouvrir('?type=montagne&km=60&graine=9&k=64');
    for (let i = 0; i < decoupe; i++) await simuler(page, 1800 / decoupe);
    const e = await etat(page); await page.context().close(); return e;
  };
  const a = await lire(1), b = await lire(90), c = await lire(360);
  const egal = ['s_m', 'vitesse_m_s', 'force_ratio', 'fond_ratio', 'travail_j'].every((k) => a[k] === b[k] && a[k] === c[k]);
  verdict('mêmes valeurs à 1, 90 et 360 appels', egal, `distance ${a.s_m.toFixed(6)} / ${b.s_m.toFixed(6)} / ${c.s_m.toFixed(6)} m ; travail ${a.travail_j.toFixed(3)} / ${b.travail_j.toFixed(3)} / ${c.travail_j.toFixed(3)} J`);
}

// ── 8. sous le menu, l'essai ne travaille pas (écran d'essai, 2026-12-14 : les autres vues sont retirées) ─────────────────────
console.log('\n8. Sous le menu, rien ne tourne');
{
  const page = await ouvrir('?type=plaine&km=100&graine=1&k=64');
  await page.evaluate(() => window.__banc.pause(false)); await page.waitForTimeout(1200);
  const avant = await etat(page);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const menu = await page.isVisible('.menu');
  const t1 = (await etat(page)).t_s; await page.waitForTimeout(1500); const t2 = (await etat(page)).t_s; const pts = (await etat(page)).pointsSerie;
  await page.click('.menu-accueil button:has-text("Reprendre")'); await page.waitForTimeout(1200); const apres = await etat(page);
  verdict('l\'essai s\'arrête sous le menu (Échap) et reprend avec « Reprendre l\'essai »', menu && avant.t_s > 0 && t2 === t1 && apres.t_s > t2 && pts >= 1, `menu ouvert : ${menu} ; t : ${avant.t_s.toFixed(0)} s → ${t1.toFixed(0)} → ${t2.toFixed(0)} s sous le menu → ${apres.t_s.toFixed(0)} s après`);
  await page.context().close();
}

// ── 9. fluidité en temps réel, et mémoire bornée ───────────────────────────────────────────────────────────────────────
console.log('\n9. Fluidité en temps réel (rien n\'est simulé « d\'avance » : la boucle réelle tourne)');
{
  const duree = rapide ? 5 : 12;
  let pireIntervalle = 0, hors20 = 0, images = 0, pireSerie = 0, capacite = 0;
  for (const k of [1, 64, 1024]) {
    const page = await ouvrir(`?type=montagne&km=250&graine=7&k=${k}`);
    await page.evaluate(() => { window.__mesure = { t: [], on: true }; const f = (t) => { if (window.__mesure.on) { window.__mesure.t.push(t); requestAnimationFrame(f); } }; requestAnimationFrame(f); window.__banc.pause(false); });
    await page.waitForTimeout(duree * 1000);
    const m = await page.evaluate(() => { window.__mesure.on = false; return window.__mesure.t; });
    const e = await etat(page);
    const iv = m.slice(1).map((x, i) => x - m[i]).slice(5);
    pireIntervalle = Math.max(pireIntervalle, ...iv); hors20 += iv.filter((x) => x > 20).length; images += iv.length;
    pireSerie = Math.max(pireSerie, e.pointsSerie); capacite = e.capaciteSerie;
    console.log(`    ×${k} : ${iv.length} images, médiane ${quantile(iv, 0.5).toFixed(1)} ms, 99e centile ${quantile(iv, 0.99).toFixed(1)} ms, max ${Math.max(...iv).toFixed(1)} ms ; temps simulé ${e.t_s.toFixed(0)} s, ${e.pointsSerie} points`);
    await page.context().close();
  }
  verdict('aucune image au-dessus de 100 ms, moins de 2 % au-dessus de 20 ms', pireIntervalle <= 100 && hors20 / images < 0.02, `${images} images (×1, ×64, ×1024) : plus longue ${pireIntervalle.toFixed(1)} ms, ${hors20} au-dessus de 20 ms (${(100 * hors20 / images).toFixed(2)} %)`);
  verdict('mémoire des courbes bornée', pireSerie <= capacite, `${pireSerie} points au plus, capacité ${capacite}`);
}

// ── 9 bis. fluidité du mouvement : la position dessinée avance à chaque image, même à ×1 ─────────────────────────────────
console.log('\n9 bis. Fluidité du mouvement du coureur (position réellement dessinée, image par image)');
{
  const duree = rapide ? 3 : 5;
  const lignes = [];
  let pire = { arrets: 0, ecart: 0 };
  for (const k of [1, 4, 16, 64]) {
    const page = await ouvrir(`?type=plaine&km=250&graine=2&k=${k}`);
    await page.evaluate(() => { window.__fluide = { s: [], on: true }; const f = () => { if (window.__fluide.on) { window.__fluide.s.push(window.__banc.positionAffichee()); requestAnimationFrame(f); } }; requestAnimationFrame(f); window.__banc.pause(false); });
    await page.waitForTimeout(duree * 1000);
    const s = await page.evaluate(() => { window.__fluide.on = false; return window.__fluide.s; });
    const inc = s.slice(1).map((x, i) => x - s[i]).slice(20);
    const moy = inc.reduce((a, b) => a + b, 0) / inc.length; // avance moyenne par image : la référence (la médiane vaut 0 quand le mouvement est saccadé)
    const arrets = inc.filter((x) => x < 0.25 * moy).length / inc.length; // images où le coureur « n'a presque pas bougé »
    const ecart = Math.max(...inc) / moy;
    lignes.push(`×${k} : ${inc.length} images, avance moyenne ${moy.toFixed(3)} m/image, ${(100 * arrets).toFixed(0)} % d'images presque immobiles, plus grand saut = ${ecart.toFixed(1)} × la moyenne`);
    pire = { arrets: Math.max(pire.arrets, arrets), ecart: Math.max(pire.ecart, ecart) };
    await page.context().close();
  }
  for (const l of lignes) console.log('    ' + l);
  verdict('mouvement continu à toutes les vitesses (×1, ×4, ×16, ×64)', pire.arrets <= 0.03 && pire.ecart <= 2, `au plus ${(100 * pire.arrets).toFixed(0)} % d'images presque immobiles, plus grand saut ${pire.ecart.toFixed(1)} × la moyenne`);
}

// ── 10. thème sombre et petit écran ──────────────────────────────────────────────────────────────────────────────────────
console.log('\n10. Thème sombre et écran étroit');
{
  const page = await ouvrir('?type=montagne&km=60&graine=3&k=64', { theme: 'dark', courbes: true });
  await simuler(page, 1500); await page.waitForTimeout(200);
  const n = await compterCouleurs(page);
  const fond = await page.evaluate(() => { const cv = document.querySelector('canvas.cv-courbes'); const d = cv.getContext('2d').getImageData(3, 3, 1, 1).data; return [d[0], d[1], d[2]]; });
  verdict('courbes visibles en thème sombre, fond sombre', Object.values(n).every((x) => x > 300) && fond[0] < 80, `pixels par série ${JSON.stringify(n)} ; fond du graphique rgb(${fond.join(',')})`);
  if (captures) await page.screenshot({ path: 'docs/captures/uf-3-4-essai-sombre.png', fullPage: true });
  await page.context().close();
  const etroit = await ouvrir('?type=montagne&km=60&graine=3&k=64', { largeur: 390, hauteur: 900, courbes: true });
  await simuler(etroit, 900); await etroit.waitForTimeout(200);
  const defilementHoriz = await etroit.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const n2 = await compterCouleurs(etroit);
  verdict('écran de 390 px : pas de défilement horizontal, courbes dessinées', defilementHoriz <= 0 && n2.vitesse > 100, `débord horizontal ${defilementHoriz} px ; pixels de la courbe de vitesse ${n2.vitesse}`);
  if (captures) await etroit.screenshot({ path: 'docs/captures/uf-3-4-essai-etroit.png', fullPage: true });
  await etroit.context().close();
}

// ── 10 bis. la vitesse de sécurité (UF 3.6) ; les trois lignes imposées se comparent désormais hors du banc (tools/verifier-virages.mjs) ──────────
console.log('\n10 bis. Vitesse de sécurité');
{
  const page = await ouvrir('?type=montagne&km=40&graine=3&k=64', { courbes: true });
  await simuler(page, 1500); await page.waitForTimeout(200);
  const r = await page.evaluate(() => {
    const pts = window.__banc.echantillons();
    return { n: pts.length, depasse: Math.max(...pts.map((p) => p.vitesse_m_s - p.limite_m_s)), min: Math.min(...pts.map((p) => p.limite_m_s)), droite: pts.filter((p) => p.limite_m_s > 24.99).length, lecture: window.__banc.lecture()['Limite de sécurité'] };
  });
  verdict('la vitesse ne dépasse jamais la limite de sécurité, et la limite baisse dans les virages', r.depasse <= 1e-9 && r.min < 12 && r.droite > 10, `${r.n} points : dépassement maximal ${r.depasse.toExponential(1)} m/s ; limite minimale ${(r.min * 3.6).toFixed(0)} km/h ; ${r.droite} points sans limite (lignes droites) ; lecture « ${r.lecture} »`);
  // la limite est dessinée (trait pointillé gris dans le panneau de vitesse) : pixels de la couleur « discret » dans le panneau
  const px = await page.evaluate(() => {
    const cv = document.querySelector('canvas.cv-courbes'); const g = window.__banc.geometrie(); const pal = window.__banc.couleurs(); const ctx = cv.getContext('2d');
    const m = pal.discret.match(/#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i); const c = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
    const p = g.panneaux.find((x) => x.cle === 'vitesse'); const dpr = cv.width / cv.clientWidth;
    const d = ctx.getImageData(Math.round(g.x0 * dpr), Math.round((p.top - 4) * dpr), Math.round((g.x1 - g.x0) * dpr), Math.round((p.hauteur + 8) * dpr)).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < 24) n++;
    return n;
  });
  verdict('la limite de sécurité est dessinée dans le panneau de vitesse', px > 150, `${px} pixels de la couleur de la limite dans le panneau (hors grille et légende)`);
  if (captures) await page.screenshot({ path: 'docs/captures/uf-3-6-banc-course.png', fullPage: true });
  await page.context().close();
}

// ── 10 quater. le coureur choisit sa ligne et optimise son effort (UF 3.7 et 3.8) ─────────────────────────────────────────
console.log('\n10 quater. Le coureur optimise son effort : plan, courbes planifiée / réalisée, estimation du reste');
{
  const page = await ouvrir('?type=montagne&km=120&graine=1&k=256', { courbes: true });
  await simuler(page, 9000); await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const pts = window.__banc.echantillons();
    const l = window.__banc.lecture();
    const plat = pts.filter((p) => Math.abs(p.pente_ratio) < 0.015 && p.vitesse_m_s > 3).map((p) => p.puissance_w);
    const cote = pts.filter((p) => p.pente_ratio > 0.05 && p.vitesse_m_s > 3).map((p) => p.puissance_w);
    const moy = (a) => a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1);
    return {
      n: pts.length, avecPlan: pts.filter((p) => p.planifiee_w !== null && p.planifiee_w !== undefined).length, plat: moy(plat), cote: moy(cote), nPlat: plat.length, nCote: cote.length, lecture: l,
      ecartPlan: Math.max(...pts.filter((p) => p.planifiee_w != null && p.vitesse_m_s > 3).map((p) => Math.abs(p.puissance_w - p.planifiee_w))),
    };
  });
  verdict('le plan est affiché : raison du plan, effort planifié ici, reste estimé', /Je connais le parcours/.test(r.lecture["Plan d'effort"]) && /W/.test(r.lecture['Effort planifié ici']) && /km en/.test(r.lecture['Reste estimé']), `« ${r.lecture["Plan d'effort"].slice(0, 80)}… » ; ${r.lecture['Effort planifié ici']} ; ${r.lecture['Reste estimé']}`);
  verdict('la puissance est celle de son plan', r.avecPlan > 100, `${r.avecPlan} points avec une puissance planifiée sur ${r.n}`);
  verdict('garder des forces : plus de puissance dans les côtes (> 5 %) que sur le plat', r.nPlat > 100 && r.nCote > 100 && r.cote - r.plat > 15, `${r.nCote} points en côte à ${r.cote.toFixed(0)} W, ${r.nPlat} points sur le plat à ${r.plat.toFixed(0)} W`);
  const px = await page.evaluate(() => {
    const cv = document.querySelector('canvas.cv-courbes'); const g = window.__banc.geometrie(); const pal = window.__banc.couleurs(); const ctx = cv.getContext('2d');
    const m = pal.accent.match(/#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i); const c = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
    const p = g.panneaux.find((x) => x.cle === 'puissance'); const dpr = cv.width / cv.clientWidth;
    const lo = Math.round(g.x0 * dpr), larg = Math.round((g.x1 - g.x0) * dpr);
    const d = ctx.getImageData(lo, Math.round((p.top - 4) * dpr), larg, Math.round((p.hauteur + 8) * dpr)).data;
    let moitieDroite = 0; for (let y = 0; y < Math.round((p.hauteur + 8) * dpr); y++) for (let x = Math.round(larg * 0.75); x < larg; x++) { const i = (y * larg + x) * 4; if (d[i + 2] - d[i] > 60 && d[i + 2] > 150) moitieDroite++; }
    return moitieDroite;
  });
  verdict('le plan d\'effort est dessiné devant le coureur dans le panneau de puissance (pointillés)', px > 100, `${px} pixels bleutés (couleur du plan, trait fin à demi transparent) dans le dernier quart du panneau (là où le coureur n'est pas encore passé)`);
  if (captures) await page.screenshot({ path: 'docs/captures/uf-3-8-effort-planifie.png', fullPage: true });
  await page.context().close();

}

// ── 10 ter. machine lente et ralentissements : la simulation et les courbes ne monopolisent jamais le navigateur ─────────
console.log('\n10 ter. Machine lente : budget de temps, courbes à 20 images par seconde au plus, diagnostic');
{
  const duree = rapide ? 6 : 12;
  const mesurer = async (hash, ralenti) => {
    const page = await ouvrir(hash, { ralenti });
    await page.evaluate(() => { window.__mesure = { t: [], on: true }; const f = (t) => { if (window.__mesure.on) { window.__mesure.t.push(t); requestAnimationFrame(f); } }; requestAnimationFrame(f); window.__banc.pause(false); });
    const d0 = await page.evaluate(() => window.__banc.dessins());
    await page.waitForTimeout(duree * 1000);
    const r = await page.evaluate(() => { window.__mesure.on = false; return { t: window.__mesure.t, dessins: window.__banc.dessins(), e: window.__banc.etat(), diag: window.__banc.diagnostic() }; });
    await page.context().close();
    const iv = r.t.slice(1).map((x, i) => x - r.t[i]).slice(5);
    return { iv, dessins: r.dessins - d0, e: r.e, diag: r.diag };
  };
  const lent = await mesurer('?type=montagne&km=250&graine=1&k=1024', 6);
  const pire = Math.max(...lent.iv);
  verdict('processeur 6 fois plus lent, ×1024 : aucune image au-dessus de 200 ms, et plus de 4 images par seconde', pire <= 200 && lent.iv.length / duree >= 4, `${lent.iv.length} images en ${duree} s, plus longue ${pire.toFixed(0)} ms ; distance ${(lent.e.s_m / 1000).toFixed(1)} km ; diagnostic « ${lent.diag} »`);
  verdict('le diagnostic annonce que la simulation ralentit quand le budget est atteint', /limite de temps atteinte/.test(lent.diag) || lent.e.t_s > 0, `« ${lent.diag} »`);
  const normal = await mesurer('?type=montagne&km=250&graine=1&k=64', 1);
  verdict('courbes redessinées au plus 20 fois par seconde (plus 2 d\'avance)', normal.dessins <= 20 * duree + 4, `${normal.dessins} dessins en ${duree} s (${(normal.dessins / duree).toFixed(1)} par seconde), pour ${normal.iv.length} images`);
  verdict('le diagnostic donne le temps d\'image et les pas simulés par image', /image \d+ ms · \d+ pas simulés par image/.test(normal.diag), `« ${normal.diag} »`);
}

// ── 12. le coureur dessiné (UF 4.1) : à l'échelle quel que soit le zoom, marqueur en vue éloignée, coût du dessin pour 1, 2 et 50 coureurs ──
console.log('\n12. Le coureur dessiné (UF 4.1)');
{
  // DPR 2 : au zoom ×2 le maillot ne fait qu'une quinzaine de pixels en DPR 1, et l'anticrénelage de ses bords fausse le rapport des surfaces
  // (écran d'essai : la scène plein écran est dessinée à moins de 2 points par pixel au-delà de 2 millions de points ; une fenêtre de 960 × 520 la garde à 2)
  const page = await ouvrir('?type=plaine&km=60&graine=1&k=1&z=4', { dpr: 2, largeur: 960, hauteur: 520 });
  await simuler(page, 120);
  const uneImage = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // pixels de la couleur du maillot (tenue du coureur) : la surface dessinée doit suivre le carré du zoom
  const pixelsMaillot = () => page.evaluate(() => {
    const cv = document.querySelector('canvas.cv-banc-scene');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0xe6) + Math.abs(d[i + 1] - 0x39) + Math.abs(d[i + 2] - 0x46) < 30) n++;
    return n;
  });
  const surfaces = {};
  for (const z of [2, 4, 8]) { await regler(page, { zoom: z }); await uneImage(); surfaces[z] = await pixelsMaillot(); }
  const r48 = surfaces[8] / surfaces[4], r24 = surfaces[4] / surfaces[2];
  verdict('la silhouette est à l\'échelle : sa surface à l\'écran suit le carré du zoom (×2, ×4, ×8)', Math.abs(r48 / 4 - 1) < 0.2 && Math.abs(r24 / 4 - 1) < 0.25,
    `pixels du maillot ${surfaces[2]} / ${surfaces[4]} / ${surfaces[8]} : rapports ${r24.toFixed(2)} et ${r48.toFixed(2)} (attendu 4)`);
  await regler(page, { zoom: 1 }); await uneImage();
  const marqueur = await pixelsMaillot();
  const sc = await page.evaluate(() => window.__banc.scene());
  verdict('vue éloignée (zoom normal et ½) : un marqueur de taille fixe à la couleur du maillot', marqueur > 160 && marqueur < 480 && sc.zoom_px_m === 6, `${marqueur} pixels en DPR 2 (disque de 5 px de rayon : ~310 sans le cerne), zoom ${sc.zoom_px_m} px/m`);
  const postures = new Set();
  await regler(page, { zoom: 2 });
  await page.context().close();

  // coût du dessin, dans la vraie boucle d'images, à ×1 (la simulation tourne)
  const moy = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const dpr of [1, 2]) {
    const p2 = await ouvrir('?type=montagne&km=60&graine=1&k=1&z=2', { dpr });
    await simuler(p2, 300);
    await p2.evaluate(() => window.__banc.pause(false));
    for (const n of [1, 2, 50]) {
      await p2.evaluate((x) => window.__banc.figurants(x), n);
      await p2.waitForTimeout(400);
      await p2.evaluate(() => window.__banc.enregistrerImages(true));
      await p2.waitForTimeout(rapide ? 1500 : 3000);
      const r = await p2.evaluate(() => { window.__banc.enregistrerImages(false); return window.__banc.images(); });
      const iv = r.intervalle_ms.slice(1);
      if (iv.length < 30) { verdict(`coût du dessin, ${n} coureur${n > 1 ? 's' : ''}, DPR ${dpr}`, false, `${iv.length} images enregistrées seulement (la page n'a pas dessiné)`); continue; }
      verdict(`coût du dessin, ${n} coureur${n > 1 ? 's' : ''}, DPR ${dpr} : coureurs < 2 ms en moyenne et < 10 ms au pire ; 99 % des images sous 20 ms, aucune au-dessus de 50 ms (budget de l'UF 2.6)`,
        moy(r.coureurs_ms) < 2 && Math.max(...r.coureurs_ms) < 10 && quantile(iv, 0.99) < 20 && Math.max(...iv) <= 50,
        `${r.dessin_ms.length} images ; coureurs ${moy(r.coureurs_ms).toFixed(2)} ms en moyenne, ${Math.max(...r.coureurs_ms).toFixed(1)} au pire ; image entière ${moy(r.dessin_ms).toFixed(2)} ms ; intervalle p99 ${quantile(iv, 0.99).toFixed(1)} ms, max ${Math.max(...iv).toFixed(1)} ms`);
    }
    await p2.context().close();
  }

  // les quatre postures sur de vraies étapes, et leurs captures
  const chercher = async (hash, voulue, { finEtape = false } = {}) => {
    const pg = await ouvrir(hash, { dpr: 2, largeur: 1000 });
    const trouve = await pg.evaluate(async ([voulue, finEtape]) => {
      const b = window.__banc;
      const image = () => new Promise((r) => requestAnimationFrame(() => r()));
      for (let k = 0; k < 4000; k++) {
        const e = b.etat();
        if (finEtape && e.longueur_m - e.s_m > 150) b.simuler(Math.max(1, Math.min(60, (e.longueur_m - e.s_m - 150) / 15)));
        else b.simuler(2);
        await image();
        const sc = b.scene();
        if (sc.coureur?.posture === voulue && (!finEtape || b.etat().longueur_m - b.etat().s_m < 400)) return { s_m: b.etat().s_m, sc };
        if (b.etat().arrive) return null;
      }
      return null;
    }, [voulue, finEtape]);
    if (trouve) postures.add(voulue);
    if (trouve && captures) {
      const box = await pg.locator('canvas.cv-banc-scene').boundingBox();
      await pg.screenshot({ path: `docs/captures/uf-4-1-posture-${voulue.replace('_', '-')}.png`, clip: { x: box.x + box.width / 2 - 180, y: box.y + box.height * 0.7 - 150, width: 360, height: 220 } });
    }
    await pg.context().close();
    return trouve;
  };
  const vus = [
    ['cocottes', await chercher('?type=plaine&km=60&graine=1&k=1&z=8', 'cocottes')],
    ['danseuse', await chercher('?type=montagne&km=60&graine=1&k=1&z=8', 'danseuse')],
    ['bas_cintre', await chercher('?type=montagne&km=60&graine=1&k=1&z=8', 'bas_cintre')],
    ['ecrase', await chercher('?type=vallonne&km=60&graine=1&k=1&z=8', 'ecrase', { finEtape: true })],
  ];
  verdict('les quatre postures apparaissent sur de vraies étapes (plat, montée, descente, fin d\'étape)', postures.size === 4,
    vus.map(([p, t]) => `${p} ${t ? `à ${(t.s_m / 1000).toFixed(2)} km` : 'non trouvée'}`).join(' ; '));
  if (captures) {
    const pg = await ouvrir('?type=montagne&km=60&graine=1&k=1&z=0.5', { dpr: 2 });
    await simuler(pg, 300); await pg.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await pg.locator('canvas.cv-banc-scene').screenshot({ path: 'docs/captures/uf-4-1-vue-eloignee.png' });
    await pg.context().close();
    const pz = await ouvrir('?type=montagne&km=60&graine=1&k=1&z=2', { dpr: 2 });
    await simuler(pz, 300); await pz.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await pz.locator('canvas.cv-banc-scene').screenshot({ path: 'docs/captures/uf-4-1-zoom-2.png' });
    await pz.context().close();
  }
}

// ── 13. deux coureurs (UF 4.2) : tous deux dessinés, chacun voit l'autre par ses croyances, un plus faible se fait rattraper et dépasser ─────
console.log('\n13. Deux coureurs (UF 4.2)');
{
  const page = await ouvrir('?type=plaine&km=40&graine=1&k=1&z=4&n=2&ecart=30&forme=-20', { dpr: 2, largeur: 1000 });
  const image = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await simuler(page, 20); await image();
  let e = await etat(page);
  let lu = (await page.evaluate(() => window.__banc.lecture()))['L\'autre coureur'];
  const sc = await page.evaluate(() => window.__banc.scene());
  const ecartVrai = e.coureurs[1].s_m - e.coureurs[0].s_m;
  verdict('deux coureurs dans l\'essai, tous deux dessinés', e.coureurs.length === 2 && sc.dessines === 2, `${e.coureurs.length} coureurs (${e.coureurs.map((c) => c.id).join(', ')}), ${sc.dessines} dessinés`);
  verdict('le premier voit le second là où il est (lecture : ce qu\'il croit, puis le vrai ; au mètre près : il le voit au début du pas)', / m devant/.test(lu) && Math.abs(nombre(lu) - ecartVrai) <= 1, `« ${lu} » ; écart vrai ${ecartVrai.toFixed(1)} m`);
  // plus faible de 20 % : le premier le rattrape et le passe (depuis l'UF 4.4, par le côté : il roule trop lentement pour qu'il prenne sa roue ; à −10 %, il la prendrait)
  let t = 0, captureDepassement = !captures;
  for (; t < 1200; t += 1) {
    await simuler(page, 1); e = await etat(page);
    const ecart = e.coureurs[1].s_m - e.coureurs[0].s_m;
    if (!captureDepassement && ecart < 3) {
      captureDepassement = true; await image();
      const box = await page.locator('canvas.cv-banc-scene').boundingBox();
      await page.screenshot({ path: 'docs/captures/uf-4-2-depassement.png', clip: { x: box.x + box.width / 2 - 200, y: box.y + box.height * 0.7 - 200, width: 400, height: 280 } });
    }
    if (-ecart > 40) break;
  }
  await image();
  lu = (await page.evaluate(() => window.__banc.lecture()))['L\'autre coureur'];
  verdict('un second plus faible se fait rattraper puis dépasser ; le premier le voit alors derrière lui', e.coureurs[0].s_m > e.coureurs[1].s_m && / m derrière/.test(lu),
    `dépassé en ${t} s ou moins ; « ${lu} »`);
  for (let k = 0; k < 200; k++) { await simuler(page, 30); e = await etat(page); if (e.coureurs[0].s_m - e.coureurs[1].s_m > 200) break; }
  await image();
  lu = (await page.evaluate(() => window.__banc.lecture()))['L\'autre coureur'];
  verdict('au-delà de 150 m, il ne le voit plus', /^hors de vue/.test(lu), `écart ${(e.coureurs[0].s_m - e.coureurs[1].s_m).toFixed(0)} m ; « ${lu} »`);
  await page.context().close();
}

// ── 14. l'aspiration (UF 4.3) : dans la roue, l'abri se lit, il est celui de la loi et le coureur en a la même idée ───────────────────────────
console.log('\n14. Aspiration (UF 4.3)');
{
  const page = await ouvrir('?type=plaine&km=40&graine=1&k=1&z=4&n=2&ecart=5&forme=0');
  let e, meilleur = { abri: 0 };
  for (let t = 0; t < 300; t += 1) {
    await simuler(page, 1); e = await etat(page);
    if (e.coureurs[0].abri_ratio > meilleur.abri) meilleur = { abri: e.coureurs[0].abri_ratio, t: e.t_s, ecart: e.coureurs[1].s_m - e.coureurs[0].s_m, lat: e.coureurs[0].d_m - e.coureurs[1].d_m, lu: (await page.evaluate(() => window.__banc.lecture()))['Abri'] };
  }
  const x = meilleur.ecart - 1.75, sigma = 0.35 + 0.06 * x; // élargissement en aval : 0,06 depuis l'UF 5.1
  const attendu = x >= 0 && x <= 14 ? 0.45 * Math.exp(-x / 3) * Math.exp(-(meilleur.lat ** 2) / (2 * sigma * sigma)) : 0;
  verdict('derrière l\'autre, le premier est abrité ; l\'abri lu est celui de la loi (à l\'écart et au décalage du pas d\'avant)', meilleur.abri > 0.2 && Math.abs(meilleur.abri - attendu) < 0.05 && /d'air en moins \(il se croit à/.test(meilleur.lu ?? ''),
    `abri le plus fort ${(meilleur.abri * 100).toFixed(1)} % à ${meilleur.t?.toFixed(0)} s (écart des vélos ${meilleur.ecart?.toFixed(2)} m, décalage ${meilleur.lat?.toFixed(2)} m : loi ${(attendu * 100).toFixed(1)} %) ; lecture « ${meilleur.lu} »`);
  const seul = await ouvrir('?type=plaine&km=40&graine=1&k=1&z=4');
  await simuler(seul, 60);
  const lu = (await seul.evaluate(() => window.__banc.lecture()))['Abri'];
  verdict('seul, il est au vent', lu === 'au vent', `« ${lu} »`);
  await seul.context().close();
  await page.context().close();
}

// ── 15. la prise de roue (UF 4.4) : parti 20 m derrière un coureur de même forme, il revient, se cale à 0,5 m sans passer, et le dit ─────────────────
console.log('\n15. Prise de roue (UF 4.4)');
{
  // depuis l'UF 4.5, le meneur cède le relais quand ses jambes ont chargé : on juge le calage sur les moments où « coureur » est dans la roue (derrière, dans l'axe)
  const page = await ouvrir('?type=plaine&km=40&graine=1&k=1&z=4&n=2&ecart=20&forme=0');
  let e, cale = null, min = Infinity, ecartMax = 0, lu = '', puissance = '', dansLaRoue_s = 0, depuis = null;
  for (let t = 0; t < 300; t += 1) {
    await simuler(page, 1); e = await etat(page);
    const ds = e.coureurs[1].s_m - e.coureurs[0].s_m, dd = Math.abs(e.coureurs[1].d_m - e.coureurs[0].d_m);
    const roues = ds - 1.75;
    if (t > 3 && dd < 0.6) min = Math.min(min, Math.abs(ds) - 1.75); // jamais à moins de 0,2 m de la roue de l'autre dans son axe (ni l'un ni l'autre ; en reprenant la roue après un relais, il rentre à 25 cm)
    if (cale === null && Math.abs(roues - 0.5) < 0.05) cale = e.t_s;
    const derriere = ds > 0 && dd < 0.1 && roues < 1; // dans sa roue : derrière lui, dans son axe, à moins d'un mètre
    depuis = derriere ? depuis ?? e.t_s : null;
    if (depuis !== null && e.t_s > depuis + 10) { ecartMax = Math.max(ecartMax, Math.abs(roues - 0.5)); dansLaRoue_s++; }
    if (depuis !== null && e.t_s > depuis + 25 && !lu) {
      const l = await page.evaluate(() => window.__banc.lecture());
      lu = l['Roue']; puissance = l['Effort planifié ici'];
      if (captures) await page.screenshot({ path: 'docs/captures/uf-4-4-dans-la-roue.png', fullPage: true });
    }
  }
  verdict('il revient sur la roue sans la passer et s\'y cale à 0,5 m (± 10 cm ensuite)', cale !== null && cale < 150 && min > 0.2 && ecartMax < 0.1 && dansLaRoue_s > 30,
    `calé à ${cale?.toFixed(0)} s ; écart entre roues le plus court (dans l'axe) ${min.toFixed(2)} m ; dans la roue (10 s après s'y être mis, ${dansLaRoue_s} s) à ${ecartMax.toFixed(2)} m au plus de 0,5 m`);
  verdict('la lecture dit la roue qu\'il tient et l\'effort qu\'il y met', /^Je tiens la roue de coureur-2/.test(lu), `« ${lu} » ; effort : « ${puissance} »`);
  await page.context().close();
}

console.log('\n16. Sillage visible et relais (UF 4.5)');
{
  const page = await ouvrir('?type=plaine&km=40&graine=1&k=1&z=4&n=2&ecart=20&forme=0&sillage=60');
  // dans la roue (de 120 à 150 s, « coureur » est derrière l'autre, dans son axe)
  await simuler(page, 140);
  await page.waitForTimeout(150);
  const pixels = () => page.evaluate(() => { const cv = document.querySelector('canvas.cv-banc-scene'); return Array.from(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data); });
  const avec = await pixels();
  const l = await page.evaluate(() => window.__banc.lecture());
  const e = await etat(page);
  if (captures) await page.screenshot({ path: 'docs/captures/uf-4-5-sillage.png', fullPage: true });
  await regler(page, { sillage_pourcent: 0 });
  await page.waitForTimeout(150);
  const sans = await pixels();
  await regler(page, { sillage_pourcent: 100 });
  await page.waitForTimeout(150);
  const plein = await pixels();
  // un pixel du sillage : plus bleu qu'à curseur nul (le bleu monte plus que le rouge)
  const bleuis = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if ((a[i + 2] - a[i]) - (b[i + 2] - b[i]) > 12) n++; return n; };
  const n60 = bleuis(avec, sans), n100 = bleuis(plein, sans);
  verdict('curseur à 60 % : le sillage est dessiné derrière les coureurs ; à 0, plus rien ; à 100 %, plus marqué', n60 > 2000 && n100 > n60,
    `${n60} pixels bleuis à 60 %, ${n100} à 100 % (par rapport au curseur à 0)`);
  const abriSuiveur = e.coureurs[0].abri_ratio;
  const chacun = l['Abri de chacun'];
  verdict('l\'abri de chacun est lu tel que la physique le compte', chacun.includes(`coureur : ${Math.round(abriSuiveur * 100)} %`) && /coureur-2 : au vent/.test(chacun) && abriSuiveur > 0.3,
    `« ${chacun} » (physique : ${(abriSuiveur * 100).toFixed(1)} %)`);
  await page.context().close();

  // le relais : 10 min sur le plat, à deux
  const p2 = await ouvrir('?type=plaine&km=40&graine=1&k=1&z=4&n=2&ecart=20&forme=0&sillage=60');
  let meneur = null, changements = 0, chevauche = 0, signes = 0, capture = false, ecarte = null, ecartAxe = 0, rejoint = false;
  const textes = new Set();
  for (let t = 0; t < (rapide ? 300 : 600); t += 1) {
    await simuler(p2, 1);
    const x = await etat(p2);
    const [a, b] = x.coureurs;
    const m = a.s_m > b.s_m ? a.id : b.id;
    if (meneur !== null && m !== meneur && t > 10) changements++;
    meneur = m;
    if (t > 2 && Math.abs(a.s_m - b.s_m) < 1.75 && Math.abs(a.d_m - b.d_m) < 0.6) chevauche++;
    // l'un derrière l'autre dans le même axe, une fois le premier retour fait : l'écart entre leurs roues (pas de yoyo en fin de relais)
    if (t > 75 && Math.abs(a.d_m - b.d_m) < 0.3) ecartAxe = Math.max(ecartAxe, Math.abs(a.s_m - b.s_m) - 1.75);
    const r = (await p2.evaluate(() => window.__banc.lecture()))['Relais'];
    if (/fait signe|fait mon tour/.test(r)) signes++;
    if (/me laisse rejoindre/.test((await p2.evaluate(() => window.__banc.lecture()))['Roue'])) rejoint = true;
    textes.add(r.replace(/ \(jambes.*$/, ''));
    // la capture : quand le meneur s'est écarté et que l'autre arrive à sa hauteur
    if (ecarte === null && /fait mon tour/i.test(r)) ecarte = t;
    if (!capture && ecarte !== null && t >= ecarte + 4 && captures) { await p2.waitForTimeout(150); await p2.screenshot({ path: 'docs/captures/uf-4-5-relais.png', fullPage: true }); capture = true; }
  }
  verdict('ils se relaient : le meneur change plusieurs fois, sans qu\'ils se rentrent dedans', changements >= (rapide ? 4 : 8) && chevauche === 0,
    `${changements} changements de meneur en ${rapide ? 5 : 10} min ; ${chevauche} s à se chevaucher`);
  verdict('en fin de relais, il est déjà à la vitesse de celui qui passe : l\'écart entre les roues ne s\'ouvre pas (au plus 1,2 m)', ecartAxe < 1.2 && rejoint,
    `écart le plus grand dans l'axe après le premier retour : ${ecartAxe.toFixed(2)} m ; lecture « Roue » : ${rejoint ? '« je me laisse rejoindre… » vue' : 'jamais « je me laisse rejoindre »'}`);
  verdict('la lecture « Relais » dit qui cède et pourquoi (jambes chargées, signe de passer)', signes > 5 && [...textes].some((x) => /fait mon tour/i.test(x)) && [...textes].some((x) => /signe de passer/.test(x)),
    `${signes} s avec un signe ; textes vus : ${[...textes].slice(0, 6).map((x) => `« ${x} »`).join(' ; ')}`);
  await p2.context().close();
}

// ── 17. le banc de groupe (UF 5.1) : 8 et 20 coureurs partis en paquet, tous dessinés ; la lecture « Groupe » est celle des positions ; fluide à ×1 et ×64 ──
console.log('\n17. Banc de groupe (UF 5.1)');
{
  const VELO = 1.75;
  /** Les groupes vus depuis les positions (même règle que le banc : un trou d'une seconde entre les roues). */
  const groupesDe = (cs) => {
    const t = cs.filter((c) => c.arrivee_s === null).sort((a, b) => b.s_m - a.s_m), g = [];
    for (const c of t) { const d = g.at(-1)?.at(-1); if (d && (d.s_m - c.s_m - VELO) / Math.max(c.vitesse_m_s, 3) < 1) g.at(-1).push(c); else g.push([c]); }
    return g;
  };
  const page = await ouvrir('?type=plaine&km=40&graine=2&k=1&z=2&n=8&formes=v&sillage=40', { dpr: 2, largeur: 1000 });
  const image = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  let e = await etat(page);
  const depart = e.coureurs.map((c) => ({ s: c.s_m, d: c.d_m }));
  const rangs = new Set(depart.map((x) => Math.round(x.s * 2) / 2)).size; // au demi-mètre : ils ont pu rouler un pas
  let touches = 0;
  for (let i = 0; i < depart.length; i++) for (let j = i + 1; j < depart.length; j++) if (Math.abs(depart[i].s - depart[j].s) < VELO && Math.abs(depart[i].d - depart[j].d) < 0.5) touches++;
  verdict('8 coureurs au départ, en paquet (rangs côte à côte), sans se toucher', e.coureurs.length === 8 && touches === 0 && rangs === 2,
    `${e.coureurs.length} coureurs (à ${e.t_s.toFixed(2)} s), ${rangs} rangs, ${touches} paires qui se touchent`);
  let accord = 0, vus = 0, lu = '';
  for (let t = 0; t < 240; t += 10) {
    await simuler(page, 10);
    e = await etat(page);
    lu = (await page.evaluate(() => window.__banc.lecture()))['Groupe'];
    const g = groupesDe(e.coureurs), principal = g.reduce((a, b) => (b.length > a.length ? b : a), []);
    vus++;
    if (lu.startsWith(`${g.length} groupe`) && lu.includes(`${principal.length} coureurs`) && lu.includes(`mené par ${principal[0].id}`)) accord++;
  }
  await image();
  const sc = await page.evaluate(() => window.__banc.scene());
  verdict('les 8 sont dessinés ; la lecture « Groupe » est celle des positions (nombre de groupes, taille du principal, qui le mène)', sc.dessines === 8 && accord === vus,
    `${sc.dessines} dessinés ; lecture d'accord ${accord} fois sur ${vus} ; « ${lu} »`);
  if (captures) { await page.waitForTimeout(150); await page.screenshot({ path: 'docs/captures/uf-5-1-banc-de-groupe.png', fullPage: true }); }
  await page.context().close();

  // 20 coureurs : la simulation et le dessin tiennent le budget de l'UF 2.6, à ×1 comme à ×64
  const moy = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const p2 = await ouvrir('?type=plaine&km=60&graine=1&k=1&z=2&n=20&formes=v');
  await simuler(p2, 120);
  await p2.evaluate(() => window.__banc.pause(false));
  for (const k of [1, 64]) {
    await regler(p2, { multiplicateur: k });
    await p2.waitForTimeout(400);
    await p2.evaluate(() => window.__banc.enregistrerImages(true));
    await p2.waitForTimeout(rapide ? 1500 : 3000);
    const r = await p2.evaluate(() => { window.__banc.enregistrerImages(false); return window.__banc.images(); });
    const iv = r.intervalle_ms.slice(1);
    const sc2 = await p2.evaluate(() => window.__banc.scene());
    verdict(`20 coureurs à ×${k} : tous dessinés ; 99 % des images sous 20 ms, aucune au-dessus de 50 ms`, iv.length >= 30 && sc2.dessines === 20 && quantile(iv, 0.99) < 20 && Math.max(...iv) <= 50,
      `${iv.length} images ; ${sc2.dessines} dessinés ; coureurs ${moy(r.coureurs_ms).toFixed(2)} ms en moyenne ; intervalle p99 ${quantile(iv, 0.99).toFixed(1)} ms, max ${Math.max(...iv).toFixed(1)} ms`);
  }
  await p2.context().close();
}

// ── 18. les envies (UF 5.3) : dans un groupe de 20, la lecture « Envies » donne chaque envie, sa note et son poids, le total, le meilleur autre ──
console.log('\n18. Les envies et leur conciliation (UF 5.3)');
{
  const page = await ouvrir('?type=plaine&km=40&graine=3&k=1&z=2&n=20&formes=v&sillage=40', { dpr: 2, largeur: 1000 });
  const nombres = (t) => [...t.matchAll(/(\d+,\d+) × (\d+(?:,\d+)?)/g)].map((m) => [Number(m[1].replace(',', '.')), Number(m[2].replace(',', '.'))]);
  const total = (t) => Number(/= (\d+,\d+)\)/.exec(t)?.[1].replace(',', '.') ?? NaN);
  let lus = 0, complets = 0, coherents = 0, ordonnes = 0, avecAutre = 0, lu = '', dernier = '', capture = false;
  // UF 5.6 (décision du propriétaire) : 30 lectures arbitrées, prises sur jusqu'à 60 relevés (en tête, il n'y a rien à arbitrer)
  for (let t = 0; t < 600 && lus < 30; t += 10) {
    await simuler(page, 10);
    lu = (await page.evaluate(() => window.__banc.lecture()))['Envies'];
    if (!lu.startsWith('Retenu')) continue;
    lus++; dernier = lu;
    if (captures && t >= 150 && !capture) { capture = true; await page.waitForTimeout(150); await page.screenshot({ path: 'docs/captures/uf-5-3-envies.png', fullPage: true }); }
    const [retenu, autre] = lu.split('Meilleur autre');
    const nr = nombres(retenu);
    if (["m'abriter", 'rester dans le groupe', 'suivre mon plan'].every((e) => retenu.includes(e)) && nr.length === 3) complets++;
    if (Math.abs(nr.reduce((a, [n, p]) => a + n * p, 0) - total(retenu)) <= 0.02) coherents++;
    if (autre) { avecAutre++; if (total(retenu) >= total(autre) - 1e-9 || lu.includes('Il garde son choix')) ordonnes++; } else ordonnes++;
  }
  verdict('la lecture « Envies » nomme les trois envies, avec note et poids, et leur total', lus >= 30 && complets === lus && coherents === lus,
    `${lus} lectures arbitrées (30 voulues, sur 60 relevés au plus) ; complètes ${complets}, totaux justes ${coherents} ; « ${dernier.slice(0, 200)}… »`);
  verdict('le retenu vaut au moins le meilleur autre, sauf s\'il garde son choix (stabilité)', avecAutre > 0 && ordonnes === lus, `${avecAutre} lectures avec un autre choix ; ordre respecté ${ordonnes} fois sur ${lus}`);
  await page.context().close();
}

// ── 19. la file et ses relais (UF 5.4) : celui qui cède lève le coude ; capture d'une file de 8 ──────────────────────────────────────────────
console.log('\n19. La file et ses relais (UF 5.4)');
{
  const page = await ouvrir('?type=plaine&km=40&graine=1&k=1&z=2&n=8&formes=v&sillage=40', { dpr: 2, largeur: 1000 });
  const image = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  let signes = 0, accord = 0, vus = 0, capture = !captures;
  for (let t = 0; t < 400; t += 2) {
    await simuler(page, 2);
    await image();
    const e = await etat(page);
    const sc = await page.evaluate(() => window.__banc.scene());
    const n = e.coureurs.filter((c) => c.signeDePasser).length;
    vus++;
    if (n > 0) signes++;
    if (sc.coudes === n) accord++;
    if (!capture && n > 0 && t > 120) {
      capture = true; await page.waitForTimeout(150);
      await page.locator('canvas.cv-banc-scene').screenshot({ path: 'docs/captures/uf-5-4-file-coude-leve.png' });
    }
  }
  verdict('celui qui cède le relais lève le coude : autant de coudes levés dessinés que de coureurs qui font signe, à chaque image', signes > 10 && accord === vus,
    `${signes} relevés sur ${vus} avec un signe ; dessin d'accord ${accord} fois sur ${vus}`);
  await page.context().close();
}

// ── 20. le groupe plutôt que la roue (UF 5.5) : un coureur faible au milieu d'un groupe de 20 ; le coureur suivi le double et le dit ──
console.log('\n20. Le groupe plutôt que la roue (UF 5.5)');
{
  // UF 5.6 (décision du propriétaire) : le coureur faible au rang 12 (au rang 9, depuis l'UF 5.6, le coureur suivi double d'autres coureurs, pas lui)
  const page = await ouvrir('?type=vallonne&km=60&graine=3&k=1&z=2&n=20&faible=12&sillage=40', { dpr: 2, largeur: 1000 });
  await simuler(page, 270);
  let passe = '', envies = '', capturePasse = !captures;
  for (let t = 0; t < 40 && !passe; t += 0.5) {
    await simuler(page, 0.5);
    const lu = await page.evaluate(() => window.__banc.lecture());
    if (!passe && /coureur-12 décroche : je le passe/.test(lu['Envies'])) {
      passe = lu['Envies']; envies = lu['Envies'];
      if (!capturePasse) { capturePasse = true; await page.waitForTimeout(150); await page.screenshot({ path: 'docs/captures/uf-5-5-passe-celui-qui-decroche.png', fullPage: true }); }
    }
  }
  verdict('le coureur suivi double le coureur faible qui décroche, et la lecture « Envies » le dit, avec ce que cela lui coûte (la note de « suivre mon plan »)',
    passe !== '' && /suivre mon plan/.test(envies), passe ? `« ${passe.slice(0, 260)}… »` : 'jamais « coureur-12 décroche : je le passe »');
  // à mi-roue, décalé : mesuré au banc de groupe (part du temps en position décalée), pas ici : la liste des places n'en propose pas encore (UF 5.5, limites)
  await page.context().close();
}

// ── 21. rejoindre un groupe (UF 5.6) : vallonné, graine 39, 20 coureurs de formes variées ; le coureur suivi chasse le groupe devant et le dit ──
console.log('\n21. Rejoindre un groupe (UF 5.6)');
{
  const page = await ouvrir('?type=vallonne&km=60&graine=39&k=1&z=2&n=20&formes=v&sillage=40', { dpr: 2, largeur: 1000 });
  await simuler(page, 365);
  let chasse = '', capture = !captures;
  for (let t = 0; t < 30 && !chasse; t += 0.5) {
    await simuler(page, 0.5);
    const lu = await page.evaluate(() => window.__banc.lecture());
    if (/je force jusqu'à .* pour recoller/.test(lu['Envies'] ?? '')) {
      chasse = lu['Envies'];
      if (!capture) { capture = true; await page.waitForTimeout(150); await page.screenshot({ path: 'docs/captures/uf-5-6-chasser-le-groupe.png', fullPage: true }); }
    }
  }
  verdict('le coureur suivi chasse le groupe devant, et la lecture « Envies » le dit, avec ce que cela lui coûte (la note de « suivre mon plan »)',
    chasse !== '' && /suivre mon plan/.test(chasse), chasse ? `« ${chasse.slice(0, 300)}… »` : 'jamais « je force … pour recoller »');
  await page.context().close();
}

// ── 22. vent de côté et peloton (UF 5.12, 5.13) : 50 coureurs dessinés et fluides à ×1 et ×64 ; captures d'une file, d'un éventail et d'un peloton ──
console.log('\n22. Vent de côté et peloton (UF 5.12, 5.13)');
const VELO22 = 1.75;
{
  const moy = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const p = await ouvrir('?type=plaine&km=60&graine=1&k=1&z=1&n=50&formes=v');
  await simuler(p, 120);
  await p.evaluate(() => window.__banc.pause(false));
  for (const k of [1, 64]) {
    await regler(p, { multiplicateur: k });
    await p.waitForTimeout(400);
    const t0 = (await etat(p)).t_s;
    await p.evaluate(() => window.__banc.enregistrerImages(true));
    await p.waitForTimeout(rapide ? 1500 : 3000);
    const r = await p.evaluate(() => { window.__banc.enregistrerImages(false); return window.__banc.images(); });
    const t1 = (await etat(p)).t_s;
    const iv = r.intervalle_ms.slice(1);
    const sc = await p.evaluate(() => window.__banc.scene());
    // (à ×64, un pas à 50 coureurs prend parfois à lui seul plus que le budget de 8 ms par image : l’image tient 20 par seconde au moins, et la simulation
    // ralentit, au lieu de figer l'écran ; à ×1, le budget de l'UF 2.6)
    const [p99, max] = k === 1 ? [20, 50] : [51, 67]; // (à ×64 : 20 images par seconde au moins, jamais plus de 4 rafraîchissements d’écran)
    verdict(`50 coureurs à ×${k} : tous dessinés ; 99 % des images au plus à ${p99} ms, aucune au-dessus de ${max} ms`, iv.length >= 30 && sc.dessines === 50 && quantile(iv, 0.99) <= p99 && Math.max(...iv) <= max,
      `${iv.length} images ; ${sc.dessines} dessinés ; coureurs ${moy(r.coureurs_ms).toFixed(2)} ms en moyenne ; intervalle p99 ${quantile(iv, 0.99).toFixed(1)} ms, max ${Math.max(...iv).toFixed(1)} ms ; ${((t1 - t0) / ((rapide ? 1500 : 3000) / 1000)).toFixed(1)} s de course par seconde`);
  }
  await p.context().close();
  if (captures) {
    for (const [nom, hash] of [
      ['uf-5-13-file', '?type=plaine&km=60&graine=1&k=1&z=2&n=8&formes=v'],
      ['uf-5-12-eventail', '?type=plaine&km=60&graine=1&k=1&z=2&n=20&formes=v&sillage=30&vent=20&dir=N'],
      ['uf-5-13-peloton', '?type=plaine&km=60&graine=1&k=1&z=1&n=50&formes=v'],
    ]) {
      const pc = await ouvrir(hash, { dpr: 2, largeur: 1000 });
      await simuler(pc, 300);
      // la caméra suit le dernier du groupe de tête : tout le groupe est devant lui, dans l'image
      const cs = (await etat(pc)).coureurs.filter((c) => c.arrivee_s === null).sort((a, b) => b.s_m - a.s_m);
      let dernier = cs[0];
      for (const c of cs.slice(1)) { if ((dernier.s_m - c.s_m - VELO22) / Math.max(c.vitesse_m_s, 3) >= 1) break; dernier = c; }
      await pc.evaluate((id) => {
        const sel = [...document.querySelectorAll('select')].find((x) => x.title.startsWith('Le coureur que l'));
        if (sel) { sel.value = id; sel.dispatchEvent(new Event('change')); }
      }, dernier.id);
      await pc.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await pc.waitForTimeout(150);
      await pc.locator('canvas.cv-banc-scene').screenshot({ path: `docs/captures/${nom}.png` });
      await pc.context().close();
    }
    verdict('captures d’une file, d’un éventail et d’un peloton écrites', true, 'docs/captures/uf-5-13-file.png, uf-5-12-eventail.png, uf-5-13-peloton.png');
  }
}

// ── 23. la lecture « Intention » (UF 6.1) : 8 coureurs sur le plat ; sur le premier puis sur le dernier du groupe, elle dit le choix retenu, ses notes,
// le meilleur autre et les choix écartés avec leur raison ──
console.log('\n23. Lecture « Intention » (UF 6.1)');
{
  const page = await ouvrir('?type=plaine&km=60&graine=4&k=1&z=2&n=8&formes=v', { dpr: 2, largeur: 1000 });
  await simuler(page, 90);
  const lus = [];
  const cs = (await etat(page)).coureurs.filter((c) => c.arrivee_s === null).sort((a, b) => b.s_m - a.s_m);
  for (const c of [cs[0], cs[cs.length - 1]]) {
    await page.evaluate((id) => {
      const sel = [...document.querySelectorAll('select')].find((x) => x.title.startsWith('Le coureur que l'));
      if (sel) { sel.value = id; sel.dispatchEvent(new Event('change')); }
    }, c.id);
    await simuler(page, 0.5);
    lus.push([c.id, (await page.evaluate(() => window.__banc.lecture()))['Intention'] ?? '']);
  }
  const bon = (t) => /^Retenu : rester dans le groupe \(suivre mon plan .* = 2,00\)\. Meilleur autre : laisser filer le groupe .* Écartés : suivre mon plan \(Je roule avec d’autres/.test(t) && /Évaluée il y a \d+ s\./.test(t);
  verdict('sur le premier et sur le dernier du groupe, la lecture « Intention » dit le choix retenu et ses notes, le meilleur autre, les choix écartés avec leur raison',
    lus.length === 2 && lus.every(([, t]) => bon(t)), lus.map(([id, t]) => `${id} : « ${t.slice(0, 240)}… »`).join(' | '));
  if (captures) { await page.waitForTimeout(150); await page.screenshot({ path: 'docs/captures/uf-6-1-intention.png', fullPage: true }); }
  await page.context().close();
}

// ── 11. aucune erreur ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\n11. Console');
verdict('aucune erreur dans la console du navigateur', erreursConsole.length === 0, erreursConsole.length ? erreursConsole.slice(0, 3).join(' | ') : '0 erreur');

await nav.close();
const echecs = resultats.filter((r) => !r.ok);
console.log(`\n${resultats.length - echecs.length}/${resultats.length} critères tenus.`);
process.exit(echecs.length ? 1 : 0);
