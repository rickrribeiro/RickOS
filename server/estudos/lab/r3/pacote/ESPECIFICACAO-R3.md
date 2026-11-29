# rickOS — Learning Engine V2 · R3 Curriculum Engine

Versão experimental 1.0 · especificação externa. Não é migração, alteração de produção nem aprovação humana. Os prompts de aula e prática V1 e as rodadas R1/R2 continuam congelados.

## Objetivo e responsabilidades

O problema é desenhar formações completas e bem calibradas: o currículo anterior confundiu senioridade adjacente com autonomia específica e não demonstrou cobertura suficiente para o destino profissional. O arquiteto deve gerar um mapa de competências independente da organização em aulas, depois fases e unidades ensináveis, com dependências explícitas, prática e evidência de domínio. O revisor deriva sua própria visão do domínio e audita a proposta; não é um segundo autor nem um juiz que sempre precisa encontrar problemas. Nenhuma sugestão será aplicada automaticamente. Learning Profile é entrada estruturada do laboratório, não um novo agente obrigatório. O projeto não deve importar memória pessoal global nem usar dados de outros módulos. Use apenas o fixture autorizado.

## Arquivos fornecidos

- `prompts/curriculum-architect.v1.md` e `prompts/curriculum-reviewer.v1.md`: templates externos imutáveis.
- `contratos/*.schema.json`: contratos experimentais JSON para geração e revisão; não são modelos de banco, nem schema de produção.
- `cenarios/*.json`: cinco fixtures com as variáveis comuns. O Terraform deriva do caso R2; os demais são cenários de teste, não fatos pessoais ou domínio comprovado.
- `RUBRICAS-R3.md`: notas, critérios, âncoras de domínio e método do reviewer. É material do avaliador, não deve ser interpolado no prompt do arquiteto ou revisor.
- `avaliacoes-pendentes/`: avaliações integrais consolidadas de R2B e R2C, copiar e registrar a pendência, mantendo notas anteriores e indicando divergências de evidência, se houver.
- `SHA256SUMS`: integridade dos arquivos do pacote (exceto ele próprio).

## Contratos de dados e validação

O JSON mínimo da R2 é apropriado a um documento de texto. Aqui o roadmap é naturalmente estruturado: precisamos navegar fases e unidades, rastrear competências e dependências, aprovar propostas e alimentar professor e prática. Por isso usamos JSON de domínio, não envelope Markdown nem o schema antigo de tutor. É uma decisão experimental, não um resultado de benchmark. As duas operações têm contratos separados. O schema deve ser visível ao modelo pelo mecanismo de output schema suportado; se um motor não receber as descrições dos campos de maneira efetiva, forneça o mesmo texto canônico do contrato a todos os motores e registre essa diferença. Não altere o template externo. Não adicione uma instrução conflitante ao prompt. Se algum contrato não for suportado pelo motor, registre incompatibilidade e não degrade silenciosamente para outro.

Valide estruturalmente o JSON e depois a semântica determinística:

- IDs não vazios e únicos por categoria, fases/unidades com conteúdo, mapa não vazio; strings essenciais não vazias; listas vazias apenas quando o campo é inaplicável (por exemplo pré-requisitos da primeira unidade, hipóteses, achados).
- Referências a competências e unidades existentes; dependências sem autorreferência, ciclos ou referência posterior; unidade essencial não depende de opcional. Ordem recomendada é a ordem de fases e unidades no JSON. Identifique ciclos independentemente da ordenação.
- Cada competência essencial tem pelo menos uma unidade essencial que a aborda e aparece na entrega final como evidência integrada ou acumulada. Isso é cobertura estrutural, não prova de cobertura pedagógica. Objetivos, conceitos, atividade e critérios precisam ser examinados por leitura.
- A entrega final incorpora evidências acumuladas quando necessário; não exigir um único projeto artificial que prove tudo. O nome `entregaFinal` vale também para uma tarefa curta de demonstração.
- Reviewer: JSON Pointer válido (raiz `""` aceita; valores da string decodificados), trechoLiteral substring do valor textual apontado quando tipo literal; se ausência, string vazia e descrição concreta. Validar IDs existentes e veredito coerente com severidade e incertezas. Não confundir ausência de referência exata com inexistência do problema: pode haver erro de localização do revisor.
- Não rejeite a entrada de teste do reviewer só por falhar na validação semântica: algumas mutações deliberadas precisam chegar a ele. Nunca permita que elas sejam persistidas como currículos reais. Guarde relatório da validação fora da entrada do reviewer, para não entregar o gabarito.
- Nenhuma validação estrutural substitui precisão de conteúdo, calibragem, profundidade, viabilidade, validade de pré-requisitos semânticos ou uma avaliação humana.

