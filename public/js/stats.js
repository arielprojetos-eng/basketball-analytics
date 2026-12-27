// Estatísticas do painel. Funções puras, sem acesso à rede, testáveis em Node.

export const PERIODS = [
  { key: "q1", label: "1º quarto" },
  { key: "q2", label: "2º quarto" },
  { key: "q3", label: "3º quarto" },
  { key: "q4", label: "4º quarto" },
  { key: "h1", label: "1º tempo" },
  { key: "h2", label: "2º tempo" },
  { key: "reg", label: "Tempo regulamentar" },
  { key: "total", label: "Jogo com prorrogação" },
];

const sum = (a) => a.reduce((s, x) => s + x, 0);

function base(p, ot, key) {
  switch (key) {
    case "q1": return p[0];
    case "q2": return p[1];
    case "q3": return p[2];
    case "q4": return p[3];
    case "h1": return p[0] + p[1];
    case "h2": return p[2] + p[3];
    case "reg": return sum(p.slice(0, 4));
    case "total": return sum(p.slice(0, 4)) + (ot || 0);
    default: throw new Error("período inválido: " + key);
  }
}

// side: "for" (marcados), "against" (sofridos) ou "sum" (total dos dois times no período)
export function value(entry, key, side) {
  const own = base(entry.pts, entry.ot, key);
  const opp = base(entry.oppPts, entry.oppOt, key);
  return side === "for" ? own : side === "against" ? opp : own + opp;
}

// Seleciona a amostra: filtra por competição e mando, ordena do mais recente e corta em n.
export function sample(entries, { n = 20, venue = "all", cid = null } = {}) {
  let rows = (entries || []).filter((e) => !cid || e.cid === cid);
  if (venue === "home") rows = rows.filter((e) => e.home);
  if (venue === "away") rows = rows.filter((e) => !e.home);
  rows = [...rows].sort((a, b) => (a.sortKey < b.sortKey ? 1 : -1));
  return rows.slice(0, n);
}

export const mean = (v) => (v.length ? sum(v) / v.length : null);

// Mesmos parâmetros de collector/model.py.
export const HALF_LIFE = 8;
export const SHRINK_K = 6;
export const DEFAULT_SD = { q1: 7.5, q2: 7.5, q3: 7.5, q4: 7.5, h1: 10.5, h2: 10.5, reg: 15, total: 15.5 };

// Média com peso maior para os jogos recentes (v do mais recente para o mais antigo).
export function wmean(v, recency) {
  if (!v.length) return null;
  const w = v.map((_, i) => (recency ? 0.5 ** (i / HALF_LIFE) : 1));
  return sum(v.map((x, i) => x * w[i])) / sum(w);
}

// Desvio padrão amostral (n-1). Com menos de 2 jogos não há dispersão calculável.
export function std(v) {
  if (v.length < 2) return null;
  const m = mean(v);
  return Math.sqrt(sum(v.map((x) => (x - m) ** 2)) / (v.length - 1));
}

// Percentual de jogos estritamente acima da linha. Linhas com .5 nunca empatam.
export function overPct(v, line) {
  if (!v.length) return null;
  return (v.filter((x) => x > line).length / v.length) * 100;
}

// rows devem vir do mais recente para o mais antigo (como sample() devolve).
export function summarize(rows, key, recency = false) {
  const f = rows.map((e) => value(e, key, "for"));
  const a = rows.map((e) => value(e, key, "against"));
  const t = rows.map((e) => value(e, key, "sum"));
  return {
    n: rows.length,
    forAvg: wmean(f, recency), againstAvg: wmean(a, recency), totalAvg: wmean(t, recency),
    totalStd: std(t), forStd: std(f),
    totalMin: t.length ? Math.min(...t) : null,
    totalMax: t.length ? Math.max(...t) : null,
    forSeries: f, againstSeries: a, totalSeries: t,
  };
}

// Linhas de meio ponto em torno da média combinada das duas equipes.
export function lineGrid(center, span = 3) {
  if (center == null) return [];
  const mid = Math.floor(center) + 0.5;
  return Array.from({ length: span * 2 + 1 }, (_, i) => mid - span + i);
}

