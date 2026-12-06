import React from 'react';
import ConsoleApp from './components/ConsoleApp.jsx';
import {
  TABPULSE_PRESETS,
  compileNaturalLanguageRule,
  evaluateMonitorCondition,
  summarizeDomDiff,
} from '../public/monitorCore.js';

function CompactPopup({ isExtensionRuntime }) {
  const [status, setStatus] = React.useState('STANDBY');
  const [active, setActive] = React.useState(false);
  const [sec, setSec] = React.useState(12);
  const [kw, setKw] = React.useState('(AI Engineer|Python|FastAPI)');
  const [sampleOut, setSampleOut] = React.useState('Ready.');

  const openFullSettings = () => {
    if (isExtensionRuntime && chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open('options.html', '_blank', 'noopener,noreferrer');
    }
  };

  const toggle = () => {
    const next = !active;
    setActive(next);
    setStatus(next ? 'ACTIVE' : 'STANDBY');
    if (isExtensionRuntime && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs?.[0];
        if (!tab?.id) return;
        chrome.runtime.sendMessage({
          type: next ? 'START_MONITOR' : 'STOP_MONITOR',
          tabId: tab.id,
          url: tab.url || '',
          fixedSec: sec,
          keyword: kw,
          mode: 'appear',
        });
      });
    } else {
      const res = evaluateMonitorCondition({
        bodyText: 'Applied AI Engineer — Python FastAPI RAG',
        mode: 'appear',
        pattern: kw,
      });
      setSampleOut(`${res.matched ? 'MATCH' : 'MISS'} · ${res.reason}`);
    }
  };

  return (
    <div className="p-4 bg-slate-50 text-slate-900 min-h-[540px] flex flex-col justify-between gap-3">
      <div className="space-y-3">
        <header className="flex items-center justify-between pb-2.5 border-b border-slate-200">
          <div>
            <h1 className="text-sm font-bold text-slate-900">TabPulse MV3 Pro</h1>
            <p className="text-[11px] text-slate-500">Auto Refresh + AI Page Monitor</p>
          </div>
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
            {status}
          </span>
        </header>

        <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-slate-700">
              Refresh (sec)
              <input
                type="number"
                min="2"
                value={sec}
                onChange={(e) => setSec(Math.max(2, Number(e.target.value) || 12))}
                className="ml-2 w-16 px-2 py-1 rounded border border-slate-300 text-xs"
              />
            </label>
            <button
              type="button"
              onClick={toggle}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer ${active ? 'bg-rose-600' : 'bg-emerald-600'}`}
            >
              {active ? 'Stop' : 'Start'}
            </button>
          </div>

          <input
            type="text"
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
          />

          <div className="flex gap-1.5 flex-wrap">
            {Object.entries(TABPULSE_PRESETS).map(([k, p]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setSec(p.fixedSec);
                  setKw(p.keyword);
                  const nl = compileNaturalLanguageRule(`Alert every ${p.fixedSec}s when "${p.keyword}" appears`);
                  setSampleOut(nl.summary || p.label);
                }}
                className="px-2 py-1 rounded bg-slate-100 text-[10px] font-medium text-slate-700 cursor-pointer"
              >
                {p.label.split(' ')[0]}
              </button>
            ))}
          </div>
          <div className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded p-2 border border-slate-200">
            {sampleOut} · {summarizeDomDiff('Closed', 'Open £75k').digest}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={openFullSettings}
        className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
      >
        Open Full Settings Workbench &rarr;
      </button>
    </div>
  );
}

export default function App() {
  const isExtensionRuntime = typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
  const surface = document.getElementById('root')?.getAttribute('data-surface') || 'console';
  if (surface === 'popup') {
    return <CompactPopup isExtensionRuntime={isExtensionRuntime} />;
  }
  return <ConsoleApp isExtensionRuntime={isExtensionRuntime} />;
}
