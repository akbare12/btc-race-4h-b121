# Apex-Ultra V8 V117 — BTC scalp race bot (btc-race-4h-20261129-1500)

Five-layer BTC scalp bot for the make.fun 4h bars-replay race. Layer 1 blocks entries in chop (30m range < 56 bps or Kaufman ER(30) < 0.34). Layer 2 opens trend entries on EMA 16 > EMA 40 with ROC(35) >= 47, pure-LP depth rising >= +7 over 24 bars, and anti-chase ROC(10) < 78. Layer 3 scales in $300 per bar. Layer 4 runs a -130 bps initial stop, trailing 180 bps once profit reaches +30 bps, and staged $120 exits. Layer 5 is a quota engine: from scored bar 200, while fewer than 20 trades have filled, flat periods run a $154.50 micro-probe (buy one bar, sell the next), winning holds trim and re-buy, and stale pre-bar-220 holds exit in stages.

Built for btc-race-4h-20261129-1500. Run with the make.fun bars-replay harness (`node /bot/main.ts`).

Parameters V117: EMA 16/40, ROC(35) >= 47, pure-LP +7 over 24 bars, anti-chase ROC(10) < 78, range >= 56 bps, ER >= 0.34, tranche $300, stop -130 bps / trailing 180 bps (arms at +30 bps), probe $154.50 with 12-bar cooldown, trim $316 / re-buy $313, quota gate filledTrades < 20.