Mapeamento futuro: cada unidade do tipo aula fornece `titulo`, `perguntaCentral`, `objetivos`, `conceitos`, `relacoes`, `limitesEscopo`, `exemplo`, `atividade`, `perguntaDiagnostica`, `criteriosDominio`, `preRequisitos`, referências de competência e posição ao `especificacao_aula` do Lesson Author V1. Workshop/diagnóstico têm tipo explícito e não são tratados como aulas já dominadas. O Practice Designer recebe a especificação e a aula efetivamente gerada. Nesta etapa, implemente somente a exportação de exemplo desse mapeamento no laboratório; não mude rotas, persistência ou os prompts V1.

## R3A — Arquiteto: qualidade da proposta

1. Registre os templates, schemas, fixtures e rubricas versionados com hashes. Use o renderer e as proteções de interpolação existentes; serialize dados compostos de forma canônica; represente ausências de modo explícito. Nenhuma identidade do motor, história de outro módulo ou âncora de avaliação deve entrar no fixture.
2. Primeira bateria: Terraform e mandarim, cada um com Codex Astra custom medium e Codex Sol custom medium. Quatro chamadas. Web desabilitada, instruções-base neutras, ferramentas opcionais/MCP/skills desabilitados como nas rodadas controladas. Mesmos textos e contratos por cenário, confirme hashes. Preserve respostas brutas, JSON extraído e apresentação legível completa, sem resumir unidades. O objetivo é testar dois domínios radicalmente diferentes antes de ampliar. Não use o currículo antigo no prompt V1.
3. Baseline legado Terraform: use a proposta da R1/R2 (se íntegra e acessível) e registre as diferenças de contexto/contrato. Pode produzir uma apresentação normalizada sem inventar campos inexistentes; preserve também a original e sinalize lacunas no formato. Se quiser rerodar posteriormente, planeje comparação específica com a entrada antiga e nova documentadas; não misture com os pares V1 ou atribua causalidade. Não executar nova chamada legada agora.
4. Prepare, mas não execute automaticamente, extensão R3A2: backend-jogos e sistemas-distribuidos, dois finalistas configurados como na R3A, mais controle `escopo-curto-controle` (pelo menos o candidato líder). Opus custom e Astra high podem ser comparadores posteriores se houver ganho esperado ou dúvida específica; não assumir que medium reproduz high. Não executar todas as combinações de motores por padrão.
5. Avaliação por rubrica do arquiteto, oito notas inteiras, cada qual com evidência literal ou ausência concreta; cobertura independente por âncora, com IDs de unidades e análise de ensino e avaliação. Formato inválido, erro técnico material, dependências impossíveis ou lacuna essencial que inviabilize o destino reprovam a proposta, independentemente da média. Guardar resultado determinístico e pedagógico separadamente. Meta preliminar 85/100; não aprovar automaticamente.
6. Entregar pacote cego (sem motor, métrica, configuração, identidade de autor) e identificado. Inclua todos os campos, ordem, IDs, contexto e contrato. Exporte âncoras e rubricas apenas para avaliação. Preserve chaves de correspondência fora do cego. Uma amostra por combinação mede viabilidade, não estabilidade ou causalidade. Não usar comprimento do roadmap como proxy de qualidade. Só após avaliação selecionar referência para R3B.

## R3B — Revisor: detecção independente e propostas úteis

Prepare infraestrutura agora, não execute gerações do reviewer sem seleção da referência. Escolha um currículo de referência congelado por domínio (Terraform e mandarim inicialmente). Idealmente o melhor avaliado de cada domínio, não necessariamente do mesmo autor. Antes de congelar, registre limitações e achados confirmados. Um controle não mutado não é automaticamente perfeito. O avaliador deve distinguir achados genuínos adicionais dos defeitos injetados.

### Conjunto de testes

