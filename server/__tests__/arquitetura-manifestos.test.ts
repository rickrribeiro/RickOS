import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { moduloPorId } from '../../scripts/arquitetura/mapa'
import { encaixarNavegacao, ErroDeRegistro, montarRegistro, type ManifestoBase } from '../../shared/modulos/registro'
import { identidadesServidor } from '../manifesto'

/**
 * GUARDRAIL dos manifestos e do registro de módulos (Fase 3, entrega 3.5; docs/arquitetura/modulos.md).
 */
const ROOT = path.resolve(__dirname, '../..')
const ler = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8')

/** Manifestos no disco: `server/<m>/manifesto.ts` e `src/modules/<m>/manifesto.ts(x)`. */
function noDisco(base: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, base), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => ['manifesto.ts', 'manifesto.tsx'].filter((f) => fs.existsSync(path.join(ROOT, base, d.name, f))).map((f) => `${base}/${d.name}/${f}`))
    .sort()
}

/** Raiz de composição: imports `{ manifesto as x } from '<caminho>'` + linhas `  x,` da lista. */
function raiz(arquivo: string, lista: string): { importados: string[]; linhas: string[] } {
  const src = ler(arquivo)
  const dir = path.dirname(arquivo)
  const importados = [...src.matchAll(/import \{ manifesto as (\w+) \} from '([^']+)'/g)].map((m) => {
    const alvo = path.join(dir, m[2])
    return ['.ts', '.tsx'].map((e) => alvo + e).find((f) => fs.existsSync(path.join(ROOT, f)))!
  })
  const bloco = src.slice(src.indexOf(lista))
  const ini = bloco.indexOf('= [') + 3
  const linhas = bloco.slice(ini, bloco.indexOf(']', ini)).split('\n').map((l) => l.trim()).filter(Boolean)
  return { importados: importados.sort(), linhas }
}

/** Itens de navegação dos manifestos com grupo inexistente na sidebar base ou âncora (`depoisDe`) que não é página. */
function navegacaoInvalida(nav: string, manifestos: Record<string, string>): string[] {
  const paginas = new Set([...nav.matchAll(/id: '([^']+)'/g), ...Object.values(manifestos).flatMap((src) => [...src.matchAll(/pagina: '([^']+)'/g)])].map((m) => m[1]))
  const erros: string[] = []
  for (const [f, src] of Object.entries(manifestos))
    for (const m of src.matchAll(/\{ grupo: '([^']+)'([^}]*)\}/g)) {
      if (!nav.includes(`key: '${m[1]}'`)) erros.push(`${f}: grupo "${m[1]}" não existe em src/navigation.ts`)
      const ancora = /(?:depoisDe|antesDe): '([^']+)'/.exec(m[2])?.[1]
      if (ancora && !paginas.has(ancora)) erros.push(`${f}: âncora "${ancora}" não existe`)
    }
  return erros
}

