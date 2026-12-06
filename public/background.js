/* TabPulse v2.0 MV3 Service Worker: Auto-Refresh + CSS/XPath DOM Monitor + Local Bridge Sync */
import {
  BRIDGE_SYNC_URL,
  DEFAULT_EXTENSION_PROFILE,
  computeNextIntervalSeconds,
  evaluateMonitorCondition,
  matchUrlPattern,
  validateExtensionProfile,
} from './monitorCore.js';

const MONITOR_STORAGE_KEY = 'tabpulse_monitor_state';
const PROFILE_STORAGE_KEY = 'tabpulse_extension_profile';
const PICKED_SELECTOR_KEY = 'tabpulse_picked_selector';
const ALARM_PREFIX = 'tabpulse_watch_';

async function getProfile() {
  const res = await chrome.storage.local.get(PROFILE_STORAGE_KEY);
  const v = validateExtensionProfile(res[PROFILE_STORAGE_KEY] || DEFAULT_EXTENSION_PROFILE);
  return v.ok ? v.profile : DEFAULT_EXTENSION_PROFILE;
}

async function syncKeepAwake(monitors, profile) {
  try {
    if (!chrome.power) return;
    const anyActive = Object.values(monitors || {}).some((m) => m && m.active);
    if (anyActive && profile?.preventSleep) {
      chrome.power.requestKeepAwake('display');
    } else {
      chrome.power.releaseKeepAwake();
    }
  } catch {
    // Power permission optional in older contexts
  }
}

async function getMonitors() {
  const res = await chrome.storage.local.get(MONITOR_STORAGE_KEY);
  return res[MONITOR_STORAGE_KEY] || {};
}

async function saveMonitors(monitors) {
  await chrome.storage.local.set({ [MONITOR_STORAGE_KEY]: monitors });
}

function appendLog(monitor, entry) {
  const logs = Array.isArray(monitor.logs) ? monitor.logs : [];
  monitor.logs = [{ ts: new Date().toISOString(), ...entry }, ...logs].slice(0, 30);
}

async function ensureOffscreenSound(kind) {
  try {
    if (chrome.offscreen) {
      const exists = await chrome.offscreen.hasDocument();
      if (!exists) {
        await chrome.offscreen.createDocument({
          url: 'offscreen.html',
          reasons: ['AUDIO_PLAYBACK'],
          justification: 'Play alert chime when monitored DOM/shift condition triggers.',
        });
      }
      await chrome.runtime.sendMessage({ type: 'PLAY_CHIME', kind });
    }
  } catch {
    // Offscreen API unavailable or audio blocked; never fake audio success
  }
}

function notifyUser(tabId, title, message) {
  try {
    chrome.notifications.create(`tabpulse_${tabId}_${Date.now()}`, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
      priority: 2,
    });
  } catch {
    // Ignore if notifications denied
  }
}

async function pushToBridge(payload) {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(BRIDGE_SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(t);
    if (!resp.ok) {
      return { ok: false, status: resp.status, error: `Bridge returned HTTP ${resp.status}` };
    }
    const data = await resp.json().catch(() => ({}));
    return { ok: true, status: resp.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err?.name === 'AbortError'
        ? 'Bridge request timed out (127.0.0.1:8765)'
        : 'Local Bridge offline on http://127.0.0.1:8765',
    };
  }
}

