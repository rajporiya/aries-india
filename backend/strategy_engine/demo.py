# -*- coding: utf-8 -*-
"""
Run every strategy (all 42) on synthetic market data to prove each module works.

    python -m strategy_engine.demo              # from strategy-analysis/ folder
    python strategy_engine/demo.py              # or run this file directly

For each strategy it:
  1. instantiates the strategy with its default Config
  2. checks config.validate() (website rules mirrored)
  3. runs a synthetic trading day of ticks through strategy.on_tick(ctx)
  4. prints ENTER / EXIT / SHIFT intent counts, exit reasons and PnL
"""
from __future__ import annotations

import os
import sys

if __package__ in (None, ""):
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from strategy_engine import STRATEGIES, MarketContext, Candle, create_strategy, ChartingSignal
from strategy_engine.option_base import OptionStrategyBase


# ---------------------------------------------------------------------------
# Synthetic market data helpers
# ---------------------------------------------------------------------------
def _times(start_min=9 * 60 + 16, end_min=15 * 60 + 24, step_min=4, base_date="2026-12-16"):
    t = start_min
    while t <= end_min:
        h, m = divmod(t, 60)
        yield f"{base_date} {h:02d}:{m:02d}:00"
        t += step_min


def breakout_candles(n: int = 50, start: float = 25000.0) -> list[Candle]:
    """Accelerating uptrend with a strong final candle (triggers candle/dual breakout, MACD+DMI, momentum)."""
    candles: list[Candle] = []
    p = start
    for i in range(n - 1):
        o = p
        c = p + 6.0 + 0.55 * i
        hi = max(o, c) + 2.0
        lo = min(o, c) - 2.0
        candles.append(Candle(o, hi, lo, c, 1000 + i))
        p = c
    last_o = p
    last_c = p + 45.0
    candles.append(Candle(last_o, last_c + 3.0, last_o - 2.0, last_c, 2500))
    return candles


def engulfing_candles(n: int = 20, start: float = 25000.0) -> list[Candle]:
    """Mild uptrend ending with a Bullish Engulfing (red candle then larger green candle)."""
    candles: list[Candle] = []
    p = start
    for i in range(n):
        o = p
        c = p + 4.0
        candles.append(Candle(o, max(o, c) + 2.0, min(o, c) - 2.0, c, 1000))
        p = c
    # bearish candle
    o1 = p
    c1 = p - 12.0
    candles.append(Candle(o1, o1 + 2.0, c1 - 2.0, c1, 1500))
    # bullish engulfing candle
    o2 = c1 - 2.0
    c2 = o1 + 10.0
    candles.append(Candle(o2, c2 + 2.0, o2 - 2.0, c2, 2600))
    return candles


def make_premium_fn(spot_box: dict):
    """Synthetic option premium = intrinsic + time value (near expiry tag slightly cheaper)."""
    def fn(option: str, strike: float, tag=None) -> float:
        spot = spot_box["spot"]
        if option == "FUT":
            return round(spot, 2)
        intrinsic = max(spot - strike, 0.0) if option == "CE" else max(strike - spot, 0.0)
        tv = max(6.0, 42.0 - abs(spot - strike) * 0.07)
        if tag == "NEAR":
            tv *= 0.55
        elif tag == "FAR":
            tv *= 1.25
        return round(intrinsic + tv, 2)
    return fn


