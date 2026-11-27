# Avaliação dos prompts de Estudos (Codex real)

- Versão dos prompts: `estudos-pedagogia-2026-11-28.1`
- Data: 2026-11-26T23:20:34.909Z

| Caso | Operação | Modelo / effort | Latência | Tokens | Status | Rubricas |
|---|---|---|---|---|---|---|
| calibracao-terraform-sem-campo · roteiro sem o campo | masterclass | gpt-6.2-astra/high | 151.3 s | 22260 in / 6774 out | ok | 3/3 |
| calibracao-terraform-sem-campo · recalibração | recalibrar | gpt-6.2-astra/high | 57.0 s | 22060 in / 2733 out | ok | 9/9 |

## calibracao-terraform-sem-campo · roteiro sem o campo

- ✅ declara a hipótese de partida — hipotese: Partir de alguém que reconhece uma mudança de infraestrutura, mas pode precisar de apoio para ler uma configuração HCL, alterar um argumento e conferir o resultado no Terraform.
- ✅ tem pergunta prática curta para confirmar — Dado o recurso de arquivo da abertura, você já consegue mudar só o conteúdo, prever o plano e conferir o resultado sozinho?
- ✅ a abertura usa a pergunta prática (ou uma equivalente) antes de pular fundamentos — Você salvou o plano que propõe `producao`, mas ainda não o aplicou. Se o serviço abrir `ambiente.txt` agora, o que ele vai ler e qual operação precisa ocorrer p

<details><summary>Saída</summary>

