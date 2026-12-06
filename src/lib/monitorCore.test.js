import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXTENSION_PROFILE,
  buildVisualTimerConfig,
  compileNaturalLanguageRule,
  computeNextIntervalSeconds,
  detectPageAnomaly,
  evaluateMonitorCondition,
  formatDurationHms,
  hashText,
  matchUrlPattern,
  summarizeDomDiff,
  validateExtensionProfile,
} from '../../public/monitorCore.js';

describe('TabPulse MV3 monitorCore', () => {
  test('computeNextIntervalSeconds enforces floor and random ranges', () => {
    assert.equal(computeNextIntervalSeconds({ intervalMode: 'fixed', fixedSec: 12, useJitter: false }), 12);
    const mid = computeNextIntervalSeconds({ intervalMode: 'random', minSec: 6, maxSec: 14, useJitter: false }, () => 0.5);
    assert.equal(mid, 10);
    assert.equal(computeNextIntervalSeconds({ intervalMode: 'fixed', fixedSec: 0, useJitter: false }), 2);
  });

  test('detectPageAnomaly halts cleanly on CAPTCHA and HTTP 429', () => {
    assert.equal(detectPageAnomaly('Enter the characters you see below', 'Robot Check').blocked, true);
    assert.equal(detectPageAnomaly('HTTP 429 Too Many Requests', 'Rate limit').blocked, true);
    assert.equal(detectPageAnomaly('AI Engineer London Python FastAPI', 'Careers').blocked, false);
  });

  test('evaluateMonitorCondition computes deterministic FNV-1a DOM change hashes', () => {
    const first = evaluateMonitorCondition({ bodyText: 'Release v1.0.0', mode: 'change', prevHash: null });
    assert.equal(first.matched, false);
    assert.equal(first.nextHash, hashText('Release v1.0.0'));

    const same = evaluateMonitorCondition({ bodyText: 'Release   v1.0.0', mode: 'change', prevHash: first.nextHash });
    assert.equal(same.matched, false);

    const changed = evaluateMonitorCondition({ bodyText: 'Release v1.1.0', mode: 'change', prevHash: first.nextHash });
    assert.equal(changed.matched, true);
  });

  test('summarizeDomDiff extracts added/removed lines accurately', () => {
    const diff = summarizeDomDiff('AI Engineer — London\nClosed Role', 'AI Engineer — London\nSenior Python Engineer — £75k');
    assert.equal(diff.changed, true);
    assert.equal(diff.addedCount, 1);
    assert.equal(diff.removedCount, 1);
    assert.ok(diff.currencyHits.some((c) => c.includes('75')));
  });

  test('compileNaturalLanguageRule compiles prompts with clamped intervals', () => {
    const compiled = compileNaturalLanguageRule('Alert every 1-14s when "Agentic AI" or "FastMCP" appears');
    assert.equal(compiled.ok, true);
    assert.equal(compiled.mode, 'appear');
    assert.equal(compiled.intervalMode, 'random');
    assert.equal(compiled.minSec, 2);
    assert.equal(compiled.maxSec, 14);
    assert.equal(compiled.keyword, 'Agentic AI|FastMCP');
    assert.equal(compileNaturalLanguageRule('').ok, false);
  });

  test('matchUrlPattern matches autostart URL globs accurately', () => {
    assert.equal(matchUrlPattern('https://jobs.ashbyhq.com/*', 'https://jobs.ashbyhq.com/monzo/123'), true);
    assert.equal(matchUrlPattern('https://jobs.ashbyhq.com/*', 'https://example.com/monzo'), false);
    assert.equal(matchUrlPattern('*', 'https://any.example/test'), true);
  });

  test('formatDurationHms and buildVisualTimerConfig normalize bounds', () => {
    assert.equal(formatDurationHms(3665), '01:01:05');
    assert.equal(formatDurationHms(-4), '00:00:00');
    assert.deepEqual(buildVisualTimerConfig('pill', 'bottom-left'), { style: 'pill', position: 'bottom-left' });
    assert.deepEqual(buildVisualTimerConfig('unknown', 'mars'), { style: 'compact', position: 'top-right' });
  });

  test('validateExtensionProfile merges bounds safely and rejects invalid JSON', () => {
    assert.equal(validateExtensionProfile('{broken').ok, false);
    const out = validateExtensionProfile(JSON.stringify({ ...DEFAULT_EXTENSION_PROFILE, defaultTimeSec: 0.1, minSec: 1 }));
    assert.equal(out.ok, true);
    assert.equal(out.profile.defaultTimeSec >= 0.5, true);
    assert.equal(out.profile.minSec >= 2, true);
  });
});
