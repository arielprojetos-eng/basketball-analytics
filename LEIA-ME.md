# Basketball Analytics

Painel de pontuação por quarto (médias, Over, projeções e modo Ao vivo), com coleta automática na nuvem.

## Como funciona

- **Coletor** (`collector/`, Python): roda no GitHub Actions em ciclo contínuo (cada execução fica até 5h40 no ar e a seguinte assume), sem depender do notebook. Coleta completa com backtest a cada 6 h e placares ao vivo a cada 20 a 25 min quando há jogo em andamento. Usa duas fontes, cada uma com sua cota:
  - **API-Sports** (`collector/apisports.py`, chave da API-Football): uma chamada por data traz todos os jogos do dia com os quartos. Busca ontem, hoje e amanhã; no plano pago, também volta no tempo, um dia por chamada.
  - **Basketball API** (`collector/main.py`, basketballapi.net): uma chamada por jogo para obter os quartos.
  - As duas gravam no mesmo formato. Uma liga presente nas duas aparece duas vezes no painel, identificada pela fonte.
- **Banco**: Firestore. Coleções `teams` (últimos 60 jogos de cada equipe, com os quartos) e `meta` (índice, status, cota). `games` é interna do coletor.
- **Painel** (`public/`): página estática no Firebase Hosting. Lê só o Firestore, abre no celular.

## Limites do plano gratuito da API (conferidos na documentação oficial)

- 100 chamadas por dia e 10 por minuto. O coletor usa no máximo 92 por dia e 30 por execução.
- Os placares por quarto só vêm no detalhe de cada jogo (`/games/{id}`): **1 chamada por jogo**. Na prática, cerca de 70 a 80 jogos por dia.
- O plano gratuito promete resultados de ontem e hoje. O coletor tenta automaticamente buscar dias anteriores; se a API bloquear, a aba Cobertura mostra "bloqueado" e o histórico se forma dia a dia.
- Para chegar mais rápido aos 20 jogos, restrinja as ligas em `collector/config.json` (`only_competitions`, por palavra do nome, ex.: `["NBB", "EuroLeague", "ACB"]`). Ligas em `priority_competitions` são processadas primeiro.

## Modo Ao vivo

- O ciclo (`python -m collector.main run --only cycle --minutes 340`) decide a cada minuto se é hora de coletar. No plano gratuito ele reparte as chamadas que restam pelo resto do dia (20 a 25 min entre varreduras, nunca menos de 12) e não gasta nada quando não há jogo em andamento. No pago, 5 min.
- Cada varredura usa 1 chamada (2 de madrugada, em UTC, se ainda houver jogo de ontem por terminar) e grava na agenda os placares com os quartos parciais. O jogo que acabou de terminar já entra no histórico das equipes, sem esperar a coleta completa.
- Por que ciclo contínuo: o GitHub descarta a maior parte dos disparos frequentes. Em 12/2026, de 144 disparos pedidos por dia chegavam cerca de 9, com buracos de até 6 h.
- No painel, ao abrir um jogo em andamento, os quartos já encerrados são preenchidos sozinhos e as chances aparecem na hora: restante do jogo (ex.: 2º tempo após o intervalo), jogo inteiro, próximo quarto e chance de vitória. Dá para editar à mão.
- O ritmo do jogo pesa 10%, 20% e 30% após o 1º, 2º e 3º quartos (escolhido no backtest). Ligas em tempos (NCAA masculina) usam o 1º tempo.
- Com o app aberto, os placares são conferidos a cada 3 minutos.

## Odds de Over/Under (fase 1: coleta silenciosa)

- `collector/odds.py`, job "odds" do workflow: uma vez por dia (15:40 UTC), porque a API atualiza as odds uma vez por dia, de 1 a 7 dias antes do jogo.
- Uma chamada por liga traz todos os jogos próximos dela: 40 chamadas por dia no plano pago, nas ligas com mais jogos e mais prioridade nas próximas 36 h.
- **O plano gratuito não libera odds da temporada atual** (a API só permite 2022 a 2024 nele). Na primeira recusa o coletor anota o bloqueio e para de tentar; volta sozinho quando `apisports.plan` mudar para `"pro"`.
- Por jogo e período (quartos, tempos e jogo) guarda a linha de consenso entre as casas e a chance de Over sem a margem da casa, em `meta/odds` e no histórico `odds_hist/{data}`.
- O painel ainda não mostra nada. Depois de algumas semanas, o backtest vai comparar modelo e mercado nas linhas de fechamento; o alerta de "fora do padrão" só entra se o modelo mostrar vantagem real.