describe('arquitetura · manifestos e registro de módulos', () => {
  for (const [lado, base, arquivo, lista] of [
    ['servidor', 'server', 'server/modulos.ts', 'MANIFESTOS_SERVIDOR'],
    ['front', 'src/modules', 'src/modulos/index.ts', 'MANIFESTOS_FRONT']
  ] as const) {
    it(`${lado}: todo manifesto no disco está registrado, um por linha, em ordem alfabética`, () => {
      const r = raiz(arquivo, lista)
      assert.deepEqual(r.importados, noDisco(base), `manifesto fora de ${arquivo} (ou importado e inexistente)`)
      assert.ok(r.linhas.every((l) => /^\w+,$/.test(l)), `${lista}: uma entrada por linha, terminada em vírgula`)
      assert.deepEqual(r.linhas, [...r.linhas].sort(), `${lista}: ordem alfabética`)
      assert.equal(r.linhas.length, r.importados.length)
    })

    it(`${lado}: cada manifesto fica na pasta do módulo que declara e o id existe no mapa`, () => {
      for (const f of noDisco(base)) {
        const id = /id: '([^']+)'/.exec(ler(f))?.[1]
        assert.ok(id && moduloPorId(id), `${f}: id "${id}" não está em scripts/arquitetura/mapa.ts`)
        assert.ok(moduloPorId(id)!.caminhos.some((c) => f.startsWith(c)), `${f} não está numa pasta do módulo ${id}`)
      }
    })
  }

  it('servidor: o registro real é válido e cada contrato declarado é exatamente o registrado pelo módulo', async () => {
    const { modulosDoServidor } = await import('../modulos')
    for (const m of modulosDoServidor()) {
      const canais: string[] = []
      m.registrarRpc?.((c) => void canais.push(c))
      const esperados = (m.contratos ?? []).flatMap((c) => Object.keys(c.canais).map((k) => `${c.ns}:${k}`))
      assert.deepEqual(canais.filter((c) => esperados.includes(c)).sort(), esperados.sort(), `${m.id}: canal do contrato sem handler`)
    }
  })

  it('front: traduções e ícones declarados existem nos três idiomas e no pacote padrão', () => {
    const icones = ler('src/icons/packs/default.ts')
    for (const f of noDisco('src/modules')) {
      const src = ler(f)
      for (const t of src.matchAll(/\{ arquivo: '([^']+)', prefixo: '([^']+)' \}/g))
        for (const idioma of ['pt-BR', 'en', 'es']) {
          const arq = `src/i18n/locales/${idioma}/${t[1]}.ts`
          assert.ok(fs.existsSync(path.join(ROOT, arq)), `${f}: falta ${arq}`)
          const chaves = [...ler(arq).matchAll(/^\s+'([^']+)':/gm)].map((m) => m[1])
          assert.ok(chaves.length > 0 && chaves.every((k) => k.startsWith(t[2])), `${arq}: toda chave começa com ${t[2]}`)
        }
      for (const m of (/icones: \[([^\]]*)\]/.exec(src)?.[1] ?? '').matchAll(/'([^']+)'/g)) assert.match(icones, new RegExp(`['"]?${m[1]}['"]?\\s*:`), `${f}: ícone ${m[1]} fora do pacote padrão`)
    }
  })

  it('registro: ordem determinística (topológica, desempate alfabético), independente da ordem da lista', () => {
    const ms: ManifestoBase[] = [{ id: 'zeta' }, { id: 'beta', dependeDe: ['zeta'] }, { id: 'alfa' }]
    const ids = (l: ManifestoBase[]) => montarRegistro(l).map((m) => m.id)
    assert.deepEqual(ids(ms), ['alfa', 'zeta', 'beta'])
    assert.deepEqual(ids([...ms].reverse()), ['alfa', 'zeta', 'beta'])
  })

  it('registro: falha explícita, com todos os problemas, em duplicata, dependência ausente, ciclo e identidade repetida (violações plantadas)', () => {
    const falha = (l: ManifestoBase[], re: RegExp, idt?: (m: ManifestoBase) => Record<string, string[]>) =>
      assert.throws(() => montarRegistro(l, idt), (e: unknown) => e instanceof ErroDeRegistro && re.test(e.message))
    falha([{ id: 'a' }, { id: 'a' }], /registrado duas vezes: a/)
    falha([{ id: 'a', dependeDe: ['x'] }], /depende de x, que não está registrado/)
    falha([{ id: 'a', dependeDe: ['b'] }, { id: 'b', dependeDe: ['a'] }], /ciclo de dependências entre módulos: a, b/)
    falha([{ id: 'a', dependeDe: ['a'] }], /depende de si mesmo/)
    falha([{ id: 'Mau-id' }], /id de módulo inválido/)
    falha([{ id: 'a' }, { id: 'b' }], /contrato "ent" declarado por a e por b/, () => ({ contrato: ['ent'] }))
    // vários problemas de uma vez
    assert.throws(() => montarRegistro([{ id: 'a' }, { id: 'a', dependeDe: ['x'] }]), (e: unknown) => e instanceof ErroDeRegistro && e.problemas.length === 2)
    // identidades do servidor: contrato e job
    const c = { ns: 'ent', canais: {} }
    falha([{ id: 'a', contratos: [c] }, { id: 'b', contratos: [c] }] as unknown as ManifestoBase[], /contrato "ent"/, identidadesServidor as never)
  })

  it('navegação: item entra no grupo, depois da âncora ou no fim; grupo, âncora ou página repetida falham', () => {
    const grupos = [{ key: 'G', items: [{ id: 'a' }, { id: 'b' }] }]
    assert.deepEqual(encaixarNavegacao(grupos, [{ grupo: 'G', item: { id: 'x' } }])[0].items.map((i) => i.id), ['a', 'b', 'x'])
    assert.deepEqual(encaixarNavegacao(grupos, [{ grupo: 'G', depoisDe: 'a', item: { id: 'x' } }])[0].items.map((i) => i.id), ['a', 'x', 'b'])
    assert.deepEqual(grupos[0].items.length, 2, 'não muta a entrada')
    assert.throws(() => encaixarNavegacao(grupos, [{ grupo: 'H', item: { id: 'x' } }]), /grupo "H" não existe/)
    assert.throws(() => encaixarNavegacao(grupos, [{ grupo: 'G', depoisDe: 'z', item: { id: 'x' } }]), /"z" não está no grupo/)
    assert.throws(() => encaixarNavegacao(grupos, [{ grupo: 'G', item: { id: 'a' } }]), /já está na sidebar/)
    assert.deepEqual(encaixarNavegacao(grupos, [{ grupo: 'G', antesDe: 'a', item: { id: 'x' } }, { grupo: 'G', antesDe: 'a', item: { id: 'y' } }])[0].items.map((i) => i.id), ['x', 'y', 'a', 'b'])
    assert.throws(() => encaixarNavegacao(grupos, [{ grupo: 'G', antesDe: 'z', item: { id: 'x' } }]), /"z" não está no grupo/)
    assert.throws(() => encaixarNavegacao(grupos, [{ grupo: 'G', antesDe: 'a', depoisDe: 'b', item: { id: 'x' } }]), /use um só/)
  })

  it('o grupo e a âncora de cada item de navegação dos manifestos existem (sidebar base ou página de um manifesto)', () => {
    const manifestos = Object.fromEntries(noDisco('src/modules').map((f) => [f, ler(f)]))
    assert.deepEqual(navegacaoInvalida(ler('src/navigation.ts'), manifestos), [])
  })

  it('Automações fica no grupo IA, uma vez só (saiu de Organização; a página continua `automations`)', () => {
    const itens = noDisco('src/modules').flatMap((f) => [...ler(f).matchAll(/\{ grupo: '([^']+)', pagina: 'automations'/g)].map((m) => m[1]))
    assert.deepEqual(itens, ['IA'])
    assert.ok(!/id: 'automations'/.test(ler('src/navigation.ts')), 'Automações não entra na sidebar base')
  })

  it('a checagem de navegação pega grupo e âncora inexistentes (e aceita âncora de outro manifesto)', () => {
    const nav = "{ key: 'G', items: [{ id: 'a' }] }"
    const m = {
      'x.ts': "paginas: [{ id: 'p' }], navegacao: [{ grupo: 'G', pagina: 'p', depoisDe: 'a' }, { grupo: 'G', pagina: 'q', depoisDe: 'p' }]",
      'y.ts': "navegacao: [{ grupo: 'H', pagina: 'r' }, { grupo: 'G', pagina: 's', icon: 'i', depoisDe: 'zz' }]"
    }
    assert.deepEqual(navegacaoInvalida(nav, m), ['y.ts: grupo "H" não existe em src/navigation.ts', 'y.ts: âncora "zz" não existe'])
  })
})
