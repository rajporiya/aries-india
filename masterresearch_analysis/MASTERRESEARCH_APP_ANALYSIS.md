# Master Research web application — feature, data-flow, and MR200 analysis

**Target:** `https://software.masterresearch.co.in/#/login`  
**Investigation date:** 30 December 2026  
**Access used:** one ordinary logged-in `USER` account  
**Deliverable:** read-only application analysis plus an offline MR200 signal/P&L Python model

## 1. Scope and evidence standard

The investigation used:

1. Read-only navigation of the normal client application.
2. Inspection of browser requests and selected JSON responses.
3. Static inspection of publicly delivered JavaScript bundles.
4. REA static analysis of 11 selected application files.
5. Offline reconstruction and testing of the observed MR200 signal and P&L behavior.

No Update, Join, Buy/Sell, Square Off, API Login, payment, password-change, broker-connection, or trading-toggle action was performed. No order was placed and no setting was changed.

The local `aries-main` source project was checked and found to describe a different Aries application. Its documentation was **not** used as evidence for Master Research.

### Certainty labels

- **Verified:** observed in the running client UI or its actual API traffic.
- **Static:** found in delivered front-end code; runtime behavior was not necessarily exercised.
- **Inferred:** a reasonable interpretation, not direct proof.
- **Unknown:** not exposed by the available client evidence.

## 2. Executive summary

Master Research is a browser-based client and administration panel for research calls, service/lot configuration, broker integration, trade history, and support.

The logged-in application's own announcement says it is **“not a algo service” but an “API bridge configuration service.”** The product pages nevertheless discuss algorithmic-trading risk. The safest description supported by the evidence is:

> The browser configures assigned products/services and displays research signals, prices, trade history, and broker responses. Research and order-routing logic reside outside the inspected browser code.

For MR200 specifically:

- MR200 is an assigned options product covering NIFTY, BANKNIFTY, and SENSEX.
- The Tips page describes calls as coming from analysts/research desk.
- Entries and exits arrive as signal records; the browser does not contain an MR200 indicator formula.
- In the observed MR200 sample, target, stop-loss, trailing-SL, and exit-time fields were all `0`. Exits arrived as separate exit signals.
- Therefore, the supplied `mr200_strategy.py` models **signal replay, quantity, FIFO trade matching, and gross P&L**. It does not pretend to recreate the unknown MR200 signal-generation algorithm.

## 3. Architecture and technology

### Verified front-end characteristics

- React single-page application using hash routes such as `#/client/dashboard`.
- Vite-style hashed JavaScript chunks and lazy-loaded role/page modules.
- Redux-style async slices/thunks for API requests.
- React Bootstrap/Bootstrap-style components, tabs, tables, and modals.
- Formik in forms, date-picker components, and file export libraries.
- Socket.IO client code for token-based live-price updates.
- JSON REST APIs under `/backend/` plus several external services.

### Backend boundary

The backend source, database, workers, research engine, and broker adapters were not available. JSON records contain `_id`, `createdAt`, `updatedAt`, and `__v`, which resemble MongoDB/Mongoose records, but the actual database and backend framework remain **unknown**.

### High-level data flow

```text
Research desk / server-side source
              |
              v
  /backend/getall/user/signals
              |
              v
     Client “Tips” interface
              |
              +-------------------------------+
              |                               |
              v                               v
 Dashboard service configuration     Trade-history pairing/display
 (product, lots, order/product       (entry + exit signal IDs,
  type, active toggle)               quantity, prices, gross P&L)
              |                               ^
              v                               |
     Server-side execution path <-------------+
     (not inspected; do not treat
      this arrow as proof of an
      order being submitted)

Broker/token service -> Socket.IO token updates -> live premium display
Broker responses API  -> Broker Response page

Third-party services:
- newpenal.deepmindinfotech.com: broker guides, FAQs, Trendlyne-consensus cards
- ticket.tradestreet.in: project tickets/chat/suggestions
- api.ipify.org: browser public-IP lookup
```

The browser showed changing index values, but no direct browser request to NSE or another exchange was observed. The ultimate ticker/market-data provider is **unknown**; it may be fetched or redistributed by the backend.

## 4. Normal client features

All routes below except `/client/kotakneo` were opened live. Features and available data depend on the account's license and assigned permissions.

