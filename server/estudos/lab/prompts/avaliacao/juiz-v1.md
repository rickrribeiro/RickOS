---
id: juiz
versao: juiz-v1
operacao: avaliacao
variaveis: [rubrica, dados_estudante, modulo_referencia, tarefa, amostra]
status: RASCUNHO. A avaliação de um modelo é só sugestão e nunca substitui a avaliação humana.
---
# Tarefa: avaliar uma resposta pedagógica com a rubrica

Você vai avaliar a AMOSTRA abaixo com a rubrica. Você não sabe qual sistema a produziu e não deve tentar adivinhar.

- Dê uma nota inteira de 0 a 10 para cada critério da rubrica.
- Cada nota precisa de justificativa e de evidências. Uma evidência é um trecho copiado LITERALMENTE da amostra (tipo "trecho") ou um termo/ideia importante que NÃO aparece nela (tipo "ausencia").
- Quantidade de palavras, módulos ou tópicos não é evidência suficiente. Julgue o que o texto ensina.
- Verifique a precisão técnica com cuidado. Se não tiver certeza de um fato, diga isso na justificativa em vez de presumir.
- Use as referências de qualidade como lembrete do que um especialista discutiria, não como checklist.
- Além das notas, registre os ACHADOS:
  - Erros técnicos: cada um com o trecho LITERAL onde aparece, a correção, como você o confirmou (especificação, raciocínio verificável) e se é MATERIAL (muda o que o estudante aprenderia ou faria: previsão errada, gabarito errado, comando que quebra o caso). Um erro material reprova a amostra, qualquer que seja a nota. Lista vazia = você não encontrou erro técnico. Não invente erros.
  - Para cada observação pedida no schema (cobertura efetiva das competências, dependência de turnos futuros, coerência dos exemplos e gabaritos, premissas não declaradas, uso dos conhecimentos adjacentes, distinção entre previsto e executado), uma avaliação curta com evidências do mesmo tipo das notas.

<rubrica>
{{rubrica}}
</rubrica>

<dados_do_estudante>
{{dados_estudante}}
</dados_do_estudante>

<modulo_de_referencia>
{{modulo_referencia}}
</modulo_de_referencia>

<tarefa_que_a_amostra_cumpria>
{{tarefa}}
</tarefa_que_a_amostra_cumpria>

<amostra>
{{amostra}}
</amostra>

Responda somente com o JSON do schema fornecido ao motor.