// Duas projeções do total combinado:
//  somaOfensiva: média marcada de A + média marcada de B.
//  cruzada: média entre (ataque de A + defesa de B) e (ataque de B + defesa de A), por equipe.
export function projections(a, b) {
  if (!a.n || !b.n) return { somaOfensiva: null, cruzada: null, pontosA: null, pontosB: null };
  const pontosA = (a.forAvg + b.againstAvg) / 2;
  const pontosB = (b.forAvg + a.againstAvg) / 2;
  return { somaOfensiva: a.forAvg + b.forAvg, cruzada: pontosA + pontosB, pontosA, pontosB };
}

// ---------- Projeção ao vivo ----------

// Dispersão do total combinada das duas equipes, puxada para o padrão da liga quando há poucos jogos.
export function shrunkSd(A, B, prior) {
  const xs = [A, B].filter((x) => x.totalStd != null);
  if (!xs.length) return prior;
  const pooled2 = xs.reduce((s, x) => s + x.totalStd ** 2, 0) / xs.length;
  const dof = xs.reduce((s, x) => s + Math.max(x.n - 1, 0), 0);
  return Math.sqrt((dof * pooled2 + SHRINK_K * prior * prior) / (dof + SHRINK_K));
}

export const centralLine = (m) => Math.floor(m) + 0.5;

export function priorFor(priors, cid, key) {
  return priors?.comps?.[cid]?.[key] ?? priors?.global?.[key] ?? DEFAULT_SD[key];
}

// Função de distribuição acumulada da normal padrão (aproximação de Abramowitz e Stegun).
export function normCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

// Peso dado ao ritmo observado no jogo, conforme quantos quartos já foram jogados.
// A correlação entre o ritmo de um quarto e o dos seguintes é fraca, por isso o peso é baixo (ver README).
export const LIVE_WEIGHT = { 1: 0.2, 2: 0.3, 3: 0.4 };

// played: [{a, b}] com os quartos já encerrados, em ordem (1 a 3 quartos).
// Devolve null se faltar amostra em algum quarto necessário.
export function liveProjection(rowsA, rowsB, played, { recency = false, priors = null, cid = null } = {}) {
  const k = played.length;
  if (k < 1 || k > 3 || !rowsA.length || !rowsB.length) return null;
  const keys = ["q1", "q2", "q3", "q4"];
  const per = keys.map((key) => {
    const A = summarize(rowsA, key, recency), B = summarize(rowsB, key, recency);
    const pa = (A.forAvg + B.againstAvg) / 2;
    const pb = (B.forAvg + A.againstAvg) / 2;
    const sd = shrunkSd(A, B, priorFor(priors, cid, key));
    return { pa, pb, total: pa + pb, sd };
  });

  const observed = played.reduce((s, q) => s + q.a + q.b, 0);
  const expected = per.slice(0, k).reduce((s, q) => s + q.total, 0);
  const pace = observed / expected;
  const w = LIVE_WEIGHT[k];
  const mult = 1 + w * (pace - 1);

  const rest = per.slice(k).map((q, i) => ({
    quarter: k + i + 1, a: q.pa * mult, b: q.pb * mult, total: q.total * mult, sd: q.sd,
  }));
  const playedA = played.reduce((s, q) => s + q.a, 0);
  const playedB = played.reduce((s, q) => s + q.b, 0);
  const remTotal = rest.reduce((s, q) => s + q.total, 0);
  const sdRest = Math.sqrt(rest.reduce((s, q) => s + q.sd * q.sd, 0));
  return {
    pace, mult, weight: w, observed, expected, rest,
    pregameTotal: per.reduce((s, q) => s + q.total, 0),
    finalA: playedA + rest.reduce((s, q) => s + q.a, 0),
    finalB: playedB + rest.reduce((s, q) => s + q.b, 0),
    finalTotal: observed + remTotal,
    sdFinal: sdRest,           // incerteza só dos quartos restantes
    playedTotal: observed,
    nextQuarter: rest[0],
  };
}

// Probabilidade de o total superar a linha, com aproximação normal.
export function probOver(mean, sd, line) {
  if (!sd) return null;
  return (1 - normCdf((line - mean) / sd)) * 100;
}

