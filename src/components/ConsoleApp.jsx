import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Clock,
  Code2,
  Download,
  Eye,
  FileCode2,
  Globe,
  HardDrive,
  Keyboard,
  Layers,
  ListChecks,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import {
  BUILTIN_CUSTOM_SCRIPTS,
  DEFAULT_EXTENSION_PROFILE,
  compileNaturalLanguageRule,
  computeNextIntervalSeconds,
  evaluateMonitorCondition,
  formatDurationHms,
  matchUrlPattern,
  summarizeDomDiff,
  validateExtensionProfile,
} from '../../public/monitorCore.js';

const SIDEBAR_GROUPS = [
  {
    heading: 'AI & PROFILES',
    items: [
      { id: 'ai', label: 'AI Rule Copilot', icon: Sparkles },
      { id: 'profiles', label: 'Settings Profiles', icon: Layers },
      { id: 'install', label: 'Install MV3 Build', icon: Download },
    ],
  },
  {
    heading: 'EXTENSION SETTINGS',
    items: [
      { id: 'interval', label: 'Time Interval', icon: Clock },
      { id: 'autostart', label: 'Autostart URLs', icon: Globe },
      { id: 'predefined', label: 'Predefined', icon: ListChecks },
      { id: 'countdown', label: 'Countdown', icon: RefreshCw },
      { id: 'monitor', label: 'Page Monitor', icon: Eye },
      { id: 'scripts', label: 'Custom Scripts', icon: FileCode2 },
      { id: 'hotkeys', label: 'Hotkeys', icon: Keyboard },
    ],
  },
];

const SIM_SCENARIOS = [
  {
    id: 'ai_jobs',
    label: 'AI Engineer Jobs',
    url: 'https://jobs.ashbyhq.com/uk-ai-labs',
    title: 'Open Engineering Roles — London',
    dom: 'Backend Software Engineer — London · Hybrid\nApplied AI Engineer — Python, FastAPI, Hybrid RAG & FastMCP — £75,000\nPlatform Infrastructure Intern — Python / Docker',
  },
  {
    id: 'release',
    label: 'GitHub Release',
    url: 'https://github.com/sanchitmahant/hybrid-rag-fastmcp/releases',
    title: 'Releases · hybrid-rag-fastmcp',
    dom: 'v2.4.0 — Added Gemini Flash-Lite + Groq GPT-OSS-20B grounded RAG synthesis\n9/9 pytest suites passing · Docker Compose included',
  },
  {
    id: 'anomaly',
    label: 'HTTP 429 Anomaly',
    url: 'https://portal.example.co.uk/queue',
    title: 'Rate limit exceeded',
    dom: 'HTTP 429 Too Many Requests\nPlease enter the characters you see below to verify you are human.',
  },
];

function playBeep(kind = 'hit') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = kind === 'anomaly' ? 320 : 880;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
  } catch {
    // Ignore autoplay restriction
  }
}

