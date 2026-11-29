# Por que Terraform existe?

Imagine que você entrou em uma empresa e recebeu a responsabilidade de construir toda a infraestrutura de uma aplicação na AWS.

Você precisa configurar redes, servidores, bancos de dados, permissões, balanceadores de carga e ambientes separados.

Como engenheiro de software, provavelmente sua primeira reação seria: **por que estou fazendo tudo isso manualmente se poderia escrever código?**

Mas escrever um script que cria recursos é apenas parte da solução. O que acontece quando alguém modifica a infraestrutura manualmente? Como reproduzir o ambiente de produção? Como descobrir o impacto de uma alteração antes de executá-la? Como trabalhar nisso com outras 30 equipes?

É nesse contexto que o Terraform se torna interessante.

## 1. O problema que estamos tentando resolver

Imagine um SaaS com frontend, API, workers, PostgreSQL e Redis. Uma arquitetura possível seria:

```mermaid
flowchart TD
  U[Usuários] --> LB[Load balancer]
  subgraph AWS[AWS - arquitetura simplificada]
    LB --> API[API e frontend]
    subgraph VPC[Rede privada]
      API --> PG[PostgreSQL]
      API --> R[Redis]
      W[Workers] --> PG
      W --> R
    end
  end
```

Pense no trabalho de criar e conectar cada componente pelo console. Precisamos também de rede, IAM, regras de segurança e monitoramento. Depois de algumas horas, tudo funciona. Agora imagine criar um ambiente de staging idêntico, outro para testes e outro para recuperação. Como verificar diferenças? Como revisar alterações antes que aconteçam? Como reconstruir um ambiente?

Nosso problema deixou de ser simplesmente criar infraestrutura. Precisamos reproduzi-la, versioná-la, compreendê-la e evoluí-la de maneira controlada. São problemas semelhantes aos que resolvemos em software.

## 2. Infrastructure as Code

Imagine desenvolver um backend sem Git, alterando os arquivos dos servidores manualmente. Não há fonte versionada comum nem revisão consistente. Gerenciar infraestrutura apenas pelos consoles pode gerar dificuldades parecidas.

Infrastructure as Code representa infraestrutura em arquivos que podem ser tratados como código.

```study-block
{"version":1,"type":"comparison","title":"Duas formas de administrar infraestrutura","items":[{"title":"Infraestrutura manual","points":["Alterações pelo console","Reprodução dependente de procedimentos manuais","Diferenças difíceis de identificar","Histórico fragmentado"]},{"title":"Infrastructure as Code","points":["Configurações versionadas","Ambientes reproduzíveis","Mudanças revisáveis","Testes, políticas e automação"]}],"fallback":"IaC oferece uma base para versionar, revisar e reproduzir infraestrutura, desde que a equipe implemente processos adequados. Alterações exclusivamente manuais dificultam essas práticas."}
```

IaC não garante tudo isso automaticamente. Ela fornece uma base para aplicar Git, pull requests, modularização, testes e CI/CD. Terraform é uma ferramenta que coloca essa abordagem em prática.

## 3. Por que não criar tudo usando Python?

```python
import boto3

s3 = boto3.client("s3")
s3.create_bucket(Bucket="empresa-arquivos-exemplo")
```

Esse é um fragmento ilustrativo, não um laboratório executável. Ele envia uma solicitação de criação à AWS. O que acontece se executarmos de novo? O bucket existe? É nosso? Tem a configuração desejada? Deve ser atualizado ou removido?

Podemos escrever verificações em Python. Mas à medida que a infraestrutura cresce, precisaríamos descobrir recursos, registrar o que gerenciamos, comparar configurações, ordenar dependências, calcular operações e coordenar falhas. Estaríamos implementando partes de um motor de infraestrutura.

## 4. Imperativo versus declarativo

A abordagem imperativa descreve como executar as operações. A declarativa descreve o resultado que queremos atingir. Veja dois exemplos conceituais, não APIs reais:

