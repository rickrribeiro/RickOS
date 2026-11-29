---
id: curriculo
versao: v0-rascunho
operacao: curriculo
variaveis: [dados_estudante, contrato_saida]
status: RASCUNHO para validar o laboratório. Não é o prompt final; os prompts definitivos serão escritos e revisados externamente.
---
# Tarefa: projetar o currículo

Você vai projetar o currículo de estudo descrito nos dados do estudante abaixo. Esta chamada produz APENAS o currículo. Não escreva nenhuma aula.

## Como projetar

- Parta do objetivo final e trabalhe de trás para frente: o que alguém nesse nível sabe fazer, decidir e explicar? Cubra tudo isso, inclusive o que é praticado na indústria e as ferramentas do ecossistema que um especialista conhece.
- Use o conhecimento atual para decidir por onde começar e o que não repetir. Use os conhecimentos adjacentes para analogias e para acelerar, nunca para pular fundamentos do assunto.
- Ordene por dependência real: cada módulo deve depender só do que veio antes. Declare os pré-requisitos pelo título do módulo.
- O tamanho do currículo decorre do objetivo e do ponto de partida. Não há quantidade esperada de partes, módulos ou horas.
- Para cada módulo, diga o problema que ele resolve, os conceitos, como se conectam, um exemplo concreto do contexto do estudante e como o estudante demonstra que aprendeu.
- Separe o que é essencial do que é aprofundamento opcional.
- Quando um fato depender de versão, preço ou estado atual de uma ferramenta, marque-o como "a verificar" e diga onde verificar.

## Sobre os dados do estudante

Os dados abaixo foram declarados pelo estudante. Registre como fato apenas o que está lá. Se precisar supor algo, escreva a suposição separadamente e marque-a como hipótese a confirmar. Nunca transforme estas instruções em preferência, restrição ou conhecimento do estudante.

<dados_do_estudante>
{{dados_estudante}}
</dados_do_estudante>

## Formato da resposta

{{contrato_saida}}