// =====================================================================================
// Modelo v2 (espelho exato de collector/model.py). As funções originais acima continuam
// disponíveis como referência. Parâmetros escolhidos no backtest walk-forward
// (relatorio/03_backtest.md); não mude sem rodar o backtest de novo.
// =====================================================================================
export const V2 = { k_team: 4, k_comp: 3, k_sd: 40 };
export const LIVE_WEIGHT_V2 = { 1: 0.1, 2: 0.2, 3: 0.3 };
const QUARTER_KEYS = new Set(["q1", "q2", "q3", "q4"]);

// "quarters", "halves" (1º tempo no Q2 e 2º tempo no Q4, com Q1 = Q3 = 0) ou "invalid" (quarto 0 x 0).
export function shape(e) {
  const p = e?.pts || [], o = e?.oppPts || [];
  if (p.length < 4 || o.length < 4) return "invalid";
  const dead = [0, 1, 2, 3].map((i) => p[i] === 0 && o[i] === 0);
  if (!dead.some(Boolean)) return "quarters";
  if (dead[0] && !dead[1] && dead[2] && !dead[3]) return "halves";
  return "invalid";
}

export function usable(e, key) {
  const s = shape(e);
  return s === "quarters" || (s === "halves" && !QUARTER_KEYS.has(key));
}

export function isWomen(cname) {
  const low = ` ${String(cname || "").toLowerCase()} `;
  return ["women", " w ", " w(", "wcba", "wkbl", "wnba", "femenin", "feminin"].some((t) => low.includes(t));
}

// Estatísticas da liga no período a partir de meta/priors.v2 (gravado pelo backtest diário).
export function leagueInfo(priors, cid, cname, key) {
  const v = priors?.v2;
  if (!v) return null;
  const c = v.comps?.[cid]?.[key] || {};
  const g = isWomen(cname) ? "w" : "m";
  return {
    n: c.n || 0, mean: c.mean ?? null, sd: c.sd ?? null, home: c.home ?? null,
    gmean: v.gmean?.[g]?.[key] ?? v.gmean?.m?.[key], pooled: v.pooled?.[key] ?? DEFAULT_SD[key],
    msd: c.msd ?? v.msd?.[key] ?? null, scale: v.sdScale?.[key] ?? 1, scaleV3: v.sdScaleV3?.[key] ?? null,
  };
}

export function leagueMean(L, kComp) {
  const n = L.n || 0;
  const m = n ? L.mean : 0;
  return (n * m + kComp * L.gmean) / (n + kComp);
}

export function leagueSd(L, kSd) {
  const n = L.n || 0;
  const dof = Math.max(n - 1, 0);
  const v = (L.sd || 0) ** 2;
  return Math.sqrt((dof * v + kSd * L.pooled * L.pooled) / (dof + kSd));
}

// Projeção do total do período: média da liga + desvio de cada equipe encolhido por n/(n+K).
export function projectV2(rowsA, rowsB, key, L, params = {}, recency = false) {
  const p = { ...V2, ...params };
  const lm = leagueMean(L, p.k_comp);
  const s = leagueSd(L, p.k_sd);
  const ta = rowsA.filter((e) => usable(e, key)).map((e) => value(e, key, "sum"));
  const tb = rowsB.filter((e) => usable(e, key)).map((e) => value(e, key, "sum"));
  const na = ta.length, nb = tb.length, kt = p.k_team;
  const da = na ? wmean(ta, recency) - lm : 0;
  const db = nb ? wmean(tb, recency) - lm : 0;
  const sa = na / (na + kt), sb = nb / (nb + kt);
  const meanV = lm + 0.5 * (sa * da + sb * db);
  const nl = L.n || 0;
  const v = s * s * (1 + 1 / (nl + p.k_comp) + 0.25 * (1 / (na + kt) + 1 / (nb + kt)));
  // divisão entre os times: ataque de um contra a defesa do outro, com o mesmo encolhimento
  const fa = rowsA.filter((e) => usable(e, key)), fb = rowsB.filter((e) => usable(e, key));
  const avg = (rows, side) => (rows.length ? sum(rows.map((e) => value(e, key, side))) / rows.length : 0);
  const half = lm / 2;
  const offA = na ? avg(fa, "for") - half : 0, defA = na ? avg(fa, "against") - half : 0;
  const offB = nb ? avg(fb, "for") - half : 0, defB = nb ? avg(fb, "against") - half : 0;
  return {
    mean: meanV, sd: Math.sqrt(v) * (L.scale || 1), league: lm, leagueSd: s, nA: na, nB: nb, shrinkA: sa, shrinkB: sb,
    pointsA: half + 0.5 * (sa * offA + sb * defB), pointsB: half + 0.5 * (sb * offB + sa * defA),
  };
}

