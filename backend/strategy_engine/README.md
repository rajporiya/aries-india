# strategy_engine

Runnable Python implementation of **all 42 strategies** found on `tools.ariesindiaresearch.com`.

**Each strategy = one `.py` file in `strategies/`, named EXACTLY like the strategy in the website / app (same as its PDF):**

- `strategies/BearCallSpread.py`
- `strategies/Multi_Conditional.py`
- `strategies/One Directional.py`
- `strategies/Super MACD DMI.py`
- `strategies/ChartingPlatform.py`

Inside every file `NAME = "<exact strategy name>"` and the class is registered under that exact name.

Pure standard library (Python 3.10+), no pip packages required. Copy this folder into your backend.

## Quick start

Some file names contain spaces, so do not `import` them by name ? use the registry with the exact strategy name:

```python
from strategy_engine import create_strategy, get_strategy, list_strategies, strategy_info, MarketContext

s = create_strategy("BearCallSpread")            # exact app strategy name

print(s.NAME, s.FAMILY, s.MAIN_STRATEGY)       # BearCallSpread Option Strategy Option Strategy

print(s.validate())                             # [] = valid (website rules mirrored)

print(s.config.to_payload())                    # exact API payload (Strategy / STG / ...)

ctx = MarketContext(now="2026-12-16 09:25:00", price=25000.0,

                    premium_fn=lambda opt, strike, tag: 120.0)

intents = s.on_tick(ctx)                        # ENTER / EXIT / SHIFT intents

for i in intents:
    print(i.action.value, i.side, i.qty, i.price, i.reason, i.meta)
```

Run the built-in demo / smoke test for every strategy:

```bash
cd strategy-analysis
python -m strategy_engine.demo
# TOTAL: 42 strategies | passed: 42 | check: 0
```

## Core API

| Object | File | Purpose |
|---|---|---|
| `MarketContext` | `core.py` | One tick/candle snapshot: `now`, `price`, `candles`, `option_prices` / `premium_fn`, `future_price`, `strike_step`, `premium(opt, strike, tag)` |
| `Candle` | `core.py` | OHLCV bar |
| `OrderIntent` | `core.py` | `action` (ENTER/EXIT/SHIFT), `side` (BUY/SELL), `qty`, `price`, `reason`, `meta` |
| `StrategyBase` | `base.py` | Generic lifecycle: day rollover, exits, TARGET/STOPLOSS, daily MAX_PROFIT/MAX_LOSS, TIME_EXIT, entry window & trade_count gating |
| `OptionStrategyBase` | `option_base.py` | Multi-leg option engine: leg resolution, basket entry/exit, risk handles (Future / Leg vice / Premium Addition / Cost to Cost), shifting re-center |
| `PayloadMixin` | `base.py` | `config.to_payload()` / `Config.from_payload(dict)` mapped to the exact website API field names |
| indicators | `core.py` | `ema`, `sma`, `rsi`, `macd`, `dmi`, `atr`, `bollinger`, `true_range` |
| `ChartingSignal` | `__init__.py` (from `strategies/ChartingPlatform.py`) | Signal dataclass + admin Signals filters |

## Strategy files (42) ? exact app name = file name

