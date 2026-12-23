# -*- coding: utf-8 -*-
"""
Per-broker Demat / API connection guides + built-in PDF generator.

Pure Python standard library (no pip packages). Each broker has a structured
guide used both by the in-app "Broker Guide" modal and by a generated PDF:

    public/docs/brokers/<Broker_Label>_Demat_Connection_Guide.pdf

The PDFs are generated on server start (ensure_pdfs()) and served by
server.py at /backend/broker-guide/<BROKER>.pdf and /docs/brokers/<file>.pdf.
"""
from __future__ import annotations

import os
import re

GUIDES = {
    "ANGEL": {
        "name": "ANGEL", "label": "Angel One", "accent": "#0d9488",
        "docs": "https://smartapi.angelone.in/",
        "portal": "https://smartapi.angelone.in/",
        "adapter": "live",
        "summary": "Angel One SmartAPI uses your Client ID, an App API Key and your trading PIN + TOTP. "
                   "The panel logs in automatically, caches the JWT session and places orders through SmartAPI.",
        "credentials": ["Client ID (Angel One trading / login ID)",
                        "App API Key (from smartapi.angelone.in -> My Apps)",
                        "Trading PIN and TOTP secret (enter as PIN|BASE32_TOTP_SECRET)"],
        "token_validity": "JWT session is cached by the panel for ~8 hours and refreshed automatically with TOTP.",
        "steps": [
            ("Open the SmartAPI developer portal", "Go to https://smartapi.angelone.in/ and sign in with your Angel One trading account credentials."),
            ("Create an API application", "Open My Apps / Create App, give it a name such as 'Aries Algo', and paste your panel's personal Redirect URL into the Redirect URL field. Ask your Admin/SubAdmin for the Redirect URL (Clients page -> URL button) or use <your-panel>/backend/broker/callback/<username>."),
            ("Enable the required permissions", "Enable Trading API (order placement, positions, holdings) and any market-data permission you need. Save the app."),
            ("Copy your credentials", "Copy the App API Key (sometimes called API Key). Your Client ID is the Angel One client code you log in with."),
            ("Set up TOTP", "In the SmartAPI dashboard / Angel One authenticator setup, generate the TOTP secret (base32 text, not the 6-digit code). Keep it safe - the panel generates the current 6-digit TOTP on each login."),
            ("Fill Set API Key in the panel", "Click the key icon (Set API Key) in the top bar, choose Angel One, enter Client ID, App API Key and Password / TOTP as TRADING_PIN|BASE32_TOTP_SECRET. If TOTP is not enabled on your account, enter only your trading PIN."),
            ("Turn ON Live Trading", "Save, then switch the Live Trading toggle ON. The panel calls the SmartAPI login endpoint and verifies your account with getPosition."),
            ("Enable live order routing", "For strategy orders, open Admin -> Engine Worker and switch Live Order Routing ON (and route the client's scripts as Live Trade)."),
        ],
        "api_notes": ["Base URL: https://apiconnect.angelone.in",
                      "Login: POST /rest/auth/angelbroking/user/v1/loginByPassword (clientcode, password, totp)",
                      "Orders: POST /rest/secure/angelbroking/order/v1/placeOrder (symboltoken is required)",
                      "Positions: POST /rest/secure/angelbroking/order/v1/getPosition",
                      "Every order needs the correct symbol token; the panel reads it from the option chain / script metadata."],
        "troubleshooting": [
            ("Angel One login failed / invalid TOTP", "Check the trading PIN, the base32 TOTP secret (no spaces) and that your phone/server clock is accurate. Re-generate the TOTP secret in SmartAPI if needed."),
            ("Invalid API key / App not found", "Regenerate the App API Key in SmartAPI and make sure Trading API permission is enabled for the app."),
            ("Session expired", "Turn Live Trading OFF and ON again; the panel performs a fresh TOTP login."),
            ("Order rejected", "Check funds, symbol token, exchange segment, and whether Angel One requires your server's static IP to be whitelisted for API orders."),
        ],
        "links": [("Angel One SmartAPI portal", "https://smartapi.angelone.in/"),
                  ("SmartAPI documentation", "https://smartapi.angelone.in/docs")],
    },
    "ZERODHA": {
        "name": "ZERODHA", "label": "Zerodha Kite", "accent": "#387ed1",
        "docs": "https://developers.kite.trade/",
        "portal": "https://developers.kite.trade/apps",
        "adapter": "live",
        "summary": "Zerodha Kite Connect uses an API Key + API Secret from a paid Kite Connect app. A daily "
                   "access token is created after Kite login; the panel can exchange the request_token automatically "
                   "through your personal Redirect URL.",
        "credentials": ["User ID (Kite user ID)",
                        "API Key (Kite Connect app API key)",
                        "API Secret (Kite Connect app secret)",
                        "Access Token (created after Kite login; paste it OR use the Redirect URL to auto-save)"],
        "token_validity": "Access tokens expire every day around 6:00 AM IST. Repeat the Kite login each morning (or let the callback auto-save the new token).",
        "steps": [
            ("Subscribe to Kite Connect", "A Kite Connect subscription is required to create a live trading app. Subscribe from https://kite.trade/."),
            ("Create a Kite Connect app", "Open https://developers.kite.trade/apps and create an app. Copy the API Key and API Secret."),
            ("Set the Redirect URL", "Set the app Redirect URL to your personal panel URL (format: https://<your-panel>/<username> or https://<your-panel>/backend/broker/callback/<username>). Admin/SubAdmin can copy this exact URL from Clients -> URL button."),
            ("Save credentials in the panel", "Click Set API Key in the top bar, choose Zerodha Kite, enter User ID, API Key, API Secret and leave Access Token blank for now. Save."),
            ("Log in to Kite to authorise", "Open the Kite login URL: https://kite.trade/connect/login?api_key=<API_KEY>&v=3 . After login, Kite redirects to your Redirect URL with a request_token."),
            ("Automatic token exchange", "If the redirect lands on the panel callback URL with your username, the panel exchanges request_token + API Key + API Secret at POST https://api.kite.trade/session/token and saves the access token in Auth Key automatically."),
            ("Manual alternative", "If you have a request_token and prefer manual setup, exchange it using the checksum SHA-256(api_key + request_token + api_secret) at /session/token, or paste an existing access token into the Access Token field and Save."),
            ("Turn ON Live Trading", "Switch Live Trading ON. The panel verifies the token with GET /portfolio/positions."),
        ],
        "api_notes": ["Base URL: https://api.kite.trade",
                      "Login URL: https://kite.trade/connect/login?api_key=<API_KEY>&v=3",
                      "Token exchange: POST /session/token (api_key, request_token, checksum = SHA-256(api_key + request_token + api_secret))",
                      "Orders: POST /orders/regular (form-encoded)",
                      "Positions: GET /portfolio/positions",
                      "Headers: Authorization: token <api_key>:<access_token>, X-Kite-Version: 3"],
        "troubleshooting": [
            ("Token is invalid or has expired", "Kite access tokens expire daily around 6 AM IST. Log in again and let the callback save the new token, or paste the fresh access token in Auth Key."),
            ("Incorrect / mismatched Redirect URL", "The Redirect URL in the Kite app must exactly match the URL you open and the one saved in the panel. Update it in the Kite developer console."),
            ("Insufficient permissions", "Enable the Orders / Portfolio permissions on the Kite Connect app and regenerate the token."),
            ("API key invalid", "Use the API Key (not API Secret) in the API Key field and check that the Kite Connect subscription is active."),
        ],
        "links": [("Kite Connect developer console", "https://developers.kite.trade/"),
                  ("Kite Connect API docs", "https://kite.trade/docs/connect/v3/")],
    },
    "DHAN": {
        "name": "DHAN", "label": "Dhan", "accent": "#0ea5e9",
        "docs": "https://dhanhq.co/docs/v2/",
        "portal": "https://web.dhan.co/",
        "adapter": "live",
        "summary": "DhanHQ v2 login uses your API Key and API Secret (OAuth-style consent flow, same as the Aries site). Save Client ID, API Key and API Secret; "
                   "when Live Trading is switched ON the panel opens Dhan's partner login page (partner-login.dhan.co — Login via Dhan), consumes the returned "
                   "tokenId and stores the 24-hour access token automatically. Orders use api.dhan.co/v2 with access-token and client-id headers.",
        "credentials": ["Client ID (Dhan client ID)",
                        "API Key (web.dhan.co -> My Profile -> Trading & Data APIs -> toggle 'API key' -> Generate API Key)",
                        "API Secret (shown when the API key is generated — paste it in Set API Key)"],
        "token_validity": "API Key & API Secret are valid for 12 months; the access token generated by the Dhan login is valid for 24 hours and is renewed automatically every time you turn Live Trading ON. Whitelist your server IP for order APIs.",
        "steps": [
            ("Log in to Dhan web", "Open https://web.dhan.co/ and sign in with your Dhan account."),
            ("Open API access", "Go to My Profile -> Trading & Data APIs (Access DhanHQ APIs)."),
            ("Create an API Key", "Click Generate Access Token / API Key and toggle to API key. Enter an App name and the Redirect URL field (Dhan requires one — paste the panel's URL shown in Admin -> Clients -> Edit Client -> Broker API Redirect URL). Generate the key. The panel passes its own callback dynamically on every login, so the login always returns to /backend/broker/Dhan?state=<username>."),
            ("Copy the API Key, API Secret and Client ID", "Copy the API Key and API Secret shown by Dhan (the secret is shown once) and your Client ID from the same page."),
            ("Fill Set API Key", "In the panel top bar click Set API Key, choose Dhan, enter Client ID, API Key and API Secret, then Save. Admin / SubAdmin can also enter these under Clients -> Edit Client -> Client Broker Connection."),
            ("Turn ON Live Trading", "Switch Live Trading ON. The panel creates a Dhan consent session and opens auth.dhan.co/login/consentApp-login with redirect_url pointed at the panel; Dhan redirects the browser to its partner login page at partner-login.dhan.co (Login via Dhan — enter Mobile Number, Proceed and complete OTP/2FA). After login Dhan returns to /backend/broker/Dhan?state=<username>&tokenId=...; the panel exchanges tokenId for a 24-hour access token, saves it, turns Live Trading ON and sends you straight back to the dashboard with a success toast (errors appear as an in-app dialog — no technical callback page)."),
            ("Whitelist your server IP", "Add the static public IP of the machine running the panel to the IP whitelist. Order placement APIs require a whitelisted IP."),
            ("Route live orders", "Turn Admin -> Engine Worker -> Live Order Routing ON for live strategy execution. Dhan orders need a numeric securityId; the panel sends the script's instrument token."),
        ],
        "api_notes": ["Base URL: https://api.dhan.co",
                      "Login / consent: https://auth.dhan.co/app/generate-consent -> https://auth.dhan.co/login/consentApp-login -> https://auth.dhan.co/app/consumeApp-consent",
                      "Orders: POST /v2/orders (dhanClientId, transactionType, exchangeSegment, productType, orderType, securityId, quantity, price)",
                      "Positions: GET /v2/positions",
                      "Headers: access-token: <24h access token>, client-id: <client id>, Content-Type: application/json",
                      "exchangeSegment values: NSE_EQ, NSE_FNO, BSE_EQ, BSE_FNO, MCX_COMM"],
        "troubleshooting": [
            ("DH-901 Invalid Authentication", "The generated access token expired (valid 24 hours) or the Client ID changed. Turn Live Trading OFF and ON again and sign in to Dhan to generate a fresh token."),
            ("Dhan login page does not return to the panel", "Open the panel using the same hostname that the browser can reach after login (the callback is <panel>/backend/broker/Dhan?state=<username>, built from the panel URL you are browsing). If you use a custom Redirect URL in Dhan, make sure the panel is reachable at that URL too."),
            ("API Key / Secret rejected", "Copy the API Key and API Secret exactly as generated on web.dhan.co (API key mode) and make sure the Client ID belongs to the same Dhan account."),
            ("IP not whitelisted / forbidden", "Add the server's static public IP in Dhan's API access page. Requests from other IPs are rejected for order APIs."),
            ("Invalid securityId", "Dhan expects a numeric instrument securityId, not a trading symbol. Use option-chain/script metadata or the Dhan instrument master."),
            ("Insufficient funds / margin", "Check your Dhan funds and product type (INTRADAY vs CNC)."),
        ],
        "links": [("DhanHQ v2 API docs", "https://dhanhq.co/docs/v2/"),
                  ("Dhan API Key & Secret login docs", "https://dhanhq.co/docs/v2/authentication/"),
                  ("Dhan web (generate API key)", "https://web.dhan.co/")],
    },
    "FYERS": {
        "name": "FYERS", "label": "Fyers", "accent": "#2563eb",
        "docs": "https://myapi.fyers.in/docsv3",
        "portal": "https://myapi.fyers.in/",
        "adapter": "live",
        "summary": "Fyers API v3 uses an App ID (CLIENTID-APPID format), Secret Key and an OAuth access token. "
                   "The panel supports both automatic code-to-token exchange via the personal Redirect URL and manual token paste.",
        "credentials": ["Fyers Client ID (your Fyers login ID)",
                        "App Client ID / App ID (format like XC12345-100)",
                        "Secret Key (app secret)",
                        "Redirect URI (exact URL added in the Fyers app)",
                        "Access Token (auto-saved after login or paste manually)"],
        "token_validity": "Fyers API v3 access tokens expire daily in the early morning (around 6:00 AM IST). Re-authorise each trading day.",
        "steps": [
            ("Open the Fyers API dashboard", "Go to https://myapi.fyers.in/ and log in. Open My API -> Create App."),
            ("Create an app", "Enter an app name, paste your panel's personal Redirect URI (format https://<your-panel>/<username> or https://<your-panel>/backend/broker/callback/<username>), and select the required permissions (Order placement, Positions, Holdings)."),
            ("Copy credentials", "Copy the App ID (e.g. XC12345-100) and Secret Key. Your Fyers Client ID is the numeric/alpha login ID used on Fyers."),
            ("Save in the panel", "Click Set API Key -> Fyers -> enter Client ID, App Client ID (App ID), Secret Key and Redirect URI. Save."),
            ("Authorise with OAuth", "Open https://api-t1.fyers.in/api/v3/generate-authcode?client_id=<APP_ID>&redirect_uri=<REDIRECT_URI>&response_type=code&state=aries and log in. Fyers returns auth_code to your Redirect URI."),
            ("Automatic or manual token", "If the callback hits the panel with your username, the panel exchanges auth_code using appIdHash = SHA-256(app_id + ':' + secret) at POST https://api-t1.fyers.in/api/v3/token and saves access_token. Otherwise paste the access token into Auth Key."),
            ("Whitelist static IP", "Fyers requires API order requests from a whitelisted static IP. Add your server's public IP in the Fyers API dashboard."),
            ("Turn ON Live Trading", "Switch Live Trading ON; the panel verifies with GET /api/v3/positions using Authorization: <app_id>:<access_token>."),
        ],
        "api_notes": ["Base URL: https://api-t1.fyers.in",
                      "Auth URL: https://api-t1.fyers.in/api/v3/generate-authcode?client_id=<APP_ID>&redirect_uri=<URI>&response_type=code&state=aries",
                      "Token: POST /api/v3/token {appIdHash: sha256(app_id:secret), code, grant_type: authorization_code}",
                      "Orders: POST /api/v3/orders/sync",
                      "Positions: GET /api/v3/positions",
                      "Header: Authorization: <app_id>:<access_token>"],
        "troubleshooting": [
            ("Invalid app id hash / token exchange failed", "App ID must be in CLIENTID-APPID format and the secret must match the app. Recreate the app if the secret was lost."),
            ("Token expired", "Fyers tokens expire daily. Repeat the auth URL login and paste the new access token in Auth Key."),
            ("Redirect URI mismatch", "The redirect_uri in the auth URL must exactly match the Redirect URI saved in the Fyers app and the panel."),
            ("Static IP restriction", "Whitelist the server's static IP in the Fyers API dashboard before placing orders."),
        ],
        "links": [("Fyers API dashboard", "https://myapi.fyers.in/"),
                  ("Fyers API v3 docs", "https://myapi.fyers.in/docsv3")],
    },
    "UPSTOX": {
        "name": "UPSTOX", "label": "Upstox", "accent": "#7c3aed",
        "docs": "https://upstox.com/developer/api-documentation/",
        "portal": "https://account.upstox.com/developer/apps",
        "adapter": "live",
        "summary": "Upstox uses an API Key (Client ID), Secret Key and an OAuth access token valid for one day. "
                   "The panel supports callback auto-exchange and manual access token paste.",
        "credentials": ["User ID (optional)",
                        "API Key (Upstox app client ID)",
                        "Secret Key (app client secret)",
                        "Redirect URI (set in the Upstox app)",
                        "Access Token (auto-saved after OAuth or paste manually)"],
        "token_validity": "Upstox access tokens are valid for one trading day (expire early next morning).",
        "steps": [
            ("Open Upstox developer apps", "Go to https://account.upstox.com/developer/apps and log in."),
            ("Create an app", "Create a new app, copy the API Key (Client ID) and Secret Key (Client Secret), and set the Redirect URI to your panel's personal URL (https://<your-panel>/<username> or https://<your-panel>/backend/broker/callback/<username>)."),
            ("Save in the panel", "Click Set API Key -> Upstox -> enter API Key, Secret Key, Redirect URI and (optionally) User ID. Save."),
            ("Authorise via OAuth", "Open https://api.upstox.com/v2/login/authorization/dialog?client_id=<API_KEY>&redirect_uri=<REDIRECT_URI>&response_type=code and approve. Upstox redirects to your Redirect URI with ?code=..."),
            ("Automatic or manual token", "When the callback reaches the panel with your username, the panel calls POST https://api.upstox.com/v2/login/authorization/token with code, client_id, client_secret, redirect_uri and grant_type=authorization_code, then saves access_token in Auth Key. Otherwise paste the access token manually."),
            ("Turn ON Live Trading", "Switch Live Trading ON. The panel verifies with GET /v2/portfolio/short-term-positions (Authorization: Bearer <token>)."),
            ("Order routing", "Live orders are sent to POST /v3/order/place with the instrument_token (e.g. NSE_EQ|INE...), product D/I, validity DAY and order_type LIMIT/MARKET."),
        ],
        "api_notes": ["Base URL: https://api.upstox.com",
                      "Auth dialog: https://api.upstox.com/v2/login/authorization/dialog?client_id=<API_KEY>&redirect_uri=<URI>&response_type=code",
                      "Token: POST /v2/login/authorization/token (form-urlencoded: code, client_id, client_secret, redirect_uri, grant_type)",
                      "Orders: POST /v3/order/place",
                      "Positions: GET /v2/portfolio/short-term-positions",
                      "Header: Authorization: Bearer <access_token>"],
        "troubleshooting": [
            ("Invalid client id or secret", "Use the API Key / Secret Key from the current Upstox app; recreate the app if the secret is not visible anymore."),
            ("Access token expired", "Generate a new token via the OAuth dialog and paste it into Auth Key, or re-run the callback."),
            ("Redirect URI mismatch", "The redirect_uri in the auth dialog must exactly match the Redirect URI configured in the Upstox app and saved in the panel."),
            ("Order rejected (instrument token)", "Upstox v3 requires an instrument_token (ISIN-based key), not just a trading symbol. Verify the script's instrument metadata."),
        ],
        "links": [("Upstox developer apps", "https://account.upstox.com/developer/apps"),
                  ("Upstox API documentation", "https://upstox.com/developer/api-documentation/")],
    },
    "ALICEBLUE": {
        "name": "ALICEBLUE", "label": "Alice Blue", "accent": "#0891b2",
        "docs": "https://v2api.aliceblueonline.com/",
        "portal": "https://a3.aliceblueonline.com/",
        "adapter": "beta",
        "summary": "Alice Blue uses an App Code (API Key), API Secret and a userSession token created after the "
                   "Alice Blue login redirect. The panel can exchange authCode automatically or use a pasted session token.",
        "credentials": ["User ID (Alice Blue client ID)",
                        "App Code / API Key (from a3.aliceblueonline.com -> My Apps)",
                        "API Secret",
                        "Session Token / userSession (auto-saved after login or paste manually)"],
        "token_validity": "Alice Blue userSession tokens are valid for about one day (24 hours).",
        "steps": [
            ("Open the Alice Blue developer console", "Go to https://a3.aliceblueonline.com/ and log in with your Alice Blue credentials."),
            ("Create an app", "Open My Apps -> Create New App. Copy the App Code (API Key) and API Secret. Set the Redirect URL to your panel's personal URL (https://<your-panel>/<username> or https://<your-panel>/backend/broker/callback/<username>)."),
            ("Enable API trading", "Make sure API trading is enabled for your Alice Blue account (contact Alice Blue support if API access is not active)."),
            ("Save in the panel", "Click Set API Key -> Alice Blue -> enter User ID, App Code / API Key and API Secret. Save."),
            ("Authorise in Alice Blue", "Open https://ant.aliceblueonline.com/?appcode=<APP_CODE> and log in (2FA / year of birth may be asked). Alice Blue redirects to your Redirect URL with authCode and userId."),
            ("Session exchange", "The session token is obtained by SHA-256(userId + authCode + apiSecret) sent to POST https://a3.aliceblueonline.com/open-api/od/v1/vendor/getUserDetails as {\"checkSum\": ...}. If the callback reaches the panel with your username it saves the returned userSession automatically; otherwise paste the userSession into Auth Key."),
            ("Turn ON Live Trading", "Switch Live Trading ON. The panel verifies with GET /open-api/od/v1/positions using the session token."),
            ("Order routing", "Orders are sent to POST /open-api/od/v1/orders/placeorder. Note: Alice Blue live adapter is in beta mode - if the broker rejects a call the panel records the reason and safely falls back to paper execution."),
        ],
        "api_notes": ["Base URL: https://a3.aliceblueonline.com",
                      "Login page: https://ant.aliceblueonline.com/?appcode=<APP_CODE> (returns authCode + userId)",
                      "Session: POST /open-api/od/v1/vendor/getUserDetails {checkSum: sha256(userId + authCode + apiSecret)} -> userSession",
                      "Auth header: Authorization: Bearer <userSession> (panel also retries Bearer <userId> <userSession> if needed)",
                      "Positions: GET /open-api/od/v1/positions",
                      "Holdings: GET /open-api/od/v1/holdings/CNC",
                      "Orders: POST /open-api/od/v1/orders/placeorder (JSON array with exchange, instrumentId, transactionType, quantity, product, orderComplexity, orderType, validity, price)"],
        "troubleshooting": [
            ("Invalid auth code / expired", "authCode is single-use and short-lived. Open the Alice Blue appcode login URL again."),
            ("API key not available / expired", "Regenerate the App Code in a3.aliceblueonline.com and ensure the API subscription/access is enabled on your Alice Blue account."),
            ("Session expired", "Log in again via the Alice Blue appcode URL and paste the fresh userSession in Auth Key."),
            ("SESSION_EXPIRED / Not_ok from orders", "Re-login and turn Live Trading OFF/ON. If the error persists contact Alice Blue to enable API order placement."),
        ],
        "links": [("Alice Blue API docs", "https://v2api.aliceblueonline.com/"),
                  ("Alice Blue developer console", "https://a3.aliceblueonline.com/")],
    },
    "GROWW": {
        "name": "GROWW", "label": "Groww", "accent": "#00b386",
        "docs": "https://groww.in/trade-api/docs",
        "portal": "https://groww.in/trade-api/api-keys",
        "adapter": "live",
        "summary": "Groww Trade API requires an active Groww API subscription. Three auth flows are supported: "
                   "(1) paste a daily Access Token, (2) TOTP Token + TOTP Secret (the panel generates the 6-digit TOTP), "
                   "or (3) API Key + Secret ('approval' flow with checksum). The panel obtains/uses the daily access token automatically.",
        "credentials": ["Option A (TOTP): TOTP Token (API Key field) + TOTP Secret base32 (TOTP Secret field)",
                        "Option B (API Key + Secret): API Key + Secret from Groww Cloud API Keys (daily approval required)",
                        "Option C: paste the daily Access Token directly in the Access Token field",
                        "Registered static IP (required by Groww)"],
        "token_validity": "Groww access tokens expire daily at 6:00 AM IST. The panel regenerates the token from TOTP or API Key + Secret on each connect/order. TOTP tokens themselves do not expire.",
        "steps": [
            ("Subscribe to Groww Trade API", "Purchase an active Groww Trading API subscription from https://groww.in/trade-api or Groww profile -> Trading APIs (Groww bills this separately; the API supports equity CASH and F&O; MCX commodities are not available)."),
            ("Open Groww Cloud API keys", "Go to https://groww.in/trade-api/api-keys (or Profile -> Settings -> Trading APIs) and log in with your Groww account."),
            ("Generate a TOTP token (recommended)", "Open the dropdown next to Generate API key and choose Generate TOTP token. Name it (e.g. Aries) and continue."),
            ("Copy both values", "Copy the TOTP Token and the TOTP Secret key (shown below the QR code under manual entry). Scan the QR in an authenticator app as well if you want to verify codes. Alternatively generate a normal API Key + Secret (requires daily approval on the Groww Cloud API Keys page)."),
            ("Whitelist your static IP", "Register the static public IP of your server in Groww Cloud API keys. Order APIs require a pre-approved static IP."),
            ("Fill Set API Key", "In the panel click Set API Key -> Groww. Put the TOTP Token in TOTP Token / API Key and the TOTP Secret in TOTP Secret. If you are using a normal API Key + Secret, enter the API Key in the first field and the Secret in the second (the panel auto-detects the approval flow). Or leave both and paste the daily Access Token in the Access Token field. Save."),
            ("Turn ON Live Trading", "Switch Live Trading ON. The panel calls POST https://api.groww.in/v1/token/api/access (key_type totp or approval) to obtain a token, then verifies with GET /v1/positions/user."),
            ("Order routing", "Orders are placed via POST https://api.groww.in/v1/order/create with header X-API-VERSION: 1.0. Segment is CASH or FNO; product CNC/MIS; order_type MARKET/LIMIT; trading_symbol e.g. RELIANCE."),
        ],
        "api_notes": ["Base URL: https://api.groww.in",
                      "Token (TOTP): POST /v1/token/api/access, Authorization: Bearer <TOTP Token>, body {key_type:'totp', totp:'<6 digits>'}",
                      "Token (API Key + Secret): POST /v1/token/api/access, Authorization: Bearer <API Key>, body {key_type:'approval', checksum: sha256(secret + timestamp), timestamp: '<epoch seconds>'}",
                      "Access token response field: token",
                      "Orders: POST /v1/order/create (validity, exchange, transaction_type, order_type, price, product, quantity, segment, trading_symbol)",
                      "Positions: GET /v1/positions/user",
                      "Headers: Authorization: Bearer <access_token>, X-API-VERSION: 1.0",
                      "Token endpoint limit: 150 requests per 24 hours; order APIs 10 req/sec."],
        "troubleshooting": [
            ("TOTP invalid / token generation failed", "Use the TOTP Token (not a plain API key) in the first field and the base32 TOTP Secret in TOTP Secret. Check server clock time - TOTP codes change every 30 seconds."),
            ("Approval flow rejected", "API Key + Secret flow requires daily approval on the Groww Cloud API Keys page. Approve it, then toggle Live Trading OFF and ON."),
            ("Trading API subscription required", "Groww Trade API is a paid subscription; activate it before generating API keys."),
            ("Static IP not whitelisted", "Register the server's static IP on Groww Cloud API keys. Changes may be limited to once per week."),
            ("Token expired at 6 AM", "The panel auto-regenerates the token from TOTP / API key+secret; toggle Live Trading OFF and ON if needed, or paste a fresh Access Token."),
        ],
        "links": [("Groww Trade API", "https://groww.in/trade-api"),
                  ("Groww API docs (cURL)", "https://groww.in/trade-api/docs/curl"),
                  ("Groww API keys page", "https://groww.in/trade-api/api-keys")],
    },
    "ICICI": {
        "name": "ICICI", "label": "ICICI Direct", "accent": "#f97316",
        "docs": "https://api.icicidirect.com/breezeapi/documents/index.html",
        "portal": "https://api.icicidirect.com/",
        "adapter": "paper",
        "summary": "ICICI Direct Breeze API provides an App Key, Secret Key and a daily API_Session / session token. "
                   "The panel stores these credentials securely and connects the account; orders use paper execution "
                   "until a live Breeze signed-session adapter is enabled for your account.",
        "credentials": ["User ID (ICICI Direct user ID)",
                        "App API Key (Breeze app key)",
                        "Secret Key (Breeze app secret)",
                        "API Session / Session Token (from Breeze login or customerdetails exchange)"],
        "token_validity": "Breeze API_Session and session tokens expire daily (around midnight / early morning IST).",
        "steps": [
            ("Open Breeze API", "Go to https://api.icicidirect.com/ and log in with your ICICI Direct trading credentials."),
            ("Create / view your app", "Open the Apps section, register a new app if needed and copy the API Key (App Key) and Secret Key."),
            ("Set redirect URI", "While creating the app, set the Redirect URI to your panel's personal URL (https://<your-panel>/<username> or https://<your-panel>/backend/broker/callback/<username>)."),
            ("Generate API_Session", "Open the Breeze login URL https://api.icicidirect.com/apiuser/login?api_key=<APP_KEY>&redirect_uri=<REDIRECT_URI> and log in. The redirected URL contains api_session=<API_SESSION>."),
            ("Exchange for Session Token", "Call POST https://api.icicidirect.com/breezeapi/api/v1/customerdetails with JSON {\"SessionToken\":\"<API_SESSION>\",\"AppKey\":\"<APP_KEY>\"} and Breeze signed headers (X-Checksum = token + SHA-256(timestamp + JSON body + Secret Key), X-Timestamp). The response returns the session_token."),
            ("Fill Set API Key", "In the panel click Set API Key -> ICICI Direct. Enter User ID, App API Key, Secret Key and paste the API_SESSION or session_token into Auth Key. Save."),
            ("Turn ON Live Trading", "Switch Live Trading ON. Credentials are stored encrypted; the panel marks the account connected."),
            ("Live order status", "ICICI Breeze live order adapter is not enabled in this build - orders for ICICI accounts are executed in Paper mode with full order/response logging until the signed-session adapter is activated."),
        ],
        "api_notes": ["API docs: https://api.icicidirect.com/breezeapi/documents/index.html",
                      "Login: https://api.icicidirect.com/apiuser/login?api_key=<APP_KEY>&redirect_uri=<URI>",
                      "Session: POST /breezeapi/api/v1/customerdetails {\"SessionToken\":\"...\",\"AppKey\":\"...\"}",
                      "Signed headers: X-AppKey, X-SessionToken, X-Timestamp (ISO8601 UTC), X-Checksum",
                      "Status in this build: connection + credentials supported; live order adapter pending (paper fallback)."],
        "troubleshooting": [
            ("Breeze API not enabled", "ICICI Direct Breeze API needs to be activated/registered from https://api.icicidirect.com/ with your ICICI Direct account."),
            ("Invalid checksum", "The checksum must be computed over the exact JSON body and timestamp within 60 seconds of server time; use the official Breeze SDK if doing it manually."),
            ("Session expired", "Regenerate api_session via the Breeze login URL each morning and paste the fresh session token into Auth Key."),
            ("Orders not going live", "Live order routing for ICICI is not yet enabled in this build; orders fall back to paper. Contact support to enable the live adapter."),
        ],
        "links": [("Breeze API portal", "https://api.icicidirect.com/"),
                  ("Breeze API reference", "https://api.icicidirect.com/breezeapi/documents/index.html")],
    },
    "5PAISA": {
        "name": "5PAISA", "label": "5paisa", "accent": "#e11d48",
        "docs": "https://xstream.5paisa.com/dev-docs",
        "portal": "https://xstream.5paisa.com/dashboard",
        "adapter": "paper",
        "summary": "5paisa Xstream API uses API Key (User Key), Encryption Key (API Secret), App Source, User ID and a daily "
                   "access token. The panel stores the credentials and connects the account; live executor adapter is "
                   "pending, so orders route through paper execution with full logging.",
        "credentials": ["User ID / Client Code (5paisa user id)",
                        "API Key (User Key from Xstream dashboard)",
                        "API Password / Encryption Key (API Secret)",
                        "App Source",
                        "Access Token (daily access token; paste in Auth Key)"],
        "token_validity": "5paisa access tokens are valid for the trading day and must be regenerated each morning.",
        "steps": [
            ("Open Xstream dashboard", "Go to https://xstream.5paisa.com/dashboard and log in with your 5paisa account."),
            ("Generate API credentials", "Create/manage your API app to get the API Key (User Key), Encryption Key (API Secret) and App Source. Copy your 5paisa User ID / Client Code."),
            ("Generate the daily access token", "Use the Xstream login/access-token API with your User ID, Encryption Key and TOTP/PIN, or the vendor login flow, to obtain the day's access token. The token is valid for the day."),
            ("Fill Set API Key", "In the panel click Set API Key -> 5paisa. Enter UserName (User ID), API Key, API Password (Encryption Key), App Source and paste the access token in Auth Key. Save."),
            ("Turn ON Live Trading", "Switch Live Trading ON. Credentials are stored encrypted and the account is marked connected."),
            ("Live order status", "The 5paisa live order adapter is not enabled in this build; live routing falls back to paper execution. The Xstream order endpoint for future integration is POST /v1/order/place (Bearer access token)."),
        ],
        "api_notes": ["Dashboard: https://xstream.5paisa.com/dashboard",
                      "Docs: https://xstream.5paisa.com/dev-docs",
                      "Access token endpoint: https://xstream.5paisa.com/dev-docs/user-authentication-system/access-token",
                      "Orders (Xstream): POST /v1/order/place with Authorization: Bearer <access token>",
                      "Status in this build: connection + credentials supported; live order adapter pending (paper fallback)."],
        "troubleshooting": [
            ("Access token expired", "5paisa tokens expire daily. Regenerate the access token each morning and paste it into Auth Key."),
            ("Invalid encryption key", "Re-copy the Encryption Key from the Xstream dashboard; it is different from your login password."),
            ("App Source mismatch", "App Source must match the value configured on the Xstream dashboard for your API key."),
            ("Orders not going live", "5paisa live adapter is not enabled in this build; orders use paper execution with full logging."),
        ],
        "links": [("5paisa Xstream API docs", "https://xstream.5paisa.com/dev-docs"),
                  ("5paisa Xstream dashboard", "https://xstream.5paisa.com/dashboard")],
    },
    "KOTAK": {
        "name": "KOTAK", "label": "Kotak Neo", "accent": "#dc2626",
        "docs": "https://www.kotakneo.com/",
        "portal": "https://www.kotaksecurities.com/",
        "adapter": "beta",
        "summary": "Kotak Neo Trade API v2 uses an access token (consumer key) from the NEO app, TOTP login, UCC, "
                   "registered mobile number and 6-digit MPIN. The panel performs TOTP login + MPIN validation "
                   "automatically and uses the returned baseUrl for positions and orders.",
        "credentials": ["UCC / Client Code (5-character Kotak client code)",
                        "Mobile Number registered with Kotak (with +91, e.g. +919876543210)",
                        "Consumer Key / Access Token (NEO app -> More -> Trade API -> API Dashboard)",
                        "MPIN|TOTP_SECRET (6-digit MPIN and base32 TOTP secret separated by |)"],
        "token_validity": "Kotak Neo trading tokens are session based (valid for the trading day). The panel logs in again automatically with TOTP when the session expires.",
        "steps": [
            ("Open NEO app / web", "Log in to Kotak Neo app or web and go to More -> Trade API / API Dashboard."),
            ("Create an application", "Click Create Application and copy the token shown (Consumer Key / Access Token). This plain token is sent in the Authorization header of the login APIs."),
            ("Register TOTP", "In API Dashboard open TOTP Registration, verify with mobile number, OTP and client code, scan the QR in Google/Microsoft Authenticator and save the base32 setup secret."),
            ("Find UCC and MPIN", "Your UCC (Client Code) is in NEO Profile -> Client Code. Use your 6-digit NEO trading MPIN (Profile -> Settings -> Change MPIN if needed)."),
            ("Whitelist static IP", "Add the server's static public IP in the Kotak Trade API dashboard where applicable."),
            ("Fill Set API Key", "In the panel click Set API Key -> Kotak Neo. Enter UCC in User ID, mobile number with +91 in Mobile Number, Consumer Key in API Key, and MPIN|BASE32_TOTP_SECRET in Password / TOTP. Save."),
            ("Turn ON Live Trading", "Switch Live Trading ON. The panel calls POST https://mis.kotaksecurities.com/login/1.0/tradeApiLogin (headers Authorization: <consumer key>, neo-fin-key: neotradeapi) then tradeApiValidate with MPIN, and verifies positions via GET {baseUrl}/quick/user/positions."),
            ("Order routing", "Orders are placed via POST {baseUrl}/quick/order/rule/ms/place with jData fields (es, pc, pt, qt, ts, tt, pr, rt). Kotak adapter is in beta mode - rejected/failed calls fall back to paper with the broker message logged."),
        ],
        "api_notes": ["Login: POST https://mis.kotaksecurities.com/login/1.0/tradeApiLogin (Authorization: <consumer key>, neo-fin-key: neotradeapi)",
                      "MPIN validate: POST https://mis.kotaksecurities.com/login/1.0/tradeApiValidate -> returns trade token, sid, baseUrl",
                      "Positions: GET {baseUrl}/quick/user/positions (Auth, Sid, neo-fin-key headers)",
                      "Place order: POST {baseUrl}/quick/order/rule/ms/place (form jData JSON)",
                      "Segments: nse_cm, nse_fo, bse_cm, bse_fo, mcx_fo; order types L / MKT; transaction B / S"],
        "troubleshooting": [
            ("Invalid credentials or TOTP", "Check UCC, registered mobile number with +91, TOTP secret (base32) and MPIN. TOTP depends on accurate server time."),
            ("Invalid MPIN", "Use the 6-digit NEO trading MPIN, not your login password."),
            ("Session / token expired", "Turn Live Trading OFF and ON again to trigger a fresh TOTP + MPIN login."),
            ("Order rejected", "Check segment (nse_cm / nse_fo), product (CNC / MIS / NRML), trading symbol exactly as in Kotak scrip master, and static IP whitelist."),
        ],
        "links": [("Kotak Neo", "https://www.kotakneo.com/"),
                  ("Kotak Neo API docs", "https://github.com/Kotak-Neo/Kotak-Neo/tree/main/docs")],
    },
    "MASTERTRUST": {
        "name": "MASTERTRUST", "label": "Master Trust", "accent": "#4f46e5",
        "docs": "https://tradeapi.mastertrust.co.in/",
        "portal": "https://develop-masterswift.mastertrust.co.in/",
        "adapter": "paper",
        "summary": "Master Trust offers a REST trading API (OAuth2 based, Tradelab-style) through its developer console. "
                   "Create an API app with an App ID, Client Secret and Redirect URI, then generate an access token. "
                   "The panel stores and connects the credentials; live order adapter is pending, so orders use paper execution.",
        "credentials": ["App ID / OAuth Client ID",
                        "Client Secret",
                        "Redirect URI (your panel's personal URL)",
                        "Access Token (OAuth2 token generated from the developer portal; paste in Auth Key)"],
        "token_validity": "OAuth2 access tokens are typically valid for the trading day; regenerate each morning from the developer portal.",
        "steps": [
            ("Open Master Trust developer console", "Go to https://develop-masterswift.mastertrust.co.in/ (or https://tradeapi.mastertrust.co.in/) and log in with your Master Trust trading account."),
            ("Create an API application", "Create a new app, set the Redirect URL to your panel's personal URL (https://<your-panel>/<username> or https://<your-panel>/backend/broker/callback/<username>)."),
            ("Copy App ID and Secret", "Copy the App ID (OAuth Client ID) and Client Secret shown in the console."),
            ("Generate an access token", "Use the OAuth2 login flow (or the portal's generate token option) with your App ID, Secret and Redirect URI to obtain the access token."),
            ("Fill Set API Key", "In the panel click Set API Key -> Master Trust. Enter App ID, Client Secret, Redirect URI and paste the access token in Auth Key. Save."),
            ("Turn ON Live Trading", "Switch Live Trading ON. Credentials are stored encrypted and the account is marked connected."),
            ("Live order status", "Master Trust live order adapter is not enabled in this build; orders route through paper execution with full logging. Contact support if you have the Master Trust API specification to activate live execution."),
        ],
        "api_notes": ["API docs: https://tradeapi.mastertrust.co.in/",
                      "Developer console: https://develop-masterswift.mastertrust.co.in/",
                      "Auth: OAuth2 (Client ID + Client Secret + Redirect URI)",
                      "Status in this build: connection + credentials supported; live order adapter pending (paper fallback)."],
        "troubleshooting": [
            ("App creation not available", "API access may need to be enabled by Master Trust for your account. Contact Master Trust support / your RM."),
            ("Invalid redirect URI", "Use the exact personal Redirect URL shown in the panel; it must match the app configuration."),
            ("Token expired", "Generate a fresh OAuth2 access token and paste it into Auth Key."),
            ("Orders not going live", "Master Trust live adapter is pending in this build; orders fall back to paper."),
        ],
        "links": [("Master Trust API docs", "https://tradeapi.mastertrust.co.in/"),
                  ("Master Trust developer console", "https://develop-masterswift.mastertrust.co.in/"),
                  ("Master Trust REST API page", "https://mastertrust.co.in/rest-api")],
    },
    "OTHER": {
        "name": "OTHER", "label": "Other Broker", "accent": "#64748b",
        "docs": "",
        "portal": "",
        "adapter": "paper",
        "summary": "Use this option if your broker is not listed. Enter your Client ID, API Key and secret so the account is "
                   "connected in the panel. Live execution for other brokers requires a dedicated adapter built from your "
                   "broker's API documentation; until then orders run in paper mode with full order/response logging.",
        "credentials": ["Client / User ID",
                        "API Key",
                        "API Secret / Password (optional)",
                        "Access Token (optional, if your broker uses token auth)"],
        "token_validity": "Depends on your broker; most Indian brokers issue daily tokens (valid until next morning).",
        "steps": [
            ("Check your broker's API access", "Ask your broker or check their app/website for 'API trading', 'Developer API' or 'Algo API'. APIs are usually free but may require enabling API trading and a static IP whitelist."),
            ("Generate credentials", "Create an API app in the broker's developer portal to get an API Key and Secret. Generate an access token through the broker's login/OAuth flow if required."),
            ("Fill Set API Key", "In the panel click Set API Key -> Other Broker. Enter Client/User ID, API Key, API Secret/Password and (if available) Access Token. Save."),
            ("Turn ON Live Trading", "Switch Live Trading ON. The account is marked connected."),
            ("Order mode", "Orders for 'Other Broker' run in paper mode with realistic simulated fills and are logged in Orders / Trade Response. To enable live orders, send your broker's API documentation (base URL, auth, place-order and positions endpoints) to the platform admin so a dedicated adapter can be added."),
        ],
        "api_notes": ["Generic credentials saved encrypted in broker_accounts.",
                      "No live adapter in this build - paper execution fallback with full logging.",
                      "Common broker API docs: Angel One SmartAPI, Zerodha Kite Connect, DhanHQ v2, Fyers API v3, Upstox API, Alice Blue v2, Groww Trade API, ICICI Breeze, 5paisa Xstream, Kotak Neo."],
        "troubleshooting": [
            ("Broker not listed", "Choose Other Broker and save credentials; contact support with your broker's API docs to add a live adapter."),
            ("Orders are paper", "Other Broker has no live adapter in this build - orders are simulated and logged as PAPER."),
            ("Credentials not verifying", "The panel accepts saved credentials for Other Broker without live verification; live verification needs a broker adapter."),
        ],
        "links": [],
    },
}

