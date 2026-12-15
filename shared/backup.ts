/** Estado do backup e da exportação como a UI os recebe (server/backup); sem caminhos nem segredos. */
/** Tentativa de backup (server/backup/servico.ts), sem caminhos nem segredos. */
export interface BackupTentativa {
  quando: string
  motivo: string
  ok: boolean
  duracaoMs: number
  bloqueioMs?: number
  snapshot?: string
  arquivos?: number
  erro?: string
  avisos?: string[]
}

export interface BackupEstado {
  configurado: boolean
  ativo: boolean
  intervaloHoras: number
  ultimaTentativa: BackupTentativa | null
  ultimoSucesso: BackupTentativa | null
}

export interface ExportDbResult {
  ok: boolean
  target?: 'local' | 'drive'
  message?: string
  error?: string
  link?: string | null
}
