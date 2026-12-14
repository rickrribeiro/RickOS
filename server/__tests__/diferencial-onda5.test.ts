/**
 * Diferencial dos domínios maduros que ainda moravam no hub (Fase 5, Onda 5): viagens (viagens, checklist de
 * documentos, alertas de voo antigos, estadias: favoritos, monitores, histórico de preço e de busca), CRM (contatos),
 * espelho de issues do GitHub e eventos de calendário, sobre banco sintético novo com relógio, fuso e IDs fixos.
 * Referência gerada ANTES de mover o código; regerar só com mudança intencional: RICKOS_GRAVAR_REFERENCIA=1.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { it } from 'node:test'
import { compararComReferencia, dumpDoArquivo, fixarRelogioEIds, leiturasNoDump } from './fixtures/diferencial'

process.env.TZ = 'UTC'
const REFERENCIA = path.join(__dirname, 'fixtures', 'diferencial-onda5.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-onda5-diferencial-'))
process.env.RICKOS_DATA_DIR = dir
fixarRelogioEIds('2026-07-01T12:00:00.000Z')

/** Funções dos domínios, de onde estiverem (o roteiro não muda quando o código muda de arquivo). */
async function dom() {
  return { ...(await import('../database/queries')), ...(await import('../projetos/issues')), ...(await import('../calendario/repo')), ...(await import('../viagens/repo')), ...(await import('../chats/contatos')), ...(await import('../flights/alertasLegados')) }
}