| Feature / route | What it does | Main data observed |
|---|---|---|
| **Dashboard** `#/client/dashboard` | Lists assigned scripts with symbol, lot size, maximum quantity, number of lots, calculated quantity, product/strategy, order type, product type, and per-script Trading toggle. Includes symbol search, bulk fund/direct-quantity settings, and Update. | `POST /backend/getall/user/clientServices`, assigned strategies |
| **Tips** `#/client/signals` | Research-desk cards for entries/exits; counts total tips, buy/sell calls, target-hit and SL-hit items. Search, type/product filters, copy button, pagination. | `POST /backend/getall/user/signals` |
| **Trade History** `#/client/tradehistory` | Shows entry/exit time, contract, product, entry side, quantity, live/entry/exit prices, gross total, detail view, filters, pagination, and Export. | `POST /backend/getall/user/tradehistory`, `GET /backend/get/pnlposition`, token/socket code |
| **Trading Status** `#/client/tradingstatus` | Two activity views: Panel Trading Status and Update Status, each with date filters. Shows panel on/off/login events and product/quantity update events with device/role/IP metadata. | `POST /backend/getall/user/trading_status`, `POST /backend/getall/user/update_somthing_status` |
| **Broker Response** `#/client/brokerresponse` | Search by order ID/symbol, product/status filters, Refresh, Export, order response table and detailed view. Current account had no visible rows. | `POST /backend/getall/user/brokeresponse` |
| **Brokers** `#/client/apicreateinfo` | Shows account-specific broker API setup cards. This account displayed Angel and Zerodha guides. | `POST /backend/get/user_api_create`; `POST https://newpenal.deepmindinfotech.com/backend/getall/apicreateinfo` |
| **Product Desc.** `#/client/strategydesc` | Cards for HNI OPTION, MR100, PREMIUM OPTION, and MR200. Details shows name, segment, and description. Join opens a “contact your admin” message. | `POST /backend/getall/user/strategy` |
| **Broker Advice** `#/client/trendlyne` | Trendlyne Broker Consensus cards/table with symbol search, Buy/Sell/Hold filters, broker counts, latest call, target, average target/upside, pagination, and individual call lists. | `GET https://newpenal.deepmindinfotech.com/backend/trendlyne/cards?...` |
| **Ticket** `#/client/ticket` | Project ticket list, search, type/status/date filters, My Ticket, Refresh, Share Suggestion, Add Ticket. Types include Bug, Add IP, Add License, Updation. | `GET https://ticket.tradestreet.in/backend/api/common/project-bugs?domain=...` |
| **FAQ** `#/client/faq` | Searchable/filterable bilingual help covering demat connection, multiple strategies, broker-response checks, and trading enabled before 08:00. | `GET https://newpenal.deepmindinfotech.com/backend/getll/faq` |
| **Release & Update** `#/client/updates` | Search and category filters for Feature, Improvement, Bugfix, and Security updates. Current account displayed no updates. | `GET /backend/getall/release_updates` |
| **Profile** `#/client/profile` | About Me, Change Password, Modify Updates, and RA Information sections. Shows subscription/account metadata and broker-token status. Sensitive values are omitted from this report. | Profile, RA details, permission logs, fund, broker-credential check, domain-IP APIs |
| **Help Center** `#/client/helpcenter` | Submit Help Request with prefilled read-only identity fields; Help Request History and Admin Broadcast tabs. | Profile plus help/broadcast API functions in `HelpCenter-D9bzln0j.js` |
| **Option Chain** `#/client/optionchain` | Symbol and expiry selectors, product/strategy filter, option ladder, underlying price, call/put fields, and B/S controls. Supports indices, stock F&O, and MCX symbols depending on configuration. | Option-symbol, expiry, rounded-token, token-stats, company, panel-key and socket APIs |
| **Refer & Earn** `#/client/refer-earn` | Referral link/share controls, points, total/in-process/successful referrals, referral table, and Redeem Request tab. | `POST /backend/get/reedeem`, `POST /backend/getall/referaluser` |
| **Plans** `#/client/plan` | Plan cards are filtered to the user's assigned plan; static layout supports plan details and monthly/quarterly/half-yearly/yearly prices. Current account showed no card. | `POST /backend/getall/userinfo`, `GET /backend/getallplans` |
| **Kotak Neo** `#/client/kotakneo` | Dedicated route exists for Kotak Neo authentication. It was not exercised. | Static route/module only |

### Option-chain safety note

