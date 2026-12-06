function playAlertTone(kind = 'hit') {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const notes = kind === 'anomaly' ? [520, 390, 310] : [784, 987.77, 1318.51];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'anomaly' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.11);
    gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.11);
    gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + i * 0.11 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.11 + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + i * 0.11);
    osc.stop(ctx.currentTime + i * 0.11 + 0.25);
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'PLAY_CHIME') {
    playAlertTone(msg.kind || 'hit');
    sendResponse({ ok: true });
  }
});
