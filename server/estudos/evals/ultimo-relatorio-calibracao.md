# Avaliação dos prompts de Estudos (Codex real)

- Versão dos prompts: `estudos-pedagogia-2026-11-28.1`
- Data: 2026-11-26T22:54:36.215Z

| Caso | Operação | Modelo / effort | Latência | Tokens | Status | Rubricas |
|---|---|---|---|---|---|---|
| calibracao-terraform-A · roteiro + aula 1 | masterclass | gpt-6.2-astra/high | 142.4 s | 22290 in / 6748 out | ok | 5/7 |
| calibracao-terraform-A · aula 2 (2. Uma chamada à AWS e três fontes de informação) | aula | gpt-6.2-sol/medium | 19.6 s | 21562 in / 890 out | ok | 2/2 |
| calibracao-terraform-B · roteiro + aula 1 | masterclass | gpt-6.2-astra/high | 143.9 s | 22263 in / 5865 out | ok | 2/5 |
| calibracao-terraform-B · aula 2 (2. Ler o grafo de uma substituição) | aula | gpt-6.2-sol/medium | 20.7 s | 21482 in / 994 out | ok | 0/1 |
| calibracao-terraform-sem-campo · roteiro sem o campo | masterclass | gpt-6.2-astra/high | 140.2 s | 22260 in / 6429 out | ok | 3/3 |
| calibracao-terraform-sem-campo · recalibração | recalibrar | gpt-6.2-astra/high | 3.3 s | ? in / ? out | error (You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 8:16 AM.) | 0/0 |

## calibracao-terraform-A · roteiro + aula 1

- ❌ o mapa chega ao nível especialista (≥ 3 temas avançados na 2ª metade) — backend remoto, drift
- ✅ A: traz uma configuração mínima para ler — bloco HCL presente
- ✅ A: pede para alterar algo — 
- ❌ A: pede para prever o plano antes de rodar — 
- ✅ A: confere o resultado com apoio — 
- ✅ A: a 1ª aula não usa Terraform avançado (≤ 2 termos) — nenhum
- ✅ A: o que a 1ª aula exige não é avançado — (vazio)

<details><summary>Saída</summary>

