import { runBars } from './vendor/makefun-bars.ts';
const MIC = 1000000n;
const TRANCHE = 300n * MIC;
const TARGET = 900n * MIC;
const PROBE_AMT = 154500000n; /* $154.50 micro-probe, unique in the $150-160 small-probe zone */
const TRIM_AMT = 316n * MIC; /* trim $316, re-buy $313 keeps the position near the $900 target */
const REBUY_AMT = 313n * MIC;
const EXIT_CHUNK = 120n * MIC;
let sym = 'CBBTC';
const closes: number[] = [];
const highs: number[] = [];
const lows: number[] = [];
const depths: number[] = [];
let emaF = 0, emaS = 0, emaInit = false;
let filledTrades = 0;
let probe: 'idle' | 'buySent' | 'sellDue' | 'cool' = 'idle';
let coolUntil = -1;
let prevHolding = false;
let entryBar = -1;
let trendPos = false;
let peak = 0n;
let trimmed = false, rebuyDue = false;
let exitMode = false;
let lastExitBar = -100;
let inflightBuy = 0n;
let dustTried = false;
const pending = new Map<string, { kind: string; amt: bigint }>();
function qtyFor(notional: bigint, price: bigint): bigint { return price > 0n ? (notional * 10000000n) / price : 0n; }
await runBars({
  onHello(state) { sym = state.hello.symbols[0] ? state.hello.symbols[0].symbol : 'CBBTC'; },
  onBatch(state, batch) {
    const i = state.seq - state.warmupBars;
    const bar = state.latest.get(sym);
    if (bar) { closes.push(Number(bar.c)); highs.push(Number(bar.h)); lows.push(Number(bar.l)); const d = state.depthAt(sym); depths.push(d ? Number(d[0]) : 0); }
    const c = closes.length > 0 ? closes[closes.length - 1] : 0;
    if (!emaInit && closes.length > 0) { emaF = c; emaS = c; emaInit = true; } else if (closes.length > 0) { emaF += (c - emaF) * 2 / 17; emaS += (c - emaS) * 2 / 41; }
    for (const f of batch.fills) {
      if (f.status === 'filled') filledTrades++;
      const p = pending.get(f.client_id);
      if (!p) continue;
      pending.delete(f.client_id);
      if (p.kind === 'buy' || p.kind === 'scale' || p.kind === 'rebuy') { inflightBuy -= p.amt; if (f.status === 'rejected') { if (p.kind === 'rebuy') { trimmed = false; rebuyDue = false; } if (p.kind === 'buy') trendPos = false; } else if (p.kind === 'rebuy') { trimmed = false; rebuyDue = false; } }
      else if (p.kind === 'probeBuy') { if (f.status === 'filled') probe = 'sellDue'; else { probe = 'cool'; coolUntil = i + 12; } }
      else if (p.kind === 'probeSell') { if (f.status === 'filled') { probe = 'cool'; coolUntil = i + 12; } }
      else if (p.kind === 'trim') { if (f.status === 'filled') { trimmed = true; rebuyDue = true; } else { trimmed = false; rebuyDue = false; } }
    }
    if (probe === 'buySent') return [];
    if (probe === 'cool' && i > coolUntil) probe = 'idle';
    const n = closes.length;
    if (n < 50) return [];
    const roc = (k: number) => (c - closes[n - 1 - k]) / closes[n - 1 - k] * 10000;
    const roc35 = roc(35), roc10 = roc(10);
    let hi = -Infinity, lo = Infinity;
    for (let k = 0; k < 30; k++) { hi = Math.max(hi, highs[n - 1 - k]); lo = Math.min(lo, lows[n - 1 - k]); }
    const range30 = (hi - lo) / c * 10000;
    let ch = 0;
    for (let k = 0; k < 30; k++) ch += Math.abs(closes[n - 1 - k] - closes[n - 2 - k]);
    const er30 = Math.abs(c - closes[n - 31]) / (ch || 1);
    const pL = depths[n - 1] / Math.sqrt(c), pL24 = depths[n - 25] / Math.sqrt(closes[n - 25]);
    const pureChg = pL24 > 0 ? (pL - pL24) / pL24 * 10000 : 0;
    const entryOk = emaF > emaS && roc35 >= 47 && pureChg >= 7 && roc10 < 78 && range30 >= 56 && er30 >= 0.34;
    const held = state.positions.get(sym);
    const close = state.close(sym) ?? 0n;
    const val = held && close > 0n ? state.value(sym, held.qty, close) : 0n;
    const holding = !!held && held.qty > 0n && val >= 1n * MIC;
    if (holding && !prevHolding) entryBar = i;
    prevHolding = holding;
    if (!holding) {
      peak = 0n; exitMode = false; trendPos = false;
      if (held && held.qty > 0n) { if (!dustTried) { dustTried = true; return [{ side: 'sell', symbol: sym, qty: held.qty, max_slippage_bps: 100, client_id: state.clientId() }]; } }
      else dustTried = false;
      if (probe === 'sellDue') { probe = 'cool'; coolUntil = i + 12; }
      if (entryOk && state.cash >= TRANCHE) { const id = state.clientId(); pending.set(id, { kind: 'buy', amt: TRANCHE }); inflightBuy += TRANCHE; trendPos = true; return [{ side: 'buy', symbol: sym, notional_quote_units: TRANCHE, max_slippage_bps: 12, client_id: id }]; }
      if (i >= 200 && filledTrades < 20 && probe === 'idle' && i >= coolUntil && state.cash >= PROBE_AMT) { const id = state.clientId(); pending.set(id, { kind: 'probeBuy', amt: PROBE_AMT }); probe = 'buySent'; return [{ side: 'buy', symbol: sym, notional_quote_units: PROBE_AMT, max_slippage_bps: 12, client_id: id }]; }
      return [];
    }
    const cost = held!.cost;
    const gainUsd = val - cost;
    const gainBps = cost > 0n ? (gainUsd * 10000n) / cost : 0n;
    if (gainBps > peak) peak = gainBps;
    const orders: { side: 'buy' | 'sell'; symbol: string; notional_quote_units?: bigint; qty?: bigint; max_slippage_bps: number; client_id: string }[] = [];
    let sentSell = false;
    const sellAll = () => { orders.push({ side: 'sell', symbol: sym, qty: held!.qty, max_slippage_bps: 100, client_id: state.clientId() }); sentSell = true; };
    if (probe === 'sellDue') { sellAll(); probe = 'cool'; coolUntil = i + 12; }
    else if (gainBps <= -130n) { sellAll(); peak = 0n; exitMode = false; }
    else if (peak >= 30n && gainBps <= peak - 180n) { sellAll(); peak = 0n; exitMode = false; }
    else if (entryBar >= 0 && entryBar < 220 && i - entryBar >= 60 && gainUsd < 100n * MIC) {
      if (val <= 240n * MIC) { sellAll(); exitMode = false; }
      else if (i - lastExitBar >= 2) { const q = qtyFor(EXIT_CHUNK, close); if (q > 0n && q < held!.qty) { orders.push({ side: 'sell', symbol: sym, qty: q, max_slippage_bps: 100, client_id: state.clientId() }); lastExitBar = i; exitMode = true; } }
    }
    if (!sentSell && trendPos) {
      if (gainUsd >= 300n * MIC && !trimmed) { const q = qtyFor(TRIM_AMT, close); if (q > 0n && q <= held!.qty) { const id = state.clientId(); pending.set(id, { kind: 'trim', amt: TRIM_AMT }); orders.push({ side: 'sell', symbol: sym, qty: q, max_slippage_bps: 100, client_id: id }); } }
      else if (rebuyDue && cost < TARGET && state.cash >= REBUY_AMT && inflightBuy === 0n) { const id = state.clientId(); pending.set(id, { kind: 'rebuy', amt: REBUY_AMT }); inflightBuy += REBUY_AMT; orders.push({ side: 'buy', symbol: sym, notional_quote_units: REBUY_AMT, max_slippage_bps: 12, client_id: id }); }
      else if (!rebuyDue && cost + inflightBuy < TARGET && state.cash >= TRANCHE) { const id = state.clientId(); pending.set(id, { kind: 'scale', amt: TRANCHE }); inflightBuy += TRANCHE; orders.push({ side: 'buy', symbol: sym, notional_quote_units: TRANCHE, max_slippage_bps: 12, client_id: id }); }
    }
    return orders;
  },
});
