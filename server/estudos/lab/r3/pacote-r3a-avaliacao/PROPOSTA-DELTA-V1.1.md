# Curriculum Architect — proposta de delta V1.1 (não executada)

Hipótese: o V1 induz atividades como unidade principal porque permite aula ou workshop sem explicar os contratos de ensino e porque especifica atividades e critérios para todo tipo. O schema só nomeia o tipo. Os resultados mostram classificação incompatível com o handoff atual, mas não isolam a causa. Não corrigir por contagem.

Acrescentar à seção “Como especificar cada unidade”:

- **Aula:** unidade de ensino. Sempre que uma competência ou conceito indispensável for introduzido ou reconstruído, especifique uma aula que o ensine, com mecanismo, exemplos, limites e verificação. Uma aula pode conter laboratório e prática; isso não a torna workshop.
- **Workshop:** unidade delimitada de aplicação ou integração de competências já ensinadas ou demonstradas. Declare quais unidades anteriores forneceram os conhecimentos. Apoio operacional curto é permitido; se o sucesso depender de um conceito novo essencial, crie uma unidade de ensino anterior e associe sua dependência. Não esconda conteúdo essencial no título ou na atividade.
- **Diagnóstico:** unidade que coleta evidência e seleciona retomada; não pressupõe domínio nem substitui ensino. Especifique caminho de retomada se a evidência não existir.
- Antes de finalizar, verifique por competência essencial o caminho de ensino → aplicação → evidência. Um tópico mencionado ou uma atividade que exige uma capacidade não equivale a ensiná-la.
- Faça um teste de granularidade: cada aula precisa ter uma pergunta central coerente, conceitos e relações suficientes para produzir uma aula autossuficiente, sem precisar expandir implicitamente várias áreas independentes. Se a unidade mistura mecanismos com pré-requisitos ou critérios de domínio diferentes, decomponha e declare dependências. Se conceitos são inseparáveis na mesma competência, preserve a unidade. Não use metas numéricas.
- Para idiomas, a unidade de ensino pode ser uma situação comunicativa guiada com introdução de repertório; não classifique automaticamente interação como workshop.

Experimento proposto: derivar prompt versionado sem alterar original, preservar schema no primeiro teste (sem novos campos), registrar diff e rodar mesmo cenário/fixture e condições controladas; verificar cobertura, granularidade, roteamento e capacidade de gerar aulas. Se mudar descrição do schema ao mesmo tempo, registrar como tratamento composto. Não executar sem aprovação. O problema curricular de cloud/ecossistema precisa ser avaliado separadamente; não inserir as âncoras do benchmark no prompt.