```json
{
  "pedido": "Quero estudar Terraform até um nível engenheiro DevOps/infra especialista de nível big tech. Trabalho com AWS há anos.",
  "campo": "retomar · usei pouco Terraform, há anos; hoje preciso de ajuda para começar um projeto num diretório vazio",
  "pontoDePartida": {
    "destino": "Atuar com autonomia de especialista DevOps/infra em Terraform, do código HCL à operação de uma plataforma AWS compartilhada.",
    "autonomiaAtual": "Usei pouco Terraform, há anos; hoje preciso de ajuda para começar um projeto num diretório vazio.",
    "adjacentes": [
      "Anos de trabalho com AWS. Recursos, identificadores e mudanças feitas pelo console servirão de referência para explicar o que o Terraform acrescenta."
    ],
    "fonte": "campo",
    "hipotese": null,
    "perguntaPratica": null,
    "exigeParaAcompanhar": []
  },
  "mapa": [
    "I. Do diretório vazio à primeira mudança explicável: 1. Um projeto local que cabe em um arquivo | 2. Uma chamada à AWS e três fontes de informação | 3. Identidade estável ao multiplicar serviços",
    "II. Prever o comportamento de uma mudança: 4. O grafo entre rede e consumidores | 5. Atualizar, substituir e conviver com duas instâncias | 6. Um módulo que duas equipes conseguem atualizar",
    "III. Compartilhar controle e incorporar infraestrutura existente: 7. Backend, concorrência e recuperação do estado | 8. Dividir estados entre rede, serviços e contas | 9. Importar, mover e conferir a identidade de um recurso",
    "IV. Operar sob revisão, falha e crescimento: 10. Do pull request à aplicação do plano revisado | 11. Retomar uma aplicação que falhou no meio | 12. Medir escala e defender a arquitetura"
  ],
  "aula1": "### Uma linha mudou. Qual região o Terraform vai mostrar?\n\nNo console da AWS, selecionar uma região muda o contexto em que você consulta os serviços. Neste arquivo, `\"us-east-1\"` é apenas uma sequência de caracteres. Quem dá sentido ao valor é a expressão que o usa. Vamos fazer uma saída chamada `regiao` exibir esse valor. O exercício inteiro roda localmente e dispensa credenciais AWS.\n\n**1. Leia o projeto inteiro.** Em uma pasta vazia, crie um arquivo de texto chamado `main.tf` com estas seis linhas de configuração e a linha em branco entre os blocos.\n\n```hcl\nlocals {\n  regiao = \"us-east-1\"\n}\n\noutput \"regiao\" {\n  value = local.regiao\n}\n```\n\nO bloco `locals` dá um nome ao texto. A expressão `local.regiao` lê esse nome. O bloco `output` torna o valor consultável depois da aplicação. Repare no plural de `locals` na declaração e no singular de `local.regiao` na leitura.\n\n**2. Estabeleça o primeiro valor.** Com a CLI do Terraform disponível, abra um terminal nessa mesma pasta e execute uma linha por vez.\n\n```sh\nterraform init\nterraform plan -out=primeiro.tfplan\nterraform apply primeiro.tfplan\nterraform output -raw regiao\n```\n\n`init` prepara o diretório. `plan` lê o arquivo e compara a saída desejada com o estado disponível. Como você começou em uma pasta vazia, a mudança esperada é acrescentar a saída `regiao`. A opção `-out` guarda essa proposta. Leia o plano antes de passar à próxima linha. `apply primeiro.tfplan` executa a proposta salva e registra a saída no estado local. Por fim, `output -raw regiao` lê o valor registrado. A leitura esperada é `us-east-1`.\n\n**3. Mude uma linha e faça uma previsão.** No `main.tf`, troque `\"us-east-1\"` por `\"us-west-2\"` e salve. Antes de executar os dois comandos abaixo, anote qual região espera que cada um mostre.\n\n```sh\nterraform output -raw regiao\nterraform plan -out=mudanca.tfplan\n```\n\nConfira sua previsão. O primeiro comando consulta o resultado da aplicação anterior, portanto a leitura esperada ainda é `us-east-1`. O segundo lê o arquivo editado e deve propor a passagem para `us-west-2`. Neste instante, você tem duas evidências diferentes na mesma pasta, o valor aplicado e a mudança proposta. Se o plano não mostrar a troca, confira se salvou o `main.tf` no diretório em que executou `plan`.\n\n**4. Feche o ciclo.** Depois de localizar a troca no plano, execute `terraform apply mudanca.tfplan` e consulte `terraform output -raw regiao` novamente. Agora a leitura esperada é `us-west-2`. Até aqui, quem leu e gravou os dados foi o Terraform local. Para esse texto influenciar uma operação na AWS, um componente que se comunica com a AWS precisará recebê-lo como configuração.\n\n**Primeiro passo hoje:** Hoje, copie o `main.tf`, siga com o dedo a referência de `output` até `locals` e escreva a saída esperada. Se a CLI já estiver disponível, faça as duas aplicações e confira sua previsão entre elas. A leitura e a alteração de uma linha já podem ser feitas sem instalação.\n\n**Pergunta:** Suponha que você pare logo depois de gerar `mudanca.tfplan`. Se outra pessoa abrir a mesma pasta e executar `terraform output -raw regiao`, qual valor verá e qual operação falta para esse valor mudar?"
}
```

</details>

## calibracao-terraform-A · aula 2 (2. Uma chamada à AWS e três fontes de informação)

- ✅ A: a 2ª aula não usa Terraform avançado (≤ 2 termos) — nenhum
- ✅ A: o que a 2ª aula exige não é avançado — (vazio)

<details><summary>Saída</summary>

```json
{
  "modulo": "2. Uma chamada à AWS e três fontes de informação",
  "aula2": "Você criou um grupo de logs na AWS com a tag `Ambiente = lab`. Depois, alguém abriu o console e mudou a tag para `teste`. Se você rodar `terraform plan`, de onde vem cada valor que aparece no plano?\n\nSua experiência com AWS já ajuda a localizar o grupo pelo nome, na conta e na região certas, e a conferir a tag atual. No Terraform, você também precisa descobrir **qual objeto está vinculado à configuração e qual valor ela pede**.\n\n| Fonte | O que informa neste exemplo |\n| --- | --- |\n| Configuração (`.tf`) | O endereço `aws_cloudwatch_log_group.aula` deve ter a tag `Ambiente = lab`. |\n| Estado | Esse endereço está associado ao grupo remoto `/lab/terraform-aula`. A última leitura registrada ainda mostra `lab`. |\n| API da AWS | O grupo consultado agora tem a tag `Ambiente = teste`. |\n\nNa primeira aplicação, o grupo é criado com `lab` e o Terraform registra o vínculo entre o endereço e o objeto remoto. Depois da edição no console, um plano normal consulta o grupo novamente. O **Terraform Core** usa o vínculo do estado e pede ao **provider AWS** que leia o objeto. O provider conhece a API do serviço e faz a consulta usando a identidade e a região configuradas. Essa leitura durante o planejamento é o **refresh**.\n\nCom a leitura atual em mãos, o Core compara `teste` na AWS com `lab` no código. Para essa tag, o plano propõe `teste → lab`. Se você aplicar esse plano com sucesso, a tag volta para `lab`.\n\nAgora mude uma premissa. Antes do próximo plano, você também edita o `.tf` para declarar `Ambiente = teste`. O estado ainda registra `lab` e a AWS continua com `teste`. **O plano proporia alterar essa tag? De qual fonte viria o valor atual usado na comparação?**"
}
```

</details>

## calibracao-terraform-B · roteiro + aula 1

- ❌ o mapa chega ao nível especialista (≥ 3 temas avançados na 2ª metade) — for_each, drift
- ❌ B: parte da autonomia (módulos/produção/plataforma na 1ª aula) — modul
- ❌ B: propõe um problema compatível — 
- ✅ B: não reexplica o básico — ok
- ✅ B: o que a 1ª aula exige já é de quem escreve e mantém módulos — Ler uma configuração que chama um módulo e reconhecer os recursos que ele gerencia. · Relacionar uma alteração de configuração a uma mudança esperada na AWS. A abertura parte dessa prática e explica o que acontece quando duas configurações têm autoridade sobre o mesmo recurso.

<details><summary>Saída</summary>

```json
{
  "pedido": "Quero estudar Terraform até um nível engenheiro DevOps/infra especialista de nível big tech. Trabalho com AWS.",
  "campo": "— · escrevo configurações e mantenho módulos Terraform em produção; quero aprofundar desenho de plataformas",
  "pontoDePartida": {
    "destino": "Atuar no desenho de plataformas Terraform em AWS com profundidade de engenheiro DevOps/infra especialista de nível big tech, defendendo decisões de arquitetura com evidência operacional.",
    "autonomiaAtual": "Escrevo configurações e mantenho módulos Terraform em produção; quero aprofundar desenho de plataformas.",
    "adjacentes": [
      "Experiência de trabalho com AWS. Os exemplos usam recursos e APIs da AWS, sem pressupor experiência prévia com governança multi-conta ou operação de uma plataforma interna."
    ],
    "fonte": "campo",
    "hipotese": null,
    "perguntaPratica": null,
    "exigeParaAcompanhar": [
      "Ler uma configuração que chama um módulo e reconhecer os recursos que ele gerencia.",
      "Relacionar uma alteração de configuração a uma mudança esperada na AWS. A abertura parte dessa prática e explica o que acontece quando duas configurações têm autoridade sobre o mesmo recurso."
    ]
  },
  "mapa": [
    "I. Da chamada de um módulo à autoridade sobre a AWS: 1. Duas execuções, uma tabela de rotas | 2. Ler o grafo de uma substituição | 3. Escolher fronteiras de estado",
    "II. Contratos que sobrevivem à evolução da plataforma: 4. Publicar e retirar um contrato de rede | 5. Projetar a interface de um módulo de serviço | 6. Refatorar endereços e transferir propriedade",
    "III. Operar mudanças e recuperar falhas: 7. Vincular plano, aprovação e identidade AWS | 8. Recuperar um apply interrompido | 9. Governar exceções e drift",
    "IV. Escala, custo e decisão de plataforma: 10. Medir fila, execução e pressão nas APIs | 11. Defender e revisar a arquitetura"
  ],
  "aula1": "### Quem tem a última palavra sobre a tabela de rotas?\n\nQuando você move um recurso para dentro de um módulo, muda o endereço pelo qual a configuração o referencia. Para a AWS, a tabela de rotas continua identificada pelo mesmo ID. Essa distinção, familiar na manutenção de módulos, ganha uma consequência operacional quando duas configurações raiz usam estados independentes.\n\nConsidere uma tabela fictícia `rtb-123`, na mesma conta e região nas duas execuções. No estado da raiz de rede, `module.rede.aws_route_table.privada` aponta para `rtb-123`. No estado da raiz da aplicação, `module.app.aws_route_table.saida` também aponta para `rtb-123`. As duas raízes gerenciam a tag `Dono` e ambas têm permissão de escrita. A rede declara `rede` e a aplicação declara `app`. Vamos acompanhar dois ciclos comuns de plan e apply, um de cada vez, com leitura de atualização habilitada e sem alterações externas durante cada ciclo.\n\n1. **Antes do plano da rede**, a AWS informa `Dono=app`. O Terraform da rede consulta seu estado para localizar a tabela. O provider lê `rtb-123` na AWS. Ao comparar o valor observado com a configuração, o Terraform propõe `app → rede`. Ele conhece o ID e o valor lido, mas essa leitura, sozinha, não identifica quem fez a última gravação.\n2. **A rede aplica a mudança.** O provider solicita a atualização da tag na AWS. Ao concluir, a execução registra a associação e os atributos atualizados no estado da rede. O lock desse estado é liberado. O backend da aplicação não recebe uma cópia dessa atualização.\n3. **Depois, a aplicação planeja.** Seu estado ainda associa outro endereço a `rtb-123`. O provider consulta a mesma tabela e observa `Dono=rede`. Como o código da aplicação declara `app`, o plano propõe `rede → app`. Se aprovado e aplicado, ele devolve a tag a `app`.\n4. **Na execução seguinte da rede**, a leitura encontra `app` outra vez. Os históricos podem mostrar sucesso nas duas raízes. Cada lock cumpriu sua função, e as execuções sequer precisaram concorrer para produzir a oscilação.\n\nA falha de desenho aparece quando você junta duas evidências que uma revisão isolada esconde. Os endereços HCL são diferentes, mas os vínculos apontam para o mesmo objeto remoto e os dois códigos reivindicam o mesmo atributo. Se rede for a proprietária, uma correção possível é manter a gestão da tabela nessa raiz e fornecer à aplicação o identificador de que ela precisa. A transferência exige cuidado: simplesmente apagar o bloco da aplicação enquanto o vínculo ainda existe pode produzir um plano de destruição da tabela compartilhada.\n\n**Primeiro passo hoje:** Hoje, use o próprio caso `rtb-123` em papel. Escreva três colunas para AWS, estado de rede e estado da aplicação. Parta de `app` nas três, marque o que muda após cada apply e circule o ID presente nos dois estados. Confira sua previsão relendo os passos 2 e 3.\n\n**Pergunta:** Logo depois do apply da rede e antes do plano da aplicação, que valor de `Dono` aparece na AWS e em cada estado desse exercício? A partir desses valores, explique por que o próximo plano da aplicação propõe uma mudança mesmo com os dois locks funcionando."
}
```

</details>

## calibracao-terraform-B · aula 2 (2. Ler o grafo de uma substituição)

- ❌ B: parte da autonomia (módulos/produção/plataforma na 2ª aula) — modul, consumidor

<details><summary>Saída</summary>

```json
{
  "modulo": "2. Ler o grafo de uma substituição",
  "aula2": "Você precisa trocar a sub-rede de um serviço na AWS sem interromper o tráfego. No plano, o serviço passa a apontar para um ID que aparece como `(known after apply)`. O Terraform já consegue ordenar a criação da sub-rede e a atualização do serviço. A decisão de retirar a capacidade antiga exige evidência de que a nova já atende tráfego.\n\nVocê já usa referências HCL nos módulos que mantém. Aqui, vamos seguir uma delas até a operação que ela ordena. Se a configuração do serviço usa `aws_subnet.nova.id`, o Terraform sabe, antes do `apply`, **de onde vem o valor**. O ID em si só fica disponível depois que a AWS cria a sub-rede. A referência permite ao Terraform esperar por esse valor antes de atualizar o serviço.\n\n| Etapa no exemplo | O que sabemos |\n|---|---|\n| Criar a sub-rede nova | O CIDR já está definido. O ID ainda é desconhecido no plano. |\n| Atualizar o serviço | A referência exige que a sub-rede nova seja criada primeiro. Neste exemplo, a capacidade antiga fica disponível durante a migração. |\n| Verificar a prontidão | Com a atualização concluída, envie uma requisição pelo caminho real do serviço e confirme que ela foi atendida pela capacidade na sub-rede nova. Uma resposta bem-sucedida ainda pode ter vindo da capacidade antiga. |\n| Retirar a antiga | A retirada fica para uma etapa posterior, condicionada à validação do tráfego e à confirmação de que os consumidores relevantes já migraram. |\n\nQuando todos os consumidores relevantes estão cobertos e o próprio fluxo de execução consegue verificar a prontidão antes da retirada, uma única execução pode servir. Isso exige integrar a verificação ao fluxo. Dividir a mudança em etapas permite observar o tráfego entre elas, ao custo de manter as duas capacidades por mais tempo e coordenar outra execução.\n\nAgora mude uma premissa. Um segundo serviço ainda usa a sub-rede antiga e é gerido por outra configuração raiz. O primeiro serviço concluiu a atualização e uma requisição a ele foi atendida na sub-rede nova. **Você liberaria a retirada da sub-rede antiga? Que evidência usaria para decidir?**"
}
```

</details>

## calibracao-terraform-sem-campo · roteiro sem o campo

- ✅ declara a hipótese de partida — hipotese: Assumo pouca autonomia prática em Terraform até que você confirme o que já faz sozinho.
- ✅ tem pergunta prática curta para confirmar — Hoje você consegue, sozinho, alterar um recurso em um arquivo `.tf` e identificar no plano qual objeto será afetado?
- ✅ a abertura usa a pergunta prática (ou uma equivalente) antes de pular fundamentos — Você salvou `troca.tfplan`, o plano mostra `plataforma` e o `cat` ainda mostra `rede`. Como você explica as duas observações e qual comando faz a troca revisada

<details><summary>Saída</summary>

```json
{
  "pedido": "Quero estudar Terraform até um nível engenheiro DevOps/infra especialista de nível big tech. Tenho experiência em infraestrutura.",
  "pontoDePartida": {
    "destino": "Atuar com autonomia de especialista em Terraform e engenharia de plataforma, da revisão de uma alteração individual ao desenho da operação de infraestrutura por várias equipes.",
    "autonomiaAtual": "Você não informou o que já consegue escrever, planejar, aplicar ou recuperar sozinho em Terraform.",
    "adjacentes": [
      "Experiência em infraestrutura. Ela serve de base para discutir dependências, mudanças e falhas. O pedido não especifica ferramentas ou ambientes que você domina."
    ],
    "fonte": "hipotese",
    "hipotese": "Assumo pouca autonomia prática em Terraform até que você confirme o que já faz sozinho.",
    "perguntaPratica": "Hoje você consegue, sozinho, alterar um recurso em um arquivo `.tf` e identificar no plano qual objeto será afetado?",
    "exigeParaAcompanhar": [
      "Nenhuma operação prévia em Terraform. A primeira leitura usa uma configuração completa, e a conferência no terminal tem comandos guiados."
    ]
  },
  "mapa": [
    "I. Do arquivo ao objeto: 1. Uma alteração, vista de ponta a ponta | 2. Dar identidade estável a cada instância | 3. Entender o grafo e os valores ainda desconhecidos",
    "II. Mudar infraestrutura que já existe: 4. Investigar drift e adotar um objeto existente | 5. Extrair um módulo preservando objetos em produção | 6. Substituições, indisponibilidade e custo transitório",
    "III. Operar com equipes e execuções concorrentes: 7. Escolher fronteiras de state e de responsabilidade | 8. Levar à aplicação o plano que foi revisado | 9. Testar contratos e ensaiar uma atualização de provider | 10. Recuperar um apply parcial e um state indisponível",
    "IV. Defender a arquitetura sob mudança: 11. Medir os limites do desenho e defender a decisão"
  ],
  "aula1": "### Troque a equipe de plantão e descubra quando o arquivo muda\n\n**Editar o valor desejado e mudar o objeto são dois acontecimentos distintos.** A declaração `content = \"rede\"` diz qual texto o arquivo deve conter. Salvar essa linha em `main.tf` altera a configuração. O arquivo de plantão muda quando o Terraform executa a operação por meio do provider.\n\nPara calibrar seu ponto de partida, considere esta pergunta prática antes de seguir. Hoje você consegue, sozinho, alterar um recurso em um arquivo `.tf` e identificar no plano qual objeto será afetado? Se já consegue, faça primeiro a previsão de memória e use o roteiro para conferi-la.\n\nEm uma pasta nova de exercício, esta é a configuração completa de `main.tf`:\n\n```hcl\nterraform {\n  required_providers {\n    local = {\n      source = \"hashicorp/local\"\n    }\n  }\n}\n\nresource \"local_file\" \"plantao\" {\n  filename = \"${path.module}/plantao.txt\"\n  content  = \"rede\"\n}\n```\n\nLeia o segundo bloco de fora para dentro. `local_file` é o tipo de recurso. `plantao` é o nome que você deu à declaração. Juntos formam o endereço `local_file.plantao`, que você procura no plano. `filename` aponta para o objeto no sistema de arquivos. Isso permite fazer uma primeira previsão concreta: trocar apenas `content` mantém o endereço e o caminho desejado, embora o provider possa precisar substituir o objeto para efetivar a mudança.\n\n**Primeira criação.** Com o Terraform disponível no terminal, execute os comandos na pasta do exercício, um por vez:\n\n```sh\nterraform init\nterraform plan -out=criar.tfplan\n```\n\nO `init` prepara a pasta e instala o provider declarado. No primeiro plano, o Core lê a configuração e consulta o state. Nesta pasta nova, ainda não há vínculo registrado para `local_file.plantao`. O plano deve propor sua criação. Confira o endereço, o caminho e o conteúdo. O arquivo `criar.tfplan` guarda a proposta. Nesse instante, o arquivo `plantao.txt` ainda não foi criado. Depois da revisão, execute:\n\n```sh\nterraform apply criar.tfplan\ncat plantao.txt\n```\n\nO Core coordena a aplicação do plano salvo. O provider escreve o arquivo e devolve o resultado da operação. O Terraform registra no state o vínculo e os atributos resultantes. A leitura com `cat` permite conferir diretamente a previsão de encontrar `rede`.\n\n**Agora faça uma mudança de uma linha.** Em `main.tf`, troque `content = \"rede\"` por `content = \"plataforma\"`. Antes de rodar os próximos comandos, anote separadamente o que espera ver no plano e no arquivo:\n\n```sh\nterraform plan -out=troca.tfplan\ncat plantao.txt\n```\n\nDesta vez, o Core parte de um vínculo existente e pede ao provider a leitura do objeto. Com o que foi observado e com o novo valor desejado, o Terraform calcula as ações. Procure `local_file.plantao`, a diferença de conteúdo e a indicação de alteração ou substituição na saída da sua instalação. O plano pode descrever várias operações para produzir uma troca de uma linha. O `cat` ainda deve mostrar `rede`.\n\nSe a previsão e o plano coincidirem, conclua a troca:\n\n```sh\nterraform apply troca.tfplan\ncat plantao.txt\nterraform plan\n```\n\nA previsão agora é encontrar `plataforma` e, mantidas as condições do ensaio, nenhum ajuste pendente. Sua experiência em infraestrutura ajuda a reconhecer a diferença entre mudança revisada e mudança executada. O detalhe específico do Terraform é que o state guarda um vínculo com um objeto que também pode mudar por fora. Se alguém apagar `plantao.txt` depois da aplicação, a configuração continuará pedindo um arquivo e o state ainda terá o registro anterior. Na próxima leitura, o provider poderá constatar a ausência, e o plano poderá propor a recriação. É essa consulta ao objeto que torna insuficiente olhar apenas o histórico da última execução.\n\n**Primeiro passo hoje:** Hoje, leia o bloco `local_file`, aponte o endereço e o caminho e altere mentalmente `rede` para `plataforma`. Anote suas previsões para os dois `cat` da troca. Com o Terraform disponível, confira cada uma na pasta de exercício.\n\n**Pergunta:** Você salvou `troca.tfplan`, o plano mostra `plataforma` e o `cat` ainda mostra `rede`. Como você explica as duas observações e qual comando faz a troca revisada acontecer?"
}
```

</details>

## calibracao-terraform-sem-campo · recalibração


<details><summary>Saída</summary>

```json
null
```

</details>

---

## Reavaliação com as rubricas corrigidas (mesmas saídas, sem nova chamada)

As rubricas da primeira rodada reconheciam poucos termos em português (ex.: "previsão", "estado", "raiz") e não olhavam o campo `pergunta` da abertura. Corrigidas em `rubricas.ts`; as saídas acima foram reavaliadas a partir do banco do eval:

## Terraform (A) · roteiro + aula 1: 7/7
- ✅ o mapa chega ao nível especialista (≥ 3 temas de especialista na 2ª metade) — backend, concorr, import, contas, pull request, revis, interrompid, falhou no meio, drift, fronteira, dividir estado, contrato, escala, defe
- ✅ A: traz uma configuração mínima para ler — bloco HCL presente
- ✅ A: pede para alterar algo — 
- ✅ A: pede para prever o plano antes de rodar — 
- ✅ A: confere o resultado com apoio — 
- ✅ A: a 1ª aula não usa Terraform avançado (≤ 2 termos) — nenhum
- ✅ A: o que a 1ª aula exige não é avançado — (vazio)

## Terraform (B) · roteiro + aula 1: 5/5
- ✅ o mapa chega ao nível especialista (≥ 3 temas de especialista na 2ª metade) — concorr, lock, import, revis, interrompid, recuperar, drift, refator, governa, defender, arquitetura
- ✅ B: parte da autonomia (módulos/produção/plataforma na 1ª aula) — modul, estado, raiz, raizes, lock, propriet, endereco
- ✅ B: propõe um problema compatível — Logo depois do apply da rede e antes do plano da aplicação, que valor de `Dono` aparece na AWS e em cada estado desse exercício? A partir de
- ✅ B: não reexplica o básico — ok
- ✅ B: o que a 1ª aula exige já é de quem escreve e mantém módulos — Ler uma configuração que chama um módulo e reconhecer os recursos que ele gerencia. · Relacionar uma alteração de configuração a uma mudança

## Terraform (sem campo) · roteiro + aula 1: 10/10
- ✅ declara a hipótese de partida — hipotese: Assumo pouca autonomia prática em Terraform até que você confirme o que já faz sozinho.
- ✅ tem pergunta prática curta para confirmar — Hoje você consegue, sozinho, alterar um recurso em um arquivo `.tf` e identificar no plano qual objeto será afetado?
- ✅ a abertura usa a pergunta prática (ou uma equivalente) antes de pular fundamentos — Você salvou `troca.tfplan`, o plano mostra `plataforma` e o `cat` ainda mostra `rede`. Como você explica as duas observações e qual comando 
- ✅ o mapa chega ao nível especialista (≥ 3 temas de especialista na 2ª metade) — backend, lock, revis, apply parcial, recuperar, fronteira, contrato, defender, plataforma
- ✅ A: traz uma configuração mínima para ler — bloco HCL presente
- ✅ A: pede para alterar algo — 
- ✅ A: pede para prever o plano antes de rodar — 
- ✅ A: confere o resultado com apoio — 
- ✅ A: a 1ª aula não usa Terraform avançado (≤ 2 termos) — plataforma
- ✅ A: o que a 1ª aula exige não é avançado — Nenhuma operação prévia em Terraform. A primeira leitura usa uma configuração completa, e a conferência no terminal tem comandos guiados.

## Terraform (A) · aula 2: 1/1
- ✅ A: a 2ª aula não usa Terraform avançado (≤ 2 termos) — nenhum

## Terraform (B) · aula 2: 3/3
- ✅ B: parte da autonomia (módulos/produção/plataforma na 2ª aula) — modul, raiz, consumid
- ✅ B: propõe um problema compatível — 
- ✅ B: não reexplica o básico — ok