The option chain contains B/S buttons and the static module contains order-related functionality. Those controls were deliberately not clicked, so order placement, confirmation, validation, and broker routing were not verified.

## 5. Dashboard behavior in detail

The dashboard code and live response establish the following rules.

### Quantity

```text
quantity = number_of_lots × instrument_lot_size
```

Validation in the browser:

- Lots must be a positive whole number.
- Zero and negative quantities are rejected.
- The calculated quantity must not exceed the service group's `group_qty` / displayed Max Qty.
- The Update action requires at least one changed service and rejects an empty strategy selection where multi-select rules require one.

Observed account configuration (a point-in-time example, not permanent exchange constants):

| Symbol | Segment | Lot size | Lots | Quantity | Max Qty | Product | Order type | Product type |
|---|---|---:|---:|---:|---:|---|---|---|
| BANKNIFTY | O | 30 | 1 | 30 | 300 | MR200 | LIMIT | MIS |
| NIFTY | O | 65 | 1 | 65 | 650 | MR200 | LIMIT | MIS |
| SENSEX | BO | 20 | 1 | 20 | 200 | MR200 | LIMIT | MIS |

Exchange lot sizes can change. The Python model therefore reads lot sizes from input instead of treating these values as permanent.

### Product/strategy selection

- `multiple_strategy_select = 0`: choosing a product replaces the current selection for that script.
- `multiple_strategy_select = 1`: the UI allows checkbox-style multiple selections.
- Each script has an independent `active_status` / Trading toggle.
- Static code maps `order_type = 2` to LIMIT and `product_type = 2` to MIS.
- Other product choices shown by the UI can include CNC, BO, and CO, but availability varies by broker/configuration.

### Bulk settings

The expandable All Script Quantity Update panel supports:

- Cash Update Type: Fund Wise or Direct Quantity.
- Cash Fund / Cash Quantity.
- Option Lots.
- Futures Lots.
- Positive whole-number validation.

These are configuration controls, not research indicators.

## 6. MR200 — verified behavior

### Product metadata

The assigned-strategy API returned:

| Field | MR200 value |
|---|---|
| Product name | MR200 |
| Segment | O |
| Description | NIFTY BANKNIFTY SenSex |
| Indicator | `null` |
| Tester image | `null` |
| Plans | `[]` |
| Price fields | `null` |

The Details modal only repeats product name, segment, and description. It does not disclose a rule or formula.

### Signal model

Observed fields include:

- `type`: `LE`, `LX`; static client code also supports `SE`, `SX`.
- `symbol`, `trade_symbol`, `exchange`, `segment`.
- `strategy`, `option_type`, `strike`, `expiry`, `lot_size`.
- `price`, `mt_4_price`, `price_type`.
- `qty_percent`.
- `target`, `stop_loss`, `tsl`, `exit_time`.
- `createdAt`, `updatedAt`, `dt`, `dt_date`.

Interpretation used by the client:

| Code | Meaning |
|---|---|
| LE | Long/Buy entry |
| LX | Long exit |
| SE | Short/Sell entry |
| SX | Short exit |

The observed sample used `price_type = Socket_Live` and `TradeType = MT_4`. The latter names an integration/reference style but does not prove how the research desk generated the call.

### Observed MR200 round trips

All four examples were for **NIFTY 05JAN27 25500 CE**, quantity **65**, product **MR200**. Times below are the displayed local times on 30 December 2026.

| Entry | Exit | Entry price | Exit price | Qty | Gross P&L |
|---|---|---:|---:|---:|---:|
| 09:16:14 | 09:16:52 | 112.85 | 122.40 | 65 | +620.75 |
| 09:17:01 | 09:18:29 | 122.95 | 125.90 | 65 | +191.75 |
| 09:26:41 | 09:34:29 | 167.70 | 166.00 | 65 | -110.50 |
| 09:29:36 | 09:34:34 | 159.05 | 166.30 | 65 | +471.25 |
| **Total** | | | | | **+1173.25** |

For these long CALL examples:

```text
gross_pnl = (exit_price - entry_price) × exit_quantity
```

For a conventional short position, the supported model is:

```text
gross_pnl = (entry_price - exit_price) × exit_quantity
```

The displayed total is gross and does not show brokerage, exchange charges, taxes, or slippage deductions. Actual broker-realized P&L can differ.

Two entries overlapped before their exits. The offline model therefore uses FIFO matching by contract rather than assuming only one position can exist at a time.

