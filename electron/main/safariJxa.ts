/**
 * Scripts JXA da captura do Safari (LK-308). CONSTANTES: nenhum texto vindo do renderer é concatenado aqui; os
 * argumentos chegam só como JSON em `argv` e são validados antes (shared/links/safari.ts).
 * Nunca leem `source`/`text` das abas (conteúdo da página): só id/quantidade, URL, título e posição.
 * `Application('Safari').running()` não abre o Safari.
 */

/** Janelas: id, ordem e quantidade de abas. NÃO lê URLs nem títulos. */
export const JXA_ESTADO = `
function run(argv) {
  var S = Application('Safari');
  if (!S.running()) return JSON.stringify({ rodando: false, janelas: [] });
  var ws = S.windows(), out = [];
  for (var i = 0; i < ws.length; i++) {
    var id = null, n = null;
    try { id = ws[i].id(); n = ws[i].tabs.length; } catch (e) { continue; }
    if (id === null || n === null || n === undefined) continue;
    out.push({ id: id, ordem: i, abas: n });
  }
  return JSON.stringify({ rodando: true, janelas: out });
}`

/** URL, título e posição das abas SÓ das janelas pedidas (argv[0] = JSON com ids). */
export const JXA_LER = `
function run(argv) {
  var ids = JSON.parse(argv[0]), S = Application('Safari');
  if (!S.running()) return JSON.stringify({ rodando: false, abas: [], faltando: ids });
  var abas = [], faltando = [];
  for (var k = 0; k < ids.length; k++) {
    var id = ids[k], w, urls, nomes;
    try { w = S.windows.byId(id); w.id(); urls = w.tabs.url(); nomes = w.tabs.name(); } catch (e) { faltando.push(id); continue; }
    for (var p = 0; p < urls.length; p++) abas.push({ janelaId: id, posicao: p, url: urls[p] || '', titulo: nomes[p] || '' });
  }
  return JSON.stringify({ rodando: true, abas: abas, faltando: faltando });
}`

/** Traz a janela (argv[0] = id) para a frente, para o usuário identificá-la. */
export const JXA_MOSTRAR = `
function run(argv) {
  var id = JSON.parse(argv[0]), S = Application('Safari');
  if (!S.running()) return JSON.stringify({ ok: false });
  var w = S.windows.byId(id);
  w.id();
  try { w.miniaturized = false; } catch (e) {}
  w.index = 1;
  S.activate();
  return JSON.stringify({ ok: true });
}`

/**
 * Fecha as abas do plano (argv[0] = JSON [{janelaId, posicao, url, titulo}], já em ordem decrescente de posição
 * por janela). Revalida URL e título de CADA aba imediatamente antes de fechar; nunca fecha a última aba de uma
 * janela; nunca fecha janelas.
 */
export const JXA_FECHAR = `
function run(argv) {
  var plano = JSON.parse(argv[0]), S = Application('Safari'), res = [];
  if (!S.running()) { for (var a = 0; a < plano.length; a++) res.push({ i: a, fechada: false, motivo: 'janela_fechada' }); return JSON.stringify(res); }
  for (var k = 0; k < plano.length; k++) {
    var p = plano[k];
    try {
      var w = S.windows.byId(p.janelaId);
      w.id();
      if (w.tabs.length <= 1) { res.push({ i: k, fechada: false, motivo: 'ultima_aba_da_janela' }); continue; }
      var t = w.tabs[p.posicao];
      if (t.url() !== p.url || t.name() !== p.titulo) { res.push({ i: k, fechada: false, motivo: 'mudou_antes_de_fechar' }); continue; }
      t.close();
      res.push({ i: k, fechada: true });
    } catch (e) {
      res.push({ i: k, fechada: false, motivo: 'falha' });
    }
  }
  return JSON.stringify(res);
}`
