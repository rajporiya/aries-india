# Master Research analysis deliverables

This folder contains a read-only analysis of `https://software.masterresearch.co.in` and an **offline** MR200 research-signal replay/P&L model.

## Files

- `MASTERRESEARCH_APP_ANALYSIS.md` — feature map, data flow, API observations, role routes, MR200 findings, and limitations.
- `mr200_strategy.py` — standard-library-only offline Python implementation.
- `sample_mr200_signals.json` — anonymized observed sample with service settings and eight research signals.
- `sample_report.json` — generated full JSON replay report.
- `sample_trades.csv` — generated completed-trade table.
- `test_mr200_strategy.py` — seven unit tests.
- `evidence/` — static inventory and investigation evidence metadata.

## Run the Python model

Requires Python 3.10 or newer. No packages, account credentials, API keys, or internet connection are needed.

From this folder:

```bat
python mr200_strategy.py --demo
```

Replay the included JSON sample and write reports:

```bat
python mr200_strategy.py --input sample_mr200_signals.json --json-output sample_report.json --csv-output sample_trades.csv
```

Run tests:

```bat
python -m unittest -v
```

Expected sample summary:

- 8 signals: 4 entries and 4 exits
- 4 completed trades
- 3 wins, 1 loss
- Gross P&L: **1173.25**
- Open positions: 0
- Live orders: disabled

The result excludes brokerage, taxes, slippage, and other charges. It is a historical replay check, not a backtest of MR200's unknown signal-generation rules and not evidence of future returns.

## Use your own offline JSON export

The input must be an object with `services` and `signals` arrays:

```json
{
  "services": [
    {
      "symbol": "NIFTY",
      "exchange": "NFO",
      "segment": "O",
      "lot_size": 65,
      "max_qty": 650,
      "lots": 1,
      "product": "MR200",
      "order_type": "LIMIT",
      "product_type": "MIS",
      "active": true
    }
  ],
  "signals": [
    {
      "_id": "example-entry",
      "type": "LE",
      "symbol": "NIFTY",
      "trade_symbol": "NIFTY05JAN2725500CE",
      "price": "112.85",
      "qty_percent": "100",
      "strategy": "MR200",
      "createdAt": "2026-12-30T03:46:14.250Z"
    },
    {
      "_id": "example-exit",
      "type": "LX",
      "symbol": "NIFTY",
      "trade_symbol": "NIFTY05JAN2725500CE",
      "price": "122.40",
      "qty_percent": "100",
      "strategy": "MR200",
      "createdAt": "2026-12-30T03:46:53.002Z"
    }
  ]
}
```

The service parser also accepts the dashboard's nested `clientServices` item shape. The signal parser accepts the research-signal fields returned by `/backend/getall/user/signals`.

## Important boundary

MR200's actual entry/exit formula, indicator, strike-selection method, expiry-selection method, and research-desk rules were not exposed by the inspected client application. Therefore, `mr200_strategy.py` is a **signal-driven execution/P&L model**, not a claimed clone of those undisclosed rules.

The program has no network or broker-order code. Do not connect it to a live account without a separate review, explicit rules, current exchange lot sizes, risk controls, and paper testing.
