import type { ComponentType } from 'react'
import type { IconKey } from '../icons/packs'
import type { MessageKey } from '../i18n'
import type { Identidades, ManifestoBase } from '../../shared/modulos/registro'

/**
 * Manifesto de módulo no FRONT (Fase 3, entrega 3.5; docs/arquitetura/modulos.md): páginas, navegação, ícones,
 * traduções e widgets que o módulo traz. Estático: `src/modules/<modulo>/manifesto.ts(x)`, registrado em
 * `src/modulos/index.ts`. A rota continua `#/<pagina>` (sem roteador novo).
 */
export interface PaginaDeModulo<P extends string = string> {
  /** Id da página = rota `#/<id>`; entra no union `Page`. */
  id: P
  /** Import dinâmico da página: vira um chunk próprio, baixado na primeira visita (sem import estático do componente). */
  carregar: () => Promise<ComponentType>
}

export interface ItemDeNavegacao<P extends string = string> {
  /** Chave estável do grupo na sidebar (`NavGroup.key`, ex.: 'Pessoal'). */
  grupo: string
  pagina: P
  labelKey: MessageKey
  icon: IconKey
  /** Posição no grupo: depois desta página; sem ela (e sem `antesDe`), no fim. */
  depoisDe?: string
  /** Posição no grupo: antes desta página (para entrar antes de uma página da sidebar base). Não junto com `depoisDe`. */
  antesDe?: string
}

export interface ApiDeModulo<N extends string = string, C = unknown> {
  nome: N
  /** Chamada uma vez, ao montar `window.api` (normalmente `clienteDe(contrato)` + eventos SSE). */
  criar: () => C
}

export interface ManifestoFront<P extends string = string> extends ManifestoBase {
  paginas: readonly PaginaDeModulo<P>[]
  navegacao?: readonly ItemDeNavegacao<P>[]
  /** Arquivos de traduções em `src/i18n/locales/<idioma>/` e o prefixo de todas as chaves de cada um. */
  traducoes?: readonly { arquivo: string; prefixo: string }[]
  /** Ícones do pacote que o módulo usa (o pacote padrão precisa tê-los). */
  icones?: readonly IconKey[]
  /** Namespaces de `window.api` que o módulo expõe e a fábrica de cada cliente (o tipo de `window.api.<nome>` sai daqui). */
  apis?: readonly ApiDeModulo[]
  widgets?: readonly { id: string; componente: ComponentType }[]
}

export const definirModuloFront = <const P extends string, const M extends ManifestoFront<P>>(m: M & ManifestoFront<P>): M => m

export const identidadesFront = (m: ManifestoFront): Identidades => ({
  pagina: m.paginas.map((p) => p.id),
  api: (m.apis ?? []).map((a) => a.nome),
  traducoes: (m.traducoes ?? []).flatMap((t) => [t.arquivo, `prefixo ${t.prefixo}`]),
  widget: (m.widgets ?? []).map((w) => w.id)
})
