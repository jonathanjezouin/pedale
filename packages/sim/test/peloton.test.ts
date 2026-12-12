import { describe, expect, it } from 'vitest';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';
import { creerMesureGroupe } from './aide/groupe.ts';

// UF 5.13 — Le peloton, vérifié. 50 coureurs en paquet, sur le plat, sans vent : rien ne parle de « peloton » ; il vient de ce que chacun choisit sa zone
// (le balancier, UF 5.11) et du mur des sillages (UF 5.2).

describe('UF 5.13 — le peloton (50 coureurs, 10 min de plat)', () => {
  it('un peloton compact, plusieurs de front ; au cœur, l’abri est plus fort que derrière une seule roue ; sans chevauchement', () => {
    let p = creerPartie(1, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: 50, formes: formesTirees(1, 50) });
    const m = creerMesureGroupe(60);
    let coeur = 0, nc = 0, roue = 0, nr = 0;
    while (p.monde.instant_s < 600) {
      p = pas(p, DEPENDANCES).partie;
      const cs = p.monde.coureurs;
      m.ajouter(p.monde.instant_s, cs.map((x) => ({
        id: x.id, s_m: x.position.s_m, d_m: x.position.d_m, vitesse_m_s: x.vitesse_m_s, abri_ratio: x.abri_ratio, travail_j: x.travail_j, arrivee_s: x.arrivee_s,
      })));
      if (p.monde.instant_s < 120) continue;
      // au cœur : au moins trois coureurs devant lui à moins de 3,5 m, dont un à sa gauche et un à sa droite ; derrière une seule roue : un seul, dans son axe
      for (const c of cs) {
        const devant = cs.filter((o) => o.position.s_m > c.position.s_m && o.position.s_m - c.position.s_m < 3.5);
        const g = devant.some((o) => o.position.d_m - c.position.d_m > 0.3), d = devant.some((o) => c.position.d_m - o.position.d_m > 0.3);
        if (devant.length >= 3 && g && d) { coeur += c.abri_ratio; nc++; }
        if (devant.length === 1 && Math.abs((devant[0]?.position.d_m ?? 0) - c.position.d_m) < 0.3) { roue += c.abri_ratio; nr++; }
      }
    }
    const b = m.bilan();
    // mesuré : 2,7 coureurs par rang, 0,9 m par coureur, 61 % d'abri hors tête ; au cœur 72 %, derrière une seule roue 52 %
    expect(b.coureursParRang_n).toBeGreaterThan(2);
    expect(b.longueurParCoureur_m).toBeLessThan(1.2);
    expect(b.principalFin_n).toBeGreaterThanOrEqual(45);
    expect(b.chevauchements_n).toBe(0);
    expect(coeur / nc).toBeGreaterThan(roue / nr + 0.1);
    expect(coeur / nc).toBeGreaterThan(0.65);
  }, 180_000);
});