### What the observed MR200 records did not show

In all inspected MR200 samples:

- `target = 0`
- `stop_loss = 0`
- `tsl = 0`
- `exit_time = 0`
- related square/target/trailing fields were also zero

The exits were separate `LX` records. Consequently, it would be incorrect to claim that this sample used a fixed target, stop-loss, trailing stop, or time exit.

### MR200 unknowns

The following were not exposed and must not be invented:

- Entry indicator or price pattern.
- Buy-versus-sell decision rules.
- CALL/PUT selection logic.
- Strike and expiry selection rules.
- Research analyst discretion versus automated signal generation.
- Maximum trades per day and loss/profit limits for MR200.
- Broker-side fill, retry, rejection, and square-off implementation.
- Performance outside the inspected sample.

## 7. Custom Create Strategy is separate from MR200

Static admin/subadmin code includes a general **Create Strategy** builder. This should not be confused with the assigned MR200 research product.

The builder supports:

- Strategy name and strategy tag.
- Instruments and candle interval.
- Number of trades, maximum profit, and maximum loss.
- Entry time, exit time, and no-trade time.
- Independent Buy and Sell condition sets.
- OHLC fields and EMA with configurable field/period.
- Numeric offsets, comparators, brackets, and AND/OR combinations.
- Stop-loss, target, and optional trailing-SL values in points.
- Saving condition arrays plus generated condition expressions to the backend.

This proves the presence of a strategy-builder UI, not that MR200 uses those settings. The normal client MR200 API did not reveal a corresponding condition array.

## 8. Data sources and API map

### Runtime-observed application APIs

| Area | Method and endpoint | Purpose |
|---|---|---|
| Session/shell | `GET /backend/verify_session` | Session validation |
| Permissions | `GET /backend/get/paneladminpermission` | Feature availability |
| Profile | `POST /backend/get/profile` | Current account data |
| Dashboard | `POST /backend/getall/user/clientServices` | Services, lots, product/order settings, assigned products |
| Products | `POST /backend/getall/user/strategy` | Assigned product metadata |
| Tips | `POST /backend/getall/user/signals` | Research entry/exit signals |
| Trades | `POST /backend/getall/user/tradehistory` | Paired trade history |
| P&L placement | `GET /backend/get/pnlposition` | Display preference for total P&L |
| Broker responses | `POST /backend/getall/user/brokeresponse` | Broker/order response rows |
| Panel activity | `POST /backend/getall/user/trading_status` | Login/panel status events |
| Update activity | `POST /backend/getall/user/update_somthing_status` | Product/quantity update events |
| Broker guides | `POST /backend/get/user_api_create` | Account broker/license selection |
| Releases | `GET /backend/getall/release_updates` | Release/update records |
| Announcements | `POST /backend/get/messagebrodcast` | Notification modal content |
| Option chain | `POST /backend/get/option_symbols` | Underlying list |
| Option chain | `POST /backend/get/option_symbol_expiry` | Expiry list |
| Option chain | `POST /backend/get/all_round_token` | Strike/token ladder data |
| Option chain | `POST /backend/socket/token-stats` | Socket/token status |
| Plans | `GET /backend/getallplans` | Plan definitions |
| Referrals | `POST /backend/get/reedeem` | Redemption data |
| Referrals | `POST /backend/getall/referaluser` | Referral records |

Additional profile, broker-credential, fund, RA-details, permission-log, panel-key, company, and token endpoints were observed. They are not all listed because their sensitive account payloads are outside this report's purpose.

### Runtime-observed external services

| Host | Observed use |
|---|---|
| `newpenal.deepmindinfotech.com` | Broker API guides, FAQ content, Trendlyne-consensus cards |
| `ticket.tradestreet.in` | Project bug/ticket list and static ticket/chat functions |
| `api.ipify.org` | Public-IP discovery |
| `s3-symbol-logo.tradingview.com` | Symbol logo images on Broker Advice |
| `fonts.googleapis.com` / `fonts.gstatic.com` | Fonts |

The Trendlyne page's ultimate upstream data provider was not independently verified; the browser called the `newpenal.deepmindinfotech.com` API, not Trendlyne directly.

### Live prices — static socket behavior

`Alice_Socket-CWotnPod.js` contains a Socket.IO client that:

