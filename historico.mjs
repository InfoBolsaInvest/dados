// Ibovespa, IFIX, dólar e histórico pro gráfico.
//   site/mercado.json          { atualizadoEm, ibov, ifix, dolar: [valor, var %] | null }        (toda rodada)
//   site/historico/TICKER.json [[data, abertura, máxima, mínima, fechamento], ...]               (uma vez por dia)
// Ibovespa e histórico vêm do Yahoo (grátis, sem chave). A brapi (token em BRAPI_TOKEN) ficou só pro IFIX de agora:
// o histórico de 250 ativos por ela estourava o limite de 15.000 consultas por mês e parou tudo em 29/11/2026.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cotacao, espera, grafico, velas } from './yahoo-base.mjs';

const diaBR = (d) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);

const TOKEN = process.env.BRAPI_TOKEN;
const QUANTOS = 250; // ativos com histórico (os mais negociados)
const SEMPRE = ['PETR4', 'VALE3', 'ITUB4', 'BBAS3', 'BBDC4', 'ABEV3', 'SANB11', 'WEGE3', 'BBSE3', 'ITSA4', 'TAEE11', 'EGIE3',
  'MXRF11', 'HGLG11', 'XPML11', 'KNRI11', 'BTLG11', 'VISC11', 'KNCA11', 'SNAG11', 'RZTR11', 'CPTS11', 'CPTR11'];

// uma tentativa só: sem a brapi, o IFIX sai do arquivo da B3
async function brapi(caminho) {
  if (!TOKEN) return null;
  const sep = caminho.includes('?') ? '&' : '?';
  const r = await fetch(`https://brapi.dev/api/${caminho}${sep}token=${TOKEN}`).catch(() => null);
  if (r?.ok) return r.json();
  console.log(`brapi ${caminho.split('?')[0]}: ${r?.status || 'sem resposta'}`);
  return null;
}

// ---------- Ibovespa, IFIX e dólar (toda rodada) ----------
// o dólar vem da AwesomeAPI (grátis, sem chave): o plano grátis da brapi não tem moedas
async function dolar() {
  try {
    const r = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL', { headers: { 'user-agent': 'Mozilla/5.0 (InfoBolsa dados)' } });
    if (!r.ok) throw new Error(String(r.status));
    const d = (await r.json()).USDBRL;
    return [Number(d.bid), Math.round(Number(d.pctChange || 0) * 100) / 100];
  } catch (e) {
    console.log(`dólar AwesomeAPI: ${e.message}`);
  }
  return cotacao('BRL=X'); // reserva: o dólar do Yahoo
}
const indice = (j) => { const x = j?.results?.[0]; return x ? [x.regularMarketPrice, Math.round((x.regularMarketChangePercent || 0) * 100) / 100] : null; };
// IFIX sem a brapi: o fechamento do último pregão, do arquivo da B3 (ifix.mjs) que volta do cache
function ifixDaB3() {
  try {
    const h = JSON.parse(readFileSync('site/historico/IFIX.json', 'utf8'));
    const [a, b] = [h[h.length - 2]?.[4], h[h.length - 1]?.[4]];
    return a > 0 && b > 0 ? [b, Math.round((b / a - 1) * 10000) / 100] : null;
  } catch { return null; }
}
const [ib, ifx, us] = await Promise.all([cotacao('^BVSP'), brapi('quote/IFIX'), dolar()]);
mkdirSync('site/historico', { recursive: true });
const mercado = { atualizadoEm: new Date().toISOString(), ibov: ib, ifix: indice(ifx) || ifixDaB3(), dolar: us };
if (!mercado.ibov) console.log('o Ibovespa não veio do Yahoo nesta rodada');
writeFileSync('site/mercado.json', JSON.stringify(mercado));

// ---------- histórico (uma vez por dia, na primeira rodada depois das 18h30) ----------
// os arquivos de ontem voltam do cache do GitHub; indice.json diz de que dia eles são
const agora = new Date();
const minutosBR = ((agora.getUTCHours() + 21) % 24) * 60 + agora.getUTCMinutes();
const ultimo = existsSync('site/historico/indice.json') ? JSON.parse(readFileSync('site/historico/indice.json', 'utf8')).atualizadoEm : '';
// feito hoje depois do fechamento (a rodada forçada de tarde deixaria a vela do dia pela metade)
const minutosDe = (d) => ((d.getUTCHours() + 21) % 24) * 60 + d.getUTCMinutes();
const jaFeito = ultimo && diaBR(new Date(ultimo)) === diaBR(agora) && minutosDe(new Date(ultimo)) >= 18 * 60 + 30;
const forcar = process.env.HISTORICO === '1' || !ultimo;
if (!forcar && (jaFeito || minutosBR < 18 * 60 + 30)) { console.log('ok: Ibovespa e dólar'); process.exit(0); }

const cat = JSON.parse(readFileSync('site/catalogo.json', 'utf8')).a;
// os mais negociados em reais (volume em ações vezes o preço): ação barata com muito volume não toma o lugar de ETF e BDR
const cot = existsSync('site/cotacoes.json') ? JSON.parse(readFileSync('site/cotacoes.json', 'utf8')).q : {};
const emReais = (tk) => (cat[tk][4] || 0) * (cot[tk]?.[0] || 0);
const porVolume = Object.keys(cat).sort((a, b) => emReais(b) - emReais(a));
// o histórico do IFIX vem da B3 (ifix.mjs)
const lista = [...new Set(['^BVSP', ...SEMPRE.filter((t) => cat[t]), ...porVolume])].slice(0, QUANTOS + 2);

let feitos = 0;
for (const tk of lista) {
  const v = velas(await grafico(tk === '^BVSP' ? tk : `${tk}.SA`, '3mo', '1d'));
  if (v.length) {
    writeFileSync(`site/historico/${tk === '^BVSP' ? 'IBOV' : tk}.json`, JSON.stringify(v));
    feitos++;
  }
  await espera(300); // sem pressa com o Yahoo
}
// veio pouca coisa (Yahoo fora do ar): não marca o dia como feito, a próxima rodada tenta de novo
if (feitos < lista.length / 2) { console.log(`histórico: só ${feitos} de ${lista.length}, tento na próxima rodada`); process.exit(0); }
writeFileSync('.historico-novo', '1');
writeFileSync('site/historico/indice.json', JSON.stringify({ atualizadoEm: new Date().toISOString(), tickers: lista.map((t) => (t === '^BVSP' ? 'IBOV' : t)) }));
console.log(`ok: Ibovespa, dólar e histórico de ${feitos} ativos`);
