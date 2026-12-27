# Basketball Analytics — contexto para o Claude Code

Painel pessoal de estatísticas de basquete por quarto, para análise de Over/Under (totais por quarto, tempo e jogo).
Dono: Ariel Carvalho (Recife/PE). Responda sempre em português do Brasil, tom formal e direto, sem travessões.

## Arquitetura

- **Coleta (Python, `collector/`)**: roda no GitHub Actions (`.github/workflows/coletor.yml`). Jobs:
  `ciclo` (cron `7,22,37,52 * * * *`, `run --only cycle --minutes 340`): execução longa que decide a cada minuto o que fazer
  (`next_step`): coleta completa + backtest a cada 6 h; ao vivo quando há jogo em andamento. Um ciclo por vez (`concurrency`); o disparo
  seguinte espera na fila e assume. Motivo: o GitHub descarta a maior parte dos disparos frequentes (cerca de 9 de 144 por dia em 12/2026).
  O ao vivo atualiza `meta/agenda` (1 a 2 chamadas) e leva o jogo encerrado direto ao histórico, sem chamada extra (campo `ok` na agenda evita regravar).
  `coletar` e `aovivo`: só por disparo manual (modo `completa` ou `aovivo`).
  E `odds` (cron `40 15 * * *` e a cada push em `collector/odds.py`: `run --only odds`, que atualiza a agenda antes; se o plano recusar as odds, grava `blockedPlan` e não tenta de novo até o plano mudar).
  Antes de coletar, roda os testes; se algum falhar, a coleta é cancelada.
  - Plano da API-Sports em `collector/config.json` (`apisports.plan`: "free" ou "pro"; limites em `apisports.plans`).
    `live_adaptive` reparte a cota restante pelo resto do dia (gratuito: 20 a 25 min entre varreduras, mínimo 12; pago: 5).
    O repositório é público (minutos do Actions ilimitados); se virar privado, o ciclo contínuo não cabe nos minutos grátis.
  - `apisports.py`: API-Sports Basketball (`v1.basketball.api-sports.io`, header `x-apisports-key`). Busca ontem, hoje e amanhã (3 chamadas; `days_ahead`), grava jogos encerrados com quartos e a agenda do dia em `meta/agenda`. Plano gratuito: 100 chamadas/dia, sem datas antes de ontem (backfill fica "blocked").
  - `api.py` + `main.py`: Basketball API (`api.basketballapi.net/v1`, Bearer). Gratuito: 100/dia, 10/min, só ontem/hoje; quartos só em `/games/{id}`.
  - `store.py`: `FirestoreStore` (firebase-admin), `BufferedStore` (agrupa gravações para caber na cota grátis de 20 mil gravações/dia), `MemoryStore` (testes).
  - `model.py`: fórmulas do modelo (espelho exato de `public/js/stats.js`; mudou uma, mude a outra). Modelo original intacto (referência), v2 (anterior) e v3 (em uso).
  - `odds.py`: odds de Over/Under (fase 1, só grava; o painel ainda não mostra). A API atualiza odds 1 vez por dia, de 1 a 7 dias antes do jogo; 1 chamada por liga e temporada. Grava `meta/odds` e `odds_hist/{data}` (linha de consenso entre casas e chance de Over sem margem, por período q1..q4, h1, h2, total). O plano gratuito NÃO libera odds da temporada atual (só 2022 a 2024, conferido em 22/11/2026): as odds dependem do plano pago.
  - `walkforward.py`: motor walk-forward compartilhado (só jogos anteriores; jogos simultâneos não se enxergam; duplicatas entre fontes e jogos inválidos fora).
  - `backtest.py`: backtest a cada 6 h do v3 com o v2, o original e a média da liga lado a lado; grava `meta/backtest` e `meta/priors.v2` (`sdScale` é do v2, `sdScaleV3` do v3). `gate` é o vigia: fica em "alerta" se o v2 vencer o v3 com t < -2 nos últimos 14 dias. Veredito de calibração por ECE com mínimo de 300 JOGOS distintos (não casos).
- **Banco (Firestore, projeto `basketball-analytics-233f9`, região southamerica-east1)**
  - `teams/{id}`: `{id, name, n, updatedAt, games: [...]}` com até 60 jogos por equipe, do mais recente ao mais antigo. Cada jogo: `gid, date, sortKey, cid, cname, home, oppId, oppName, pts[4], oppPts[4], ot, oppOt`.
  - `meta/index` (competições e equipes), `meta/priors` (dispersão por liga), `meta/backtest`, `meta/agenda`, `meta/status*`, `meta/quota*`, `meta/backfill*`.
  - `odds_hist/{AAAA-MM-DD}`: retratos diários das odds por jogo (o último antes do jogo é o fechamento). Leitura pública.
  - IDs com prefixo `as_` vêm da API-Sports; os demais, da Basketball API (os mesmos times podem existir nas duas fontes com IDs diferentes).
  - Leitura de `teams` e `meta` é pública; gravação só pela conta de serviço.
