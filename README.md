# TabPulse MV3 — DOM Diff Monitor & Natural-Language Rule Compiler

**Live Interactive Studio:** https://tabpulse-mv3.vercel.app/

![TabPulse MV3 Live Demo](./assets/demo.gif)

Chrome Manifest V3 browser extension built with **React 18**, **Vite**, and **Tailwind CSS** for deterministic page monitoring:

- **FNV-1a DOM Change Detection:** Normalizes whitespace across selected CSS/XPath targets and computes 32-bit FNV-1a snapshot digests.
- **Natural-Language Rule Compiler:** Translates plain-English monitoring instructions into bounded refresh intervals (`>= 2s` floor with +/-20% jitter) and regex match rules.
- **Fail-Closed Anomaly Circuit Breaker:** Automatically pauses polling if HTTP 429 rate limits, 5xx gateways, or CAPTCHA challenges appear.
- **Offscreen WebAudio Alerts:** Dispatches audio alerts via MV3 `chrome.offscreen` without blocking background service workers.

## Quickstart

```bash
npm install
npm test
npm run build
```

Load `dist/` as an unpacked Chrome Manifest V3 extension via `chrome://extensions`.
