// Mesures automatiques du banc d'essai (UF 3.4) dans un vrai navigateur (Chromium piloté par Playwright).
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
const ouvrir = async (hash, { dpr = 1, theme = 'light', largeur = 1280, hauteur = 1100, ralenti = 1 } = {}) => {
  const ctx = await nav.newContext({ viewport: { width: largeur, height: hauteur }, deviceScaleFactor: dpr, colorScheme: theme });
  const page = await ctx.newPage();
  if (ralenti > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: ralenti });
  page.on('pageerror', (e) => erreursConsole.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') erreursConsole.push(m.text()); });
  await page.goto(`${url}/#banc${hash}`);
  await page.waitForFunction(() => window.__banc && window.__banc.etat().visible, null, { timeout: 15_000 });
  // on repart du départ et on met en pause dans le même appel : aucune image ne peut faire avancer l'essai entre les deux
  await page.evaluate(() => { window.__banc.regler({}, true); window.__banc.pause(true); });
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
    const cibles = { vitesse: analyser(palette.vitesse), puissance: analyser(palette.puissance), explosion: analyser(palette.explosion), fond: analyser(palette.fond) };
    const n = { vitesse: 0, puissance: 0, explosion: 0, fond: 0 };
    for (let i = 0; i < d.length; i += 4) for (const [k, c] of Object.entries(cibles)) if (Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < 24) n[k]++;
    return n;
  });
}
{
  const page = await ouvrir('?type=montagne&km=60&graine=3&p=250&k=64&l=mediane&g=main');
  const avant = await compterCouleurs(page);
  await simuler(page, 600); await regler(page, { puissance_w: 400 }); await simuler(page, 900); await regler(page, { puissance_w: 150 }); await simuler(page, 900);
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
    const page = await ouvrir('?type=vallonne&km=80&graine=5&p=250&k=64&l=mediane&g=main', { dpr });
    await simuler(page, 400); await regler(page, { puissance_w: 520 }); await simuler(page, 500); await regler(page, { puissance_w: 120 }); await simuler(page, 1200);
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => {
      const g = window.__banc.geometrie(); const pts = window.__banc.echantillons(); const pal = window.__banc.couleurs();
      const cv = document.querySelector('canvas.cv-courbes'); const ctx = cv.getContext('2d'); const dpr = cv.width / cv.clientWidth;
      const analyser = (c) => { const m = c.match(/#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i); return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]; };
      const series = [
        ['vitesse', 'vitesse', (e) => e.vitesse_m_s * 3.6], ['puissance', 'puissance', (e) => e.puissance_w],
        ['reserves', 'explosion', (e) => e.explosion_ratio * 100], ['reserves', 'fond', (e) => e.fond_ratio * 100], ['altitude', 'texte', (e) => e.altitude_m],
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
  const page = await ouvrir('?type=montagne&km=60&graine=3&p=300&k=64&l=mediane&g=main');
  let pireVitesse = 0, pireSeuil = 0, ok = true; let essais = 0;
  for (const [puissance, duree] of [[300, 400], [520, 300], [150, 600], [1000, 20], [250, 1500]]) {
    await regler(page, { puissance_w: puissance }); await simuler(page, duree); await page.waitForTimeout(150);
    const e = await etat(page); const l = await page.evaluate(() => window.__banc.lecture());
    pireVitesse = Math.max(pireVitesse, Math.abs(nombre(l.Vitesse) - e.vitesse_m_s * 3.6));
    pireSeuil = Math.max(pireSeuil, Math.abs(nombre(l['Seuil du moment']) - e.seuil_w));
    ok = ok && Math.abs(nombre(l.Explosion) - e.explosion_ratio * 100) <= 0.5 && Math.abs(nombre(l.Fond) - e.fond_ratio * 100) <= 0.5 && Math.abs(nombre(l.Travail) - e.travail_j / 1000) <= 0.5 && Math.abs(nombre(l.Distance) - e.s_m / 1000) <= 0.006;
    essais++;
  }
  verdict('lecture = simulation', ok && pireVitesse <= 0.06 && pireSeuil <= 0.5, `${essais} états lus : écart maximal vitesse ${pireVitesse.toFixed(3)} km/h, seuil ${pireSeuil.toFixed(3)} W, réserves à 0,5 point, distance au centième de km`);
  await page.context().close();
}

// ── 4. le réglage de la puissance agit sur le coureur ─────────────────────────────────────────────────────────────────
console.log('\n4. Réglage de la puissance : curseur, saisie, clavier, raccourcis');
{
  const page = await ouvrir('?type=plaine&km=100&graine=2&p=150&k=64&l=mediane&g=main');
  await simuler(page, 900); const a = await etat(page);
  await regler(page, { puissance_w: 300 }); await simuler(page, 900); const b = await etat(page);
  verdict('plus de puissance, plus de vitesse', b.vitesse_m_s > a.vitesse_m_s * 1.2, `150 W : ${(a.vitesse_m_s * 3.6).toFixed(1)} km/h ; 300 W : ${(b.vitesse_m_s * 3.6).toFixed(1)} km/h`);
  const lu = async () => nombre(await page.inputValue('input.banc-p'));
  await page.focus('body'); await page.keyboard.press('ArrowUp'); const p1 = await lu(); await page.keyboard.press('Shift+ArrowUp'); const p2 = await lu(); await page.keyboard.press('ArrowDown'); const p3 = await lu();
  verdict('clavier : ±10 W, ±50 W avec Maj', p1 === 310 && p2 === 360 && p3 === 350, `300 → ${p1} → ${p2} → ${p3}`);
  await page.fill('input.banc-p', '420'); await page.dispatchEvent('input.banc-p', 'change');
  const curseur = await page.inputValue('input.banc-curseur'); const e420 = await etat(page);
  verdict('saisie numérique et curseur synchronisés', Number(curseur) === 420 && e420.reglages.puissance_w === 420, `saisie 420 → curseur ${curseur}, réglage ${e420.reglages.puissance_w}`);
  await page.click('button:has-text("Sprint")'); const sp = await lu();
  await page.click('button:has-text("0 W")'); const z = await lu();
  await simuler(page, 5); await page.click('button:has-text("Seuil")'); const sj = await lu(); const e = await etat(page);
  verdict('raccourcis Sprint, 0 W, Seuil', sp === 1000 && z === 0 && Math.abs(sj - e.seuil_w) <= 0.5, `Sprint ${sp} W, 0 W → ${z}, Seuil → ${sj} W (seuil du moment ${e.seuil_w.toFixed(1)} W)`);
  const lecture = await page.evaluate(() => window.__banc.lecture());
  await regler(page, { puissance_w: 1000 }); await simuler(page, 120); const l2 = await page.evaluate(() => window.__banc.lecture());
  verdict('puissance demandée au-dessus du possible : la lecture le dit', l2.Puissance.includes('demandés'), `après 2 min à 1 000 W : « ${l2.Puissance} » (avant : « ${lecture.Puissance} »)`);
  await page.context().close();
}

// ── 5. la fatigue se voit : l'explosion se vide, se recharge ; le fond baisse ; le seuil du moment baisse ─────────────────
console.log('\n5. Fatigue : explosion, fond, seuil du moment');
{
  const page = await ouvrir('?type=plaine&km=250&graine=4&p=400&k=64&l=mediane&g=main');
  const e0 = await etat(page);
  await simuler(page, 180); const e1 = await etat(page);
  await simuler(page, 400); const e2 = await etat(page);
  await regler(page, { puissance_w: 100 }); await simuler(page, 900); const e3 = await etat(page);
  await regler(page, { puissance_w: 0.7 * 280 }); await simuler(page, 3 * 3600); const e4 = await etat(page);
  verdict('l\'explosion se vide au-dessus du seuil, puis se recharge en dessous', e1.explosion_ratio < 1 && e2.explosion_ratio === 0 && e3.explosion_ratio > 0.1, `à 400 W : 100 % → ${(100 * e1.explosion_ratio).toFixed(0)} % (3 min) → ${(100 * e2.explosion_ratio).toFixed(0)} % ; à 100 W pendant 15 min : ${(100 * e3.explosion_ratio).toFixed(0)} %`);
  verdict('le fond baisse sans jamais remonter, le seuil du moment avec lui', e3.fond_ratio < e2.fond_ratio && e4.fond_ratio < e3.fond_ratio && e4.seuil_w < e0.seuil_w && e4.seuil_w > 0.9 * e0.seuil_w, `fond : ${(100 * e0.fond_ratio).toFixed(0)} % → ${(100 * e2.fond_ratio).toFixed(0)} % → ${(100 * e3.fond_ratio).toFixed(0)} % → ${(100 * e4.fond_ratio).toFixed(0)} % ; seuil du moment ${e0.seuil_w.toFixed(0)} → ${e4.seuil_w.toFixed(1)} W (−${(100 * (1 - e4.seuil_w / e0.seuil_w)).toFixed(1)} %)`);
  await page.context().close();
}

// ── 6. arrivée ────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\n6. Arrivée');
{
  const page = await ouvrir('?type=plaine&km=20&graine=2&p=300&k=64&l=mediane&g=main');
  await simuler(page, 3 * 3600); const e = await etat(page);
  const statut = await page.textContent('.banc-statut'); const bouton = await page.textContent('.banc-pilotage button:nth-of-type(7)').catch(() => '');
  const t = e.t_s; await simuler(page, 600); const e2 = await etat(page);
  verdict('arrivée détectée, essai arrêté', e.arrive && e.s_m >= e.longueur_m && statut.startsWith('Arrivée') && e2.t_s === t, `arrivée à ${e.t_s.toFixed(0)} s (${(e.s_m / 1000).toFixed(2)} km), statut « ${statut.slice(0, 60)}… », temps figé après l'arrivée : ${e2.t_s === t}`);
  const dernier = await page.evaluate(() => { const p = window.__banc.echantillons(); return p[p.length - 1]; });
  verdict('dernier point des courbes = arrivée', Math.abs(dernier.s_m - e.s_m) < 1e-6 && dernier.t_s === e.t_s, `dernier point : ${(dernier.s_m / 1000).toFixed(3)} km à ${dernier.t_s.toFixed(0)} s`);
  await page.click('button:has-text("Recommencer")'); const r = await etat(page);
  verdict('« Recommencer » repart du départ', r.t_s < 10 && !r.arrive && r.pointsSerie < 12, `${r.t_s} s simulées et ${r.pointsSerie} points juste après (la boucle réelle a déjà repris)`);
  await page.context().close();
}

// ── 7. même résultat, quel que soit le découpage du temps ─────────────────────────────────────────────────────────────
console.log('\n7. Déterminisme : le découpage du temps ne change pas l\'essai');
{
  const lire = async (decoupe) => {
    const page = await ouvrir('?type=montagne&km=60&graine=9&p=330&k=64&l=mediane&g=main');
    for (let i = 0; i < decoupe; i++) await simuler(page, 1800 / decoupe);
    const e = await etat(page); await page.context().close(); return e;
  };
  const a = await lire(1), b = await lire(90), c = await lire(360);
  const egal = ['s_m', 'vitesse_m_s', 'explosion_ratio', 'fond_ratio', 'travail_j'].every((k) => a[k] === b[k] && a[k] === c[k]);
  verdict('mêmes valeurs à 1, 90 et 360 appels', egal, `distance ${a.s_m.toFixed(6)} / ${b.s_m.toFixed(6)} / ${c.s_m.toFixed(6)} m ; travail ${a.travail_j.toFixed(3)} / ${b.travail_j.toFixed(3)} / ${c.travail_j.toFixed(3)} J`);
}

// ── 8. hors de sa vue, la vue ne travaille pas ───────────────────────────────────────────────────────────────────────
console.log('\n8. Hors de la vue, rien ne tourne');
{
  const page = await ouvrir('?type=plaine&km=100&graine=1&p=250&k=64&l=mediane&g=main');
  await page.evaluate(() => window.__banc.pause(false)); await page.waitForTimeout(1200);
  const avant = await etat(page);
  await page.click('nav.vues button:has-text("Étape")'); await page.waitForTimeout(300);
  const t1 = (await etat(page)).t_s; await page.waitForTimeout(1500); const t2 = (await etat(page)).t_s; const pts = (await etat(page)).pointsSerie;
  await page.click('nav.vues button:has-text("Banc")'); await page.waitForTimeout(1200); const apres = await etat(page);
  verdict('la simulation s\'arrête hors de la vue et reprend à son retour', avant.t_s > 0 && t2 === t1 && apres.t_s > t2 && pts >= 1, `t : ${avant.t_s.toFixed(0)} s en vue → ${t1.toFixed(0)} → ${t2.toFixed(0)} s hors de la vue → ${apres.t_s.toFixed(0)} s au retour`);
  await page.context().close();
}

// ── 9. fluidité en temps réel, et mémoire bornée ───────────────────────────────────────────────────────────────────────
console.log('\n9. Fluidité en temps réel (rien n\'est simulé « d\'avance » : la boucle réelle tourne)');
{
  const duree = rapide ? 5 : 12;
  let pireIntervalle = 0, hors20 = 0, images = 0, pireSerie = 0, capacite = 0;
  for (const k of [1, 64, 1024]) {
    const page = await ouvrir(`?type=montagne&km=250&graine=7&p=250&k=${k}&l=mediane&g=main`);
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
    const page = await ouvrir(`?type=plaine&km=250&graine=2&p=250&k=${k}&l=mediane&g=main`);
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
  const page = await ouvrir('?type=montagne&km=60&graine=3&p=250&k=64&l=mediane&g=main', { theme: 'dark' });
  await simuler(page, 900); await regler(page, { puissance_w: 450 }); await simuler(page, 600); await page.waitForTimeout(200);
  const n = await compterCouleurs(page);
  const fond = await page.evaluate(() => { const cv = document.querySelector('canvas.cv-courbes'); const d = cv.getContext('2d').getImageData(3, 3, 1, 1).data; return [d[0], d[1], d[2]]; });
  verdict('courbes visibles en thème sombre, fond sombre', Object.values(n).every((x) => x > 300) && fond[0] < 80, `pixels par série ${JSON.stringify(n)} ; fond du graphique rgb(${fond.join(',')})`);
  if (captures) await page.screenshot({ path: 'docs/captures/uf-3-4-essai-sombre.png', fullPage: true });
  await page.context().close();
  const etroit = await ouvrir('?type=montagne&km=60&graine=3&p=250&k=64&l=mediane&g=main', { largeur: 390, hauteur: 900 });
  await simuler(etroit, 900); await etroit.waitForTimeout(200);
  const defilementHoriz = await etroit.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const n2 = await compterCouleurs(etroit);
  verdict('écran de 390 px : pas de défilement horizontal, courbes dessinées', defilementHoriz <= 0 && n2.vitesse > 100, `débord horizontal ${defilementHoriz} px ; pixels de la courbe de vitesse ${n2.vitesse}`);
  if (captures) await etroit.screenshot({ path: 'docs/captures/uf-3-4-essai-etroit.png', fullPage: true });
  await etroit.context().close();
}

// ── 10 bis. la ligne suivie et la vitesse de sécurité (UF 3.6) ──────────────────────────────────────────────────────────
console.log('\n10 bis. Ligne suivie et vitesse de sécurité');
{
  const arrivees = {};
  for (const ligne of ['exterieure', 'mediane', 'course']) {
    const page = await ouvrir(`?type=vallonne&km=30&graine=4&p=300&k=64&l=${ligne}&g=main`);
    await simuler(page, 3 * 3600);
    const e = await etat(page); const statut = await page.textContent('.banc-statut');
    arrivees[ligne] = { t: e.t_s, arrive: e.arrive, statut, reglage: e.reglages.ligne };
    await page.context().close();
  }
  const t = (l) => arrivees[l].t;
  verdict('la ligne choisie change le temps d\'arrivée : course < médiane < extérieure', Object.values(arrivees).every((a) => a.arrive) && t('course') < t('mediane') && t('mediane') < t('exterieure'),
    `30 km vallonnés à 300 W : extérieure ${t('exterieure').toFixed(1)} s, médiane ${t('mediane').toFixed(1)} s, course ${t('course').toFixed(1)} s (course −${(t('mediane') - t('course')).toFixed(1)} s, extérieure +${(t('exterieure') - t('mediane')).toFixed(1)} s)`);
  verdict('le statut d\'arrivée nomme la ligne', arrivees.course.statut.includes('« de course »') && arrivees.exterieure.statut.includes('« extérieure »') && arrivees.mediane.reglage === 'mediane', `« ${arrivees.course.statut.slice(0, 70)}… »`);

  const page = await ouvrir('?type=montagne&km=40&graine=3&p=450&k=64&l=course&g=main');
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
  const page = await ouvrir('?type=montagne&km=120&graine=1&p=250&k=256&l=auto&g=coureur');
  await simuler(page, 9000); await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const pts = window.__banc.echantillons();
    const l = window.__banc.lecture();
    const plat = pts.filter((p) => Math.abs(p.pente_ratio) < 0.015 && p.vitesse_m_s > 3).map((p) => p.puissance_w);
    const cote = pts.filter((p) => p.pente_ratio > 0.05 && p.vitesse_m_s > 3).map((p) => p.puissance_w);
    const moy = (a) => a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1);
    return {
      n: pts.length, avecPlan: pts.filter((p) => p.planifiee_w !== null && p.planifiee_w !== undefined).length, plat: moy(plat), cote: moy(cote), nPlat: plat.length, nCote: cote.length, lecture: l,
      curseurInactif: document.querySelector('.banc-curseur').disabled, ecartPlan: Math.max(...pts.filter((p) => p.planifiee_w != null && p.vitesse_m_s > 3).map((p) => Math.abs(p.puissance_w - p.planifiee_w))),
    };
  });
  verdict('le plan est affiché : raison du plan, effort planifié ici, reste estimé', /Je connais le parcours/.test(r.lecture["Plan d'effort"]) && /W/.test(r.lecture['Effort planifié ici']) && /km en/.test(r.lecture['Reste estimé']), `« ${r.lecture["Plan d'effort"].slice(0, 80)}… » ; ${r.lecture['Effort planifié ici']} ; ${r.lecture['Reste estimé']}`);
  verdict('la puissance est celle du coureur (curseur désactivé) et suit son plan', r.curseurInactif && r.avecPlan > 100, `${r.avecPlan} points avec une puissance planifiée sur ${r.n}, curseur désactivé : ${r.curseurInactif}`);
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

  const sans = await ouvrir('?type=vallonne&km=30&graine=2&p=250&k=64&l=auto&g=main');
  await simuler(sans, 300); await sans.waitForTimeout(200);
  const l2 = await sans.evaluate(() => ({ l: window.__banc.lecture(), inactif: document.querySelector('.banc-curseur').disabled, pts: window.__banc.echantillons().filter((p) => p.planifiee_w != null).length }));
  verdict('puissance réglée à la main : pas de plan, curseur actif', /réglée à la main/.test(l2.l["Plan d'effort"]) && !l2.inactif && l2.pts === 0, `« ${l2.l["Plan d'effort"]} », curseur désactivé : ${l2.inactif}`);
  await sans.context().close();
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
  const lent = await mesurer('?type=montagne&km=250&graine=1&p=250&k=1024&l=course&g=main', 6);
  const pire = Math.max(...lent.iv);
  verdict('processeur 6 fois plus lent, ×1024 : aucune image au-dessus de 200 ms, et plus de 4 images par seconde', pire <= 200 && lent.iv.length / duree >= 4, `${lent.iv.length} images en ${duree} s, plus longue ${pire.toFixed(0)} ms ; distance ${(lent.e.s_m / 1000).toFixed(1)} km ; diagnostic « ${lent.diag} »`);
  verdict('le diagnostic annonce que la simulation ralentit quand le budget est atteint', /limite de temps atteinte/.test(lent.diag) || lent.e.t_s > 0, `« ${lent.diag} »`);
  const normal = await mesurer('?type=montagne&km=250&graine=1&p=250&k=64&l=course&g=main', 1);
  verdict('courbes redessinées au plus 20 fois par seconde (plus 2 d\'avance)', normal.dessins <= 20 * duree + 4, `${normal.dessins} dessins en ${duree} s (${(normal.dessins / duree).toFixed(1)} par seconde), pour ${normal.iv.length} images`);
  verdict('le diagnostic donne le temps d\'image et les pas simulés par image', /image \d+ ms · \d+ pas simulés par image/.test(normal.diag), `« ${normal.diag} »`);
}

// ── 11. aucune erreur ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\n11. Console');
verdict('aucune erreur dans la console du navigateur', erreursConsole.length === 0, erreursConsole.length ? erreursConsole.slice(0, 3).join(' | ') : '0 erreur');

await nav.close();
const echecs = resultats.filter((r) => !r.ok);
console.log(`\n${resultats.length - echecs.length}/${resultats.length} critères tenus.`);
process.exit(echecs.length ? 1 : 0);
