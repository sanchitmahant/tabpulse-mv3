# TabPulse MV3 Pro — Auto-Refresher, Screen Wake Lock, DOM Diff & Gemini AI

**Live Interactive Product Console:** https://tabpulse-mv3.vercel.app/

![TabPulse MV3 Pro Live Demo](./assets/demo.gif)

Chrome Manifest V3 extension and control console built with **React 18**, **Vite**, and **Tailwind CSS** — bringing Pro auto-refresher features (`Auto Refresh Plus` feature parity with zero paywalls) together with deterministic DOM monitoring and **Gemini Flash-Lite** AI rule generation:

- **Full Control Modules (100% Unlocked):** Fixed/jittered refresh intervals, Screen Wake Lock (`navigator.wakeLock` + `chrome.power.requestKeepAwake`), Autostart URL globs, Predefined intervals, Countdown timer, Visual Timer HUD corner selector, Auto Scroll Restoration, Hard Reload (`bypassCache`), Custom Scripts injection, Hotkeys, and JSON Profile Export/Import.
- **FNV-1a DOM Change Detection:** Normalizes whitespace across CSS/XPath targets and computes 32-bit FNV-1a snapshot digests.
- **Live Gemini AI Rule Copilot (`/api/ai-rule`):** Compiles plain-English monitoring instructions via Gemini Flash-Lite (with Groq fallback) into safe bounded intervals (`>= 2s`) and keyword/regex triggers.
- **Fail-Closed Anomaly Circuit Breaker:** Automatically pauses polling if HTTP 429 rate limits, 5xx errors, or CAPTCHA walls appear.

## Quickstart & Verification

```bash
npm install
npm test        # 8/8 Node test specs passing
npm run build   # Builds dist/popup.html, dist/options.html, dist/index.html & MV3 worker
```

Load `dist/` as an unpacked Chrome Manifest V3 extension via `chrome://extensions`.