# Order in which brokers are listed in UI / docs
ORDER = ["ANGEL", "ZERODHA", "DHAN", "FYERS", "UPSTOX", "ALICEBLUE", "GROWW", "ICICI", "KOTAK", "5PAISA", "MASTERTRUST", "OTHER"]


def _safe_name(text):
    return re.sub(r"[^A-Za-z0-9]+", "_", str(text or "Broker")).strip("_") or "Broker"


def pdf_filename(code):
    g = GUIDES.get(str(code or "").upper()) or GUIDES["OTHER"]
    return _safe_name(g.get("label") or code) + "_Demat_Connection_Guide.pdf"


def guide_for(code):
    key = str(code or "").strip().upper()
    key = {"ALICE_BLUE": "ALICEBLUE", "ALICEBLUE_NEW": "ALICEBLUE", "ALICEBLUE_IP": "ALICEBLUE", "ANGEL_IP": "ANGEL",
           "ZERODHA_IP": "ZERODHA", "DHAN_IP": "DHAN", "KOTAK_NEW": "KOTAK"}.get(key, key)
    return GUIDES.get(key) or GUIDES["OTHER"]


def steps_for(code):
    g = guide_for(code)
    return [{"title": t, "text": x} for t, x in g.get("steps", [])]


def guides_summary():
    out = []
    for code in ORDER:
        g = GUIDES[code]
        out.append({
            "name": g["name"], "label": g["label"], "docs": g.get("docs", ""), "portal": g.get("portal", ""),
            "adapter": g.get("adapter", "paper"), "summary": g.get("summary", ""),
            "pdf_url": "/backend/broker-guide/%s.pdf" % code,
            "guide_url": "/backend/broker-guide/%s" % code,
            "pdf_filename": pdf_filename(code),
        })
    return out