it('Onda 5 (viagens, estadias, CRM, issues, calendário): mesmo roteiro → mesmo arquivo gravado e mesmas leituras', async () => {
  const q = await dom()
  ;(await import('../flights/publico')).ligarPassagensAsViagens() // como no boot (registerFlightRpc)
  const leituras: unknown[] = []
  const ler = async (nome: string, f: () => Promise<unknown>): Promise<void> => void leituras.push([nome, await f()])

  // viagens
  const t1 = await q.createTrip('Cidade A', 'Cidade B', '2026-09-01', '2026-09-10', 4999.99, 'BRL', 'planejada')
  const t2 = await q.createTrip(null, 'Cidade C', null, null, null, 'EUR', 'ideia')
  await q.updateTrip(t2.id, 'Cidade A', 'Cidade C', '2027-01-05', null, 0.1, 'EUR', 'planejada')
  await q.setTripDocument(t1.id, 'passaporte', 1)
  await q.setTripDocument(t1.id, 'seguro', 0)
  await q.setTripDocument(t1.id, 'seguro', 1)
  const w = await q.createFlightWatch(t1.id, 'AAA', 'BBB', 1234.5, 'BRL', '2026-07-01T11:00:00.000Z')
  await q.updateFlightWatchPrice(w.id, 1199.9, '2026-07-01T12:00:00.000Z')
  await q.deleteFlightWatch((await q.createFlightWatch(null, null, null, null, 'BRL', '2026-07-01T11:00:00.000Z')).id)
  await q.addStayFavorite({ id: 'fav-1', tripId: t1.id, provider: 'exemplo', listingUrl: 'https://example.com/stay/1', title: 'Estadia Sintética', pricePerNight: 350.75, currency: 'BRL', data: '{}', createdAt: '2026-07-01T10:00:00.000Z' })
  await q.addStayFavorite({ id: 'fav-2', tripId: null, provider: 'exemplo', listingUrl: 'https://example.com/stay/2', title: 'Outra', pricePerNight: 99, currency: 'USD', data: '{"a":1}', createdAt: '2026-07-01T10:05:00.000Z' })
  await q.removeStayFavorite('fav-2')
  await q.addStayWatch({ id: 'w-1', city: 'Cidade B', filters: '{"hospedes":2}', currentPrice: 400, bestPrice: 400, currency: 'BRL', lastCheckedAt: null, createdAt: '2026-07-01T10:00:00.000Z' })
  await q.updateStayWatchPrice('w-1', 380.5, 380.5, '2026-07-01T11:30:00.000Z')
  await q.addStayPricePoint({ id: 'p-1', watchId: 'w-1', checkedAt: '2026-07-01T11:30:00.000Z', price: 380.5, currency: 'BRL' })
  await q.addStayWatch({ id: 'w-2', city: 'Cidade C', filters: '{}', currentPrice: 1, bestPrice: 1, currency: 'EUR', lastCheckedAt: null, createdAt: '2026-07-01T10:01:00.000Z' })
  await q.removeStayWatch('w-2')
  await q.addStaySearchHistory('{"cidade":"Cidade B"}')
  await q.addStaySearchHistory('{"cidade":"Cidade C"}')

  // CRM
  const c1 = await q.createContact('Pessoa Sintética', 'Cidade A', 'BR', 'SP', '1990-01-01', 'xadrez', 'trabalho', '2026-08-01')
  await q.updateContact(c1.id, 'Pessoa Sintética 2', 'Cidade B', 'BR', 'RJ', null, 'xadrez, corrida', null, '2026-06-01T00:00:00.000Z', null)
  await q.logContact(c1.id)
  await q.deleteContact((await q.createContact('Apagar', null, null, null, null, null, null, null)).id)

  // issues e calendário
  const local = await q.createLocalIssue('org/repo-sintetico', 'Issue local', 'corpo')
  await q.markIssueOnGithub(local.id, 'https://example.com/org/repo/issues/7', 7)
  const base = { state: 'open', repo: 'org/repo-sintetico', labels: '["bug"]', milestone: null, updatedAt: '2026-06-30T00:00:00.000Z', local: 0, body: null }
  await q.upsertGithubIssues([{ id: 0, number: 8, title: 'Remota 8', url: 'https://example.com/org/repo/issues/8', ...base }])
  await q.upsertGithubIssues([{ id: 0, number: 8, title: 'Remota 8 (editada)', url: 'https://example.com/org/repo/issues/8', ...base, state: 'closed' }])
  await q.replaceGithubIssues([{ id: 0, number: 9, title: 'Remota 9', url: 'https://example.com/org/repo/issues/9', ...base }])
  await q.deleteGithubIssue((await q.createLocalIssue('org/outro', 'apagar', null)).id)
  await q.createCalendarEvent('Evento manual', '2026-07-02T09:00:00.000Z', '2026-07-02T10:00:00.000Z', 'Sala 1')
  await q.deleteCalendarEvent((await q.createCalendarEvent('apagar', '2026-07-03T09:00:00.000Z', null, null)).id)
  await q.replaceGoogleEvents([
    { title: 'Google 1', startTime: '2026-07-04T09:00:00.000Z', endTime: null, location: null },
    { title: 'Google 2', startTime: '2026-06-20T09:00:00.000Z', endTime: '2026-06-20T09:30:00.000Z', location: 'online' }
  ])

  await ler('viagens', () => q.getTrips())
  await ler('documentos', () => q.getTripDocuments(t1.id))
  await ler('alertasDeVoo', () => q.getFlightWatches())
  await ler('favoritos', () => q.getStayFavorites())
  await ler('monitores', () => q.getStayWatches())
  await ler('historicoDePreco', () => q.getStayPriceHistory('w-1'))
  await ler('historicoDeBusca', () => q.getStaySearchHistory())
  await ler('contatos', () => q.getContacts())
  await ler('issues', () => q.getGithubIssues())
  await ler('proximos', () => q.getUpcomingEvents('2026-07-01T00:00:00.000Z', 10))
  await ler('intervalo', () => q.getEventsForRange('2026-06-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z'))
  // só tabelas com linhas e sem o registro de migrações por módulo: tabela nova de outro módulo (vazia aqui) não muda o roteiro
  const antes = await dumpDoArquivo(path.join(dir, 'timetracker.db'))
  leituras.push(['dumpAntesDaExclusao', Object.fromEntries(Object.entries(antes).filter(([t, v]) => v.linhas > 0 && t !== 'rickos_migracoes'))])
  await q.deleteTrip(t1.id)
  await ler('viagensDepois', () => q.getTrips())

  const dump = await dumpDoArquivo(path.join(dir, 'timetracker.db'))
  leiturasNoDump(dump, '__leituras', leituras)
  compararComReferencia(dump, REFERENCIA)
})
