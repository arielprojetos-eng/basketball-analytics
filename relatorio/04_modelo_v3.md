# Modelo v3: ajuste e prova (27/12/2026)

## Protocolo

| Item | Valor |
| --- | ---: |
| Jogos avaliados | 9.271 (de 15/11 a 27/12/2026) |
| Treino (escolha da fórmula) | até 13/12: 6.699 jogos |
| Prova (aberta uma única vez) | 14 a 27/12: 2.572 jogos |
| Tentativas feitas no treino | 82 |
| Exigência para trocar o modelo | t > 3 contra o v2, para descontar a sorte de 82 tentativas |

Cada jogo é previsto só com jogos anteriores a ele. O laboratório reproduziu o v2 de produção em 5.673 previsões (diferença máxima de 5e-07) antes de qualquer teste.

## Ideias testadas

| Ideia | Motivo | Resultado |
| --- | --- | --- |
| Desvio inteiro das equipes em vez de metade | Se as duas equipes jogam acima da média, os efeitos se somam | Adotada |
| Medir o desvio no jogo inteiro e levar aos quartos | O histórico de um quarto isolado é ruidoso | Adotada (maior ganho) |
| Encolher mais (n + 6) e encolher mais a liga | Evita exagero com poucos jogos | Adotada |
| Corrigir pela força dos adversários | Calendário fácil infla a média | Ganho mínimo, fora por simplicidade |
| Outras dispersões (k_sd 15, 80, 150) | Calibrar a incerteza | Sem ganho |

## Prova final (jogos que não participaram da escolha)

| Medida | v2 | v3 |
| --- | ---: | ---: |
| Log loss (menor é melhor) | 0,63175 | 0,62461 |
| Brier (menor é melhor) | 0,22079 | 0,21772 |
| Erro de calibração | 0,70 p.p. | 0,77 p.p. |
| Dias em que foi melhor | 1 de 14 | 13 de 14 |

Teste t pareado: 5,85 por jogo e 3,39 por dia (o mais rigoroso, porque jogos do mesmo dia se parecem).

### Acerto de lado (linha igual à média da liga)

| Período | v2 | v3 |
| --- | ---: | ---: |
| 1º quarto | 57,11% | 56,40% |
| 2º quarto | 54,22% | 56,30% |
| 3º quarto | 53,98% | 56,35% |
| 4º quarto | 54,83% | 55,73% |
| 1º tempo | 58,94% | 59,45% |
| 2º tempo | 56,77% | 58,32% |
| Jogo | 61,04% | 61,24% |

O 1º quarto piorou no acerto de lado, embora o erro em pontos tenha caído em todos os períodos (jogo: 14,09 para 13,92).
Palpites com chance de 60% ou mais: 3.174 com 66,5% de acerto no v2; 5.309 com 65,6% no v3.

## Limites

- A linha usada é a média da liga, não a da casa de apostas. A linha da casa já embute a força das equipes e é mais difícil de vencer: estes percentuais **não** representam acerto em apostas reais.
- As odds da temporada atual não são liberadas no plano gratuito, então ainda não há prova de vantagem contra o mercado.
- Com 10 ou mais jogos por equipe a melhora ainda não é conclusiva (239 jogos, t = 1,02).
- O período de prova já foi visto. Uma próxima versão precisa de jogos posteriores a 27/12/2026.