- **Painel (`public/`)**: PWA estático no Firebase Hosting (https://basketball-analytics-233f9.web.app). Lê o Firestore por REST (`js/data.js`), cache em localStorage, service worker `sw.js` (suba `VERSION` a cada mudança no painel). Abas: Jogos, Confronto, Ao vivo (preenche os quartos sozinho pela agenda), Modelo (backtest), Dados. Tema claro, fonte Archivo (condensada nos números). Sem `priors.v2` no Firestore, cai no modelo original e avisa.
- **Publicação**: `.github/workflows/publicar.yml` (manual, `firebase deploy` hosting + firestore).

## Modelo em uso (v3, validado em relatorio/04_modelo_v3.md)

- Tudo do v2 abaixo, com três mudanças (`V3`: k_team = 6, k_comp = 6, k_sd = 40):
  1. o desvio de cada equipe entra inteiro (o v2 usava metade);
  2. o desvio é medido no jogo inteiro e levado aos quartos e tempos na proporção das médias da liga;
  3. o encolhimento é n/(n + 6), para a equipe e para a liga.
- Para propor um v4: escrever a ideia e o motivo antes, ajustar só no período de treino, contar todas as tentativas,
  exigir t > 3 e abrir a prova final uma única vez. O período de 14 a 27/12/2026 já foi usado como prova: não reutilizar.

## Modelo v2 (anterior, validado em relatorio/03_backtest.md)

- Qualidade: `shape()` classifica o placar em quartos, tempos (Q1 = Q3 = 0, NCAA masculina: vale só para tempos e jogo) ou inválido (quarto 0 x 0: fora de tudo).
- Média da liga no período, encolhida para a média global do mesmo gênero (k_comp = 3).
- Total = liga + metade da soma dos desvios das equipes, cada um encolhido por n/(n + 4) (k_team = 4). Mesma liga, até 20 jogos.
- Dispersão: desvio da liga encolhido para o agrupado (k_sd = 40), mais a incerteza das médias, vezes a escala aprendida no backtest (`sdScale`).
- Probabilidade de Over pela normal; linha central `floor(média) + 0,5`.
- Ao vivo: ritmo pesa 10/20/30% após Q1/Q2/Q3 (escolhido no backtest); ligas em tempos usam 20% após o 1º tempo. Chance de vitória pela dispersão do saldo da liga.
- Testados e rejeitados: recência, amostra por mando, correção de viés, vantagem de mando no total.
- O modelo original (projeção cruzada, K = 6) continua no código para comparação e reversão.

## Dados para análise

Rode `python scripts/exportar_dados.py` (só biblioteca padrão; nenhuma chave secreta necessária). Gera em `dados/`:
`teams.json`, `meta.json`, `jogos.csv` (um jogo por linha com os 4 quartos de cada lado, prorrogação e totais) e `RESUMO.txt`.
A pasta `dados/` está no `.gitignore`.

## Ícones

`python scripts/gerar_icones.py` (Pillow) gera `public/icons/`. Ao trocar ícones, suba o `?v=` em `index.html` e no manifest e o `VERSION` do `sw.js`.

## Análise e backtest local

- `python scripts/analise_dados.py` grava `relatorio/01_analise_dados.md`.
- `python scripts/backtest_completo.py` (cerca de 3 min) grava `relatorio/03_backtest.md` e `relatorio/backtest_resultados.json`: referências, original, v2, variantes, bootstrap e pesos ao vivo. Ajuste até 18/11/2026, teste depois.

## Testes

- Python: `python -m unittest collector.tests.test_collector collector.tests.test_apisports collector.tests.test_model`
- JavaScript: `npm test` (node, sem dependências)
- Os testes passam `today=` fixo; não use a data real do relógio dentro de funções testadas.

## Regras

- Nunca gravar chaves de API em arquivos. Elas ficam só nos Secrets do GitHub: `BASKETBALL_API_KEY`, `APISPORTS_KEY`, `FIREBASE_SERVICE_ACCOUNT`.
- Não alterar a matemática do modelo sem rodar o backtest e comparar o antes e o depois.
- Respeitar as cotas: 100 chamadas/dia em cada API e 20 mil gravações/dia no Firestore.
- O histórico só cresce dia a dia (os planos grátis não permitem buscar datas antigas).
