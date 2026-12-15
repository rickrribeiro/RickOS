# Carregamento das páginas sob demanda

Cada página é um chunk baixado na primeira visita (`React.lazy` + `import()`), sem roteador novo: a rota continua
`#/<pagina>`, `PAGES` (App.tsx) continua o mapa página → componente, e o estado dos módulos (stores Zustand) não
depende de a página estar montada. Páginas legadas: `paginaPreguicosa(() => import(...))` em `src/App.tsx`;
páginas de módulos com manifesto: `carregar` no manifesto (`src/modulos/tipos.ts`).

- **Carregando**: `MolduraDaPagina` (`src/components/PaginaPreguicosa.tsx`) mostra "Carregando…" só depois de
  200 ms (chunk em cache não pisca).
- **Erro**: limite de erro por página (zera ao trocar de página). Erro de código mostra mensagem nesta tela, sem
  derrubar o app inteiro.
- **Build trocado com a página aberta**: o servidor devolve 404 para `/assets/*` inexistente (antes devolvia o
  `index.html`); o import falha, o app recarrega **uma vez** (marca em `sessionStorage`) e abre a mesma rota pelo
  build novo. Nova falha em menos de 60 s: mensagem com botão "Recarregar", sem laço (`shared/recargaDeChunk.ts`).
- **Chunks pequenos**: `experimentalMinChunkSize: 10 kB` (`vite.web.config.ts`) junta stores/helpers minúsculos
  compartilhados entre páginas. `manualChunks` por módulo foi descartado: puxava código comum para os chunks de
  página e o chunk principal passava a importá-los no início.

## Antes × depois (build web, servidor isolado, dados sintéticos, Chromium headless)

| Medida | Antes | Depois |
|---|---|---|
| Chunk JS principal | 3.097.640 B | 1.347.131 B |
| JS total | 8,33 MB em 59 arquivos | 8,34 MB em 106 arquivos (15 < 2 kB, eram 26 sem o ajuste) |
| JS baixado ao abrir `#/home` | 3.098.852 B | 1.544.929 B |
| Abrir `#/home`, rede local | 202 ms | 152 ms |
| Abrir `#/home`, celular emulado (150 ms, 1,6 Mbit/s, CPU 4×) | 17,4 s | 9,9 s |
| 1ª ida a `#/entretenimento`, rede local | 14 ms | 30 ms |
| 1ª ida a `#/entretenimento`, celular emulado | 30 ms | 2,3 s (baixa o chunk da página) |
| Volta a uma página já visitada | 12–41 ms | 13–40 ms |

Desktop (1280×800) e celular (390×844) deram os mesmos tempos (a diferença é rede/CPU, não o viewport). A primeira
visita a cada tela fica mais lenta na rede lenta; se incomodar, o próximo passo é pré-carregar em segundo plano os
chunks dos itens visíveis da sidebar depois que a tela inicial termina (não feito: aumenta o consumo de dados no
celular sem queixa concreta).

Como medir de novo: `npm run build:web`, servidor isolado (`RICKOS_DATA_DIR=<temp> RICKOS_PORT=<porta>
RICKOS_STATIC_DIR=<dist>`), e um roteiro Playwright headless que abre `#/home` e navega para `#/entretenimento`
(o usado na Fase 3 está no relatório da fase, fora do repositório).