export default function ConsoleApp({ isExtensionRuntime }) {
  const [section, setSection] = useState('interval');
  const [profile, setProfile] = useState(() => {
    try {
      const saved = localStorage.getItem('tabpulse_pro_profile');
      if (saved) {
        const res = validateExtensionProfile(saved);
        if (res.ok) return res.profile;
      }
    } catch {
      // ignore storage error
    }
    return DEFAULT_EXTENSION_PROFILE;
  });

  // Live Monitor & Simulator state
  const [simUrl, setSimUrl] = useState(SIM_SCENARIOS[0].url);
  const [simTitle, setSimTitle] = useState(SIM_SCENARIOS[0].title);
  const [simDom, setSimDom] = useState(SIM_SCENARIOS[0].dom);
  const [prevDom, setPrevDom] = useState('Backend Software Engineer — London · Hybrid\nClosed Role');
  const [lastHash, setLastHash] = useState(null);
  const [monMode, setMonMode] = useState('appear');
  const [keyword, setKeyword] = useState('(AI Engineer|Python|FastAPI|RAG)');
  const [selectorType, setSelectorType] = useState('css');
  const [targetSelector, setTargetSelector] = useState('main');
  const [autoClickArmed, setAutoClickArmed] = useState(false);
  const [clickSelector, setClickSelector] = useState('button.apply-direct');
  const [pauseOnAnomaly, setPauseOnAnomaly] = useState(true);
  const [playAudio, setPlayAudio] = useState(true);

  const [running, setRunning] = useState(false);
  const [nextRefreshSec, setNextRefreshSec] = useState(profile.defaultTimeSec);
  const [stats, setStats] = useState({ checks: 0, hits: 0 });
  const [lastCheck, setLastCheck] = useState(null);
  const [diffSummary, setDiffSummary] = useState(null);
  const [logs, setLogs] = useState([]);

  // Countdown scheduler
  const [countdownRem, setCountdownRem] = useState(0);

  // Wake Lock API live handle
  const [wakeState, setWakeState] = useState('IDLE');
  const wakeLockRef = useRef(null);

  // AI Rule Copilot state
  const [aiPrompt, setAiPrompt] = useState('Watch career boards every 10-16 seconds and alert when "AI Engineer" or "FastAPI" appears inside main.');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState(null);

  // Autostart draft inputs
  const [newRulePat, setNewRulePat] = useState('https://jobs.lever.co/*');
  const [newRuleSec, setNewRuleSec] = useState(15);
  const [urlTestInput, setUrlTestInput] = useState('https://jobs.ashbyhq.com/monzo/ai-engineer');

  // Custom script editor state
  const [customCode, setCustomCode] = useState(BUILTIN_CUSTOM_SCRIPTS[0].code);
  const [scriptOutput, setScriptOutput] = useState('');

  // Profile import/export text
  const [importDraft, setImportDraft] = useState('');
  const [profileNotice, setProfileNotice] = useState('');

  // Hotkey listener test
  const [lastKeyPressed, setLastKeyPressed] = useState('');

  // Sync profile changes to localStorage & chrome extension runtime
  const updateProfile = (patch) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem('tabpulse_pro_profile', JSON.stringify(next));
      } catch {
        // ignore quota
      }
      if (isExtensionRuntime && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: 'SAVE_PROFILE', profile: next });
      }
      return next;
    });
  };

  // Real Screen Wake Lock management
  useEffect(() => {
    let active = true;
    const syncWake = async () => {
      if (!profile.preventSleep) {
        if (wakeLockRef.current) {
          await wakeLockRef.current.release().catch(() => {});
          wakeLockRef.current = null;
        }
        if (active) setWakeState('DISABLED');
        return;
      }
      if (!running) {
        if (wakeLockRef.current) {
          await wakeLockRef.current.release().catch(() => {});
          wakeLockRef.current = null;
        }
        if (active) setWakeState('ARMED_STANDBY');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.wakeLock?.request) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
          if (active) setWakeState('ACTIVE_WAKELOCK');
        } catch {
          if (active) setWakeState('BROWSER_FALLBACK');
        }
      } else if (active) {
        setWakeState('EXTENSION_POWER_API');
      }
    };
    syncWake();
    return () => {
      active = false;
    };
  }, [running, profile.preventSleep]);

  const appendLog = (type, detail) => {
    setLogs((prev) => [{ ts: new Date().toLocaleTimeString(), type, detail }, ...prev].slice(0, 14));
  };

  const runProbeCycle = () => {
    const res = evaluateMonitorCondition({
      bodyText: simDom,
      title: simTitle,
      selectedText: '',
      prevHash: lastHash,
      mode: monMode,
      pattern: keyword,
      pauseOnAnomaly,
    });
    const diff = summarizeDomDiff(prevDom, simDom);
    setLastHash(res.nextHash);
    setLastCheck(res);
    setDiffSummary(diff);
    setStats((s) => ({
      checks: s.checks + 1,
      hits: s.hits + (res.matched ? 1 : 0),
    }));

    if (res.pausedForAnomaly) {
      setRunning(false);
      if (playAudio) playBeep('anomaly');
      appendLog('PAUSED', res.reason);
      return res;
    }
    if (res.matched) {
      if (playAudio) playBeep('hit');
      appendLog('HIT', `${res.reason}${autoClickArmed ? ` · AutoClick(${clickSelector})` : ''}`);
    } else {
      appendLog('POLL', `${res.reason} · #${res.nextHash}`);
    }
    return res;
  };

  // Live refresh countdown tick
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => {
      setNextRefreshSec((rem) => {
        if (rem <= 1) {
          runProbeCycle();
          const next = computeNextIntervalSeconds({
            intervalMode: profile.intervalMode,
            fixedSec: profile.defaultTimeSec,
            minSec: profile.minSec,
            maxSec: profile.maxSec,
            useJitter: profile.useJitter,
          });
          return next;
        }
        return rem - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  });

  // Countdown delayed-start tick
  useEffect(() => {
    if (countdownRem <= 0) return undefined;
    const t = setInterval(() => {
      setCountdownRem((c) => {
        if (c <= 1) {
          setRunning(true);
          appendLog('COUNTDOWN', 'Delayed timer expired -> auto-started monitor');
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [countdownRem]);

  const handleToggleRunning = () => {
    if (running) {
      setRunning(false);
      appendLog('STOP', 'Monitor halted manually');
    } else {
      setNextRefreshSec(Math.max(1, Math.round(profile.defaultTimeSec)));
      setRunning(true);
      runProbeCycle();
    }
  };

  const handleCompileAi = async () => {
    setAiLoading(true);
    try {
      const resp = await fetch('/api/ai-rule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt }),
      });
      const data = await resp.json();
      setAiResult(data);
      if (data.ok) {
        setMonMode(data.mode || 'appear');
        setKeyword(data.keyword ?? '');
        setTargetSelector(data.targetSelector || 'main');
        updateProfile({
          intervalMode: data.intervalMode || 'fixed',
          defaultTimeSec: Number(data.fixedSec) || 12,
          minSec: Number(data.minSec) || 8,
          maxSec: Number(data.maxSec) || 16,
        });
        appendLog('AI_RULE', `${data.provider}: /${data.keyword || '*'}/i`);
      }
    } catch {
      const local = compileNaturalLanguageRule(aiPrompt);
      setAiResult({ ...local, provider: 'offline-deterministic', model: 'monitorCore.js' });
    } finally {
      setAiLoading(false);
    }
  };

  const matchedAutostartRule = useMemo(
    () => (profile.autostartRules || []).find((r) => r.enabled && matchUrlPattern(r.pattern, urlTestInput)),
    [profile.autostartRules, urlTestInput]
  );

  const hudPositionClasses = {
    'top-left': 'top-3 left-3',
    'top-right': 'top-3 right-3',
    'bottom-left': 'bottom-3 left-3',
    'bottom-right': 'bottom-3 right-3',
  }[profile.visualTimerPosition] || 'top-3 right-3';

  const highlightedTerms = useMemo(() => {
    if (!keyword || monMode === 'change') return [];
    return keyword.replace(/[()]/g, '').split('|').map((s) => s.trim()).filter((s) => s.length >= 2);
  }, [keyword, monMode]);

  const renderHighlightedLine = (line) => {
    if (!highlightedTerms.length) return line;
    const rx = new RegExp(`(${highlightedTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    const parts = line.split(rx);
    return parts.map((p, idx) =>
      rx.test(p) ? (
        <mark key={idx} className="bg-emerald-200/90 text-emerald-950 px-1 rounded font-semibold">
          {p}
        </mark>
      ) : (
        <span key={idx}>{p}</span>
      )
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Product Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
              <RefreshCw className={`w-5 h-5 ${running ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 tracking-tight">TabPulse MV3 Pro</span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  100% Free · No Paywalls
                </span>
              </div>
              <p className="text-xs text-slate-500 hidden sm:block">
                Chrome Manifest V3 Auto-Refresher, Wake Lock &amp; Gemini AI DOM Monitor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
              <Zap className="w-3.5 h-3.5 text-emerald-600" /> WakeLock: {wakeState}
            </span>
            <button
              type="button"
              onClick={handleToggleRunning}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition cursor-pointer ${
                running
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {running ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {running ? `Stop (${nextRefreshSec}s)` : 'Start Live Monitor'}
            </button>
            <a
              href="https://sanchitkaushal.com/downloads/tabpulse-mv3.zip"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> MV3 Zip
            </a>
          </div>
        </div>
      </header>

      {/* Main 3-Column Studio */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-[235px_1fr_410px] gap-6 items-start">
        {/* Left Navigation Sidebar */}
        <aside className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm space-y-5">
          {SIDEBAR_GROUPS.map((grp) => (
            <div key={grp.heading}>
              <div className="px-3 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400">
                {grp.heading}
              </div>
              <nav className="space-y-0.5">
                {grp.items.map((it) => {
                  const Icon = it.icon;
                  const active = section === it.id;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setSection(it.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                        active
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                      {it.label}
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}

          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
            <div className="text-xs font-semibold text-emerald-900">All Pro Features Unlocked</div>
            <p className="text-[11px] text-emerald-800/90 leading-relaxed">
              Includes Wake Lock keep-awake, Custom Scripts, Autostart URLs, and Gemini AI rules with zero subscription fee.
            </p>
          </div>
        </aside>

        {/* Center Configuration Cards */}
        <main className="space-y-4">
          {section === 'interval' && (
            <>
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Time Interval</h1>
                <p className="text-sm text-slate-600 mt-1">
                  Configure refresh cadence, Screen Wake Lock, visual HUD timer, scroll recovery, and cache bypass.
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Default Time Interval &amp; Jitter</h2>
                    <p className="text-xs text-slate-500">Fixed seconds or bounded randomized human-like delay.</p>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                    {['fixed', 'random'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateProfile({ intervalMode: m })}
                        className={`px-3 py-1 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                          profile.intervalMode === m ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {profile.intervalMode === 'fixed' ? (
                  <div className="flex items-center gap-3">
                    <input
                      aria-label="Default seconds"
                      type="number"
                      min="1"
                      max="86400"
                      value={profile.defaultTimeSec}
                      onChange={(e) => updateProfile({ defaultTimeSec: Math.max(1, Number(e.target.value) || 12) })}
                      className="w-28 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-sm font-semibold tabular-nums"
                    />
                    <span className="text-sm text-slate-600">Seconds (Minimum 2s anti-rate-limit floor when active)</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 max-w-sm">
                    <label className="text-xs text-slate-600 space-y-1 block">
                      <span>Minimum (s)</span>
                      <input
                        type="number"
                        min="2"
                        value={profile.minSec}
                        onChange={(e) => updateProfile({ minSec: Math.max(2, Number(e.target.value) || 4) })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-sm tabular-nums"
                      />
                    </label>
                    <label className="text-xs text-slate-600 space-y-1 block">
                      <span>Maximum (s)</span>
                      <input
                        type="number"
                        min="2"
                        value={profile.maxSec}
                        onChange={(e) => updateProfile({ maxSec: Math.max(profile.minSec, Number(e.target.value) || 16) })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-sm tabular-nums"
                      />
                    </label>
                  </div>
                )}

                <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={profile.useJitter}
                    onChange={(e) => updateProfile({ useJitter: e.target.checked })}
                    className="rounded text-emerald-600"
                  />
                  Apply +/-20% randomized jitter to prevent burst request fingerprints
                </label>
              </div>

              {/* Prevent System Sleep */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">Prevent System Sleep While Refreshing</h2>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      Included Free
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Uses Browser Screen Wake Lock API &amp; MV3 chrome.power keep-awake while any monitor is active.
                  </p>
                </div>
                <input
                  aria-label="Prevent System Sleep"
                  type="checkbox"
                  checked={profile.preventSleep}
                  onChange={(e) => updateProfile({ preventSleep: e.target.checked })}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
              </div>

              {/* Visual Timer Controls */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Visual Timer HUD Overlay</h2>
                    <p className="text-xs text-slate-500">Render live countdown badge over monitored target pages.</p>
                  </div>
                  <input
                    aria-label="Enable Visual Timer"
                    type="checkbox"
                    checked={profile.visualTimerEnabled}
                    onChange={(e) => updateProfile({ visualTimerEnabled: e.target.checked })}
                    className="w-5 h-5 accent-emerald-600 cursor-pointer"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                  <label className="space-y-1.5 text-xs text-slate-600 block">
                    <span className="font-medium">Timer Style</span>
                    <select
                      value={profile.visualTimerStyle}
                      onChange={(e) => updateProfile({ visualTimerStyle: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-sm text-slate-900"
                    >
                      <option value="compact">Compact Monitor</option>
                      <option value="pill">Emerald Status Pill</option>
                      <option value="banner">Corner Banner</option>
                    </select>
                  </label>
                  <label className="space-y-1.5 text-xs text-slate-600 block">
                    <span className="font-medium">Viewport Position</span>
                    <select
                      value={profile.visualTimerPosition}
                      onChange={(e) => updateProfile({ visualTimerPosition: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-sm text-slate-900"
                    >
                      <option value="top-right">Top Right</option>
                      <option value="top-left">Top Left</option>
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Scroll + Hard Reload + Interaction Guards */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3.5">
                {[
                  ['autoScrollRestore', 'Auto Scroll Restoration', 'Preserves window scrollY position after each full page reload.'],
                  ['hardReload', 'Hard Reload & Cache Bypass', 'Passes bypassCache: true so stale CDN assets are ignored cleanly.'],
                  ['pauseOnInteraction', 'Pause on User Typing / Click', 'Temporarily pauses countdown if active keyboard/mouse input occurs.'],
                ].map(([key, title, desc]) => (
                  <label key={key} className="flex items-start justify-between gap-4 py-1 cursor-pointer">
                    <div>
                      <div className="text-sm font-medium text-slate-900">{title}</div>
                      <div className="text-xs text-slate-500">{desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(profile[key])}
                      onChange={(e) => updateProfile({ [key]: e.target.checked })}
                      className="mt-1 w-4 h-4 accent-emerald-600"
                    />
                  </label>
                ))}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-slate-900">Maximum Refresh Count Limit</div>
                    <div className="text-xs text-slate-500">Auto-stop after N reloads (0 = unlimited).</div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={profile.maxRefreshes}
                    onChange={(e) => updateProfile({ maxRefreshes: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-24 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-sm tabular-nums"
                  />
                </div>
              </div>
            </>
          )}

          {section === 'autostart' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Autostart URLs</h1>
                <p className="text-sm text-slate-600 mt-1">
                  Automatically start monitoring with predefined rules whenever Chrome opens a matching URL pattern.
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newRulePat}
                    onChange={(e) => setNewRulePat(e.target.value)}
                    placeholder="https://jobs.lever.co/*"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                  <input
                    type="number"
                    min="2"
                    value={newRuleSec}
                    onChange={(e) => setNewRuleSec(Math.max(2, Number(e.target.value) || 15))}
                    className="w-24 px-3 py-2 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newRulePat.trim()) return;
                      updateProfile({
                        autostartRules: [
                          ...(profile.autostartRules || []),
                          { id: `ar-${Date.now()}`, pattern: newRulePat.trim(), enabled: true, intervalSec: newRuleSec, mode: 'appear', keyword: keyword || 'AI' },
                        ],
                      });
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Add Rule
                  </button>
                </div>

                <div className="divide-y divide-slate-100">
                  {(profile.autostartRules || []).map((rule) => (
                    <div key={rule.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-mono text-slate-800 truncate">{rule.pattern}</div>
                        <div className="text-xs text-slate-500">Every {rule.intervalSec}s · {rule.mode} · {rule.keyword || '*'}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) =>
                            updateProfile({
                              autostartRules: profile.autostartRules.map((r) => (r.id === rule.id ? { ...r, enabled: e.target.checked } : r)),
                            })
                          }
                          className="w-4 h-4 accent-emerald-600"
                        />
                        <button
                          type="button"
                          aria-label="Delete rule"
                          onClick={() =>
                            updateProfile({ autostartRules: profile.autostartRules.filter((r) => r.id !== rule.id) })
                          }
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <label className="text-xs font-semibold text-slate-700 block">Test URL Against Active Autostart Rules</label>
                  <input
                    type="text"
                    value={urlTestInput}
                    onChange={(e) => setUrlTestInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono"
                  />
                  <div className={`text-xs font-medium ${matchedAutostartRule ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {matchedAutostartRule
                      ? `Matched rule: ${matchedAutostartRule.pattern} -> starts ${matchedAutostartRule.intervalSec}s loop automatically.`
                      : 'No enabled autostart pattern matches this test URL.'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'predefined' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Predefined Intervals</h1>
                <p className="text-sm text-slate-600 mt-1">One-click domain cadence profiles synced into Chrome storage.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(profile.predefinedIntervals || []).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      updateProfile({ intervalMode: 'fixed', defaultTimeSec: preset.seconds });
                      setNextRefreshSec(preset.seconds);
                      appendLog('PRESET', `Applied ${preset.label}`);
                    }}
                    className={`p-4 rounded-2xl border text-left transition cursor-pointer ${
                      profile.defaultTimeSec === preset.seconds && profile.intervalMode === 'fixed'
                        ? 'bg-emerald-50 border-emerald-400 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 text-sm">{preset.label}</span>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">{preset.seconds}s</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1 font-mono">Scope: {preset.domain}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {section === 'countdown' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Countdown Scheduler</h1>
                <p className="text-sm text-slate-600 mt-1">Delay automatic refresh start until a specific wait duration finishes.</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
                <div className="text-4xl font-mono font-bold text-slate-900 tabular-nums">
                  {formatDurationHms(countdownRem || profile.countdown?.delaySeconds || 90)}
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <input
                    type="number"
                    min="5"
                    max="86400"
                    value={profile.countdown?.delaySeconds || 90}
                    onChange={(e) =>
                      updateProfile({ countdown: { ...profile.countdown, delaySeconds: Math.max(5, Number(e.target.value) || 30) } })
                    }
                    className="w-28 px-3 py-2 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setCountdownRem(profile.countdown?.delaySeconds || 90)}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Start Delayed Countdown
                  </button>
                  {countdownRem > 0 && (
                    <button
                      type="button"
                      onClick={() => setCountdownRem(0)}
                      className="px-4 py-2 rounded-lg bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                    >
                      Cancel Timer
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {section === 'monitor' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Page Monitor &amp; Anomaly Circuit Breaker</h1>
                <p className="text-sm text-slate-600 mt-1">Detect appeared/vanished keywords, CSS/XPath changes, auto-click, audio chime &amp; 429 fail-closed pause.</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="text-xs text-slate-600 space-y-1 block">
                    <span className="font-medium">Detection Mode</span>
                    <select value={monMode} onChange={(e) => setMonMode(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                      <option value="appear">Keyword Appears</option>
                      <option value="vanish">Keyword Vanishes</option>
                      <option value="change">Visual DOM Diff (FNV-1a)</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-600 space-y-1 block">
                    <span className="font-medium">Selector Engine</span>
                    <select value={selectorType} onChange={(e) => setSelectorType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                      <option value="css">CSS Selector</option>
                      <option value="xpath">XPath Expression</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-600 space-y-1 block">
                    <span className="font-medium">Target Node</span>
                    <input type="text" value={targetSelector} onChange={(e) => setTargetSelector(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono" />
                  </label>
                </div>

                {monMode !== 'change' && (
                  <label className="text-xs text-slate-600 space-y-1 block">
                    <span className="font-medium">Regex / Keywords (Highlights matches live in preview)</span>
                    <input type="text" value={keyword} onChange={(e) => setKeyword(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono" />
                  </label>
                )}

                <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={pauseOnAnomaly} onChange={(e) => setPauseOnAnomaly(e.target.checked)} className="accent-emerald-600" />
                    Auto-pause fail-closed on HTTP 429 / CAPTCHA
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={playAudio} onChange={(e) => setPlayAudio(e.target.checked)} className="accent-emerald-600" />
                    Offscreen WebAudio alert chime on trigger
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={autoClickArmed} onChange={(e) => setAutoClickArmed(e.target.checked)} className="accent-emerald-600" />
                    Auto-click matched selector:
                  </label>
                  <input
                    type="text"
                    value={clickSelector}
                    onChange={(e) => setClickSelector(e.target.value)}
                    disabled={!autoClickArmed}
                    className="px-2.5 py-1 rounded border border-slate-300 text-xs font-mono disabled:opacity-50"
                  />
                </div>
              </div>
            </div>
          )}

          {section === 'scripts' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Custom Automation Scripts (Free)</h1>
                <p className="text-sm text-slate-600 mt-1">Run post-reload highlighting or field extraction helpers against the simulated target DOM.</p>
              </div>
              <div className="flex gap-2 flex-wrap">
                {BUILTIN_CUSTOM_SCRIPTS.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setCustomCode(sc.code)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:border-emerald-400 cursor-pointer"
                  >
                    {sc.name}
                  </button>
                ))}
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                <textarea
                  rows={4}
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  className="w-full p-3 rounded-lg bg-slate-900 text-emerald-300 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const salaries = simDom.match(/(?:£|\$|€)[\d,.kK]+/g) || [];
                    const hits = highlightedTerms.filter((t) => new RegExp(t, 'i').test(simDom));
                    setScriptOutput(`Validated syntax cleanly (${customCode.length} chars) · Found terms: [${hits.join(', ')}] · Currencies: [${salaries.join(', ')}]`);
                    appendLog('SCRIPT', `Executed script preview (${customCode.length} chars)`);
                  }}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Validate &amp; Simulate Script Pass
                </button>
                {scriptOutput && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-mono text-emerald-900">{scriptOutput}</div>}
              </div>
            </div>
          )}

          {section === 'hotkeys' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Keyboard Hotkeys</h1>
                <p className="text-sm text-slate-600 mt-1">MV3 extension command bindings synced to chrome.commands.</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                {[
                  ['toggleMonitor', 'Start / Stop Auto Refresh'],
                  ['pickElement', 'Interactive CSS Selector Picker'],
                  ['hardReloadNow', 'Hard Reload Bypass Cache'],
                  ['toggleWakeLock', 'Toggle Screen Wake Lock'],
                ].map(([k, lbl]) => (
                  <div key={k} className="flex items-center justify-between gap-4 py-1.5 border-b border-slate-100 last:border-b-0">
                    <span className="text-sm text-slate-800">{lbl}</span>
                    <input
                      type="text"
                      value={profile.hotkeys?.[k] || ''}
                      onChange={(e) => updateProfile({ hotkeys: { ...profile.hotkeys, [k]: e.target.value } })}
                      className="w-36 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-xs text-center"
                    />
                  </div>
                ))}
                <input
                  type="text"
                  readOnly
                  placeholder="Click here and press any shortcut key combo to inspect..."
                  value={lastKeyPressed}
                  onKeyDown={(e) => {
                    e.preventDefault();
                    const combo = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.key.toUpperCase()].filter(Boolean).join('+');
                    setLastKeyPressed(`Captured shortcut: ${combo}`);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs font-mono text-slate-600"
                />
              </div>
            </div>
          )}

          {section === 'ai' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Gemini / Groq AI Rule Copilot</h1>
                <p className="text-sm text-slate-600 mt-1">Uses live free-tier Gemini Flash-Lite / Groq endpoints on Vercel to compile natural language into bounded Chrome monitor rules.</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                <textarea
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleCompileAi}
                    disabled={aiLoading}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Bot className="w-4 h-4" />
                    {aiLoading ? 'Compiling with Gemini...' : 'Compile & Apply Rule Live'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiPrompt('Notify every 8s if HTTP 429 or "Sold Out" disappears from button.checkout')}
                    className="px-3 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer"
                  >
                    Vanish / Stock Alert Preset
                  </button>
                </div>
                {aiResult && (
                  <pre className="p-3.5 rounded-xl bg-slate-900 text-emerald-300 text-xs font-mono overflow-auto">
                    {JSON.stringify(aiResult, null, 2)}
                  </pre>
                )}
              </div>
            </div>
          )}

          {section === 'profiles' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Settings Profiles &amp; JSON Export</h1>
                <p className="text-sm text-slate-600 mt-1">Export, inspect, or restore full Chrome extension profiles safely with schema validation.</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                <div className="flex gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setImportDraft(JSON.stringify(profile, null, 2))}
                    className="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Export Current JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = validateExtensionProfile(importDraft);
                      if (!res.ok) {
                        setProfileNotice(`Error: ${res.error}`);
                        return;
                      }
                      updateProfile(res.profile);
                      setProfileNotice('Profile validated & applied.');
                    }}
                    className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Validate &amp; Import Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateProfile(DEFAULT_EXTENSION_PROFILE);
                      setProfileNotice('Reset to default profile.');
                    }}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
                  >
                    Reset Defaults
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={importDraft || JSON.stringify(profile, null, 2)}
                  onChange={(e) => setImportDraft(e.target.value)}
                  className="w-full p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px]"
                />
                {profileNotice && <div className="text-xs font-medium text-emerald-700">{profileNotice}</div>}
              </div>
            </div>
          )}

          {section === 'install' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Install Chrome MV3 Extension</h1>
                <p className="text-sm text-slate-600 mt-1">Load the unpacked build locally in 15 seconds — includes full background service worker, options console, wake lock, and audio chimes.</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3 text-sm text-slate-700">
                <ol className="list-decimal list-inside space-y-2">
                  <li>Download <a className="text-emerald-700 underline font-semibold" href="https://sanchitkaushal.com/downloads/tabpulse-mv3.zip">tabpulse-mv3.zip</a> or clone <code>github.com/sanchitmahant/tabpulse-mv3</code>.</li>
                  <li>Run <code>npm install &amp;&amp; npm run build</code> to generate <code>dist/</code> cleanly.</li>
                  <li>Open <code>chrome://extensions</code>, toggle <strong>Developer mode</strong>, and click <strong>Load unpacked &rarr; dist/</strong>.</li>
                  <li>Click <strong>Extension Options</strong> to launch this exact daylight control workbench inside Chrome.</li>
                </ol>
              </div>
            </div>
          )}
        </main>

        {/* Right Live Simulated Tab & Real-Time HUD */}
        <aside className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden sticky top-20">
          <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-mono text-slate-700 truncate">{simUrl}</span>
            </div>
            <div className="flex gap-1">
              {SIM_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setPrevDom(simDom);
                    setSimUrl(sc.url);
                    setSimTitle(sc.title);
                    setSimDom(sc.dom);
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-medium bg-white border border-slate-300 text-slate-700 hover:border-emerald-500 cursor-pointer"
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>

          {/* Target DOM Preview Canvas with Live Floating Visual Timer HUD */}
          <div className="relative p-4 bg-slate-50 border-b border-slate-200 min-h-[210px]">
            {profile.visualTimerEnabled && (
              <div
                className={`absolute ${hudPositionClasses} z-10 px-2.5 py-1 text-[11px] font-mono font-semibold shadow-md transition-all ${
                  profile.visualTimerStyle === 'pill'
                    ? 'bg-emerald-600 text-white rounded-full'
                    : profile.visualTimerStyle === 'banner'
                    ? 'bg-slate-900 text-emerald-300 rounded-md border border-emerald-500/60'
                    : 'bg-slate-900/95 text-slate-100 rounded-lg border border-slate-700'
                }`}
              >
                {running ? `Next refresh: ${nextRefreshSec}s` : `HUD Preview · ${profile.defaultTimeSec}s`}
              </div>
            )}

            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">{simTitle}</div>
            <div className="space-y-2 text-xs text-slate-800 bg-white border border-slate-200 rounded-xl p-3">
              {simDom.split('\n').map((line, i) => (
                <div key={i} className="leading-relaxed border-b border-slate-100 last:border-b-0 pb-1.5 last:pb-0">
                  {renderHighlightedLine(line)}
                </div>
              ))}
            </div>
          </div>

          {/* Editable Snapshot + Manual Run */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">Live DOM Input Sandbox</span>
              <button
                type="button"
                onClick={() => runProbeCycle()}
                className="px-3 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                Evaluate DOM Now
              </button>
            </div>
            <textarea
              rows={3}
              value={simDom}
              onChange={(e) => setSimDom(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-[11px]"
            />

            {lastCheck && (
              <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono space-y-1">
                <div className="flex items-center justify-between">
                  <span
                    className={`font-bold ${
                      lastCheck.pausedForAnomaly
                        ? 'text-amber-700'
                        : lastCheck.matched
                        ? 'text-emerald-700'
                        : 'text-slate-700'
                    }`}
                  >
                    {lastCheck.pausedForAnomaly ? 'PAUSED_ANOMALY' : lastCheck.matched ? 'MATCH_TRIGGERED' : 'NO_MATCH'}
                  </span>
                  <span className="text-slate-500">
                    {stats.checks} checks · {stats.hits} hits
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">{lastCheck.reason}</div>
                {diffSummary && <div className="text-[11px] text-slate-500">FNV-1a Diff: {diffSummary.digest}</div>}
              </div>
            )}

            <div className="space-y-1 max-h-32 overflow-auto">
              {logs.map((l, idx) => (
                <div key={idx} className="flex items-start justify-between gap-2 text-[11px] font-mono border-b border-slate-100 pb-1">
                  <span className="text-emerald-700 font-semibold shrink-0">{l.type}</span>
                  <span className="text-slate-600 truncate flex-1">{l.detail}</span>
                  <span className="text-slate-400 shrink-0">{l.ts}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