| # | Exact strategy name (= file name without .py) | Family | MainStrategy | Name field | Python file | Class |
|---|---|---|---|---|---|---|
| 1 | **BearCallSpread** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/BearCallSpread.py` | `BearCallSpreadStrategy` |
| 2 | **BearPutLadder** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/BearPutLadder.py` | `BearPutLadderStrategy` |
| 3 | **BearPutSpread** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/BearPutSpread.py` | `BearPutSpreadStrategy` |
| 4 | **BullCallLadder** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/BullCallLadder.py` | `BullCallLadderStrategy` |
| 5 | **BullCallSpread** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/BullCallSpread.py` | `BullCallSpreadStrategy` |
| 6 | **BullPutSpread** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/BullPutSpread.py` | `BullPutSpreadStrategy` |
| 7 | **CalendarSpreadCall** | Backtest Engine (options) | `Backtest` | `STG` | `strategy_engine/strategies/CalendarSpreadCall.py` | `CalendarSpreadCallStrategy` |
| 8 | **CalendarSpreadPut** | Backtest Engine (options) | `Backtest` | `STG` | `strategy_engine/strategies/CalendarSpreadPut.py` | `CalendarSpreadPutStrategy` |
| 9 | **CallRatioSpread** | Backtest Engine (options) | `Backtest` | `STG` | `strategy_engine/strategies/CallRatioSpread.py` | `CallRatioSpreadStrategy` |
| 10 | **Candle_Breakout_Strategy** | Golden / Indicator | `Indicator` | `Strategy` | `strategy_engine/strategies/Candle_Breakout_Strategy.py` | `CandleBreakoutStrategy` |
| 11 | **CandlestickPattern** | Pattern | `Pattern` | `Strategy` | `strategy_engine/strategies/CandlestickPattern.py` | `CandlestickPatternStrategy` |
| 12 | **ChartingPattern** | Pattern | `Pattern` | `Strategy` | `strategy_engine/strategies/ChartingPattern.py` | `ChartingPatternStrategy` |
| 13 | **ChartingPlatform** | ChartingPlatform | `ChartingPlatform` | `Strategy` | `strategy_engine/strategies/ChartingPlatform.py` | `ChartingPlatformStrategy` |
| 14 | **CoveredCall** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/CoveredCall.py` | `CoveredCallStrategy` |
| 15 | **CoveredPut** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/CoveredPut.py` | `CoveredPutStrategy` |
| 16 | **Dual_Breakout_Strategy** | Golden / Indicator | `Indicator` | `Strategy` | `strategy_engine/strategies/Dual_Breakout_Strategy.py` | `DualBreakoutStrategy` |
| 17 | **Fixed Price** | Scalping | `Scalping` | `Strategy` | `strategy_engine/strategies/Fixed Price.py` | `FixedPriceStrategy` |
| 18 | **Indicator** | Golden / Indicator | `Indicator` | `Strategy` | `strategy_engine/strategies/Indicator.py` | `IndicatorStrategy` |
| 19 | **Jobbing** | Golden / Indicator | `Golden Strategy` | `Strategy` | `strategy_engine/strategies/Jobbing.py` | `JobbingStrategy` |
| 20 | **LongCollar** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/LongCollar.py` | `LongCollarStrategy` |
| 21 | **LongFourLegStretegy** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/LongFourLegStretegy.py` | `LongFourLegStretegyStrategy` |
| 22 | **LongIronButterfly** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/LongIronButterfly.py` | `LongIronButterflyStrategy` |
| 23 | **LongIronCondor** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/LongIronCondor.py` | `LongIronCondorStrategy` |
| 24 | **LongShifting** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/LongShifting.py` | `LongShiftingStrategy` |
| 25 | **LongStraddle** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/LongStraddle.py` | `LongStraddleStrategy` |
| 26 | **LongStrangle** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/LongStrangle.py` | `LongStrangleStrategy` |
| 27 | **MomentumPicker** | Golden / Indicator | `Golden Strategy` | `Strategy` | `strategy_engine/strategies/MomentumPicker.py` | `MomentumPickerStrategy` |
| 28 | **Multi Directional** | Scalping | `Scalping` | `Strategy` | `strategy_engine/strategies/Multi Directional.py` | `MultiDirectionalStrategy` |
| 29 | **Multi_Conditional** | Scalping | `NewScalping` | `Strategy` | `strategy_engine/strategies/Multi_Conditional.py` | `MultiConditionalStrategy` |
| 30 | **One Directional** | Scalping | `Scalping` | `Strategy` | `strategy_engine/strategies/One Directional.py` | `OneDirectionalStrategy` |
| 31 | **One_Minute_Tick_Strategy** | Golden / Indicator | `Indicator` | `Strategy` | `strategy_engine/strategies/One_Minute_Tick_Strategy.py` | `OneMinuteTickStrategy` |
| 32 | **PutRatioSpread** | Backtest Engine (options) | `Backtest` | `STG` | `strategy_engine/strategies/PutRatioSpread.py` | `PutRatioSpreadStrategy` |
| 33 | **RatioCallSpread** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/RatioCallSpread.py` | `RatioCallSpreadStrategy` |
| 34 | **RatioPutSpread** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/RatioPutSpread.py` | `RatioPutSpreadStrategy` |
| 35 | **ShortCollar** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/ShortCollar.py` | `ShortCollarStrategy` |
| 36 | **ShortFourLegStretegy** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/ShortFourLegStretegy.py` | `ShortFourLegStretegyStrategy` |
| 37 | **ShortIronButterfly** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/ShortIronButterfly.py` | `ShortIronButterflyStrategy` |
| 38 | **ShortIronCondor** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/ShortIronCondor.py` | `ShortIronCondorStrategy` |
| 39 | **ShortShifting** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/ShortShifting.py` | `ShortShiftingStrategy` |
| 40 | **ShortStraddle** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/ShortStraddle.py` | `ShortStraddleStrategy` |
| 41 | **ShortStrangle** | Option Strategy | `Option Strategy` | `STG` | `strategy_engine/strategies/ShortStrangle.py` | `ShortStrangleStrategy` |
| 42 | **Super MACD DMI** | Golden / Indicator | `Golden Strategy` | `Strategy` | `strategy_engine/strategies/Super MACD DMI.py` | `SuperMACDDMIStrategy` |

## Families & counts

- **Option Strategy** (24): `BearCallSpread`, `BearPutLadder`, `BearPutSpread`, `BullCallLadder`, `BullCallSpread`, `BullPutSpread`, `CoveredCall`, `CoveredPut`, `LongCollar`, `LongFourLegStretegy`, `LongIronButterfly`, `LongIronCondor`, `LongShifting`, `LongStraddle`, `LongStrangle`, `RatioCallSpread`, `RatioPutSpread`, `ShortCollar`, `ShortFourLegStretegy`, `ShortIronButterfly`, `ShortIronCondor`, `ShortShifting`, `ShortStraddle`, `ShortStrangle`
- **Backtest Engine (options)** (4): `CalendarSpreadCall`, `CalendarSpreadPut`, `CallRatioSpread`, `PutRatioSpread`
- **Golden / Indicator** (7): `Candle_Breakout_Strategy`, `Dual_Breakout_Strategy`, `Indicator`, `Jobbing`, `MomentumPicker`, `One_Minute_Tick_Strategy`, `Super MACD DMI`
- **Pattern** (2): `CandlestickPattern`, `ChartingPattern`
- **ChartingPlatform** (1): `ChartingPlatform`
- **Scalping** (4): `Fixed Price`, `Multi Directional`, `Multi_Conditional`, `One Directional`

## What each strategy file contains

- `NAME` / `MAIN_STRATEGY` / `FAMILY` constants + docstring with the exact app name and behaviour
- `Config` dataclass with defaults + `API_FIELD_MAP` + `validate()` returning the website validation errors
- Strategy class (`<Name>Strategy`) with `entry_signal(ctx)` / `exit_reason(ctx, pos)` / `build_entries(ctx, sig)` as needed
- `create(**overrides)` factory; `Config.to_payload()` / `Config.from_payload()` API mapping

## Layout

```
strategy_engine/
  __init__.py          # loader + registry: STRATEGIES, create_strategy, get_strategy, list_strategies, strategy_info
  core.py              # MarketContext, Candle, OrderIntent, Position, indicators, time helpers
  base.py              # StrategyBase, PayloadMixin, trailing_exit_reason, validation helpers
  option_base.py       # OptionStrategyBase, OptionConfig, LegSpec
  demo.py              # runs all 42 strategies on synthetic data (smoke test)
  DEMO_OUTPUT.txt      # last smoke-test result
  README.md
  strategies/          # 42 .py files named EXACTLY like the strategies (run with ls to see them)
```

## Notes / boundaries

- Field names, defaults, validation rules, option legs, risk handles and risk presets come from the OBSERVED website bundle / live API (see `strategy-analysis/REPORT.md`).
- Signal math for built-in strategies (Super MACD DMI, Momentum Picker, One Minute Tick, Candle/Dual Breakout, chart patterns) is a standard-technical-analysis reconstruction ? labelled INFERRED in the PDFs; tune to your own engine.
- Option strike resolution: `ATM` = spot rounded to `strike_step`; `ATM+D`/`ATM-D` = `DepthofStrike` steps OTM; `ATM+DEEP`/`ATM-DEEP` = `DeepStrike` steps; four-leg uses midpoints of the 8 range fields; shifting re-centers strikes when `|price - anchor| >= shifting_point`.
- `premium_fn(option, strike, tag)` / `option_prices` supplies option premiums; plug your live option chain there.
- Server-side fills/slippage are out of scope; `on_tick` returns **intents** for your OMS/runner to execute (Mock or Live).
