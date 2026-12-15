import { cachedScan } from '../services/gitscan'

/**
 * API pública de Projetos para outros módulos do servidor (ADR-A02). Só leitura do painel de git; o resto é dos canais
 * de shared/projetosContrato.ts.
 */

/** Branch local como as regras de automação a veem (sem caminhos nem mensagens de commit). */
export interface BranchEscaneada {
  status: string
  idleDays?: number | null
  repoName: string
}

/**
 * Branches dos repositórios conhecidos com status e dias parada, da varredura em cache (até `maxIdadeMs`; mais velha
 * que isso, varre de novo: git local e PRs pelo gh).
 */
export async function branchesEscaneadas(maxIdadeMs = 30 * 60 * 1000): Promise<BranchEscaneada[]> {
  return (await cachedScan(maxIdadeMs)).branches.map((b) => ({ status: b.status, idleDays: b.idleDays, repoName: b.repoName }))
}

/**
 * Projeto dono de uma pasta de trabalho (cwd de uma sessão de agente): pasta do projeto igual/ancestral ou repositório
 * principal de um worktree. Só o id; null se nenhuma pasta cadastrada casa.
 */
export async function projetoDaPasta(cwd: string): Promise<number | null> {
  const { projectForDir } = await import('../services/claudeHook')
  return (await projectForDir(cwd))?.id ?? null
}

/**
 * Pasta local do projeto (raiz do workspace ou o próprio repositório), canônica e já conferida pelas regras de
 * cadastro (projetos/caminhos.ts). null se o projeto não existe, não tem pasta, ela não existe ou é recusada.
 */
export async function pastaDoProjeto(id: number): Promise<string | null> {
  const [{ getProject }, { expandHome }, { repoDentroDoProjeto }, fs] = await Promise.all([import('./repo'), import('../services/projectRepos'), import('./caminhos'), import('node:fs')])
  const p = await getProject(id)
  if (!p?.localPath?.trim()) return null
  const dir = repoDentroDoProjeto(null, expandHome(p.localPath.trim()))
  return dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? dir : null
}
