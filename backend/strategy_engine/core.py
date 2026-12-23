# -*- coding: utf-8 -*-
"""
Core primitives shared by every strategy module.

- MarketContext: one snapshot of market state passed to strategy.on_tick(ctx)
- OrderIntent : an instruction returned by the strategy (ENTER / EXIT / SHIFT)
- StrategyState / Position: internal book-keeping of the strategy base class
- small technical-analysis helpers (EMA, SMA, RSI, MACD, DMI/ADX, ATR, Bollinger)

Pure standard library - safe to copy into any Python backend / worker.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Callable, Optional, Sequence


# ---------------------------------------------------------------------------
# Enums / dataclasses
# ---------------------------------------------------------------------------
class Side(str, Enum):
    BUY = "BUY"
    SELL = "SELL"


class Action(str, Enum):
    ENTER = "ENTER"
    EXIT = "EXIT"
    SHIFT = "SHIFT"          # roll / re-center legs (shifting templates)


@dataclass
class Candle:
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0
    time: str = ""


@dataclass
class OrderIntent:
    """What the runner / OMS should do on this tick."""
    action: Action
    side: Optional[Side] = None
    qty: float = 0.0
    price: float = 0.0
    reason: str = ""
    meta: dict = field(default_factory=dict)


@dataclass
class Position:
    side: Side
    entry: float
    qty: float
    lot_index: int = 0
    target: Optional[float] = None       # in config.ts_type units (Point / Percentage)
    stop: Optional[float] = None
    best: Optional[float] = None         # for trailing stop-loss
    meta: dict = field(default_factory=dict)


@dataclass
class StrategyState:
    positions: list[Position] = field(default_factory=list)
    entries_today: int = 0
    realized_pnl: float = 0.0
    day: str = ""
    last_signal: int = 0


@dataclass
class MarketContext:
    """Market snapshot for one on_tick call.

    now            : "YYYY-MM-DD HH:MM:SS"
    price          : underlying / future price, or the traded instrument LTP
                     (for pattern / golden / scalping strategies)
    candles        : closed candles (oldest -> newest) for candle-based strategies
    option_prices  : optional fixed map {(option, strike): premium} or
                     {(option, strike, tag): premium} where tag is "NEAR"/"FAR"
    premium_fn     : optional callable (option, strike, tag) -> premium used when
                     option_prices has no entry (handy for tests / live feed)
    future_price   : futures price (defaults to price)
    strike_step    : strike interval used to round ATM and OTM strikes
    """
    now: str = "2026-12-16 09:30:00"
    price: float = 0.0
    candles: list[Candle] = field(default_factory=list)
    option_prices: dict = field(default_factory=dict)
    premium_fn: Optional[Callable[[str, float, Optional[str]], float]] = None
    strike_step: float = 50.0
    future_price: Optional[float] = None

    def __post_init__(self):
        if self.future_price is None:
            self.future_price = self.price

    # ---- time helpers ----
    @property
    def date_str(self) -> str:
        return self.now[:10]

    @property
    def time_str(self) -> str:
        if len(self.now) >= 19:
            t = self.now[11:19]
        elif " " in self.now:
            t = self.now.split(" ")[-1]
        else:
            t = self.now
        parts = (t.split(":") + ["00", "00", "00"])[:3]
        return ":".join(p.zfill(2)[:2] for p in parts)

    @property
    def weekday(self) -> str:
        try:
            return datetime.strptime(self.now[:10], "%Y-%m-%d").strftime("%A")
        except Exception:
            return "Monday"

    # ---- option premium lookup ----
    def premium(self, option: str, strike: float, tag: Optional[str] = None) -> float:
        cands = []
        if tag is not None:
            cands += [(option, strike, tag), (option, float(strike), tag), (option, int(strike), tag)]
        cands += [(option, strike), (option, float(strike)), (option, int(strike))]
        for k in cands:
            if k in self.option_prices:
                return float(self.option_prices[k])
        if self.premium_fn is not None:
            return float(self.premium_fn(option, strike, tag))
        return 0.0


# ---------------------------------------------------------------------------
# Time / value helpers
# ---------------------------------------------------------------------------
def hms_to_seconds(t: str) -> int:
    parts = (str(t).split(":") + ["0", "0", "0"])[:3]
    return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(float(parts[2]))


def in_time_window(now_time: str, entry: str, exit_: str) -> bool:
    """entry <= now < exit (seconds)."""
    return hms_to_seconds(entry) <= hms_to_seconds(now_time) < hms_to_seconds(exit_)


def working_day_ok(weekday: str, working_days: Sequence[str]) -> bool:
    if not working_days:
        return True
    return weekday in list(working_days)


def move_value(entry: float, ltp: float, side, ts_type: str = "Point") -> float:
    """Favourable move of a position in Point or Percentage units."""
    side_val = side.value if isinstance(side, Side) else str(side).upper()
    diff = (ltp - entry) if side_val == "BUY" else (entry - ltp)
    if str(ts_type).lower().startswith(("perc", "pct")):
        return (diff / entry * 100.0) if entry else 0.0
    return diff


def round_to_step(price: float, step: float) -> float:
    if not step:
        return price
    return round(price / step) * step


# ---------------------------------------------------------------------------
# Indicators (standard formulas; pure stdlib)
# ---------------------------------------------------------------------------
def sma(values: Sequence[float], period: int) -> list[float]:
    if period <= 0 or len(values) < period:
        return []
    out = []
    s = sum(values[:period])
    out.append(s / period)
    for i in range(period, len(values)):
        s += values[i] - values[i - period]
        out.append(s / period)
    return out


def ema(values: Sequence[float], period: int) -> list[float]:
    if not values or period <= 0:
        return []
    k = 2.0 / (period + 1)
    out = [float(values[0])]
    for v in values[1:]:
        out.append(float(v) * k + out[-1] * (1 - k))
    return out


def rsi(closes: Sequence[float], period: int = 14) -> list[float]:
    if len(closes) <= period:
        return []
    gains, losses = [], []
    for i in range(1, len(closes)):
        ch = closes[i] - closes[i - 1]
        gains.append(max(ch, 0.0))
        losses.append(max(-ch, 0.0))
    avg_gain = sum(gains[:period]) / period
    avg_loss = sum(losses[:period]) / period
    out = []
    for i in range(period, len(gains) + 1):
        if i > period:
            avg_gain = (avg_gain * (period - 1) + gains[i - 1]) / period
            avg_loss = (avg_loss * (period - 1) + losses[i - 1]) / period
        rs = avg_gain / avg_loss if avg_loss else float("inf")
        out.append(100.0 - 100.0 / (1.0 + rs))
    return out


def true_range(high: float, low: float, prev_close: float) -> float:
    return max(high - low, abs(high - prev_close), abs(low - prev_close))


def atr(highs: Sequence[float], lows: Sequence[float], closes: Sequence[float], period: int = 14) -> list[float]:
    if len(closes) < 2:
        return []
    trs = [true_range(highs[i], lows[i], closes[i - 1]) for i in range(1, len(closes))]
    return ema(trs, period)


def macd(closes: Sequence[float], fast: int = 12, slow: int = 26, signal: int = 9):
    """Returns (macd_line, signal_line, histogram)."""
    if len(closes) < slow:
        return [], [], []
    ema_fast = ema(closes, fast)
    ema_slow = ema(closes, slow)
    macd_line = [f - s for f, s in zip(ema_fast[-len(ema_slow):], ema_slow)]
    signal_line = ema(macd_line, signal)
    hist = [m - s for m, s in zip(macd_line, signal_line)]
    return macd_line, signal_line, hist


def dmi(highs: Sequence[float], lows: Sequence[float], closes: Sequence[float], period: int = 14):
    """Returns (plus_di, minus_di, adx) lists."""
    n = len(closes)
    if n < period + 2:
        return [], [], []
    plus_dm, minus_dm, trs = [], [], []
    for i in range(1, n):
        up = highs[i] - highs[i - 1]
        dn = lows[i - 1] - lows[i]
        plus_dm.append(up if up > dn and up > 0 else 0.0)
        minus_dm.append(dn if dn > up and dn > 0 else 0.0)
        trs.append(true_range(highs[i], lows[i], closes[i - 1]))
    atr_v = ema(trs, period)
    pdi = [100.0 * p / a if a else 0.0 for p, a in zip(ema(plus_dm, period), atr_v)]
    mdi = [100.0 * m / a if a else 0.0 for m, a in zip(ema(minus_dm, period), atr_v)]
    dx = [abs(p - m) / (p + m) * 100.0 if (p + m) else 0.0 for p, m in zip(pdi, mdi)]
    adx_v = ema(dx, period)
    return pdi, mdi, adx_v


def bollinger(closes: Sequence[float], period: int = 20, std_mult: float = 2.0):
    """Returns (upper, middle, lower) lists aligned to the tail of closes."""
    if len(closes) < period:
        return [], [], []
    out_u, out_m, out_l = [], [], []
    for i in range(period - 1, len(closes)):
        window = closes[i - period + 1:i + 1]
        mean = sum(window) / period
        var = sum((x - mean) ** 2 for x in window) / period
        sd = var ** 0.5
        out_m.append(mean)
        out_u.append(mean + std_mult * sd)
        out_l.append(mean - std_mult * sd)
    return out_u, out_m, out_l