```typescript
const servidores = await listarServidores();
if (servidores.length < 3) {
  await criarServidores(3 - servidores.length);
}
if (servidores.length > 3) {
  await removerServidores(servidores.length - 3);
}
```

```yaml
servidores:
  quantidade: 3
```

No segundo exemplo, um motor precisa interpretar a intenção e decidir o que fazer. Experimente mudar as quantidades:

```study-block
{"version":1,"type":"quantity-delta","title":"Experimente o modelo declarativo","entityLabel":"servidores","currentLabel":"Infraestrutura existente","desiredLabel":"Configuração desejada","min":0,"max":6,"current":1,"desired":3,"increaseLabel":"Criar","preserveLabel":"Preservar","decreaseLabel":"Remover","fallback":"Com 1 servidor existente e 3 desejados, o exemplo propõe criar 2 e preservar 1. Se houver 5 e desejarmos 3, propõe remover 2. Modelo simplificado: ignora identidade, atributos, dependências e escopo de gerenciamento."}
```

> [!IMPORTANT]
> A separação entre intenção e execução está no coração do Terraform. O exemplo de quantidade é uma abstração: o Terraform real considera quais instâncias gerencia, seus atributos e dependências; não seleciona arbitrariamente todos os servidores existentes.

## 5. Você já conhece uma ideia parecida: Kubernetes

Um Deployment declara quantas réplicas desejamos. Controladores tentam manter o estado real próximo do desejado.

```mermaid
flowchart LR
  Y[YAML desejado] --> C[Controller]
  C --> P[Pods]
  P -->|Observação contínua| C
```

Terraform CLI usa uma ideia semelhante, mas normalmente atua quando alguém aciona uma execução; não permanece reconciliando a infraestrutura continuamente.

```mermaid
flowchart LR
  T[Arquivos .tf] --> PL[Plan]
  PL --> A[Apply autorizado]
  A --> I[Recursos]
```

Se alguém excluir um Pod de um Deployment, o Kubernetes normalmente tentará recriá-lo. Se alguém excluir uma EC2 gerenciada pelo Terraform CLI, ele poderá descobrir a divergência em uma próxima execução. Essa diferença será importante ao estudarmos drift e automação.

## 6. Finalmente, vamos conhecer código Terraform

```hcl
resource "aws_s3_bucket" "arquivos" {
  bucket = "empresa-arquivos-exemplo"
}
```

A linguagem é HCL, HashiCorp Configuration Language. `resource` introduz um bloco de recurso; `aws_s3_bucket` é o tipo do recurso; `arquivos` é seu nome local; `bucket` é um argumento. A declaração expressa a intenção de gerenciar um bucket com determinado nome. Não há chamada explícita ao SDK ou um `if` verificando a existência.

> [!NOTE]
> Este é um fragmento ilustrativo, não uma configuração completa. Para executá-lo precisaríamos configurar o provider, autenticação, região e um nome de bucket disponível, além de considerar custos e segurança.

```mermaid
flowchart TD
  T[Terraform Core] --> A[Provider AWS]
  T --> K[Provider Kubernetes]
  T --> G[Provider GitHub]
  A --> AA[API AWS]
  K --> KA[API Kubernetes]
  G --> GA[API GitHub]
```

O provider é um componente que conhece os tipos de recursos e implementa a interação com o alvo. Pense nele como um adaptador. O núcleo não precisa implementar todas as APIs de todas as plataformas. Podemos gerenciar recursos em diferentes serviços usando providers apropriados.

## 7. Por que existe o state?

Imagine que você declare um banco de dados, aplique a configuração e, na semana seguinte, mude um atributo. Como Terraform sabe qual banco existente deve modificar? Não pode escolher qualquer banco parecido. Ele precisa registrar o vínculo entre a instância declarada e o objeto gerenciado.

```mermaid
flowchart TD
  C[Configuração: aws_db_instance.database] --> S[State: endereço vinculado a db-123456]
  S --> R[Objeto real: banco db-123456]
```

