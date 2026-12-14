/**
 * Camadas da suíte (Fase 6C.1). NENHUM teste sai da suíte: `npm test` continua rodando os dois globs inteiros.
 *
 *  - rápida: tudo o que não está em CAMADA_LENTA. Roda em todo `npm run verificar` (e no snapshot), além dos
 *    testes relacionados à mudança.
 *  - lenta: processos reais, servidores filhos, git/worktrees de verdade, restic, concorrência entre processos e
 *    esperas que são o próprio objeto do teste (busy_timeout, checkpoint, timeout de grupo). Roda quando a mudança
 *    se relaciona a ela (grafo de imports do `verificar`: persistência, segurança, migrações, subprocessos e
 *    concorrência caem aqui), em `npm run test:lenta`, e sempre na suíte completa (checkpoints de integração,
 *    validação final de fase, antes de push).
 *
 * Arquivo novo de teste entra na rápida por padrão; se ele subir processo real ou esperar de propósito, ponha aqui.
 * O teste server/__tests__/camadas-de-teste.test.ts confere que a lista existe, que as camadas cobrem tudo e que a
 * suíte completa não perdeu nenhum glob.
 */
import fs from 'node:fs'
import path from 'node:path'

export const CAMADA_LENTA: Readonly<Record<string, string>> = {
  'server/__tests__/arquivos-e-processos.test.ts': 'grupos de processos, timeout e sobreviventes reais',
  'server/__tests__/backup-restic-real.test.ts': 'restic real (pula sem o binário)',
  'server/__tests__/backup.test.ts': 'restic falso em processo, pastas grandes',
  'server/__tests__/concorrencia-nativa.test.ts': 'leitor/escritor em outros processos, busy_timeout e checkpoint',
  'server/__tests__/conversao-motor.test.ts': 'conversão e reversão de motor com leitor externo segurando o WAL',
  'server/__tests__/disco-cheio-real.test.ts': 'disco cheio real (só com RICKOS_TESTE_DISCO_CHEIO=1)',
  'server/__tests__/encerramento.test.ts': 'servidor em processo filho e sinais',
  'server/__tests__/fronteiras-execucao.test.ts': 'servidor real com CLIs falsos em processo',
  'server/__tests__/integracao-tarefas.test.ts': 'worktrees git reais',
  'server/__tests__/migracoes-modulos.test.ts': 'migrações com processos filhos',
  'server/__tests__/persistencia-atomica.test.ts': 'escrita interrompida em processo filho',
  'server/__tests__/reparo-orfaos.test.ts': 'script de reparo em processo filho',
  'server/__tests__/reversao-motor-341ee46.test.ts': 'checkout antigo e processos reais',
  'server/__tests__/stable-promocao.test.ts': 'scripts de runtime e promoção em processo',
  'server/__tests__/tarefas-pesadas.test.ts': 'vagas entre processos, espera esgotada de propósito',
  'server/__tests__/trava.test.ts': 'trava de escritor disputada entre processos',
  'server/__tests__/verificacao-snapshot.test.ts': 'snapshots git reais',
  'server/decisoes/__tests__/decisoes.test.ts': 'servidor filho reiniciado',
  'server/decisoes/__tests__/instancias.test.ts': 'duas instâncias em processos separados',
  'server/decisoes/__tests__/observacao.test.ts': 'hooks reais em processo contra o servidor'
}

/** Os mesmos globs do `npm test`: server/__tests__/*.test.ts e server/<x>/__tests__/*.test.ts. */
export function todosOsTestes(raiz: string): string[] {
  const out: string[] = []
  const base = path.join(raiz, 'server')
  for (const f of fs.readdirSync(path.join(base, '__tests__'))) if (f.endsWith('.test.ts')) out.push(`server/__tests__/${f}`)
  for (const d of fs.readdirSync(base)) {
    const t = path.join(base, d, '__tests__')
    if (d !== '__tests__' && fs.existsSync(t) && fs.statSync(t).isDirectory()) for (const f of fs.readdirSync(t)) if (f.endsWith('.test.ts')) out.push(`server/${d}/__tests__/${f}`)
  }
  return out.sort()
}

export const camadaRapida = (raiz: string): string[] => todosOsTestes(raiz).filter((f) => !(f in CAMADA_LENTA))
export const camadaLenta = (raiz: string): string[] => todosOsTestes(raiz).filter((f) => f in CAMADA_LENTA)