def guide_payload(code):
    g = guide_for(code)
    code = g["name"]
    return {
        "BrokerName": code, "label": g["label"], "docs": g.get("docs", ""), "portal": g.get("portal", ""),
        "summary": g.get("summary", ""), "adapter": g.get("adapter", "paper"),
        "credentials": list(g.get("credentials", [])),
        "token_validity": g.get("token_validity", ""),
        "api_notes": list(g.get("api_notes", [])),
        "troubleshooting": [{"issue": i, "fix": f} for i, f in g.get("troubleshooting", [])],
        "links": [{"label": l, "url": u} for l, u in g.get("links", [])],
        "steps": steps_for(code),
        "pdf_url": "/backend/broker-guide/%s.pdf" % code,
        "pdf_filename": pdf_filename(code),
        "step_count": len(g.get("steps", [])),
    }


# ---------------------------------------------------------------------------
# Minimal pure-Python PDF writer (Helvetica, ASCII, A4)
# ---------------------------------------------------------------------------
PAGE_W, PAGE_H = 595, 842
MARGIN = 46
CONTENT_W = PAGE_W - 2 * MARGIN


def _ascii(s):
    s = str(s or "")
    repl = {"\u20b9": "Rs.", "\u2013": "-", "\u2014": "-", "\u2019": "'", "\u2018": "'",
            "\u201c": '"', "\u201d": '"', "\u2022": "-", "\u2026": "...", "\u2192": "->", "\u00a0": " "}
    for a, b in repl.items():
        s = s.replace(a, b)
    return s.encode("ascii", "replace").decode("ascii")