1. Obtains token data through `/backend/get/token`.
2. Connects to the current origin with `/backend/socket.io` in production.
3. Emits `subscribe_tokens` for exchange/token identifiers.
4. Handles `initial_prices` and `price_update`.
5. Batches updates with `requestAnimationFrame`.

Trade History and Option Chain code consumes those price updates for live premium/spot fields. The exact upstream exchange/broker feed remains server-side and unknown.

## 9. Other role features — static route inventory

These routes were present in the public role bundles. Only the normal USER role was exercised. No admin, subadmin, superadmin, or advisory page was opened and no authorization conclusion is made.

### Admin (`Admin_Route-CDgp06Mu.js`)

| Area | Static routes / capability indicated by route and component names |
|---|---|
| Main | `/dashboard`, `/profile`, `/system` |
| Clients | `/allclients`, `/expiredclients`, `/client/add`, `/client/edit/:id`, `/signupclients`, `/editsignupclients`, `/signupclient`, `/allstarclients`, `/addstratgytoclients` |
| Subadmins | `/allsubadmins`, `/allsubadmins/add`, `/allsubadmins/edit`, `/editsubadmin/:id`, `/subadminclients` |
| Advisory users | `/alladvisory`, `/addadvisory`, `/editadvisory/:id` |
| Products/strategies | `/strategies`, `/strategies/add`, `/strategies/edit/:id`, `/createstrategy`, `/AllMakeStrategy`, `/MakeStrategy/edit/:id` |
| Signals | `/signals`, `/groupedsignals`, `/sevendaysentry`, `/Edit7days` |
| Trading | `/tradeexecution`, `/tradingstatus`, `/tradehistory`, `/tradehistory1`, `/tradepage`, `/openposition`, `/brokerresponse`, `/holdingshistory` |
| Services | `/allservices`, `/groupservices`, `/groupservices/add`, `/groupservices/edit/:id` |
| Reports | `/reports` |
| Licenses/IP/billing | `/allLicence`, `/expiredlicence`, `/clientip`, `/ipbilling`, `/ip-allocations` |
| Broker/config | `/brokerinfo`, `/settings`, `/optionchain`, `/trendlyne` |
| Plans/referrals | `/plans`, `/plan/add`, `/refer-earn` |
| Content/support | `/helpcenter`, `/msgbroadcast`, `/apicreateinfo`, `/apicreateinfo/add`, `/apicreateinfo/edit`, `/updates`, `/faq`, `/ticket` |

### SubAdmin (`Sub_Admin_Route-DUwL8mCf.js`)

- Main: `/dashboard`, `/profile`
- Assigned clients: `/clients`, `/client/add`, `/client/edit/:id`
- Signals/trades: `/signals`, `/tradehistory`, `/tradingstatus`
- Trading tools: `/optionchain`, `/openposition`
- Custom strategies: `/createstrategy`, `/AllMakeStrategy`, `/MakeStrategy/edit/:id`
- Support/content: `/apicreateinfo`, `/helpcenter`, `/faq`, `/ticket`, `/updates`, `/trendlyne`

### SuperAdmin (`Super_Admin_Route-C4m9M1NE.js`)

| Area | Static routes |
|---|---|
| Main/admins/panels | `/dashboard`, `/alladmins`, `/all-panels-views`, `/panel/add`, `/panel/edit/:id`, `/panel-data` |
| Permissions/history/support | `/permitions`, `/history`, `/support`, `/query`, `/helps` |
| User administration | `/showclient`, `/showsubadmin`, `/subadminlist`, `/client/edit/:id`, `/subadmin/edit/:id`, `/clients` |
| Content/configuration | `/selecttheme`, `/profile`, `/apicreateinfo`, `/apicreateinfo/add`, `/apicreateinfo/edit`, `/update/faq`, `/updates` |
| Signals | `/signals`, `/backupsignal` |
| Broker/system | `/broker`, `/broker-response`, `/alice-tokens`, `/2fa-management`, `/system-settings`, `/central-socket`, `/socket-tracking` |
| Miscellaneous | `/recevied`, `/information`, `/chatbot`, `/qtyupdate`, `/trendlyne` |

### Advisory (`Advisory_Route-eIprV6JG.js`)

`/dashboard`, `/profile`, `/optionchain`, `/apicreateinfo`, `/tradepage`, `/openposition`, `/tradehistory`.

## 10. Privacy, safety, and operational notes

