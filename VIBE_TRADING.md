# Vibe Trading Git Repo — integration notes

This project now includes a **Vibe Trading Git Repo** page in the Admin / SuperAdmin sidebar
(`TOOLS → Vibe Trading Git Repo`, route `/admin/vibe-trading`). It integrates the real
[HKUDS/Vibe-Trading](https://github.com/HKUDS/Vibe-Trading) CLI with dynamic AI provider & model
selection.

## What it does

- **Dynamic AI selection** — pick any provider supported by Vibe-Trading (OpenRouter, OpenAI,
  Anthropic, DeepSeek, Gemini, Groq, DashScope/Qwen, Zhipu, Moonshot/Kimi, MiniMax, SiliconFlow,
  NVIDIA NIM, ModelScope, Ollama, OpenCode, Copilot, Claude Code CLI, OpenAI Codex OAuth, or a
  custom OpenAI-compatible endpoint), enter the model, API key / base URL / reasoning effort and
  run.
- **Save AI Settings / Test AI** — settings are stored server-side in `backend/vibe-trading.env`
  (never returned unmasked). *Test AI* sends a tiny prompt through the real Vibe-Trading CLI to
  verify the provider, model and key.
- **Start Vibe-Trading** — runs `vibe-trading run -p "<prompt>" --json` inside the project venv in
  the background. Answer, tool trail, token usage and duration are read from Vibe-Trading's session
  thread and saved in the `vibe_trading_jobs` table.
- **Jobs & reports** — every run is listed with status/model/tools/duration; click a row to view
  the markdown report and tool calls. Jobs auto-refresh while on the page.

## Installation (already done in this workspace)

The CLI is installed in a dedicated virtual environment so it does not touch the Aries backend's
standard-library-only Python:

```bat
python -m venv backend\tools\vibe-trading-venv
backend\tools\vibe-trading-venv\Scripts\python.exe -m pip install vibe-trading-ai
```

You can re-run `backend\tools\setup_vibe_trading.bat` on Windows, or set `VIBE_TRADING_CMD` to an
existing `vibe-trading` executable.

State (sessions, runs, memory) is kept inside `backend/vibe-trading-data` via
`VIBE_TRADING_HOME`.

## Logins

The page uses the normal Aries admin login (`admin` / existing admin password). Vibe-Trading has
no separate app login; providers that need a local OAuth/CLI login (GitHub Copilot, Claude Code CLI,
OpenAI Codex) use their own `login_command` shown in the page hint.

## Backend endpoints (Admin / SuperAdmin only)

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/backend/vibe-trading/status` | CLI availability/version, saved provider/model (key masked), provider catalog, sample prompts |
| PUT | `/backend/vibe-trading/config` | Save provider/model/key/base URL/reasoning/timeout/max iterations |
| POST | `/backend/vibe-trading/test` | Run a real one-step CLI probe with the current settings |
| POST | `/backend/vibe-trading/run` | Start a Vibe-Trading run (also saves the posted AI settings) |
| GET | `/backend/vibe-trading/jobs` | List recent jobs |
| GET | `/backend/vibe-trading/results/{id}` | Full report: answer markdown, tool trail, usage, error |
| DELETE | `/backend/vibe-trading/jobs/{id}` | Delete a finished job |

## Notes

- For a custom endpoint (Ollama / LM Studio / vLLM / mock server), choose **Custom OpenAI-compatible
  endpoint**, enter the base URL (e.g. `http://localhost:11434/v1`) and model name; API key is
  optional.
- Set **Run Timeout (seconds)** generously (300–900s) for deep research runs.
- Vibe-Trading is research software, not investment advice.
