export { creerAlea } from './alea.ts';
export { pas, memoireInitiale } from './pas.ts';
export type { Dependances, Partie } from './pas.ts';
export { DEPENDANCES, creerPartie, formesTirees, profilsMeles, PROFILS_COUREUR } from './partie.ts';
export { reconnaitreProfil } from '../monde/index.ts';
// la loi de l'aspiration (UF 4.3), pour que l'affichage dessine le sillage tel que la physique le compte (UF 4.5)
export { ASPIRATION, reductionSillage } from '../monde/index.ts';
export type { ParcoursEtape, ConnaissanceCoureur, DepartEnPaquet } from './partie.ts';
export { departsEnPaquet, PAQUET } from '../monde/index.ts';
export { creerSimulation } from './simulation.ts';
export type { Simulation, Instantane, OptionsSimulation } from './simulation.ts';
export { creerEtape, TYPES_ETAPE, LIGNES } from './etape.ts';
export type {
  Etape, LectureEtape, BordsEtape, ProjectionEtape, EchantillonsEtape, BilanEtape, TronconEtape, ZoneEtape, Point2D, ClassePente, TypeEtape, TypeTroncon, Ligne, Trajectoire,
} from './etape.ts';
export type { VentReel, DepartCoureur } from '../monde/index.ts';
export { FORME_MAX_RATIO, APTITUDES } from '../monde/index.ts';
