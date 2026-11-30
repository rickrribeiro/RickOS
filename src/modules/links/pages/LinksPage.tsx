import React, { useEffect, useState } from 'react'
import type { LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { LinkEditor } from '../components/LinkEditor'
import { GradeCategorias, ListaLinks, type AcoesLista } from '../components/ListaLinks'
import { Navegacao } from '../components/Navegacao'
import { Organizar } from '../components/Organizar'
import { VisaoGeral } from '../components/VisaoGeral'
import { ConcluirConsumo, Fila, ParaHoje, Radar } from '../components/Rotina'
import { AdicionarAColecao, ColecoesView } from '../components/Colecoes'
import { NovaSessao, SessoesView } from '../components/Sessoes'
import { ConfirmarEnriquecimento, CriarTarefa, EstudosDoLink, Relacionados } from '../components/Enriquecimento'
import { Importar } from '../components/importacao/Importar'
import { CapturarSafari } from '../components/importacao/CapturarSafari'
import { Exportar } from '../components/importacao/Exportar'
import { ConfirmarIa, PainelIa, PropostasIa } from '../components/ia/SugestoesIa'
import type { JobIa } from '../../../../shared/links/tipos'
import { reiniciarTriagem, Triagem } from '../components/Triagem'
import { Confirmar, mensagemDe } from '../components/ui'
import { abrirLinks, type ResultadoAbertura } from '../lib/abrir'
import { useLinksStore } from '../store/linksStore'
import '../links.css'

/**
 * Links V2 — casca do módulo (L2a): navegação interna + conteúdo da visão atual, e o que é comum a todas
 * (editor, confirmação de exclusão, organizar, abertura de links, avisos). Nada aqui chama IA nem faz rede
 * além do próprio servidor do rickOS.
 */
export function LinksPage(): React.ReactElement {
  const s = useLinksStore()
  const [editando, setEditando] = useState<LinkV2 | null>(null)
  const [novoCom, setNovoCom] = useState<string | null>(null)
  const [excluindo, setExcluindo] = useState<LinkV2 | null>(null)
  const [organizando, setOrganizando] = useState(false)
  const [concluindo, setConcluindo] = useState<LinkV2 | null>(null)
  const [colecaoPara, setColecaoPara] = useState<number[] | null>(null)
  const [sessaoDe, setSessaoDe] = useState<number[] | null>(null)
  const [enriquecerIds, setEnriquecerIds] = useState<number[] | null>(null)
  const [relacionadosDe, setRelacionadosDe] = useState<LinkV2 | null>(null)
  const [estudosDe, setEstudosDe] = useState<number[] | null>(null)
  const [tarefaDe, setTarefaDe] = useState<LinkV2 | null>(null)
  const [importando, setImportando] = useState(false)
  const [exportando, setExportando] = useState(false)
  const [capturando, setCapturando] = useState(false)
  const [iaIds, setIaIds] = useState<number[] | null>(null)
  const [job, setJob] = useState<JobIa | null>(null)
  const [revisando, setRevisando] = useState(false)
  const [pendentesIa, setPendentesIa] = useState(0)
  const contarPendentes = (): void => void window.api.links.iaPropostas().then((p) => setPendentesIa(p.length)).catch(() => undefined)
  useEffect(contarPendentes, [job?.estado, revisando])
  const [aviso, setAviso] = useState<string | null>(null)
  const [veioDaBusca, setVeioDaBusca] = useState(false)

  useEffect(() => {
    void s.recarregarTudo()
    let pendente: ReturnType<typeof setTimeout> | null = null
    const off = window.api.links.onChanged(() => {
      if (pendente) clearTimeout(pendente)
      pendente = setTimeout(() => void useLinksStore.getState().recarregarTudo(), 150)
    })
    return () => {
      off()
      if (pendente) clearTimeout(pendente)
    }
  }, [])

  // a busca da Visão geral leva para "Todos" já com o cursor na busca
  const [visaoAnterior, setVisaoAnterior] = useState(s.visao)
  if (visaoAnterior !== s.visao) {
    setVisaoAnterior(s.visao)
    setVeioDaBusca(visaoAnterior === 'geral' && s.visao === 'ativos' && !!s.filtros.termo)
  }

  useEffect(() => {
    if (!aviso) return
    const id = setTimeout(() => setAviso(null), 5000)
    return () => clearTimeout(id)
  }, [aviso])

  function relatar(r: ResultadoAbertura): void {
    if (r.cancelado) return
    const partes = [t('links.abrir.abertos', { count: r.abertos.length })]
    if (r.bloqueados.length) partes.push(t('links.abrir.bloqueados', { count: r.bloqueados.length }))
    if (r.recusados.length) partes.push(t('links.abrir.recusados', { count: r.recusados.length }))
    setAviso(partes.join(' · '))
  }
  const confirmarMuitos = (n: number): boolean => window.confirm(t('links.abrir.confirmar', { count: n }))
  async function abrir(links: LinkV2[]): Promise<void> {
    try {
      relatar(await abrirLinks(links, confirmarMuitos))
    } catch (e) {
      setAviso(mensagemDe(e))
    }
  }
  async function abrirIds(ids: number[]): Promise<void> {
    const conhecidos = new Map(s.itens.map((l) => [l.id, l]))
    const faltam = ids.filter((id) => !conhecidos.has(id))
    const extras = faltam.length ? await window.api.links.getMany(faltam) : []
    const porId = new Map([...conhecidos, ...extras.map((l) => [l.id, l] as const)])
    await abrir(ids.map((id) => porId.get(id)).filter((l): l is LinkV2 => !!l))
  }
  async function abrirMarcados(): Promise<void> {
    await abrirIds(await window.api.links.ids({ marcados: true, arquivados: 'nao' }, 'titulo'))
  }

  const acoes: AcoesLista = {
    abrir: (l) => void abrir(l),
    abrirIds: (ids) => void abrirIds(ids),
    editar: setEditando,
    excluir: setExcluindo,
    acaoLinha: (fn) =>
      void fn().catch((e) => {
        setAviso(mensagemDe(e))
      }),
    aviso: setAviso,
    detalhes: (url) => setNovoCom(url),
    importar: () => setImportando(true),
    exportar: () => setExportando(true),
    triar: () => s.setVisao('triagem'),
    capturarSafari: () => setCapturando(true),
    sugerirIa: (ids) => ids.length && setIaIds(ids),
    concluir: setConcluindo,
    colecoes: (ids) => ids.length && setColecaoPara(ids),
    novaSessao: (ids) => ids.length && setSessaoDe(ids),
    enriquecer: (ids) => ids.length && setEnriquecerIds(ids),
    relacionados: setRelacionadosDe,
    estudos: (ids) => ids.length && setEstudosDe(ids),
    tarefa: setTarefaDe
  }

  return (
    <div className="module-page lk-pagina">
      <div className="module-header lk-cabecalho">
        <div>
          <h2>{t('links.titulo')}</h2>
          <p className="lk-sub">{s.contagens ? t('links.resumo', { count: s.contagens.ativos, inbox: s.contagens.porFinalidade.inbox }) : ' '}</p>
        </div>
        <div className="lk-cabecalho-acoes">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void abrirMarcados()} disabled={!s.contagens?.marcados} title={t('links.abrirMarcadosDica')}>
            {t('links.abrirMarcados', { count: s.contagens?.marcados ?? 0 })}
          </button>
        </div>
      </div>

      {pendentesIa > 0 && !revisando && (
        <div className="lk-ia-banner" role="status">
          <span>✨ {t('links.ia.pendentes', { count: pendentesIa })}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setRevisando(true)}>
            {t('links.ia.revisar')}
          </button>
        </div>
      )}
      <div className="lk-corpo">
        <Navegacao onOrganizar={() => setOrganizando(true)} />
        <main className="lk-conteudo">
          {s.visao === 'triagem' ? (
            <Triagem acoes={acoes} onSair={() => s.setVisao('inbox')} sugerirIa={(l) => setIaIds([l.id])} />
          ) : s.visao === 'geral' ? (
            <VisaoGeral acoes={acoes} onOrganizar={() => setOrganizando(true)} />
          ) : s.visao === 'fila' ? (
            <div className="lk-geral">
              <Fila links={s.geral?.fila ?? []} acoes={acoes} />
            </div>
          ) : s.visao === 'radar' ? (
            <div className="lk-geral">
              <ParaHoje itens={s.geral?.hoje ?? []} acoes={acoes} />
              <Radar grupos={(s.geral?.radar ?? []).filter((g) => g.regra !== 'recorrencia')} acoes={acoes} completo />
            </div>
          ) : s.visao === 'colecoes' ? (
            <ColecoesView acoes={acoes} />
          ) : s.visao === 'sessoes' ? (
            <SessoesView acoes={acoes} />
          ) : s.visao === 'categorias' && s.categoriaAberta === null ? (
            <GradeCategorias onOrganizar={() => setOrganizando(true)} />
          ) : (
            <ListaLinks key={`${s.visao}:${String(s.categoriaAberta)}`} acoes={acoes} focarBusca={veioDaBusca} />
          )}
        </main>
      </div>

      {aviso && (
        <div className="lk-toast" role="status">
          {aviso}
        </div>
      )}
      {editando && <LinkEditor link={editando} onClose={() => setEditando(null)} onSalvo={(l) => s.substituir(l)} onResumir={() => setEnriquecerIds([editando.id])} />}
      {novoCom !== null && (
        <LinkEditor
          urlInicial={novoCom}
          finalidadeInicial={(['inbox', 'primary', 'later', 'library'] as const).find((f) => f === s.visao)}
          onClose={() => setNovoCom(null)}
          onSalvo={(l) => setAviso(t('links.captura.salvoEm', { destino: t(`links.finalidade.${l.purpose}`) }))}
        />
      )}
      {excluindo && (
        <Confirmar
          titulo={t('links.excluir.titulo')}
          texto={t('links.excluir.texto', { titulo: excluindo.title })}
          acao={t('links.acao.excluir')}
          onConfirm={async () => {
            await window.api.links.remove(excluindo.id)
          }}
          onClose={() => setExcluindo(null)}
        />
      )}
      {organizando && <Organizar onClose={() => setOrganizando(false)} />}
      {enriquecerIds && <ConfirmarEnriquecimento ids={enriquecerIds} onClose={() => setEnriquecerIds(null)} onIniciado={setJob} />}
      {relacionadosDe && <Relacionados link={relacionadosDe} acoes={acoes} onClose={() => setRelacionadosDe(null)} />}
      {estudosDe && <EstudosDoLink linkIds={estudosDe} onClose={() => setEstudosDe(null)} onAviso={setAviso} />}
      {tarefaDe && <CriarTarefa link={tarefaDe} onClose={() => setTarefaDe(null)} onAviso={setAviso} />}
      {colecaoPara && <AdicionarAColecao linkIds={colecaoPara} onClose={() => setColecaoPara(null)} onAviso={setAviso} />}
      {sessaoDe && <NovaSessao linkIds={sessaoDe} onClose={() => setSessaoDe(null)} onAviso={setAviso} />}
      {concluindo && <ConcluirConsumo link={concluindo} onClose={() => setConcluindo(null)} onAviso={setAviso} />}
      {iaIds && <ConfirmarIa ids={iaIds} onClose={() => setIaIds(null)} onIniciado={setJob} />}
      {job && <PainelIa job={job} setJob={setJob} onRevisar={() => setRevisando(true)} onRepetir={(ids) => setIaIds(ids)} />}
      {revisando && <PropostasIa onClose={() => setRevisando(false)} onAviso={setAviso} />}
      {capturando && (
        <CapturarSafari
          onClose={() => setCapturando(false)}
          acoes={{
            irInbox: () => s.setVisao('inbox'),
            triar: () => {
              reiniciarTriagem()
              s.setVisao('triagem')
            },
            verImportados: (importId) => {
              s.setFiltros({ importId })
              s.setVisao('ativos', { manterFiltros: true })
            }
          }}
        />
      )}
      {exportando && <Exportar onClose={() => setExportando(false)} onAviso={setAviso} />}
      {importando && (
        <Importar
          destinoInicial={(['inbox', 'primary', 'later', 'library'] as const).find((f) => f === s.visao)}
          onClose={() => setImportando(false)}
          acoes={{
            irInbox: () => s.setVisao('inbox'),
            triar: () => {
              reiniciarTriagem()
              s.setVisao('triagem')
            },
            verImportados: (importId) => {
              s.setFiltros({ importId })
              s.setVisao('ativos', { manterFiltros: true })
            }
          }}
        />
      )}
    </div>
  )
}
