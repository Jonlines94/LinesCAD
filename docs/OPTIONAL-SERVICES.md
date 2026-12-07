# Optional online services

LinesCAD works fully offline. Two features go online, and only when used.

## AI design assistant (Claude API)

The assistant uses **your own Anthropic API key**; requests are billed to your Anthropic account.

1. Create a key in the Claude Console: <https://console.anthropic.com> → *API keys*.
2. In LinesCAD: **Settings → AI assistant → Add API key…** (or open the Assistant panel in the
   Design Studio and press *Add an API key…*). Paste the key (`sk-ant-…`).
3. The key is encrypted by Windows (DPAPI, via Electron `safeStorage`) and stored in your user
   profile (`ai-key.bin` in LinesCAD's app-data folder). It is never shown again or sent anywhere except the
   Claude API. *Remove key* deletes it.

What is sent when you press **Ask**: your request text, the last few messages of the conversation,
and a summary of the design (feature names and sizes, parameters, overall size and volume). Not
sent: the file path, other projects, imported mesh data, or anything from the network / panel
tools.

Model: `claude-opus-5-5`, with Anthropic's server-side fallback enabled so a declined request can
be answered by a fallback model. Network access needed: `api.anthropic.com` (HTTPS).

If no key is set, or LinesCAD runs in a browser preview, the assistant says so and does nothing —
it never produces made-up answers.

## Update check

LinesCAD checks `download/latest.json` in the public GitHub repository 5 s after start and every
6 hours (turn off in Settings → All settings). *Install & restart* downloads the new EXE, verifies
its SHA-256 and size, and swaps it in. Override the feed with the `LCAD_UPDATE_FEED` environment
variable.
