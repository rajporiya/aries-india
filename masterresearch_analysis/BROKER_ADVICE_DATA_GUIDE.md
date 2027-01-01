# Master Research — Broker Advice / Broker Consensus data guide

**Checked:** 30 December 2026  
**Related page:** `#/client/trendlyne` — displayed as **Broker Advice**, titled **Trendlyne Broker Consensus**

## 1. Do not confuse the two pages

| Page | Purpose | Data source |
|---|---|---|
| **Broker Advice** (`#/client/trendlyne`) | Stock research consensus: BUY / HOLD / SELL / ACCUMULATE across brokerage analysts | `GET https://newpenal.deepmindinfotech.com/backend/trendlyne/cards?limit=10000&search=` |
| **Broker Response** (`#/client/brokerresponse`) | The logged-in user's order responses from their broker | `POST /backend/getall/user/brokeresponse` |

The all-stock BUY/HOLD/SELL screen is **Broker Advice**, not Broker Response. Broker Response is an order/execution log.

## 2. What the Broker Advice page shows

- Total coverage observed: **489 stocks**.
- The page opens with the **BUY** filter selected, not ALL.
- Filters shown: **ALL / BUY / SELL / HOLD**.
- Search by symbol; the frontend waits 500 ms after typing and calls the API with the search value.
- Grid and table views.
- Each stock card shows:
  - Symbol and company name.
  - Consensus category (`BUY`, `HOLD`, `SELL`, `ACCUMULATE`, or null).
  - Number of analyst calls and contributing brokers.
  - Distribution: buy %, hold %, sell %, accumulate %.
  - Latest brokerage call, date, target and upside.
  - Average target and average buy upside.
  - "View all calls" list with date, time, broker, call, LTP/current price, target, price at recommendation, upside and change since recommendation.

## 3. Live response structure

Observed endpoint response:

```text
GET https://newpenal.deepmindinfotech.com/backend/trendlyne/cards?limit=10000&search=
Authorization: bearer token (frontend sends the logged-in token)
```

Response size observed: approximately **2.02 MB**, containing all 489 cards.

Top-level keys:

```json
{
  "status": true,
  "data": [],
  "counts": {
    "ALL": 489,
    "BUY": 398,
    "ACCUMULATE": 31,
    "HOLD": 53,
    "SELL": 7
  },
  "totalItems": 489,
  "totalPages": 1
}
```

Actual `category` values across the 489 cards:

| Category | Cards |
|---|---:|
| BUY | 385 |
| HOLD | 53 |
| ACCUMULATE | 31 |
| SELL | 7 |
| null / uncategorised | 13 |

The visible ALL/BUY/SELL/HOLD badge counts are computed in the browser by filtering `category`. The UI has no ACCUMULATE tab, so the visible tab badges do not necessarily add up to ALL. The API's own `counts.BUY` was 398, while 385 cards had `category = BUY`.

## 4. Fields in each stock card

```json
{
  "company_id": "...",
  "symbol": "DRREDDY",
  "company_name": "dr-reddy-s-laboratories-ltd",
  "logo": "image URL/data",
  "category": "BUY",
  "buy_percent": 20,
  "hold_percent": 0,
  "sell_percent": 20,
  "accumulate_percent": 60,
  "avg_target": 1283,
  "avg_buy_upside": 2.22,
  "recommendations": [
    {
      "date": "2026-12-27",
      "time": "20:12:43",
      "broker": "BOB Capital Markets Ltd.",
      "call": "Buy",
      "target": 1611,
      "current_price": 1358,
      "price_at_reco": 1358.5,
      "upside": 18.63,
      "upside_status": "",
      "change_at_reco": -0.04
    }
  ]
}
```

## 5. How BUY / HOLD / SELL is determined

Evidence from the response:

- `category`, percentages, targets, upside and recommendations all arrive **already prepared** from the backend.
- The frontend does not calculate the consensus rating; it only filters and displays it.
- `category` is not simply the largest of the four displayed percentages. Example: DRREDDY had `category = BUY` even though its percentages were buy 20%, accumulate 60%, hold 0%, sell 20%.
- Across the observed data the category matched the largest percentage bucket in most, but not all, cases.
- The API contains four rating buckets: BUY, ACCUMULATE, HOLD, SELL. The UI exposes only BUY, HOLD and SELL as tabs.

Therefore the exact proprietary consensus scoring formula is **not visible in the client**. It is produced upstream/by the backend and must not be reconstructed as a simple majority formula.

## 6. Where the data comes from

Observed chain:

```text
Brokerage research notes / analyst calls
                  |
                  v
 Trendlyne / upstream research data
                  |
                  v
 Master Research backend at newpenal.deepmindinfotech.com
 (endpoint named trendlyne/cards; client text refers to a scraper)
                  |
                  v
 Browser on software.masterresearch.co.in
                  |
                  v
 Broker Advice cards, filters and call-detail modal
```

Evidence:

- Page title: **Trendlyne Broker Consensus**.
- API path: `/backend/trendlyne/cards`.
- Recommendations contain broker names such as BOB Capital Markets, Axis Direct, Emkay and ICICI Securities.
- Empty-state/helper text in the frontend says: "Add stocks and trigger the scraper to populate recommendations."
- Admin static code includes a `trendlyne/company/add` API for adding a stock to coverage.
- The browser does **not** call Trendlyne directly; it calls the Master Research/newpenal backend.

It is reasonable to infer that Master Research collects or licenses the analyst-consensus data and serves a cached/processed copy. Whether the exact upstream collection is a licensed feed, scraping, or a hybrid is backend-only and **unknown**.

## 7. Freshness and reliability cautions

- The data is analyst consensus, not a live trading signal.
- Latest recommendation date in the observed dataset was **2026-12-27**, not the 30 December observation date.
- Historical recommendation dates ranged from 2010 to 2026, so old analyst calls can remain in a stock's history.
- `current_price`, targets and upside are as stored by the upstream/backend and may be stale relative to the live market.
- The number of calls and broker breakdown are derived from the stock's `recommendations` array.
- A BUY/HOLD/SELL consensus is not an instruction to buy for the logged-in user and is separate from Master Research's MR200/other trading signals.
- Before using it commercially, verify data licensing/redistribution rights and confirm freshness with the provider.

## 8. How to collect similar data for your own project

Possible legitimate approaches:

1. Obtain an authorized data feed/API from Trendlyne or another broker-research aggregator.
2. Collect publicly available brokerage reports under their terms and maintain your own normalized recommendation table.
3. If using the Master Research endpoint, use only an account/token authorized for that purpose and respect access/licensing restrictions.

Suggested normalized schema:

```text
stocks: company_id, symbol, company_name, logo_url, updated_at
consensus: company_id, category, buy_pct, accumulate_pct, hold_pct, sell_pct,
           avg_target, avg_buy_upside, source, fetched_at
recommendations: company_id, broker, call, recommendation_date, target,
                 price_at_reco, current_price, upside, change_since_reco,
                 source_reported_time, fetched_at
```

Always store the fetch timestamp separately from the recommendation date so users can see how old the advice is.
