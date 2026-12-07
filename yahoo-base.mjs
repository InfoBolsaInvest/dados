// Leitura do Yahoo Finanças (grátis, sem chave), usada por historico.mjs e yahoo.mjs
// Datas já saem como aaaa-mm-dd no fuso de cada bolsa: [data, abertura, máxima, mínima, fechamento]

const UA = { 'user-agent': 'Mozilla/5.0 (InfoBolsa dados)' };
export const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function grafico(simbolo, range, interval) {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=${range}&interval=${interval}`, { headers: UA });
      if (r.status === 404) return null;
      if (r.ok) return (await r.json())?.chart?.result?.[0] || null;
    } catch {}
    await espera(3000 * tentativa);
  }
  console.log(`yahoo ${simbolo} ${range}: falhou`);
  return null;
}

export function velas(res) {
  const t = res?.timestamp || [];
  const q = res?.indicators?.quote?.[0] || {};
  const off = (res?.meta?.gmtoffset || 0) * 1000;
  const out = [];
  t.forEach((s, i) => {
    const c = q.close?.[i];
    if (!(c > 0)) return;
    // + 12 h: a vela do dólar vem às 23h de Londres do dia anterior e a semanal da bolsa de fora no domingo
    const dia = new Date(s * 1000 + off + 12 * 3600 * 1000).toISOString().slice(0, 10);
    const r2 = (x) => Math.round((x || c) * 10000) / 10000;
    const v = [dia, r2(q.open?.[i]), r2(q.high?.[i]), r2(q.low?.[i]), r2(c)];
    if (out.length && out[out.length - 1][0] === dia) out[out.length - 1] = v; else out.push(v);
  });
  // ponto errado do Yahoo: uma vela sozinha muito longe das duas vizinhas, que estão perto uma da outra
  return out.filter((v, i) => {
    const a = out[i - 1], b = out[i + 1];
    if (!a || !b || Math.abs(b[4] / a[4] - 1) > 0.2) return true;
    return Math.abs(v[4] / a[4] - 1) < 0.5;
  });
}

// valor de agora e variação do dia: [valor, var %] ou null
export async function cotacao(simbolo) {
  const res = await grafico(simbolo, '5d', '1d');
  const v = velas(res);
  const preco = res?.meta?.regularMarketPrice;
  const ant = v.length >= 2 ? v[v.length - 2][4] : null;
  return preco > 0 && ant > 0 ? [preco, Math.round((preco / ant - 1) * 10000) / 100] : null;
}
