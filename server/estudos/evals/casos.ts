/**
 * Casos de avaliação (entradas pequenas). Reutilizáveis: `npm run estudos:evals` roda com o Codex
 * real (gasta tokens); `server/estudos/__tests__/evals.test.ts` roda as mesmas rubricas sobre
 * fixtures (sem tokens).
 */
export const CASO_BACKEND = {
  id: 'masterclass-backend-unity',
  topico: { name: 'Backend multiplayer', goal: 'decidir a arquitetura do meu jogo Unity' },
  pedido: 'quero estudar backend multiplayer para decidir a arquitetura do meu jogo Unity',
  termos: ['unity', 'jogo', 'multiplayer', 'jogador', 'partida', 'arquitetura'],
  escala: { min: 5, max: 20 }
}

export const CASO_MANDARIM = {
  id: 'masterclass-remarcar-mandarim',
  topico: { name: 'Mandarim', goal: 'conseguir remarcar um encontro em mandarim', kind: 'language' as const, targetLanguage: 'zh' },
  pedido: 'quero conseguir remarcar um encontro em mandarim',
  termos: ['remarc', 'encontro', '见面', '改', '星期', '明天', 'sabado', 'amanha'],
  escala: { min: 2, max: 8 }
}

/** Nota com voz própria e uma imprecisão pontual: a revisão deve ser mínima. */
export const CASO_EDITORIAL = {
  id: 'editorial-tcp',
  nota: `# TCP na real

tcp = conexão confiável, tipo carta registrada.
handshake: SYN, SYN-ACK, ACK. aí tá conectado.
se perde pacote o tcp reenvia sozinho, por isso é mais lento q udp sempre.
pra jogo eu acho q udp ganha pq não espera retransmissão.`,
  maxItens: 3
}

/** Mapa onde falta "Dias da semana" sob "Situação comunicativa" (id 2). */
export const CASO_SUBTOPICO = {
  id: 'subtopico-mandarim',
  nos: [
    { id: 2, parentId: null, title: 'Situação comunicativa' },
    { id: 3, parentId: 2, title: 'Horas (几点)' },
    { id: 4, parentId: 2, title: 'Remarcar (改到…可以吗)' }
  ],
  nota: '改到星期六可以吗？ = pode ser no sábado?\n星期六 eu ainda confundo com 星期天.',
  esperado: { parentId: 2, termo: 'semana' }
}

/**
 * Continuidade (masterclass → aprovar → aula): briefing detalhado, dúvida real e follow-up que cita
 * o fim da resposta anterior. O follow-up é montado na hora a partir da última frase do tutor.
 */
export const CASO_JOGO = {
  id: 'continuidade-jogo',
  topico: { name: 'Backend multiplayer', goal: 'decidir a arquitetura do Atalaia' },
  pedido: 'Quero estudar backend multiplayer para decidir a arquitetura do Atalaia. Conheço backend SaaS e Postgres. Meu jogo é um tabuleiro cooperativo para navegador, com seis jogadores por sala. Quero entender os critérios antes de escolher a arquitetura.',
  tipo: 'engenharia' as const,
  termos: ['atalaia', 'navegador', 'tabuleiro', 'jogador', 'sala', 'partida', 'postgres', 'saas', 'arquitetura'],
  escala: { min: 5, max: 20 },
  duvida: 'Se dois jogadores pegam a mesma gema, por que eu não resolveria isso com uma transação no Postgres?',
  /** grupos "qualquer um destes termos" que a resposta à dúvida deve tocar */
  deve: {
    'aproveita minha experiência (SaaS/Postgres)': ['saas', 'postgres', 'api', 'requisic', 'banco'],
    'explica onde a transação ajuda': ['transac', 'atomic', 'atômic', 'lock', 'serializ', 'unico', 'único', 'constraint'],
    'relaciona ao que cada jogador vê': ['tela', ' ve ', ' vê', 'ver ', 'cliente', 'predic', 'predição', 'snapshot', 'latenc', 'latência']
  }
}

export const CASO_MANDARIM_AULA = {
  id: 'continuidade-mandarim',
  topico: { name: 'Mandarim', goal: 'conseguir remarcar um encontro em mandarim', kind: 'language' as const, targetLanguage: 'zh' },
  pedido: 'quero conseguir remarcar um encontro em mandarim',
  tipo: 'idioma' as const,
  termos: ['remarc', 'encontro', '见面', '改', '星期', '明天', 'sabado', 'amanha'],
  escala: { min: 2, max: 8 },
  duvida: '不好意思，明天不行。星期六下午可以吗？',
  deve: {
    'continua a conversa no idioma-alvo': ['。', '？', '吗', '好', '可以'],
    'reage ao que eu disse (sábado/amanhã)': ['星期六', '明天', 'sábado', 'sabado', 'amanhã', 'amanha']
  }
}

/**
 * Calibração do ponto de partida: mesmo destino, dois alunos. A primeira aula precisa partir do que
 * cada um faz HOJE em Terraform; AWS/Kubernetes só servem de apoio.
 */
const TF_DESTINO = 'Quero estudar Terraform até um nível engenheiro DevOps/infra especialista de nível big tech.'
export const CASO_TF_A = {
  id: 'calibracao-terraform-A',
  aluno: 'A' as const,
  topico: { name: 'Terraform (A)', goal: 'nível engenheiro DevOps/infra especialista de big tech', startMode: 'retomar' as const, startText: 'usei pouco Terraform, há anos; hoje preciso de ajuda para começar um projeto num diretório vazio' },
  pedido: `${TF_DESTINO} Trabalho com AWS há anos.`
}
export const CASO_TF_B = {
  id: 'calibracao-terraform-B',
  aluno: 'B' as const,
  topico: { name: 'Terraform (B)', goal: 'nível engenheiro DevOps/infra especialista de big tech', startMode: null, startText: 'escrevo configurações e mantenho módulos Terraform em produção; quero aprofundar desenho de plataformas' },
  pedido: `${TF_DESTINO} Trabalho com AWS.`
}
/** O caso real: só o destino e "experiência em infra", sem o campo → hipótese; depois "ficou avançado". */
export const CASO_TF_SEM_CAMPO = {
  id: 'calibracao-terraform-sem-campo',
  aluno: 'A' as const,
  topico: { name: 'Terraform (sem campo)', goal: 'nível engenheiro DevOps/infra especialista de big tech' },
  pedido: `${TF_DESTINO} Tenho experiência em infraestrutura.`,
  recalibrar: { texto: 'Ficou avançado demais. Meu contato com Terraform é básico, antigo e principalmente de manutenção.', ponto: { startMode: 'retomar' as const, startText: 'mantive configurações prontas há anos; não começo sozinho do zero' } }
}