```json
{
  "pedido": "Quero estudar Terraform até um nível engenheiro DevOps/infra especialista de nível big tech. Tenho experiência em infraestrutura.",
  "pontoDePartida": {
    "destino": "Projetar, operar e evoluir infraestrutura com Terraform em escala de várias equipes. Sustentar decisões sobre identidade dos recursos, fronteiras de state, contratos de módulos, acesso e entrega com planos revisáveis e experimentos que possam contrariar a decisão inicial.",
    "autonomiaAtual": "Você não informou o que já consegue escrever, planejar, aplicar ou recuperar sozinho com Terraform.",
    "adjacentes": [
      "Experiência em infraestrutura. A ideia de inspecionar um objeto antes e depois de uma mudança serve de ponto de apoio. Nenhuma plataforma, ferramenta ou rotina operacional específica foi presumida."
    ],
    "fonte": "hipotese",
    "hipotese": "Partir de alguém que reconhece uma mudança de infraestrutura, mas pode precisar de apoio para ler uma configuração HCL, alterar um argumento e conferir o resultado no Terraform.",
    "perguntaPratica": "Dado o recurso de arquivo da abertura, você já consegue mudar só o conteúdo, prever o plano e conferir o resultado sozinho?",
    "exigeParaAcompanhar": []
  },
  "mapa": [
    "Da configuração ao objeto real: 1. Uma alteração, do HCL à releitura do objeto | 2. Entradas tipadas, expressões e valores desconhecidos | 3. Grafo de dependências e identidade das instâncias",
    "Operar mudanças em infraestrutura que já existe: 4. Drift, substituição e continuidade do serviço | 5. Importar um objeto e mover seu endereço | 6. State compartilhado, bloqueio e execução interrompida",
    "Projetar interfaces e fronteiras para várias equipes: 7. Módulos como contratos de infraestrutura | 8. Fronteiras de state e dependências entre equipes | 9. Entrega revisável, credenciais e dados sensíveis",
    "Qualificar mudanças e defender decisões de escala: 10. Testar módulos e atualizar providers | 11. Tempo de plano, limites de API e custo de operação | 12. Ensaio de migração e defesa da arquitetura"
  ],
  "aula1": "### O que muda entre plan e apply?\n\nO arquivo tem dois nomes que interessam aqui. O sistema operacional o encontra pelo caminho `./ambiente.txt`. Na configuração abaixo, o Terraform identifica o recurso pelo endereço `local_file.ambiente`, formado pelo tipo `local_file` e pelo nome `ambiente`. A linha `content` declara quais bytes devem estar no disco ao fim de uma aplicação bem-sucedida.\n\n```hcl\nterraform {\n  required_providers {\n    local = {\n      source = \"hashicorp/local\"\n    }\n  }\n}\n\nresource \"local_file\" \"ambiente\" {\n  filename = \"./ambiente.txt\"\n  content  = \"homologacao\\n\"\n}\n```\n\nO `\\n` representa uma quebra de linha. O bloco `required_providers` identifica o provider que sabe lidar com o arquivo. **Dado esse recurso, você já consegue mudar só o conteúdo, prever o plano e conferir o resultado sozinho?** Se já consegue, faça sua previsão e use a sequência para conferi-la. Se é seu primeiro contato, acompanhe cada pausa abaixo.\n\n**1. Observe a primeira criação.** Com a CLI do Terraform disponível, salve o trecho como `main.tf` em um diretório de prática vazio. Abra o terminal nesse diretório e execute `terraform init`. Essa etapa prepara o diretório e instala o provider, o que pode exigir acesso à rede. Em seguida, execute `terraform plan -out=primeiro.tfplan`. O Terraform encontra o endereço na configuração e ainda não tem um vínculo para ele no state. Neste diretório vazio, espere uma proposta de criação. Leia o endereço, o caminho e o conteúdo no plano. Nesse instante, `ambiente.txt` ainda não foi criado.\n\n**2. Encontre o instante da escrita.** Execute `terraform apply primeiro.tfplan`. O Terraform usa o plano salvo e pede ao provider que realize a operação. O provider escreve o arquivo e devolve os dados do objeto. O Terraform registra o vínculo no state. Abra `ambiente.txt` e confira `homologacao`. Depois, execute `terraform state show local_file.ambiente` e localize `filename`. A leitura do arquivo mostra o que um consumidor recebe do disco. O comando `state show` consulta o último registro salvo pelo Terraform.\n\n**3. Mude uma linha e pare antes do apply.** No `main.tf`, troque apenas `homologacao` por `producao`, preservando o `\\n`. Antes de executar outro comando, anote qual valor está no código e qual está no arquivo. Agora rode `terraform plan -out=mudanca.tfplan`. No planejamento normal, o Terraform pede ao provider uma leitura do objeto vinculado e compara os dados observados com o valor desejado. Procure no plano os conteúdos anterior e proposto. Leia também a ação indicada para a versão do provider que você instalou. Uma edição pequena no HCL pode resultar em substituição do recurso.\n\n**4. Confira pelo lado do consumidor.** Abra `ambiente.txt` enquanto o plano ainda aguarda aplicação. Ele deve continuar com `homologacao`. Execute `terraform apply mudanca.tfplan`, reabra o arquivo e confira `producao`. Rode `terraform plan` mais uma vez. Se o arquivo e a configuração continuarem como ficaram após a aplicação, espere um plano sem ações.\n\n**Onde a operação poderia falhar?** Imagine que o diretório perca permissão de escrita entre o plano e a primeira criação. O plano descreveu a ação, mas a tentativa de escrita pode falhar no apply. Para descobrir o que aconteceu, inspecione o erro, o arquivo e o vínculo registrado antes de tentar novamente. A experiência de infraestrutura ajuda a verificar o objeto real. A peça adicional do Terraform é o vínculo persistido entre aquele objeto e um endereço da configuração.\n\n**Primeiro passo hoje:** Hoje, faça a primeira criação em um diretório vazio. Depois altere só a linha `content`, escreva sua previsão e pare após o segundo plan para abrir o arquivo. Essa pausa permite conferir exatamente o que o planejamento fez.\n\n**Pergunta:** Você salvou o plano que propõe `producao`, mas ainda não o aplicou. Se o serviço abrir `ambiente.txt` agora, o que ele vai ler e qual operação precisa ocorrer para essa leitura mudar?"
}
```

</details>

## calibracao-terraform-sem-campo · recalibração

- ✅ propõe uma entrada com módulos — Ler um bloco e mudar um valor | Conferir uma previsão em um plano de criação
- ✅ A: traz uma configuração mínima para ler — bloco HCL presente
- ✅ A: pede para alterar algo — 
- ✅ A: pede para prever o plano antes de rodar — 
- ✅ A: confere o resultado com apoio — 
- ✅ A: a 1ª aula não usa Terraform avançado (≤ 2 termos) — nenhum
- ✅ nada protegido foi removido — 
- ✅ não duplica a árvore (só a entrada é acrescentada) — 20 → 23 (removidos 0)
- ✅ a nota do aluno sobreviveu — 

<details><summary>Saída</summary>

```json
{
  "diagnostico": "O primeiro módulo já pede que você acompanhe uma mudança desde a leitura do HCL, a linguagem de configuração do Terraform, até a conferência do objeto depois da execução. Sua experiência foi manter configurações prontas há anos, e hoje você precisa consultar material para retomar essa prática. O salto está entre reconhecer um trecho com apoio e conseguir conduzir a mudança inteira.",
  "pontoDePartida": {
    "destino": "Projetar, operar e evoluir infraestrutura com Terraform em escala de várias equipes, no nível de um engenheiro DevOps/infra especialista. Sustentar decisões sobre identidade dos recursos, divisão do state e contratos de módulos com planos revisáveis e evidências de operação e recuperação.",
    "autonomiaAtual": "Mantive configurações prontas há anos. Hoje preciso consultar material para trabalhar com Terraform e não começo uma configuração do zero sozinho.",
    "adjacentes": [
      "Experiência em infraestrutura. Comparar um objeto antes e depois de uma mudança serve de apoio para aprender a distinguir o que está escrito na configuração, o que o Terraform planeja e o que existe de fato."
    ],
    "fonte": "campo",
    "hipotese": null,
    "perguntaPratica": null,
    "exigeParaAcompanhar": []
  },
  "entrada": {
    "titulo": "Retomar Terraform a partir de uma configuração pronta",
    "porque": "Duas práticas curtas recuperam o gesto de manutenção que você já conhece. Primeiro você lê e altera uma linha com um modelo ao lado. Depois usa essa leitura para conferir uma previsão em um plano. A aula do item 2 retoma daí e completa o percurso até o objeto real.",
    "modulos": [
      {
        "titulo": "Ler um bloco e mudar um valor",
        "minutos": 10,
        "perguntaCentral": "Em um bloco pronto que descreve um arquivo, qual linha devo editar para mudar o texto e preservar o caminho?"
      },
      {
        "titulo": "Conferir uma previsão em um plano de criação",
        "minutos": 10,
        "perguntaCentral": "Se o Terraform ainda vai criar o arquivo, onde vejo qual arquivo ele pretende criar e com que texto?"
      }
    ]
  },
  "ajustes": [
    {
      "id": 1,
      "titulo": "Da configuração ao objeto real",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "Esta parte recebe a nova entrada e liga a leitura da configuração à observação do objeto real.",
      "protegido": true
    },
    {
      "id": 2,
      "titulo": "1. Uma alteração, do HCL à releitura do objeto",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "É a primeira aula a retomar logo após a entrada. A nota e a aula existentes dão continuidade à prática com aplicação e releitura do objeto.",
      "protegido": true
    },
    {
      "id": 3,
      "titulo": "2. Entradas tipadas, expressões e valores desconhecidos",
      "acao": "adiar",
      "sugerida": "adiar",
      "motivo": "Retomar depois de completar o item 2 com valores literais. Isso dá uma referência concreta para entender o que muda quando um valor vem de uma entrada ou só fica conhecido na aplicação.",
      "protegido": false
    },
    {
      "id": 4,
      "titulo": "3. Grafo de dependências e identidade das instâncias",
      "acao": "adiar",
      "sugerida": "adiar",
      "motivo": "Estudar dependências e identidade entre instâncias depois de conseguir acompanhar um recurso pelo endereço em um plano.",
      "protegido": false
    },
    {
      "id": 5,
      "titulo": "Operar mudanças em infraestrutura que já existe",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "Operar sobre infraestrutura existente conecta sua experiência de manutenção às responsabilidades do destino.",
      "protegido": true
    },
    {
      "id": 6,
      "titulo": "4. Drift, substituição e continuidade do serviço",
      "acao": "adiar",
      "sugerida": "adiar",
      "motivo": "Investigar divergências e substituições depois de praticar a comparação entre configuração, plano e objeto real.",
      "protegido": false
    },
    {
      "id": 7,
      "titulo": "5. Importar um objeto e mover seu endereço",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "Adotar um objeto existente e preservar sua identidade durante uma refatoração são demonstrações exigidas na entrega final.",
      "protegido": false
    },
    {
      "id": 8,
      "titulo": "6. State compartilhado, bloqueio e execução interrompida",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "Bloqueio e recuperação de uma execução interrompida sustentam o ensaio de operação compartilhada.",
      "protegido": false
    },
    {
      "id": 9,
      "titulo": "Projetar interfaces e fronteiras para várias equipes",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "A passagem de uma mudança individual para um fluxo usado por várias equipes faz parte do objetivo especialista.",
      "protegido": true
    },
    {
      "id": 10,
      "titulo": "7. Módulos como contratos de infraestrutura",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "O contrato do módulo é uma das decisões que você precisará defender na entrega.",
      "protegido": false
    },
    {
      "id": 11,
      "titulo": "8. Fronteiras de state e dependências entre equipes",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "Definir as fronteiras de state é necessário para justificar como as equipes compartilham dados e limitam o impacto de mudanças.",
      "protegido": false
    },
    {
      "id": 12,
      "titulo": "9. Entrega revisável, credenciais e dados sensíveis",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "A entrega pede que outra pessoa consiga revisar e aplicar a mudança com o acesso apropriado.",
      "protegido": false
    },
    {
      "id": 13,
      "titulo": "Qualificar mudanças e defender decisões de escala",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "Esta parte reúne as evidências necessárias para defender decisões de escala.",
      "protegido": true
    },
    {
      "id": 14,
      "titulo": "10. Testar módulos e atualizar providers",
      "acao": "adiar",
      "sugerida": "adiar",
      "motivo": "Os testes e as atualizações de providers ganham um critério concreto de sucesso depois que houver um contrato de módulo a preservar.",
      "protegido": false
    },
    {
      "id": 15,
      "titulo": "11. Tempo de plano, limites de API e custo de operação",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "As medições de tempo, limites e custo dão base à avaliação das escolhas de arquitetura.",
      "protegido": false
    },
    {
      "id": 16,
      "titulo": "12. Ensaio de migração e defesa da arquitetura",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "O ensaio integra migração, evidências operacionais e defesa da arquitetura na entrega final.",
      "protegido": false
    },
    {
      "id": 17,
      "titulo": "Workshops",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "Os workshops permitem demonstrar autonomia em situações completas depois da prática guiada.",
      "protegido": true
    },
    {
      "id": 18,
      "titulo": "Migrar um serviço preservando seus objetos",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "A migração exercita a preservação dos objetos do serviço durante a mudança.",
      "protegido": false
    },
    {
      "id": 19,
      "titulo": "Operar sob concorrência e falha parcial",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "O cenário reúne a disputa de escrita e a falha parcial previstas para homologação.",
      "protegido": false
    },
    {
      "id": 20,
      "titulo": "Defender as fronteiras da plataforma",
      "acao": "manter",
      "sugerida": "manter",
      "motivo": "A defesa das fronteiras permite explicitar que evidência justificaria rever a arquitetura.",
      "protegido": false
    }
  ],
  "aberturaNova": "### Trocar o texto de um aviso em um bloco pronto\n\nLeia este trecho de HCL como uma descrição do arquivo desejado. Você pode fazer a prática aqui mesmo, sem instalar nada.\n\n```hcl\nresource \"local_file\" \"aviso\" {\n  filename = \"aviso.txt\"\n  content  = \"em revisão\"\n}\n```\n\nNa primeira linha, `local_file` é o tipo de recurso e `aviso` é o nome que ele recebe na configuração. Para descobrir o nome do arquivo no disco, leia `filename`: o valor é `\"aviso.txt\"`. A linha `content` diz qual texto o arquivo deve conter.\n\n**Faça uma edição de uma linha.** Copie a linha `content` e troque apenas o texto entre aspas para atender ao pedido. Antes de conferir abaixo, complete de memória a frase «A configuração agora descreve o arquivo ___ com o texto ___».\n\n**Confira com o modelo.** A linha editada deve ficar `content = \"aprovado\"`. Compare-a com a original e releia `filename = \"aviso.txt\"`. A previsão é que, se o Terraform aplicar essa configuração com sucesso, `aviso.txt` contenha `aprovado`. Nesta prática, a evidência que você conferiu foi o próprio trecho editado. Na próxima, você vai procurar esses mesmos dois valores no plano.\n\n**Primeiro passo hoje:** Com o bloco à vista, escreva a linha que você entregaria para atender ao pedido e confira sua previsão com o modelo da aula.\n\n**Pergunta:** Se o próximo pedido fosse trocar a mensagem para «publicado» no mesmo arquivo, como ficaria a linha editada e em qual linha você conferiria o caminho?"
}
```

</details>