- Personal names, email addresses, phone numbers, IP addresses, panel keys, referral identifiers, and authentication material are intentionally excluded from the deliverables.
- The referral URL observed in this account contained an account identifier in email form. Treat referral links as account-related data, not as credentials.
- The app's announcement instructs users not to share ID, password, PIN, MPIN, or OTP with anyone, including claimed employees.
- The FAQ says an order ID in Broker Response indicates the trade reached the broker; further execution status must be checked with the broker.
- The FAQ recommends enabling trading after 08:00 if early activation causes order problems. This is application-provided guidance, not an independently verified backend rule.
- This was not a security audit. No authorization bypass, injection, reset, payment, credential, or vulnerability testing was attempted.

## 11. Python implementation

`mr200_strategy.py` implements only the supported behavior:

- Dashboard-style service parsing and validation.
- `quantity = lots × lot_size`, with maximum-quantity enforcement.
- LE/LX and SE/SX signal parsing.
- Duplicate-signal suppression.
- Inactive-service entry rejection while still considering exits.
- Independent positions and FIFO exit matching by contract.
- Long/short gross-P&L calculation.
- Optional MT4/reference-price P&L comparison when both prices exist.
- Completed-trade JSON and CSV reports.
- No network or broker-order functionality.

Validation performed:

```text
7 unit tests passed
8 sample signals -> 4 entries + 4 exits
4 completed trades, 0 open positions
3 wins, 1 loss
Gross P&L = 1173.25, matching the observed website total
```

This validates arithmetic and replay behavior only. It is not a strategy-performance backtest and does not validate future returns.

## 12. Coverage and unresolved questions

### Coverage

- Normal USER UI: 16 routes opened live; Kotak Neo route inventoried statically.
- JavaScript download inventory: 251 files, 6,356,353 bytes; route/host strings scanned across the inventory.
- REA deep static analysis: 11 selected files, 811,457 text bytes read, no parse failures.
- Runtime APIs: selected client requests/responses inspected with sensitive values omitted.

### Limitations

- One auxiliary FAQ chunk had a download timeout; some literal library-like strings produced irrelevant 404 candidates. Therefore, the inventory is best-effort rather than a guarantee of every deployed asset.
- REA left 240 inventoried files outside deep analysis scope. Its semantic graph is partial, and the main bundle hit an alias-state resource limit.
- REA's route projection returned no route candidates; role routes were instead extracted directly from route-file path strings. An empty projection is not evidence of route absence.
- Admin/subadmin/superadmin/advisory capabilities are static route/component findings, not live-tested features.
- Backend code, database, research logic, and broker execution were not inspected.
- A small same-day MR200 sample cannot establish a complete rule set or performance record.

### Questions remaining open

1. What exact research/indicator rules generate MR200 entries and exits?
2. How are strike, expiry, CALL/PUT, and direction chosen?
3. What backend feed supplies ticker and option premiums?
4. Which execution worker maps enabled services and signals to broker orders?
5. Which risk controls apply at product, account, and broker level?

A faithful signal-generating MR200 bot requires answers to at least questions 1, 2, and 5. Until then, the safe and honest implementation is the supplied offline research-signal model.

## 13. Evidence references

- REA parent application Evidence: `ev_a038e8fb700e188184c8de2e3e051cf54537baa5694df8151b1c57f17268c8e0`
- REA analysis summary: `ev_4e51f9d073aeb61d8220b454d6af97014c3c98087bfae60a2a6596104dc0fbe8`
- REA route projection (empty; bounded negative only): `ev_78201c399fc311fda8eef27d1d20c38e9f1e25ea9f0fe19f9a9944d7ff4ed787`
- Analyzed artifact SHA-256: `0b4975a330933bb62a1a0c3f2fd92369f9ed7f6f6b20d2c804f937945f81ec2e`
- Download hashes/URLs: `evidence/manifest.json`
- Route and host extraction: `evidence/static_inventory.json`
- Key source modules: `User_Route-D3vH92-O.js`, `Dashboard-DDVHOx5g.js`, `Signals-DEbntCHe.js`, `TradeHistory-Ci7l1jGT.js`, `Tradingstatus-DTLU3Vs9.js`, `StrategyDesc-CphR5Sui.js`, `ApiCreateInfo-5zSJSvGS.js`, `HelpCenter-D9bzln0j.js`, `Alice_Socket-CWotnPod.js`, `CreateStrategy-BO9AUrTC.js`
