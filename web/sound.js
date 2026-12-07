// Âm thanh nền tổng hợp bằng Web Audio (không tải tệp): mưa, thiên nhiên, văn phòng. Mặc định TẮT.
window.Ambience = (() => {
  let ctx = null, master = null, nodes = [], timers = [], kind = 'off';

  function noiseBuffer(c, seconds = 2) {
    const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 + w * 0.15; }
    return b;
  }
  function loopNoise(filterType, freq, q, gain) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx); src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(master); src.start();
    nodes.push(src, f, g);
    return g;
  }
  function blip(freqA, freqB, dur, vol, type = 'sine') {
    const o = ctx.createOscillator(); const g = ctx.createGain(); const t = ctx.currentTime;
    o.type = type; o.frequency.setValueAtTime(freqA, t); o.frequency.exponentialRampToValueAtTime(freqB, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  function every(minMs, maxMs, fn) {
    const tick = () => { fn(); timers.push(setTimeout(tick, minMs + Math.random() * (maxMs - minMs))); };
    timers.push(setTimeout(tick, minMs));
  }
  function stop() {
    timers.forEach(clearTimeout); timers = [];
    nodes.forEach((n) => { try { n.stop?.(); n.disconnect(); } catch {} }); nodes = [];
  }
  function set(next, volume = 0.5) {
    kind = next;
    if (next === 'off') { stop(); if (ctx) ctx.suspend(); return; }
    if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.connect(ctx.destination); }
    ctx.resume();
    master.gain.value = volume;
    stop();
    if (next === 'rain') {
      loopNoise('lowpass', 1400, 0.4, 0.55);
      loopNoise('highpass', 5000, 0.3, 0.08);
      every(80, 260, () => blip(2400 + Math.random() * 1800, 900, 0.05, 0.02, 'triangle'));
    } else if (next === 'nature') {
      loopNoise('bandpass', 500, 0.6, 0.18);
      every(1800, 5200, () => { const f = 2200 + Math.random() * 1600; blip(f, f * 1.35, 0.12, 0.05); setTimeout(() => blip(f * 1.1, f * 0.9, 0.1, 0.04), 160); });
    } else if (next === 'office') {
      loopNoise('lowpass', 300, 0.5, 0.12);
      // Tiếng gõ phím chỉ phát khi thực sự có AI đang gõ (theo trạng thái thật).
      every(70, 380, () => { if (typing) blip(1800 + Math.random() * 900, 600, 0.03, 0.035, 'square'); });
    }
  }
  function ping() {
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      const c = ctx || new C();
      if (c.state === 'suspended') c.resume().catch(() => {});
      const g = c.createGain();
      g.gain.value = 0.08;
      g.connect(c.destination);
      const tone = (freq, delay, dur) => {
        const o = c.createOscillator(); const eg = c.createGain(); const t = c.currentTime + delay;
        o.type = 'sine'; o.frequency.setValueAtTime(freq, t);
        eg.gain.setValueAtTime(0.0001, t); eg.gain.exponentialRampToValueAtTime(1, t + 0.015); eg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(eg).connect(g); o.start(t); o.stop(t + dur + 0.02);
      };
      tone(880, 0, 0.14);
      tone(1174.66, 0.09, 0.18);
    } catch {}
  }
  let typing = false;
  return { set, ping, setVolume: (v) => { if (master) master.gain.value = v; }, setTyping: (v) => { typing = !!v; }, get kind() { return kind; } };
})();
