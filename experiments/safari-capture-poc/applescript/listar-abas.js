// JXA (JavaScript for Automation) — PoC da alternativa sem extensão.
//   osascript -l JavaScript experiments/safari-capture-poc/applescript/listar-abas.js > abas.json
// Lê SOMENTE URL, título e posição de cada aba das janelas visíveis do Safari.
// Nunca lê `source` nem `text` (conteúdo da página). Não fecha nada.
// Limitações comprovadas pelo dicionário do Safari (sdef): não há propriedade de navegação privada
// nem acesso a grupos de abas — só o grupo visível em cada janela.
function run() {
  const safari = Application('Safari')
  const janelas = safari.windows()
  const saida = { capturadoEm: new Date().toISOString(), janelas: [] }
  janelas.forEach((w, wi) => {
    let abas = []
    try {
      abas = w.tabs().map((t, ti) => ({ posicao: ti, url: t.url() || null, titulo: t.name() || null }))
    } catch (e) {
      // janelas sem abas (ex.: Configurações) não têm `tabs`
    }
    if (abas.length) saida.janelas.push({ janela: wi, abas })
  })
  return JSON.stringify(saida)
}
