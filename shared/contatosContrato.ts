import { canal, definirContrato, retorno, v } from './contratos/rpc'
import type { Contact } from './chats'

/**
 * Contrato público dos Contatos (CRM): `contacts:*` (implementação: server/chats/contatosRpc.ts; cliente:
 * window.api.contacts). Nomes, ordem dos argumentos e retornos são os dos canais legados; textos livres com limite
 * de tamanho (um contato antigo acima do limite aparece em scripts/estados-legados.ts). Prioridade e VIP são da
 * Central de Mensagens (`chats:*`), fora deste contrato.
 */
const NOME = 500
const TEXTO = 20_000
const CURTO = 120
const DATA = 40
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'proprio' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'proprio' } as const

const texto = (max: number) => v.anulavel(v.texto(max))
// location, country, state, birthday, interests, context
const PERFIL = [texto(CURTO * 4), texto(CURTO), texto(CURTO), texto(DATA), texto(TEXTO), texto(TEXTO)] as const

export const contratoContacts = definirContrato('contacts', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Contact[]>(), agente: leitura, descricao: 'Contatos do CRM.' }),
  create: canal({ tipo: 'comando', args: [v.texto(NOME), ...PERFIL, texto(DATA)], retorno: retorno<Contact>(), agente: escrita, descricao: 'Cria um contato (nome, local, país, estado, aniversário, interesses, contexto, próximo follow-up).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), ...PERFIL, texto(DATA), texto(DATA)], retorno: retorno<Contact>(), agente: escrita, descricao: 'Edita um contato (inclui a última conversa e o próximo follow-up).' }),
  log: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<Contact>(), agente: escrita, descricao: 'Registra uma conversa agora (atualiza a última conversa).' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: { ...escrita, reversivel: 'nao', aprovacaoHumana: true }, descricao: 'Exclui o contato.' })
})