A configuração diz o que desejamos; o state registra o que o Terraform conhece e gerencia; a infraestrutura real contém os objetos existentes. Esses três elementos nem sempre estão sincronizados. Alterar um arquivo não modifica o objeto; uma pessoa pode alterar um recurso pela AWS; uma aplicação pode falhar. State é um registro de gestão, não um backup dos dados do banco. Teremos espaço para aprofundá-lo depois.

## 8. Mudanças revisáveis

```diff
- instance_type = "t3.micro"
+ instance_type = "t3.medium"
```

O Git mostra uma linha alterada. O que acontecerá com a instância? Será atualizada, reiniciada ou substituída? O diff não conhece as consequências operacionais. O `plan` calcula as ações propostas antes da aplicação. Uma saída meramente ilustrativa seria:

```text
+ Criar security group
~ Atualizar instância EC2
- Remover recurso não utilizado
Plan: 1 to add, 1 to change, 1 to destroy.
```

Conectar um plan a um pull request permite revisar consequências previstas, não apenas texto. O plano não garante que a execução futura será bem-sucedida. O comando `apply` é que solicita as mudanças.

## 9. Terraform substitui Ansible?

```mermaid
flowchart TD
  T[Terraform: provisionamento] --> VM[VM, rede e outros recursos]
  VM --> A[Ansible: configuração do sistema]
  A --> P[Pacotes e serviços]
```

| | Terraform | Ansible |
|---|---|---|
| Especialidade | Provisionamento e gestão de infraestrutura | Configuração e automação |
| Abordagem | Predominantemente declarativa | Tarefas ordenadas, frequentemente idempotentes |
| Registro de gestão | State persistente | Normalmente consulta o alvo durante a execução |
| Prévia | Plan | Check mode, quando suportado |

Ansible também pode provisionar recursos; Terraform também participa de processos de configuração. A divisão é uma possibilidade, não uma regra. Escolher ferramentas é entender suas responsabilidades e trade-offs.

## 10. Como tudo se conecta

```mermaid
flowchart TD
  C[Configuração: o que queremos] --> T[Terraform Core]
  S[State: o que gerenciamos] <--> T
  T --> P[Plan: proposta]
  P --> A[Apply: execução autorizada]
  T <-->|Consultas| PR[Provider]
  A -->|Operações coordenadas| PR
  PR <--> I[Infraestrutura real]
```

O Core usa configuração, state e consultas por providers para calcular ações. Quando autorizamos uma aplicação, coordena as operações e registra resultados. Você ainda não precisa saber implementar cada mecanismo; agora sabe por que eles existem.

## 11. Verifique sua compreensão

Tente responder antes de consultar a solução:

1. Alterei um arquivo `.tf` e fiz commit. A AWS mudou?
2. Alguém alterou um recurso manualmente. Sem mudança no Git, um plan pode detectar diferença?
3. Posso usar Terraform para criar uma VM e Ansible para instalar pacotes?
4. Por que revisar o plan além do pull request?

### Soluções comentadas

1. Não necessariamente: editar e versionar expressa a intenção; é preciso acionar a execução, manualmente ou por automação.
2. Sim, se o Terraform consultar o recurso gerenciado e observar divergência relevante. A ausência de commit não prova a causa da alteração.
3. Sim, é uma divisão válida de responsabilidades; não a única.
4. Porque o plan mostra consequências previstas na infraestrutura, e não apenas alterações textuais.

## 12. Onde vamos chegar

```mermaid
flowchart TD
  G[Git] --> CI[CI/CD: testes, políticas e aprovação]
  CI --> M[Módulos Terraform]
  M --> D[Development: rede, compute, dados e state isolado]
  M --> S[Staging: rede, compute, dados e state isolado]
  M --> P[Production: rede, compute, dados e state isolado]
```

Uma arquitetura possível para estudar progressivamente, não uma escolha definitiva. Segurança, observabilidade, custos, governança e recuperação farão parte das decisões. Não queremos copiar uma arquitetura pronta: queremos entender por que cada camada existe.

**Próximo passo:** construir uma primeira configuração completa e acompanhar cada etapa do código ao recurso criado em ambiente isolado, antes de evoluir para a AWS.