def _pdf_escape(s):
    return _ascii(s).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _wrap(text, size, width):
    max_chars = max(10, int(width / (size * 0.50)))
    words = _ascii(text).split()
    if not words:
        return [""]
    lines, cur = [], ""
    for w in words:
        if len(w) > max_chars:
            # Split very long tokens (URLs, hashes) instead of dropping the tail.
            if cur:
                lines.append(cur)
                cur = ""
            while len(w) > max_chars:
                lines.append(w[:max_chars])
                w = w[max_chars:]
            cur = w
            continue
        cand = (cur + " " + w).strip()
        if len(cand) <= max_chars:
            cur = cand
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines or [""]


def _hex_rgb(color, default=(0.05, 0.58, 0.53)):
    try:
        c = str(color or "").lstrip("#")
        if len(c) == 3:
            c = "".join(ch * 2 for ch in c)
        return tuple(int(c[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    except Exception:
        return default


class _PdfBuilder:
    def __init__(self, title, subtitle="", accent=(0.05, 0.58, 0.53)):
        self.title = _ascii(title)
        self.subtitle = _ascii(subtitle)
        self.accent = accent
        self.pages = []  # list of list of content ops
        self.current = []
        self.y = PAGE_H - 150
        self._new_page(first=True)

    def _new_page(self, first=False):
        if self.current:
            self._footer(self.current)
            self.pages.append(self.current)
        self.current = []
        # header band
        r, g, b = self.accent
        self.current.append("%.3f %.3f %.3f rg 0 %.2f %d 96 re f" % (r, g, b, PAGE_H - 96, PAGE_W))
        self.current.append("1 1 1 rg BT /F2 9 Tf %d %d Td (ARIES INDIA RESEARCH - BROKER DEMAT CONNECTION GUIDE) Tj ET" % (MARGIN, PAGE_H - 32))
        self.current.append("1 1 1 rg BT /F2 18 Tf %d %d Td (%s) Tj ET" % (MARGIN, PAGE_H - 56, _pdf_escape(self.title)))
        if self.subtitle:
            self.current.append("0.90 0.95 1 rg BT /F1 9 Tf %d %d Td (%s) Tj ET" % (MARGIN, PAGE_H - 74, _pdf_escape(self.subtitle)))
        self.current.append("0.12 0.16 0.22 rg")
        self.y = PAGE_H - 122 if first else PAGE_H - 118

    def _footer(self, ops):
        ops.append("0.65 0.68 0.72 rg BT /F1 8 Tf %d 24 Td (Generated by Aries India Research panel - verify details with your broker's official API portal) Tj ET" % MARGIN)
        ops.append("0.65 0.68 0.72 rg BT /F1 8 Tf %d 24 Td (Page %d) Tj ET" % (PAGE_W - MARGIN - 42, len(self.pages) + 1))

    def ensure(self, needed):
        if self.y - needed < 48:
            self._new_page()

    def heading(self, text, size=12.5):
        self.ensure(30)
        self.y -= 8
        r, g, b = self.accent
        self.current.append("%.3f %.3f %.3f rg BT /F2 %.1f Tf %d %.2f Td (%s) Tj ET" % (r, g, b, size, MARGIN, self.y, _pdf_escape(text)))
        self.y -= 4
        self.current.append("%.3f %.3f %.3f RG 0.8 w %d %.2f m %d %.2f l S" % (r, g, b, MARGIN, self.y, PAGE_W - MARGIN, self.y))
        self.y -= 14

    def para(self, text, size=9.5, indent=0, bold=False, color=(0.12, 0.16, 0.22)):
        lines = _wrap(text, size, CONTENT_W - indent)
        for ln in lines:
            self.ensure(size + 5)
            r, g, b = color
            fn = "/F2" if bold else "/F1"
            self.current.append("%.3f %.3f %.3f rg BT %s %.1f Tf %d %.2f Td (%s) Tj ET" % (r, g, b, fn, size, MARGIN + indent, self.y, _pdf_escape(ln)))
            self.y -= size + 4.2

    def bullet(self, text, marker="-", size=9.5):
        lines = _wrap(text, size, CONTENT_W - 14)
        for i, ln in enumerate(lines):
            self.ensure(size + 5)
            if i == 0:
                self.current.append("0.05 0.58 0.53 rg BT /F2 %.1f Tf %d %.2f Td (%s) Tj ET" % (size, MARGIN, self.y, _pdf_escape(marker)))
            self.current.append("0.12 0.16 0.22 rg BT /F1 %.1f Tf %d %.2f Td (%s) Tj ET" % (size, MARGIN + 14, self.y, _pdf_escape(ln)))
            self.y -= size + 4.2

    def kv(self, key, value, size=9.5):
        self.para(("%s: %s" % (key, value)), size=size)

    def space(self, n=6):
        self.y -= n

    def build(self):
        if self.current:
            self._footer(self.current)
            self.pages.append(self.current)
            self.current = []
        # objects: 1 catalog, 2 pages, 3 font regular, 4 font bold, then per page (page obj, content obj)
        objs = []
        objs.append("<< /Type /Catalog /Pages 2 0 R >>")
        kids = []
        page_objs = []
        font_regular_id = 3
        font_bold_id = 4
        next_id = 5
        for ops in self.pages:
            page_id = next_id
            content_id = next_id + 1
            next_id += 2
            kids.append("%d 0 R" % page_id)
            stream = "\n".join(ops).encode("ascii", "replace")
            page_objs.append((page_id, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> /Contents %d 0 R >>" % (PAGE_W, PAGE_H, font_regular_id, font_bold_id, content_id)))
            page_objs.append((content_id, ("<< /Length %d >>\nstream\n" % len(stream)).encode("ascii") + stream + b"\nendstream"))
        objs.append("<< /Type /Pages /Kids [%s] /Count %d >>" % (" ".join(kids), len(self.pages)))
        objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
        objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")
        # build binary
        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = [0] * (next_id)
        offset_objs = []
        for pid, body in page_objs:
            offset_objs.append((pid, body))
        all_objs = [(1, objs[0].encode("ascii")), (2, objs[1].encode("ascii")), (3, objs[2].encode("ascii")), (4, objs[3].encode("ascii"))] + offset_objs
        all_objs.sort(key=lambda x: x[0])
        for pid, body in all_objs:
            offsets[pid] = len(out)
            out.extend(("%d 0 obj\n" % pid).encode("ascii"))
            out.extend(body if isinstance(body, (bytes, bytearray)) else body.encode("ascii"))
            out.extend(b"\nendobj\n")
        xref_pos = len(out)
        max_id = max(pid for pid, _ in all_objs)
        out.extend(("xref\n0 %d\n" % (max_id + 1)).encode("ascii"))
        out.extend(b"0000000000 65535 f \n")
        for pid in range(1, max_id + 1):
            off = offsets[pid] if pid < len(offsets) else 0
            out.extend(("%010d 00000 n \n" % off).encode("ascii"))
        out.extend(("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (max_id + 1, xref_pos)).encode("ascii"))
        return bytes(out)


def guide_pdf_bytes(code):
    g = guide_for(code)
    b = _PdfBuilder("%s - Demat / API Connection Guide" % g["label"],
                    "How to create API keys in %s and connect your demat account to the algo platform" % g["label"],
                    accent=_hex_rgb(g.get("accent")))
    b.heading("1. Overview", 13)
    b.para(g.get("summary", ""), size=10)
    b.space(3)
    b.para("Adapter status in this build: %s" % {"live": "LIVE adapter enabled",
                                                 "beta": "LIVE adapter (beta) with safe paper fallback",
                                                 "paper": "Credentials + connection supported; orders use paper fallback"}.get(g.get("adapter", "paper"), g.get("adapter")),
           size=9.5, bold=True, color=_hex_rgb(g.get("accent")))
    b.space(4)

    b.heading("2. Credentials required in the panel", 13)
    for c in g.get("credentials", []):
        b.bullet(c)
    b.space(3)
    b.para("Token / session validity: " + g.get("token_validity", ""), size=9.5)
    b.space(4)

    b.heading("3. Step-by-step: create API keys and connect", 13)
    for i, (title, text) in enumerate(g.get("steps", []), 1):
        b.para("%d. %s" % (i, title), size=10, bold=True, color=(0.05, 0.35, 0.33))
        b.para(text, size=9.5, indent=14)
        b.space(2)
    b.space(3)

    b.heading("4. API details used by the panel", 13)
    for n in g.get("api_notes", []):
        b.bullet(n)
    b.space(4)

    b.heading("5. Troubleshooting", 13)
    for issue, fix in g.get("troubleshooting", []):
        b.para("Problem: " + issue, size=9.7, bold=True, color=(0.72, 0.15, 0.15))
        b.para("Fix: " + fix, size=9.5, indent=12)
        b.space(2)
    b.space(4)

    links = g.get("links", [])
    b.heading("6. Official documentation & portal", 13)
    if g.get("docs"):
        b.para("API documentation: " + g.get("docs"), size=9.7)
    if g.get("portal"):
        b.para("Developer / API portal: " + g.get("portal"), size=9.7)
    for label, url in links:
        b.bullet("%s - %s" % (label, url))
    b.space(6)
    b.para("Security note: never share your API secret / access token. The panel encrypts broker credentials at rest and never returns secret fields to the browser. Regenerate tokens according to your broker's expiry policy (most Indian brokers expire tokens daily).", size=9, color=(0.35, 0.40, 0.46))
    return b.build()


def write_all_pdfs(out_dir):
    try:
        os.makedirs(out_dir, exist_ok=True)
    except Exception:
        return []
    written = []
    for code in ORDER:
        fn = pdf_filename(code)
        path = os.path.join(out_dir, fn)
        try:
            data = guide_pdf_bytes(code)
            with open(path, "wb") as f:
                f.write(data)
            written.append(path)
        except Exception:
            pass
    return written


def ensure_pdfs(public_dir):
    out_dir = os.path.join(public_dir, "docs", "brokers")
    # regenerate every start so guide updates always produce fresh PDFs
    return write_all_pdfs(out_dir)