async function updatePageHud(tabId, monitor, nextDelaySec, statusLabel) {
  if (!monitor.showHud) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (seconds, label, active, pos, style) => {
        const HUD_ID = '__tabpulse_countdown_hud__';
        let el = document.getElementById(HUD_ID);
        if (!active) {
          if (el) el.remove();
          return;
        }
        if (!el) {
          el = document.createElement('div');
          el.id = HUD_ID;
          document.body.appendChild(el);
        }
        const corner = {
          'top-left': { top: '14px', left: '14px', bottom: 'auto', right: 'auto' },
          'top-right': { top: '14px', right: '14px', bottom: 'auto', left: 'auto' },
          'bottom-left': { bottom: '14px', left: '14px', top: 'auto', right: 'auto' },
          'bottom-right': { bottom: '14px', right: '14px', top: 'auto', left: 'auto' },
        }[pos] || { top: '14px', right: '14px', bottom: 'auto', left: 'auto' };

        Object.assign(el.style, {
          position: 'fixed',
          ...corner,
          zIndex: '2147483647',
          background: style === 'pill' ? '#059669' : 'rgba(15, 23, 42, 0.94)',
          color: '#f8fafc',
          border: style === 'pill' ? '1px solid #34d399' : '1px solid rgba(16, 185, 129, 0.6)',
          borderRadius: style === 'banner' ? '6px' : '9999px',
          padding: style === 'banner' ? '8px 14px' : '6px 12px',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: '11px',
          fontWeight: '600',
          boxShadow: '0 8px 24px rgba(15, 23, 42, 0.28)',
          pointerEvents: 'none',
        });
        let rem = Number(seconds) || 0;
        if (window.__tabpulseHudTimer) clearInterval(window.__tabpulseHudTimer);
        const render = () => {
          el.textContent = `TabPulse · ${label} · next ${rem}s`;
        };
        render();
        window.__tabpulseHudTimer = setInterval(() => {
          rem = Math.max(0, rem - 1);
          render();
          if (rem <= 0) clearInterval(window.__tabpulseHudTimer);
        }, 1000);
      },
      args: [
        nextDelaySec,
        statusLabel,
        Boolean(monitor.active),
        monitor.visualTimerPosition || 'top-right',
        monitor.visualTimerStyle || 'compact',
      ],
    });
  } catch {
    // Protected chrome:// or restricted page
  }
}

async function inspectTabDom(tabId, monitor) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (selector, selectorType) => {
        const bodyText = (document.body && document.body.innerText) || '';
        const title = document.title || '';
        let selectedText = '';
        let selectorMatched = false;

        if (selector && selector.trim()) {
          if (selectorType === 'xpath') {
            try {
              const snap = document.evaluate(
                selector.trim(),
                document,
                null,
                XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
                null
              );
              const chunks = [];
              for (let i = 0; i < Math.min(snap.snapshotLength, 25); i++) {
                chunks.push(snap.snapshotItem(i)?.textContent?.trim() || '');
              }
              selectedText = chunks.filter(Boolean).join('\n');
              selectorMatched = snap.snapshotLength > 0;
            } catch {
              selectedText = '';
            }
          } else {
            try {
              const nodes = Array.from(document.querySelectorAll(selector.trim())).slice(0, 25);
              selectedText = nodes.map((n) => (n.innerText || n.textContent || '').trim()).filter(Boolean).join('\n');
              selectorMatched = nodes.length > 0;
            } catch {
              selectedText = '';
            }
          }
        }
        return { bodyText, title, selectedText, selectorMatched };
      },
      args: [monitor.targetSelector || '', monitor.selectorType || 'css'],
    });

    const evalRes = evaluateMonitorCondition({
      bodyText: result?.bodyText || '',
      title: result?.title || '',
      selectedText: result?.selectedText || '',
      prevHash: monitor.lastHash || null,
      mode: monitor.mode || 'appear',
      pattern: monitor.keyword || '',
      pauseOnAnomaly: monitor.pauseOnAnomaly !== false,
    });

    return {
      ...evalRes,
      pageTitle: result?.title || '',
      excerpt: (result?.selectedText || result?.bodyText || '').slice(0, 400),
      selectorMatched: Boolean(result?.selectorMatched),
    };
  } catch (err) {
    return {
      matched: false,
      pausedForAnomaly: false,
      reason: `DOM skipped: ${err?.message || 'restricted URL'}`,
      nextHash: monitor.lastHash || null,
    };
  }
}

async function tryArmedAutoClick(tabId, monitor) {
  if (!monitor.autoClickArmed || !monitor.clickSelector?.trim()) {
    return { clicked: false, reason: 'Auto-click disarmed' };
  }
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (sel) => {
        const el = document.querySelector(sel);
        if (!el) return { clicked: false, reason: `Selector not found: ${sel}` };
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          return { clicked: false, reason: 'Target element is hidden' };
        }
        el.click();
        return { clicked: true, text: (el.innerText || el.value || sel).trim().slice(0, 60) };
      },
      args: [monitor.clickSelector.trim()],
    });
    return result || { clicked: false, reason: 'No click response' };
  } catch (err) {
    return { clicked: false, reason: err?.message || 'Click injection failed' };
  }
}

