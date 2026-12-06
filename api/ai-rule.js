import { compileNaturalLanguageRule } from '../public/monitorCore.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const prompt = String(body?.prompt || '').trim();
  if (prompt.length < 3 || prompt.length > 600) {
    return res.status(400).json({ ok: false, error: 'Provide a rule prompt between 3 and 600 characters.' });
  }

  const deterministic = compileNaturalLanguageRule(prompt);
  const sysPrompt =
    'Convert the user browser monitoring request into strict JSON with keys: ' +
    'mode ("appear"|"vanish"|"change"), intervalMode ("fixed"|"random"), fixedSec (int >= 2), ' +
    'minSec (int >= 2), maxSec (int >= minSec), targetSelector (CSS selector string), ' +
    'keyword (regex pattern string), rationale (short sentence). Return JSON object only.';

  const gemKey = (process.env.GEMINI_API_KEY || '').trim();
  if (gemKey) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(gemKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 220 },
          }),
        }
      );
      if (r.ok) {
        const data = await r.json();
        const txt = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
        const parsed = JSON.parse(txt);
        return res.status(200).json({
          ok: true,
          provider: 'gemini',
          model: 'gemini-flash-lite-latest',
          mode: ['appear', 'vanish', 'change'].includes(parsed.mode) ? parsed.mode : deterministic.mode,
          intervalMode: parsed.intervalMode === 'random' ? 'random' : 'fixed',
          fixedSec: Math.max(2, Number(parsed.fixedSec) || deterministic.fixedSec),
          minSec: Math.max(2, Number(parsed.minSec) || deterministic.minSec),
          maxSec: Math.max(2, Number(parsed.maxSec) || deterministic.maxSec),
          targetSelector: String(parsed.targetSelector || 'main, article'),
          keyword: String(parsed.keyword ?? deterministic.keyword),
          rationale: String(parsed.rationale || 'Compiled via Gemini Flash-Lite'),
        });
      }
    } catch {
      // Fallback below
    }
  }

  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey) {
    try {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai/gpt-oss-20b',
          messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
          temperature: 0.1,
          max_tokens: 220,
        }),
      });
      if (r.ok) {
        const data = await r.json();
        const txt = String(data?.choices?.[0]?.message?.content || '{}');
        const parsed = JSON.parse(txt);
        return res.status(200).json({
          ok: true,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          mode: ['appear', 'vanish', 'change'].includes(parsed.mode) ? parsed.mode : deterministic.mode,
          intervalMode: parsed.intervalMode === 'random' ? 'random' : 'fixed',
          fixedSec: Math.max(2, Number(parsed.fixedSec) || deterministic.fixedSec),
          minSec: Math.max(2, Number(parsed.minSec) || deterministic.minSec),
          maxSec: Math.max(2, Number(parsed.maxSec) || deterministic.maxSec),
          targetSelector: String(parsed.targetSelector || 'main, article'),
          keyword: String(parsed.keyword ?? deterministic.keyword),
          rationale: String(parsed.rationale || 'Compiled via Groq GPT-OSS-20B'),
        });
      }
    } catch {
      // Deterministic fallback below
    }
  }

  return res.status(200).json({
    ...deterministic,
    provider: 'deterministic-parser',
    model: 'monitorCore.compileNaturalLanguageRule',
    targetSelector: 'main, article',
    rationale: 'Compiled offline with deterministic interval bounds and regex extraction.',
  });
}
