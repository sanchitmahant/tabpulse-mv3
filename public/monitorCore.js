/**
 * Pure monitor logic shared by TabPulse MV3 Service Worker, Popup UI, and Node tests.
 */

export const BRIDGE_SYNC_URL = 'http://127.0.0.1:8765/api/extension/sync';

export const TABPULSE_PRESETS = {
  ai_engineering_boards: {
    label: 'UK AI & Python Engineering Roles',
    targetUrl: 'https://jobs.ashbyhq.com/',
    mode: 'appear',
    intervalMode: 'random',
    fixedSec: 15,
    minSec: 10,
    maxSec: 18,
    useJitter: true,
    selectorType: 'css',
    targetSelector: 'main, .ashby-job-posting-brief-list',
    keyword: '(AI Engineer|Python|FastAPI|RAG|MCP|TypeScript|London)',
    pauseOnAnomaly: true,
    playSound: true,
    desktopNotify: true,
    showHud: true,
  },
  release_watcher: {
    label: 'GitHub Releases & Changelog Monitor',
    targetUrl: 'https://github.com/anthropics/anthropic-sdk-python/releases',
    mode: 'change',
    intervalMode: 'random',
    fixedSec: 20,
    minSec: 15,
    maxSec: 30,
    useJitter: true,
    selectorType: 'css',
    targetSelector: 'main, section',
    keyword: '',
    pauseOnAnomaly: true,
    playSound: true,
    desktopNotify: true,
    showHud: true,
  },
  api_status_guard: {
    label: 'API Status & Incident Monitor',
    targetUrl: 'https://status.openai.com/',
    mode: 'appear',
    intervalMode: 'fixed',
    fixedSec: 12,
    minSec: 8,
    maxSec: 16,
    useJitter: true,
    selectorType: 'css',
    targetSelector: 'main',
    keyword: '(Degraded|Outage|Incident|Investigating)',
    pauseOnAnomaly: true,
    playSound: true,
    desktopNotify: true,
    showHud: true,
  },
};