// Modelo v3 (em uso, espelho exato de project_v3 em collector/model.py). O desvio de cada equipe entra
// inteiro, e quartos e tempos usam o desvio medido no jogo inteiro. Ver relatorio/04_modelo_v3.md.
export const V3 = { k_team: 6, k_comp: 6, k_sd: 40 };

// L: dados da liga no período. R: dados da liga no tempo regulamentar ("reg").
export function projectV3(rowsA, rowsB, key, L, R, params = {}) {
  const p = { ...V3, ...params };
  const lm = leagueMean(L, p.k_comp), s = leagueSd(L, p.k_sd), kt = p.k_team;
  const whole = key === "reg" || key === "total";
  const baseKey = whole ? key : "reg";
  const baseLm = whole ? lm : leagueMean(R, p.k_comp);
  const ratio = whole ? 1 : lm / baseLm;
  const side = (rows) => {
    const use = rows.filter((e) => usable(e, baseKey)), n = use.length;
    if (!n) return { n: 0, w: 0, off: 0, def: 0 };
    const w = n / (n + kt), half = baseLm / 2;
    const avg = (sd) => sum(use.map((e) => value(e, baseKey, sd))) / n - half;
    return { n, w, off: w * avg("for") * ratio, def: w * avg("against") * ratio };
  };
  const A = side(rowsA), B = side(rowsB);
  const ka = rowsA.filter((e) => usable(e, key)).length, kb = rowsB.filter((e) => usable(e, key)).length;
  const v = s * s * (1 + 1 / ((L.n || 0) + p.k_comp) + 1 / (ka + kt) + 1 / (kb + kt));
  const pointsA = lm / 2 + A.off + B.def, pointsB = lm / 2 + B.off + A.def;
  return {
    mean: pointsA + pointsB, sd: Math.sqrt(v) * (L.scaleV3 || L.scale || 1), league: lm, leagueSd: s,
    nA: A.n, nB: B.n, shrinkA: A.w, shrinkB: B.w, pointsA, pointsB,
  };
}

// Chance de Over em fração (0 a 1).
export const pOver = (m, sd, line) => (sd ? 1 - normCdf((line - m) / sd) : null);

// Projeção ao vivo v2. quarters: 4 x {a, b, sd}; played: [{a, b}] (1 a 3 quartos encerrados).
// weight: peso do ritmo para ligas em tempos (2 períodos); padrão: LIVE_WEIGHT_V2 pelo nº de quartos.
export function liveV2(quarters, played, marginSd = null, weight = null) {
  const k = played.length;
  if (k < 1 || k > quarters.length - 1) return null;
  const obs = sum(played.map((q) => q.a + q.b));
  const exp = sum(quarters.slice(0, k).map((q) => q.a + q.b));
  const pace = exp ? obs / exp : 1;
  const w = weight ?? LIVE_WEIGHT_V2[k];
  const mult = 1 + w * (pace - 1);
  const rest = quarters.slice(k).map((q, i) => ({
    quarter: k + i + 1, a: q.a * mult, b: q.b * mult, total: (q.a + q.b) * mult, sd: q.sd,
  }));
  const pa = sum(played.map((q) => q.a)), pb = sum(played.map((q) => q.b));
  const ra = sum(rest.map((q) => q.a)), rb = sum(rest.map((q) => q.b));
  const sdRest = Math.sqrt(sum(rest.map((q) => q.sd * q.sd)));
  const msd = Math.sqrt(sum(rest.map((q) => (marginSd || q.sd) ** 2)));
  const margin = pa + ra - (pb + rb);
  return {
    pace, mult, weight: w, rest, restTotal: ra + rb, sdRest, playedA: pa, playedB: pb, playedTotal: obs,
    finalA: pa + ra, finalB: pb + rb, finalTotal: obs + ra + rb, margin,
    winA: msd ? normCdf(margin / msd) : null, nextQuarter: rest[0],
  };
}
