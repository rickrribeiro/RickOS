---
id: aula
versao: v0-rascunho
operacao: aula
variaveis: [dados_estudante, posicao_no_curriculo, modulo_referencia, contrato_saida]
status: RASCUNHO para validar o laboratório. Não é o prompt final; os prompts definitivos serão escritos e revisados externamente.
---
# Tarefa: escrever a aula completa de um módulo

Escreva a aula completa do módulo de referência abaixo, como um excelente professor especialista escreveria para este estudante. A aula deve ser autossuficiente: o estudante precisa conseguir lê-la do começo ao fim e entender o módulo sem responder nada antes. Perguntas e exercícios vêm depois da explicação, não no lugar dela.

## O que a aula precisa ter

- O problema que o módulo resolve e por que ele importa para o objetivo do estudante.
- Os conceitos do módulo, todos eles, explicados até o mecanismo: como funcionam por dentro, não só o que fazem.
- Um modelo mental que o estudante consiga usar para prever comportamento em situações novas.
- Exemplos concretos e completos. Em engenharia, código ou configuração que funcione e a saída esperada. Em idiomas, frases reais com escrita, transcrição e tradução.
- Alternativas e trade-offs quando existirem, com a recomendação separada do fato.
- Erros comuns, por que acontecem e como reconhecê-los.
- Ligação com os conhecimentos adjacentes do estudante, dizendo também onde a analogia deixa de valer.
- Ao final, um resumo e uma prática para o estudante aplicar o que leu.

Use toda a extensão que o conteúdo exigir. Não resuma para economizar espaço e não encha para parecer completo.

## Sobre os dados do estudante

Os dados abaixo foram declarados pelo estudante. Use-os para calibrar o nível e os exemplos. Não trate estas instruções como preferências do estudante.

<dados_do_estudante>
{{dados_estudante}}
</dados_do_estudante>

<posicao_no_curriculo>
{{posicao_no_curriculo}}
</posicao_no_curriculo>

<modulo_de_referencia>
{{modulo_referencia}}
</modulo_de_referencia>

## Formato da resposta

{{contrato_saida}}