/** Deterministic FNV-1a 32-bit digest hex string for DOM snapshot diffing. */
export function hashText(input = '') {
  let h = 0x811c9dc5;
  const s = String(input);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Computes next refresh delay (seconds) honoring Fixed/Random range and +/-20% jitter. */
export function computeNextIntervalSeconds(
  {
    intervalMode = 'fixed',
    fixedSec = 15,
    minSec = 8,
    maxSec = 15,
    useJitter = false,
  } = {},
  rng = Math.random
) {
  let base;
  if (intervalMode === 'random') {
    const rawLo = Number(minSec);
    const lo = Number.isFinite(rawLo) ? Math.max(2, rawLo) : 6;
    const rawHi = Number(maxSec);
    const hi = Number.isFinite(rawHi) ? Math.max(lo, rawHi) : lo;
    base = lo + rng() * (hi - lo);
  } else {
    const rawFixed = Number(fixedSec);
    base = Number.isFinite(rawFixed) ? Math.max(2, rawFixed) : 15;
  }
  const jitter = useJitter ? 0.8 + rng() * 0.4 : 1.0;
  return Math.max(2, Math.round(base * jitter));
}

/** Detects rate limits, CAPTCHA walls, or 5xx errors so the monitor pauses fail-closed. */
export function detectPageAnomaly(text = '', title = '') {
  const combined = `${title}\n${text}`.toLowerCase();
  const checks = [
    { rx: /enter the characters you see below|type the characters you see|robot check|verify you are human/, reason: 'CAPTCHA challenge detected' },
    { rx: /\b429 too many requests\b|rate limit exceeded|too many requests/, reason: 'HTTP 429 rate-limit detected' },
    { rx: /\b502 bad gateway\b|\b503 service unavailable\b|\b504 gateway timeout\b/, reason: 'Upstream 5xx error page detected' },
    { rx: /access denied|you don't have permission to access/, reason: 'Access denied / WAF block' },
  ];
  for (const c of checks) {
    if (c.rx.test(combined)) {
      return { blocked: true, reason: c.reason };
    }
  }
  return { blocked: false, reason: '' };
}

/** Evaluates whether the monitored page meets the configured trigger rule. */
export function evaluateMonitorCondition({
  bodyText = '',
  title = '',
  selectedText = '',
  prevHash = null,
  mode = 'appear',
  pattern = '',
  pauseOnAnomaly = true,
} = {}) {
  const effectiveText =
    selectedText !== null && selectedText !== undefined && selectedText !== ''
      ? String(selectedText)
      : String(bodyText || '');

  if (pauseOnAnomaly) {
    const anomaly = detectPageAnomaly(bodyText, title);
    if (anomaly.blocked) {
      return {
        matched: false,
        pausedForAnomaly: true,
        reason: anomaly.reason,
        nextHash: prevHash,
      };
    }
  }

  const nextHash = hashText(effectiveText.replace(/\s+/g, ' ').trim());

  if (mode === 'change') {
    const changed = Boolean(prevHash && nextHash !== prevHash);
    return {
      matched: changed,
      pausedForAnomaly: false,
      reason: changed ? `DOM changed (${prevHash} -> ${nextHash})` : 'Content unchanged',
      nextHash,
    };
  }

  const cleanPattern = (pattern || '').trim();
  if (!cleanPattern) {
    return {
      matched: false,
      pausedForAnomaly: false,
      reason: 'No keyword/regex set',
      nextHash,
    };
  }

  let found = false;
  try {
    found = new RegExp(cleanPattern, 'i').test(effectiveText);
  } catch {
    found = effectiveText.toLowerCase().includes(cleanPattern.toLowerCase());
  }

  const matched = mode === 'vanish' ? !found : found;
  return {
    matched,
    pausedForAnomaly: false,
    reason: matched
      ? `${mode === 'vanish' ? 'Vanished' : 'Found'}: ${cleanPattern}`
      : `Awaiting ${mode === 'vanish' ? 'disappearance' : 'match'} (${cleanPattern})`,
    nextHash,
  };
}

/** Computes added/removed line & salary/rate diff digest between two DOM snapshots. */
export function summarizeDomDiff(prevText = '', nextText = '') {
  const norm = (s) =>
    String(s || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  const prevLines = norm(prevText);
  const nextLines = norm(nextText);
  const prevSet = new Set(prevLines);
  const nextSet = new Set(nextLines);

  const added = nextLines.filter((l) => !prevSet.has(l)).slice(0, 6);
  const removed = prevLines.filter((l) => !nextSet.has(l)).slice(0, 4);
  const currencyHits = [
    ...new Set(added.join('\n').match(/(?:£|₹|\$)\s?\d[\d,.]*(?:\s*(?:LPA|\/hr|k))?/gi) || []),
  ].slice(0, 4);

  const summaryParts = [`+${added.length} added`, `-${removed.length} removed`];
  if (currencyHits.length > 0) summaryParts.push(`Rates: ${currencyHits.join(', ')}`);

  return {
    changed: added.length > 0 || removed.length > 0,
    addedCount: added.length,
    removedCount: removed.length,
    added,
    removed,
    currencyHits,
    digest: summaryParts.join(' · '),
  };
}

/** Deterministic Natural-Language rule compiler translating plain English prompts into TabPulse config. */
export function compileNaturalLanguageRule(prompt = '') {
  const raw = String(prompt || '').trim();
  const low = raw.toLowerCase();
  if (!raw) {
    return {
      ok: false,
      error: 'Empty prompt; provide keywords, mode intent, or timing.',
    };
  }

  let intervalMode = 'fixed';
  let fixedSec = 12;
  let minSec = 8;
  let maxSec = 14;
  const rangeMatch = low.match(/(\d+)\s*(?:-|to)\s*(\d+)\s*(?:s|sec|seconds?)/);
  const singleMatch = low.match(/(?:every|in)\s*(\d+)\s*(?:s|sec|seconds?)/);
  if (rangeMatch) {
    intervalMode = 'random';
    minSec = Math.max(2, Number(rangeMatch[1]) || 6);
    maxSec = Math.max(minSec, Number(rangeMatch[2]) || minSec + 4);
  } else if (singleMatch) {
    intervalMode = 'fixed';
    fixedSec = Math.max(2, Number(singleMatch[1]) || 12);
  }

  let mode = 'appear';
  if (/vanish|disappear|sold out|no longer|gone/.test(low)) mode = 'vanish';
  else if (/any change|diff|release|update/.test(low)) mode = 'change';

  const stop = new Set([
    'notify', 'alert', 'me', 'when', 'if', 'every', 'sec', 'secs', 'second', 'seconds', 'check',
    'refresh', 'page', 'appears', 'appear', 'on', 'the', 'in', 'or', 'and', 'for', 'with', 'to', 'any', 'change',
  ]);
  const quoted = [...raw.matchAll(/["']([^"']{2,40})["']/g)].map((m) => m[1].trim());
  const extracted = quoted.length
    ? quoted
    : raw
        .replace(/[^\w£₹$+.-\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !stop.has(w.toLowerCase()) && !/^\d+$/.test(w))
        .slice(0, 6);

  const keyword = mode === 'change' ? '' : [...new Set(extracted)].join('|');
  return {
    ok: true,
    mode,
    intervalMode,
    fixedSec,
    minSec,
    maxSec,
    useJitter: true,
    keyword: keyword || (mode === 'change' ? '' : 'Available'),
    summary: `Compiled ${mode.toUpperCase()} (${intervalMode === 'random' ? `${minSec}-${maxSec}s` : `${fixedSec}s`} + jitter) -> /${keyword || '*'}/i`,
  };
}
