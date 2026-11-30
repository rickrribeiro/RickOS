# Links V2: importação e exportação

Formatos aceitos, como cada um é lido e o que fica de fora. Leitores puros em `shared/links/importacao.ts`
(sem rede, sem IA, sem DOM); fixtures **sintéticas** em `server/links/__tests__/fixtures/` (domínios reservados).

## Formatos

| Formato | Como é reconhecido | O que se lê | Limitações |
|---|---|---|---|
| **Colar** | padrão | uma URL por linha; várias por linha separadas por espaço; `[título](url)`; `título - url`, `título \| url`, `url — título`, tabulação; domínio solto (`example.com/x`) | só `http(s)://`, `www.` e domínio solto são reconhecidos dentro de texto; pontuação final é aparada; linha sem URL vira erro de linha |
| **OneTab** (texto exportado) | ≥ 60% das linhas no padrão `algo \| ` | `URL \| título` (só o primeiro ` \| ` separa); linha em branco separa grupos | a exportação **não traz nome de grupo** nem data: grupos viram "Grupo 1", "Grupo 2"…; título ausente fica vazio |
| **Favoritos HTML** (Netscape: Safari, Chrome, Edge, Brave, Firefox) | `<!DOCTYPE NETSCAPE-Bookmark-file-1>` ou `<DT><A`/`<DT><H3` | pastas (`<H3>` + `<DL>`, caminho "Pasta / Subpasta"), `HREF`, título, `ADD_DATE` (segundos; mili/microssegundos detectados), `TAGS` (Firefox), descrição `<DD>` (Safari Lista de Leitura, Firefox) | ícones embutidos (`ICON`) são descartados; `<script>`, `<style>` e comentários são removidos antes da leitura; marcação desconhecida é ignorada; arquivo truncado rende o que der; `javascript:`, `place:`, `file:` são lidos como texto e **recusados na prévia** |
| **JSON próprio** (`rickos-links`, versão 1) | começa com `{` e declara o formato | links com finalidade, categoria (por nome), tags, nota, descrição, motivo, marcado, arquivamento, datas, aberturas, origem; categorias e tags declaradas | versão diferente de 1 é recusada; projetos são referência (id + nome), religados só se existirem |

Codificação: o texto chega ao servidor já como Unicode (a interface lê o arquivo como UTF-8). Arquivos em outra
codificação podem mostrar caracteres trocados nos títulos; as URLs não são afetadas.

Limites: 20 milhões de caracteres por arquivo/texto, 20 mil itens (o resto é avisado como truncado), títulos de
até 500 caracteres, até 500 erros listados.

## Segurança

- Nada do arquivo é executado: HTML é tokenizado como texto e entidades são decodificadas em texto puro.
- Os leitores não validam URL: a prévia (`server/links/importacao.ts`) aplica `validarUrl` e recusa esquemas
  perigosos e fora da allowlist.
- Nenhuma URL importada é buscada (nem título, nem favicon). "Buscar título" é sempre manual.
- Erros mostram linha e motivo, nunca o conteúdo da linha.

## Exportação (LK-309)

"Exportar…" (ao lado de "Importar…") baixa um JSON `rickos-links` v1 (`server/links/exportacao.ts`):

* Escopo: todos os links (inclusive arquivados), o resultado da visão/filtros atuais ou os selecionados.
* **Completo**: notas, motivo, datas, aberturas, grupo de origem e projetos. Volta inteiro por Importar com "restaurar dados do JSON" (teste de ida e volta em `exportacao.test.ts`). Contém dados privados.
* **Para compartilhar**: só endereço, título, finalidade, categoria, tags e descrição; links com credenciais/tokens na URL ou internos são omitidos (e contados).
* Desde a L5 (campos opcionais, mesma versão 1): no modo completo, cada link leva recorrência, consumo e fila; o arquivo leva as coleções (membros por URL, na ordem) e, exportando tudo, as sessões e os filtros salvos (categoria/tags/coleção também por nome, remapeados na restauração). Restaurar reaproveita coleção ou filtro com o mesmo nome e não duplica sessão (nome + data de captura); itens de sessão não viram links.
