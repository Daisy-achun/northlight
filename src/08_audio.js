// ---------------------------------------------------------------- sound, all synthesised: the engine, wind, snow under sliding tyres, and a slow pad under the sky
const Sound = (() => {
  const A = { ctx: null, on: false, muted: false };
  let master, eng, wind, hiss, crunch, noiseBuf, pad, padG, bells;
  try { A.muted = localStorage.getItem('nl.mute') === '1'; } catch (e) { }
  const mk = (type, o = {}) => { const n = A.ctx['create' + type](); for (const k in o) { if (n[k] && n[k].setValueAtTime) n[k].value = o[k]; else n[k] = o[k]; } return n; };
  const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
  const set = (p, v, tc = 0.05) => p.setTargetAtTime(v, A.ctx.currentTime, tc);
  function shaper(k) { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; c[i] = Math.tanh(x * k); } return mk('WaveShaper', { curve: c, oversample: '2x' }); }
  function noiseSrc() { const s = mk('BufferSource', { buffer: noiseBuf, loop: true }); s.start(0, Math.random() * 2); return s; }
  // a flat-plane six: two saws and a square, through a soft clipper and a filter that opens with load
  function engineVoice(out) {
    const g = mk('Gain', { gain: 0 }), lp = mk('BiquadFilter', { type: 'lowpass', frequency: 900, Q: 1.4 }), sh = shaper(2.2), pre = mk('Gain', { gain: 0.5 });
    const o1 = mk('Oscillator', { type: 'sawtooth' }), o2 = mk('Oscillator', { type: 'sawtooth' }), o3 = mk('Oscillator', { type: 'square' });
    o1.connect(mk('Gain', { gain: 0.5 })).connect(pre); o2.connect(mk('Gain', { gain: 0.45 })).connect(pre); o3.connect(mk('Gain', { gain: 0.12 })).connect(pre);
    chain(pre, sh, lp, g); g.connect(out); [o1, o2, o3].forEach(o => o.start());
    return { set(rpm, load, gain) { const f = rpm / 60 * 3; set(o1.frequency, f, 0.03); set(o2.frequency, f * 0.5 * 1.004, 0.03); set(o3.frequency, f * 1.5, 0.03);
      set(lp.frequency, 300 + rpm * (0.12 + 0.3 * load), 0.06); set(g.gain, gain, 0.08); } };
  }
  A.start = function () {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    A.ctx = new AC(); const ctx = A.ctx, sr = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, sr * 3, sr); { const d = noiseBuf.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.7 + w * 0.3; d[i] = w * 0.5 + b * 0.5; } }
    master = mk('Gain', { gain: A.muted ? 0 : 0.9 }); const comp = mk('DynamicsCompressor', { threshold: -16, ratio: 4, attack: 0.005, release: 0.25 }); chain(master, comp, ctx.destination);
    // a long hall for the pad and the bells
    const rv = mk('Convolver'), len = sr * 4, ir = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    rv.buffer = ir; const rvG = mk('Gain', { gain: 0.7 }); chain(rv, rvG, master);
    eng = engineVoice(master);
    const voice = (type, f, q, dest = master) => { const g = mk('Gain', { gain: 0 }), fl = mk('BiquadFilter', { type, frequency: f, Q: q }); chain(noiseSrc(), fl, g, dest); return { g, f: fl }; };
    wind = voice('lowpass', 500, 0.5); hiss = voice('bandpass', 2400, 0.8); crunch = voice('lowpass', 700, 2);
    // the pad: four slow notes, each a pair of detuned triangles, breathing through a filter
    padG = mk('Gain', { gain: 0 }); const plp = mk('BiquadFilter', { type: 'lowpass', frequency: 900, Q: 0.5 }); chain(padG, plp, master); plp.connect(rv);
    const lfo = mk('Oscillator', { type: 'sine', frequency: 0.05 }), lg = mk('Gain', { gain: 420 }); chain(lfo, lg, plp.frequency); lfo.start();
    pad = [];
    for (let i = 0; i < 4; i++) { const g = mk('Gain', { gain: 0.06 }); g.connect(padG); const o1 = mk('Oscillator', { type: 'triangle' }), o2 = mk('Oscillator', { type: 'sine' }); o1.connect(g); o2.connect(g); o1.start(); o2.start(); pad.push({ o1, o2 }); }
    bells = mk('Gain', { gain: 0.05 }); bells.connect(rv); bells.connect(master);
    A.on = true; A.chord(0);
  };
  // A minor-ish colours that never resolve: A, C, E, B / F, A, C, G / C, E, G, D / G, B, D, A
  const CH = [[57, 60, 64, 71], [53, 57, 60, 67], [48, 55, 64, 62], [55, 59, 62, 69]];
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  A.chord = function (i) { if (!A.on) return; const c = CH[i % CH.length]; pad.forEach((p, k) => { set(p.o1.frequency, hz(c[k]), 1.6); set(p.o2.frequency, hz(c[k]) * 1.004, 1.6); }); A.ci = i; };
  A.bell = function () { if (!A.on) return; const c = CH[(A.ci || 0) % CH.length], m = c[(Math.random() * 4) | 0] + 24 + (Math.random() < 0.3 ? 12 : 0), t = A.ctx.currentTime;
    const o = mk('Oscillator', { type: 'sine', frequency: hz(m) }), g = mk('Gain', { gain: 0 }); chain(o, g, bells); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 3.5); o.start(t); o.stop(t + 3.6); };
  A.mute = function (m) { A.muted = m; try { localStorage.setItem('nl.mute', m ? '1' : '0'); } catch (e) { } if (A.on) set(master.gain, m ? 0 : 0.9, 0.1); };
  A.thump = function (p) { if (!A.on) return; const t = A.ctx.currentTime, o = mk('Oscillator', { type: 'sine', frequency: 90 }), g = mk('Gain', { gain: 0 }); chain(o, g, master);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.25); g.gain.linearRampToValueAtTime(0.5 * clamp(p, 0.1, 1), t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.start(t); o.stop(t + 0.4);
    const n = noiseSrc(), ng = mk('Gain', { gain: 0 }), f = mk('BiquadFilter', { type: 'lowpass', frequency: 1200 }); chain(n, f, ng, master); ng.gain.linearRampToValueAtTime(0.4 * clamp(p, 0.1, 1), t + 0.01); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.5); n.stop(t + 0.6); };
  A.update = function (c, o) {
    if (!A.on || !c) return;
    const sp = c.v, slip = Math.abs(c.beta);
    eng.set(c.rpm, c.thr * (c.drifting ? 1 : 0.7), o.quiet ? 0.04 : 0.11 + 0.05 * c.thr);
    set(wind.g.gain, Math.pow(sp / 50, 2) * 0.32 + 0.03, 0.2); set(wind.f.frequency, 250 + sp * 18, 0.2);
    const sl = clamp((slip - 0.08) * 3, 0, 1) * smooth(8, 20, sp);
    set(hiss.g.gain, sl * 0.3, 0.06); set(hiss.f.frequency, 1500 + sp * 30 + slip * 800, 0.1);
    set(crunch.g.gain, (sl * 0.25 + c.inSnow * 0.5) * smooth(4, 20, sp), 0.06); set(crunch.f.frequency, 400 + sp * 8, 0.1);
    set(padG.gain, o.pad, 1.2);
  };
  return A;
})();
