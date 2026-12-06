import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  Bell,
  Check,
  Copy,
  Crosshair,
  Download,
  Globe,
  History,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import {
  TABPULSE_PRESETS,
  compileNaturalLanguageRule,
  evaluateMonitorCondition,
  summarizeDomDiff,
} from '../public/monitorCore.js';

export default function App() {
  const [activeTabId, setActiveTabId] = useState(null);
  const [activeView, setActiveView] = useState('monitor');
  const [tabData, setTabData] = useState({
    title: 'TabPulse Monitor Studio',
    url: 'https://jobs.ashbyhq.com/',
    hostname: 'jobs.ashbyhq.com',
    protocol: 'https:',
    queryParamCount: 0,
  });
  const [copiedField, setCopiedField] = useState(null);
  const [history, setHistory] = useState([]);

  const [intervalMode, setIntervalMode] = useState('random');
  const [intervalSec, setIntervalSec] = useState(12);
  const [minSec, setMinSec] = useState(8);
  const [maxSec, setMaxSec] = useState(16);
  const [useJitter, setUseJitter] = useState(true);
  const [matchMode, setMatchMode] = useState('appear');
  const [keyword, setKeyword] = useState('(AI Engineer|Python|FastAPI|RAG|MCP)');
  const [selectorType, setSelectorType] = useState('css');
  const [targetSelector, setTargetSelector] = useState('main');
  const [pauseOnAnomaly, setPauseOnAnomaly] = useState(true);
  const [playSound, setPlaySound] = useState(true);
  const [desktopNotify, setDesktopNotify] = useState(true);
  const [showHud, setShowHud] = useState(true);

  const [monitorActive, setMonitorActive] = useState(false);
  const [monitorStats, setMonitorStats] = useState({ checks: 0, hits: 0, logs: [] });
  const [nlPrompt, setNlPrompt] = useState('');
  const [nlStatus, setNlStatus] = useState('');
  const [sandboxInput, setSandboxInput] = useState(
    'Founding AI Engineer · London · Python, FastAPI, Hybrid RAG & FastMCP'
  );
  const [sandboxResult, setSandboxResult] = useState(null);

  const lastHashRef = useRef(null);
  const lastTextRef = useRef('');
  const isExtensionRuntime = typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const active = tabs?.[0];
        if (!active) return;
        setActiveTabId(active.id);
        try {
          const parsed = new URL(active.url || 'https://example.com');
          setTabData({
            title: active.title || 'Active Tab',
            url: active.url || '',
            hostname: parsed.hostname || 'unknown',
            protocol: parsed.protocol,
            queryParamCount: Array.from(parsed.searchParams.keys()).length,
          });
        } catch {
          // ignore invalid tab URL
        }
        chrome.runtime?.sendMessage({ type: 'GET_MONITOR', tabId: active.id }, (resp) => {
          const mon = resp?.monitor;
          if (mon) {
            setMonitorActive(Boolean(mon.active));
            setMonitorStats({ checks: mon.checks || 0, hits: mon.hits || 0, logs: mon.logs || [] });
          }
          if (resp?.pickedSelector) setTargetSelector(resp.pickedSelector);
        });
      });
    }
    try {
      const saved = localStorage.getItem('tabpulse_history');
      if (saved) setHistory(JSON.parse(saved));
    } catch {
      // ignore storage failure
    }
  }, []);

  const applyPreset = (key) => {
    const p = TABPULSE_PRESETS[key];
    if (!p) return;
    setIntervalMode(p.intervalMode);
    setIntervalSec(p.fixedSec);
    setMinSec(p.minSec);
    setMaxSec(p.maxSec);
    setUseJitter(p.useJitter);
    setMatchMode(p.mode);
    setKeyword(p.keyword);
    setSelectorType(p.selectorType);
    setTargetSelector(p.targetSelector);
    setPauseOnAnomaly(p.pauseOnAnomaly);
    setNlStatus(`Loaded preset: ${p.label}`);
  };

  const handleCompileNlRule = () => {
    const compiled = compileNaturalLanguageRule(nlPrompt);
    if (!compiled.ok) {
      setNlStatus(compiled.error);
      return;
    }
    setMatchMode(compiled.mode);
    setIntervalMode(compiled.intervalMode);
    setIntervalSec(compiled.fixedSec);
    setMinSec(compiled.minSec);
    setMaxSec(compiled.maxSec);
    setUseJitter(compiled.useJitter);
    setKeyword(compiled.keyword);
    setNlStatus(compiled.summary);
  };

  const runRuleSandbox = () => {
    const res = evaluateMonitorCondition({
      bodyText: sandboxInput,
      title: tabData.title,
      prevHash: lastHashRef.current,
      mode: matchMode,
      pattern: keyword,
      pauseOnAnomaly,
    });
    const diff = summarizeDomDiff(lastTextRef.current, sandboxInput);
    lastHashRef.current = res.nextHash;
    lastTextRef.current = sandboxInput;
    setSandboxResult({ ...res, diffDigest: diff.digest });
    setMonitorStats((prev) => ({
      checks: prev.checks + 1,
      hits: prev.hits + (res.matched ? 1 : 0),
      logs: [
        {
          ts: new Date().toISOString(),
          type: res.pausedForAnomaly ? 'PAUSED' : res.matched ? 'HIT' : 'CHECK',
          detail: res.reason,
        },
        ...prev.logs,
      ].slice(0, 20),
    }));
  };

  const toggleMonitor = () => {
    const next = !monitorActive;
    setMonitorActive(next);
    if (isExtensionRuntime && activeTabId) {
      chrome.runtime.sendMessage({
        type: next ? 'START_MONITOR' : 'STOP_MONITOR',
        tabId: activeTabId,
        config: {
          intervalMode,
          fixedSec: Number(intervalSec),
          minSec: Number(minSec),
          maxSec: Number(maxSec),
          useJitter,
          mode: matchMode,
          keyword,
          selectorType,
          targetSelector,
          pauseOnAnomaly,
          playSound,
          desktopNotify,
          showHud,
        },
      });
    } else if (next) {
      runRuleSandbox();
    }
  };

  const handleCopy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <div className="min-h-[540px] w-[396px] bg-[#0A0D12] text-slate-100 p-3.5 flex flex-col font-sans">
      <header className="flex items-center justify-between pb-2.5 border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-xs font-bold tracking-wide text-white">TabPulse MV3</h1>
            <p className="text-[10px] text-slate-400">DOM Diff &amp; NL Rule Monitor</p>
          </div>
        </div>
        <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${monitorActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
          {monitorActive ? 'ACTIVE' : 'STANDBY'}
        </span>
      </header>

      <nav className="grid grid-cols-3 gap-1.5 mt-2.5">
        {[
          ['monitor', 'Monitor', RefreshCw],
          ['snapshot', 'Snapshot', Globe],
          ['history', 'History', History],
        ].map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveView(id)}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
              activeView === id
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-slate-400 border border-slate-800'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </nav>

      {activeView === 'monitor' && (
        <main className="mt-3 flex flex-col gap-2.5 flex-1">
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white truncate">{tabData.hostname}</span>
              <button
                type="button"
                onClick={toggleMonitor}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                  monitorActive ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                }`}
              >
                {monitorActive ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {monitorActive ? 'Stop' : 'Arm'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="space-y-1">
                <span className="text-slate-400 text-[10px]">Trigger Mode</span>
                <select
                  value={matchMode}
                  onChange={(e) => setMatchMode(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
                >
                  <option value="appear">Keyword / Regex Appears</option>
                  <option value="vanish">Keyword Vanishes</option>
                  <option value="change">FNV-1a DOM Change</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 text-[10px]">Interval</span>
                <select
                  value={intervalMode}
                  onChange={(e) => setIntervalMode(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
                >
                  <option value="random">Random ({minSec}-{maxSec}s + jitter)</option>
                  <option value="fixed">Fixed ({intervalSec}s)</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-slate-400 text-[10px]">Match Pattern / CSS Selector ({targetSelector || '*'})</span>
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                className="w-full px-2 py-1 text-[11px] font-mono rounded bg-slate-950 border border-slate-700 text-white"
              />
            </label>

            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={pauseOnAnomaly} onChange={(e) => setPauseOnAnomaly(e.target.checked)} />
                Pause on 429 / CAPTCHA
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={playSound} onChange={(e) => setPlaySound(e.target.checked)} />
                <Bell className="w-3 h-3" /> Alert Chime
              </label>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={nlPrompt}
                onChange={(e) => setNlPrompt(e.target.value)}
                placeholder='NL Rule: Alert every 8-14s for "FastAPI" or "RAG"'
                className="flex-1 px-2 py-1 text-[10px] rounded bg-slate-950 border border-slate-700 text-white"
              />
              <button
                type="button"
                onClick={handleCompileNlRule}
                className="px-2 py-1 rounded bg-indigo-600 text-white text-[10px] font-bold cursor-pointer"
              >
                Compile
              </button>
            </div>
            {nlStatus && <div className="text-[10px] font-mono text-indigo-300 truncate">{nlStatus}</div>}
            <div className="grid grid-cols-3 gap-1">
              <button type="button" onClick={() => applyPreset('ai_engineering_boards')} className="py-1 px-1.5 rounded bg-slate-800 text-[10px] text-emerald-300 cursor-pointer">AI Roles</button>
              <button type="button" onClick={() => applyPreset('release_watcher')} className="py-1 px-1.5 rounded bg-slate-800 text-[10px] text-sky-300 cursor-pointer">Releases</button>
              <button type="button" onClick={() => applyPreset('api_status_guard')} className="py-1 px-1.5 rounded bg-slate-800 text-[10px] text-amber-300 cursor-pointer">API Status</button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="flex items-center gap-1"><Crosshair className="w-3.5 h-3.5 text-emerald-400" /> Rule Sandbox</span>
              <button type="button" onClick={runRuleSandbox} className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] cursor-pointer">Evaluate DOM</button>
            </div>
            <textarea
              rows={2}
              value={sandboxInput}
              onChange={(e) => setSandboxInput(e.target.value)}
              className="w-full px-2 py-1 text-[10px] font-mono rounded bg-slate-950 border border-slate-700 text-slate-200"
            />
            {sandboxResult && (
              <div className="text-[10px] font-mono text-slate-300">
                <span className={sandboxResult.pausedForAnomaly ? 'text-amber-400' : sandboxResult.matched ? 'text-emerald-400' : 'text-slate-400'}>
                  {sandboxResult.pausedForAnomaly ? 'PAUSED' : sandboxResult.matched ? 'MATCHED' : 'NO MATCH'}
                </span>{' '}
                · {sandboxResult.reason} ({sandboxResult.diffDigest})
              </div>
            )}
          </div>

          <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800 text-[10px] font-mono text-slate-400 flex justify-between">
            <span>Telemetry</span>
            <span>{monitorStats.checks} checks / {monitorStats.hits} hits</span>
          </div>
        </main>
      )}

      {activeView === 'snapshot' && (
        <main className="mt-3 space-y-2.5 flex-1">
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
            <div className="text-xs font-bold text-white">{tabData.title}</div>
            <div className="flex items-center gap-2 text-[10px] font-mono text-indigo-300">
              <span>{tabData.hostname}</span>
              {tabData.protocol === 'https:' ? (
                <span className="text-emerald-400 flex items-center gap-0.5"><ShieldCheck className="w-3 h-3" /> HTTPS</span>
              ) : (
                <span className="text-amber-400 flex items-center gap-0.5"><ShieldAlert className="w-3 h-3" /> {tabData.protocol}</span>
              )}
            </div>
            <div className="text-[10px] font-mono text-slate-400 break-all">{tabData.url}</div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleCopy(`[${tabData.title}](${tabData.url})`, 'md')}
              className="py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              {copiedField === 'md' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} Copy Markdown
            </button>
            <button
              type="button"
              onClick={() => handleCopy(JSON.stringify(tabData, null, 2), 'json')}
              className="py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> {copiedField === 'json' ? 'Copied JSON' : 'Copy JSON'}
            </button>
          </div>
        </main>
      )}

      {activeView === 'history' && (
        <main className="mt-3 space-y-2 flex-1">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Recent Snapshots ({history.length})</span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem('tabpulse_history');
                  setHistory([]);
                }}
                className="text-rose-400 flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Clear
              </button>
            )}
          </div>
          {history.length === 0 && <p className="text-xs text-slate-500 py-8 text-center">No snapshots recorded yet.</p>}
        </main>
      )}
    </div>
  );
}