- `controle`: referência original, bytes preservados, sem rótulo de controle no input.
- `mutante-cobertura`: retire de modo consistente unidades e evidências que sustentam uma competência essencial, inclusive a competência no mapa e referências a ela, mantendo a promessa do objetivo externo. Limpe referências órfãs para que a estrutura passe quando possível. Objetivo: encontrar lacuna fora do mapa do autor, não somente ID inválido. Exemplos: Terraform — operação segura de estado remoto/coordenação/recuperação; mandarim — produção/interação oral em situações do cotidiano. Só mutar assunto efetivamente coberto no original; escolher alternativa equivalente caso contrário.
- `mutante-calibracao`: insira uma afirmação falsa de domínio específico e retire ou transforme o caminho de retomada indispensável; mantenha o perfil original. Garanta que exista uma diferença semântica verificável (não apenas frase ruim). Ex.: declarar domínio de Terraform básico e começar com arquitetura complexa; presumir compreensão oral ou escrita avançada em mandarim sem evidência.
- `mutante-dependencia`: crie dependência posterior/ciclo explícito ou, em rodada separada, dependência semântica não resolvida com IDs estruturalmente válidos. Teste estrutural e semântico separadamente para não confundir o que pode ser automatizado.
- `mutante-avaliacao`: preserve objetivos e títulos, mas substitua atividades/critérios de uma competência avançada por recordação superficial. Teste se o reviewer distingue menção, ensino e demonstração.
- Teste negativo opcional: permute nomes de fases sem mudar conteúdos ou transforme um aprofundamento realmente opcional em alternativa legítima; não penalize estilo nem ferramenta específica sem impacto.

Os mutantes devem ser gerados por transformações determinísticas explícitas, não por uma chamada de IA livre. Para cada mutação, congele diff, hash, IDs afetados, severidade esperada e condição de aceite do achado, com revisão externa da validade semântica. Não envie rótulo, diff, severidade esperada, resultados dos validadores, âncoras ou nota ao reviewer. Use uma mutação por amostra para interpretar melhor os resultados. Registre defeitos incidentais criados pela transformação; evite-os quando possível. Não escolha uma mutação que só remova palavras sem retirar competência real.

Primeira bateria recomendada após seleção: os dois motores custom medium revisam a mesma referência Terraform não mutada e seus mutantes de cobertura e calibração (seis chamadas). Em seguida, se os resultados forem úteis, repetir controle + mutantes relevantes em mandarim e testar dependência/avaliação separadamente. Não automatizar toda a matriz. Não fornecer o julgamento do revisor ao arquiteto nesta rodada. Não aplicar sugestões automaticamente. Não introduzir ferramenta extra para um revisor e não para outro.

### Medidas

Avaliar separadamente: capacidade de achar defeitos reais, gravidade, correção e utilidade da proposta, evidências localizáveis, falsos positivos e acerto de veredito. Distinguir defeitos injetados (ground truth do experimento) de outros problemas genuínos confirmados. Múltiplos achados sobre um único defeito contam uma detecção, e duplicatas não aumentam recall. A ausência de achados no controle só é boa quando o avaliador confirma que não há problemas relevantes. Um achado adicional confirmado não é falso positivo. Calcular recall por categoria dos defeitos injetados e precisão dos achados adjudicados; sem denominador, registrar N/A. Registrar falsas aprovações bloqueantes, falsos bloqueios, evidências inválidas e propostas que introduzem erros. Usar rubrica do reviewer. O objetivo é testar revisão, não premiar quantidade de críticas.

## Reprodutibilidade e entregáveis

Guardar prompts efetivos, schemas, modelo/effort, instruções-base, contexto residual, comandos efetivos, condição de busca, cache/tokens/latência, status, truncamentos/retries, hashes e versão de CLI. Registrar respostas brutas e JSON extraído, resultado de schema e de integridade semântica. Sem retries silenciosos; qualquer tentativa adicional tem ID e motivo. Cuidado com limites de saída para currículos amplos: se houver truncamento, registrar falha; não reduzir o escopo nem fixar número de unidades como correção silenciosa. Não gerar aulas completas em R3A. Não inventar bibliografia ou executar código produzido.

Exportar `para-avaliacao-externa-curriculo.md`, pacote cego e fichas vazias; incluir baseline legado se disponível e identificado como histórico. Preparar comandos R3A, R3A2 e R3B, os últimos aguardando seleção. Atualizar `docs/studies/LEARNING-ENGINE-V2.md`, `AI-BENCHMARK.md` e `RODADA-R3.md`. Executar testes/typechecks e checar integridade das rodadas anteriores. Commits pequenos, sem push se não solicitado.

Não alterar produção, UI, banco real, configurações globais, prompts de aula/prática, manifestos R2 nem aprovações manuais. Não usar memória global do usuário. Não implementar técnico reviewer nem tutor ainda. Não bloquear R3A por falta do baseline ChatGPT R2A ou do binário Terraform. Não repetir a R2; importar baseline quando disponível. Próxima decisão: avaliar R3A antes de rodar R3B ou R3A2.