# ---------------------------------------------------------------------------
# Runner
# ---------------------------------------------------------------------------
def run_one(name: str):
    strat = create_strategy(name)
    errors = strat.validate()
    spot_box = {"spot": 25000.0}
    intents = []

    if issubclass(type(strat), OptionStrategyBase):
        # Option templates: enter at EntryTime, premium_fn synthetic chain
        start = 25000.0
        for i, now in enumerate(_times(step_min=3)):
            spot_box["spot"] = start + i * 11.0
            ctx = MarketContext(now=now, price=spot_box["spot"], premium_fn=make_premium_fn(spot_box), strike_step=50.0)
            intents += strat.on_tick(ctx)
    elif name == "CandlestickPattern":
        candles = engulfing_candles()
        for i, now in enumerate(_times(step_min=3)):
            price = 25096.0 + i * 6.0
            ctx = MarketContext(now=now, price=price, candles=candles)
            intents += strat.on_tick(ctx)
    elif name == "ChartingPattern":
        strat = create_strategy(name, pattern="Breakout")
        candles = breakout_candles(40)
        for i, now in enumerate(_times(step_min=3)):
            price = 25000.0 + i * 8.0
            ctx = MarketContext(now=now, price=price, candles=candles)
            intents += strat.on_tick(ctx)
    elif name == "ChartingPlatform":
        strat.feed_signal(ChartingSignal(
            tsymbol="NIFTY", strategy_tag="Breakout", ttype="BUY",
            entry_time="2026-12-16 09:20:00", entry_price=25000.0,
            sl=24940.0, target=25080.0, expiry_date="2026-12-24", option_type="CE",
            data_source="Option Chain",
        ))
        for i, now in enumerate(_times(step_min=3)):
            price = 25000.0 + i * 10.0
            ctx = MarketContext(now=now, price=price)
            intents += strat.on_tick(ctx)
    elif name == "Super MACD DMI":
        candles = breakout_candles(70)
        for i, now in enumerate(_times(step_min=3)):
            price = 25000.0 + i * 9.0
            ctx = MarketContext(now=now, price=price, candles=candles)
            intents += strat.on_tick(ctx)
    elif name in ("Jobbing", "MomentumPicker", "One_Minute_Tick_Strategy",
                  "Candle_Breakout_Strategy", "Dual_Breakout_Strategy", "Indicator"):
        candles = breakout_candles(60)
        for i, now in enumerate(_times(step_min=3)):
            price = 25000.0 + i * 9.0
            ctx = MarketContext(now=now, price=price, candles=candles)
            intents += strat.on_tick(ctx)
    else:
        # Scalping variants use the 25400 price zone
        for i, now in enumerate(_times(step_min=3)):
            price = 25410.0 + i * 9.0
            ctx = MarketContext(now=now, price=price)
            intents += strat.on_tick(ctx)

    enters = [x for x in intents if x.action.name == "ENTER"]
    exits = [x for x in intents if x.action.name == "EXIT"]
    reasons = sorted({x.reason for x in exits})
    pnl = round(sum(float(x.meta.get("pnl", 0.0)) for x in exits), 2)
    return {
        "name": name, "family": strat.FAMILY, "module": type(strat).__module__,
        "validation_errors": errors, "intents": len(intents), "enters": len(enters),
        "exits": len(exits), "reasons": reasons, "pnl": pnl,
    }


def main():
    results = []
    failed = []
    width = max(len(n) for n in STRATEGIES) + 2
    print(f"{'STRATEGY':<{width}} {'FAMILY':<26} {'IN':>3} {'OUT':>3}  {'REASONS':<24} PNL")
    print("-" * (width + 80))
    for name in STRATEGIES:
        try:
            r = run_one(name)
            results.append(r)
            flag = "OK" if (not r["validation_errors"] and r["enters"] >= 1 and r["exits"] >= 1) else "CHECK"
            if flag != "OK":
                failed.append(r)
            print(f"{name:<{width}} {r['family']:<26} {r['enters']:>3} {r['exits']:>3}  {','.join(r['reasons'])[:24]:<24} {r['pnl']:>9} {flag}")
            if r["validation_errors"]:
                print("    validation:", r["validation_errors"])
        except Exception as e:  # noqa: BLE001
            failed.append({"name": name, "error": repr(e)})
            print(f"{name:<{width}} ERROR: {e!r}")
    print("-" * (width + 80))
    print(f"TOTAL: {len(STRATEGIES)} strategies | passed: {len(results) - len([f for f in failed if 'error' not in f])} | check: {len(failed)}")
    if failed:
        for f in failed:
            print("  CHECK ->", f)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