async function reloadAndWaitComplete(tabId, hardReload = false, restoreScroll = false) {
  let savedY = 0;
  if (restoreScroll) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => window.scrollY || 0,
      });
      savedY = Number(result) || 0;
    } catch {
      savedY = 0;
    }
  }
  await chrome.tabs.reload(tabId, { bypassCache: Boolean(hardReload) });
  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      setTimeout(resolve, 450);
    };
    const onUpdated = (updatedId, info) => {
      if (updatedId === tabId && info.status === 'complete') done();
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    const timer = setTimeout(done, 7500);
  });
  if (restoreScroll && savedY > 0) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (y) => window.scrollTo({ top: y, behavior: 'instant' }),
        args: [savedY],
      });
    } catch {
      // ignore protected origin
    }
  }
}

async function scheduleNextAlarm(tabId, monitor) {
  const sec = computeNextIntervalSeconds({
    intervalMode: monitor.intervalMode,
    fixedSec: monitor.fixedSec,
    minSec: monitor.minSec,
    maxSec: monitor.maxSec,
    useJitter: monitor.useJitter,
  });
  await chrome.alarms.create(`${ALARM_PREFIX}${tabId}`, {
    delayInMinutes: Math.max(0.035, sec / 60),
  });
  return sec;
}

async function injectElementPicker(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const OVERLAY_ID = '__tabpulse_picker_outline__';
      let box = document.getElementById(OVERLAY_ID);
      if (!box) {
        box = document.createElement('div');
        box.id = OVERLAY_ID;
        Object.assign(box.style, {
          position: 'fixed',
          pointerEvents: 'none',
          border: '2px solid #2dd4bf',
          background: 'rgba(20, 184, 166, 0.14)',
          zIndex: '2147483647',
          borderRadius: '4px',
        });
        document.body.appendChild(box);
      }

      const buildSelector = (el) => {
        if (el.id) return `#${CSS.escape(el.id)}`;
        const parts = [];
        let cur = el;
        while (cur && cur.nodeType === 1 && parts.length < 4) {
          let seg = cur.tagName.toLowerCase();
          if (cur.classList && cur.classList.length > 0) {
            const cls = Array.from(cur.classList).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
            seg += cls;
          }
          parts.unshift(seg);
          if (cur.parentElement && document.querySelectorAll(parts.join(' > ')).length === 1) break;
          cur = cur.parentElement;
        }
        return parts.join(' > ');
      };

      const cleanup = () => {
        document.removeEventListener('mousemove', onMove, true);
        document.removeEventListener('click', onClick, true);
        box.remove();
      };
      const onMove = (e) => {
        const r = e.target.getBoundingClientRect();
        Object.assign(box.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
      };
      const onClick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const selector = buildSelector(e.target);
        cleanup();
        chrome.runtime.sendMessage({ type: 'ELEMENT_PICKED', selector });
      };
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('click', onClick, true);
    },
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    const monitors = await getMonitors();

    if (msg.type === 'START_MONITOR') {
      const { tabId } = msg;
      const profile = await getProfile();
      const mon = {
        tabId,
        url: msg.url || '',
        intervalMode: msg.intervalMode || 'fixed',
        fixedSec: Number(msg.fixedSec) || profile.defaultTimeSec || 12,
        minSec: Number(msg.minSec) || profile.minSec || 6,
        maxSec: Number(msg.maxSec) || profile.maxSec || 12,
        useJitter: msg.useJitter ?? profile.useJitter,
        hardReload: Boolean(msg.hardReload ?? profile.hardReload),
        autoScrollRestore: Boolean(msg.autoScrollRestore ?? profile.autoScrollRestore),
        visualTimerStyle: msg.visualTimerStyle || profile.visualTimerStyle,
        visualTimerPosition: msg.visualTimerPosition || profile.visualTimerPosition,
        mode: msg.mode || 'appear',
        keyword: msg.keyword || '',
        selectorType: msg.selectorType || 'css',
        targetSelector: msg.targetSelector || '',
        autoClickArmed: Boolean(msg.autoClickArmed),
        clickSelector: msg.clickSelector || '',
        autoStopAfterHits: Number(msg.autoStopAfterHits) || 0,
        autoStopMaxChecks: Number(msg.autoStopMaxChecks) || Number(profile.maxRefreshes) || 0,
        pauseOnAnomaly: msg.pauseOnAnomaly !== false,
        playSound: msg.playSound !== false,
        desktopNotify: msg.desktopNotify !== false,
        showHud: msg.showHud ?? profile.visualTimerEnabled,
        active: true,
        checks: 0,
        hits: 0,
        lastMatch: false,
        lastHash: null,
        logs: [],
      };
      const baseline = await inspectTabDom(tabId, mon);
      mon.lastHash = baseline.nextHash || null;
      const nextSec = await scheduleNextAlarm(tabId, mon);
      appendLog(mon, {
        type: 'START',
        detail: `${mon.mode} · next refresh in ${nextSec}s`,
      });
      monitors[String(tabId)] = mon;
      await saveMonitors(monitors);
      await syncKeepAwake(monitors, profile);
      await updatePageHud(tabId, mon, nextSec, mon.mode);
      await chrome.action.setBadgeText({ tabId, text: 'ON' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#059669' });
      sendResponse({ ok: true, monitor: mon });
      return;
    }

    if (msg.type === 'STOP_MONITOR') {
      const key = String(msg.tabId);
      const profile = await getProfile();
      await chrome.alarms.clear(`${ALARM_PREFIX}${msg.tabId}`);
      if (monitors[key]) {
        monitors[key].active = false;
        appendLog(monitors[key], { type: 'STOP', detail: 'Stopped by user' });
        await saveMonitors(monitors);
        await syncKeepAwake(monitors, profile);
        await updatePageHud(msg.tabId, monitors[key], 0, 'OFF');
      }
      await chrome.action.setBadgeText({ tabId: msg.tabId, text: '' });
      sendResponse({ ok: true, monitor: monitors[key] || null });
      return;
    }

    if (msg.type === 'GET_PROFILE') {
      sendResponse({ ok: true, profile: await getProfile() });
      return;
    }

    if (msg.type === 'SAVE_PROFILE') {
      const checked = validateExtensionProfile(msg.profile);
      if (!checked.ok) {
        sendResponse({ ok: false, error: checked.error });
        return;
      }
      await chrome.storage.local.set({ [PROFILE_STORAGE_KEY]: checked.profile });
      await syncKeepAwake(monitors, checked.profile);
      sendResponse({ ok: true, profile: checked.profile });
      return;
    }

    if (msg.type === 'GET_MONITOR') {
      const picked = await chrome.storage.local.get(PICKED_SELECTOR_KEY);
      sendResponse({
        ok: true,
        monitor: monitors[String(msg.tabId)] || null,
        pickedSelector: picked[PICKED_SELECTOR_KEY] || '',
      });
      return;
    }

    if (msg.type === 'START_ELEMENT_PICKER') {
      try {
        await injectElementPicker(msg.tabId);
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Cannot pick element on this tab' });
      }
      return;
    }

    if (msg.type === 'ELEMENT_PICKED') {
      await chrome.storage.local.set({ [PICKED_SELECTOR_KEY]: msg.selector || '' });
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === 'SYNC_TO_BRIDGE') {
      const res = await pushToBridge(msg.payload);
      sendResponse(res);
    }
  })();
  return true;
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith(ALARM_PREFIX)) return;
  const tabId = Number(alarm.name.slice(ALARM_PREFIX.length));
  const monitors = await getMonitors();
  const mon = monitors[String(tabId)];
  if (!mon || !mon.active) return;

  try {
    await reloadAndWaitComplete(tabId, mon.hardReload, mon.autoScrollRestore);
    const latestMonitors = await getMonitors();
    const current = latestMonitors[String(tabId)];
    if (!current || !current.active) return;

    current.checks += 1;
    const check = await inspectTabDom(tabId, current);
    current.lastHash = check.nextHash || current.lastHash;

    if (check.pausedForAnomaly) {
      current.active = false;
      current.lastMatch = false;
      appendLog(current, { type: 'PAUSED', detail: check.reason });
      await saveMonitors(latestMonitors);
      await chrome.alarms.clear(`${ALARM_PREFIX}${tabId}`);
      await chrome.action.setBadgeText({ tabId, text: 'WAIT' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#f59e0b' });
      await updatePageHud(tabId, current, 0, 'PAUSED');
      if (current.playSound) await ensureOffscreenSound('anomaly');
      if (current.desktopNotify) notifyUser(tabId, 'TabPulse Auto-Paused', check.reason);
      return;
    }

    current.lastMatch = check.matched;
    if (check.matched) {
      current.hits += 1;
      appendLog(current, { type: 'HIT', detail: check.reason });

      if (current.autoClickArmed) {
        const clickRes = await tryArmedAutoClick(tabId, current);
        appendLog(current, {
          type: clickRes.clicked ? 'CLICK' : 'CLICK_SKIP',
          detail: clickRes.clicked ? `Clicked: ${clickRes.text}` : clickRes.reason,
        });
      }

      await chrome.action.setBadgeText({ tabId, text: 'HIT!' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#10b981' });
      if (current.playSound) await ensureOffscreenSound('hit');
      if (current.desktopNotify) {
        notifyUser(tabId, 'TabPulse Match Triggered', `${check.reason} on ${check.pageTitle || current.url}`);
      }
      // Best-effort bridge notification (non-blocking)
      pushToBridge({
        source: 'tabpulse-mv3-monitor',
        event: 'MONITOR_HIT',
        tab: { url: current.url, title: check.pageTitle || '', excerpt: check.excerpt || '' },
        check,
        ts: new Date().toISOString(),
      });
    } else {
      appendLog(current, { type: 'POLL', detail: `#${current.checks} · ${check.reason}` });
    }

    const hitLimitReached = current.autoStopAfterHits > 0 && current.hits >= current.autoStopAfterHits;
    const checkLimitReached = current.autoStopMaxChecks > 0 && current.checks >= current.autoStopMaxChecks;
    if (hitLimitReached || checkLimitReached) {
      current.active = false;
      appendLog(current, { type: 'STOP', detail: hitLimitReached ? 'Auto-stopped on hit limit' : 'Auto-stopped on check cap' });
      await saveMonitors(latestMonitors);
      await updatePageHud(tabId, current, 0, 'DONE');
      return;
    }

    const nextSec = await scheduleNextAlarm(tabId, current);
    await saveMonitors(latestMonitors);
    await updatePageHud(tabId, current, nextSec, check.matched ? 'HIT' : current.mode);
  } catch {
    mon.active = false;
    appendLog(mon, { type: 'STOP', detail: 'Tab closed or inaccessible' });
    await saveMonitors(monitors);
    await chrome.action.setBadgeText({ tabId, text: '' });
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab?.url || !/^https?:/i.test(tab.url)) return;
  const monitors = await getMonitors();
  if (monitors[String(tabId)]?.active) return;
  const profile = await getProfile();
  const hitRule = (profile.autostartRules || []).find((r) => r.enabled && matchUrlPattern(r.pattern, tab.url));
  if (!hitRule) return;
  const mon = {
    tabId,
    url: tab.url,
    intervalMode: 'fixed',
    fixedSec: Math.max(2, Number(hitRule.intervalSec) || 15),
    minSec: profile.minSec,
    maxSec: profile.maxSec,
    useJitter: profile.useJitter,
    hardReload: profile.hardReload,
    autoScrollRestore: profile.autoScrollRestore,
    visualTimerStyle: profile.visualTimerStyle,
    visualTimerPosition: profile.visualTimerPosition,
    mode: hitRule.mode || 'appear',
    keyword: hitRule.keyword || '',
    selectorType: 'css',
    targetSelector: 'main',
    pauseOnAnomaly: true,
    playSound: true,
    desktopNotify: true,
    showHud: profile.visualTimerEnabled,
    active: true,
    checks: 0,
    hits: 0,
    lastMatch: false,
    lastHash: null,
    logs: [{ ts: new Date().toISOString(), type: 'AUTOSTART', detail: `Matched ${hitRule.pattern}` }],
  };
  monitors[String(tabId)] = mon;
  await saveMonitors(monitors);
  await syncKeepAwake(monitors, profile);
  const nextSec = await scheduleNextAlarm(tabId, mon);
  await updatePageHud(tabId, mon, nextSec, 'AUTO');
});

chrome.commands?.onCommand.addListener(async (cmd) => {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!active?.id) return;
  if (cmd === 'pick-element') {
    await injectElementPicker(active.id).catch(() => {});
  }
});
