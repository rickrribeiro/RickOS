/**
 * API pública do Time Tracker no front: outros módulos reagem ao fim/troca de uma sessão do timer sem que o Time
 * Tracker os conheça (ex.: Projetos pede "onde parei" ao encerrar uma sessão de projeto).
 */
export { aoTrocarSessao, type AoTrocarSessao, type SessaoAnterior } from './store/taskStore'