## Plano pago da API-Sports

1. Assine o plano no site da API-Sports. A chave costuma ser a mesma (Secret `APISPORTS_KEY`); se mudar, atualize o Secret.
2. Em `collector/config.json`, troque `"plan": "free"` por `"plan": "pro"` e confira `daily_call_limit` em `apisports.plans.pro` com a cota real do seu plano.
3. Pronto: o ciclo passa a atualizar os placares a cada 5 min.
   O repositório é público, então os minutos do Actions não têm limite. Se ele virar privado, o ciclo contínuo consumiria cerca de 43 mil min/mês, muito acima dos 2.000 grátis: nesse caso, leve o coletor para outro lugar (um servidor pequeno) antes de mudar.
4. No plano pago o histórico retroativo volta a andar, limitado a `backfill_days_per_run` dias por coleta completa para respeitar as 20 mil gravações/dia do Firestore.

## Testes

    python -m unittest collector.tests.test_collector collector.tests.test_apisports collector.tests.test_model
    npm test

## Pré-visualização sem Firebase

Abra o painel com `?demo` no final do endereço: usa dados fictícios, marcados na tela.

## Modelo, validação e backtest

Detalhes, números e evidências em `relatorio/` (RELATORIO_FINAL.md, 01 a 04).

- **Modelo v3** (em uso desde 27/12/2026, `relatorio/04_modelo_v3.md`): parte da média da liga e soma o desvio inteiro de cada equipe, medido no jogo inteiro e levado aos quartos e tempos na mesma proporção. Venceu o v2 em 13 de 14 dias de prova com jogos não usados no ajuste.

- **Modelo v2** (anterior, mantido para comparação e reversão): parte da média da liga no período e ajusta pelo histórico das equipes na proporção da amostra (com 4 jogos a equipe pesa 50%; com 20, 83%). A dispersão vem da liga, corrigida pelo que o backtest observou. Validado fora da amostra: erra 0,72 ponto a menos por quarto que o modelo original e tem chances calibradas (ECE de 1,9 p.p.).
- **Qualidade dos dados**: jogos da NCAA masculina chegam em tempos (Q1 = Q3 = 0) e entram só em tempos e jogo; jogos com quarto 0 x 0 são recusados; o mesmo jogo gravado pelas duas APIs conta uma vez só.
- **Backtest a cada 6 h** (`collector/backtest.py`): avalia o v3, o v2, o modelo original e a média da liga, jogo a jogo, só com jogos anteriores. O veredito conta jogos distintos (mínimo 300), não casos correlacionados. Resultado na aba Modelo.
- **Backtest completo local**: `python scripts/backtest_completo.py` (referências, variantes testadas, intervalos de confiança, pesos ao vivo).
- **Pace**: não implementado, porque exige posses de bola (box score), indisponíveis nos planos gratuitos.
- **Prorrogação**: os quartos e o tempo regulamentar nunca incluem prorrogação; só o período "Jogo com prorrogação" inclui.

## App no celular (PWA) e carregamento

- O painel é um app instalável: `manifest.webmanifest`, ícones em `public/icons/` e `sw.js` (guarda a casca do app para abrir na hora). Ao mudar arquivos do painel, aumente `VERSION` em `public/sw.js` para os aparelhos pegarem a versão nova.
- Os dados são lidos pela API REST do Firestore, sem o SDK do Firebase: uma requisição traz todos os documentos gerais. A última versão fica salva no aparelho (`localStorage`), então o app abre na hora e atualiza em segundo plano; sem internet, mostra os dados salvos.
- No iPhone: abra o site no Safari, toque em Compartilhar e em "Adicionar à Tela de Início". Se já existia um atalho antigo, apague-o antes.
