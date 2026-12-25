// 배경음악 — 이 디오라마를 위해 새로 지은 3박자 곡(32마디, 약 58초)을 브라우저가 직접 연주한다. 음원 파일은 없다.
const hz = (n) => 440 * 2 ** ((n - 69) / 12), BEAT = 0.6; export const BAR = BEAT * 3;
// [밑음, 화음] 과 가락 [음, 박자]
const A = [[48, [64, 67, 71]], [45, [64, 67, 72]], [50, [65, 69, 72]], [43, [65, 67, 71]], [52, [64, 67, 71]], [45, [64, 67, 72]], [43, [62, 65, 71]], [48, [64, 67, 72]]];
const B = [[41, [65, 69, 72]], [43, [62, 67, 71]], [52, [64, 67, 71]], [45, [64, 69, 72]], [41, [65, 69, 72]], [41, [65, 68, 72]], [43, [64, 67, 72]], [43, [65, 67, 71]]];
const MA = [[[76, 2], [79, 1]], [[81, 1.5], [79, 0.5], [76, 1]], [[77, 2], [81, 1]], [[79, 1.5], [77, 0.5], [74, 1]], [[76, 1], [79, 1], [83, 1]], [[84, 2], [81, 1]], [[81, 1], [79, 0.5], [77, 0.5], [74, 1]], [[72, 3]]];
const MB = [[[81, 2], [84, 1]], [[83, 1.5], [81, 0.5], [79, 1]], [[79, 1], [83, 1], [88, 1]], [[84, 3]], [[81, 1], [84, 1], [81, 1]], [[80, 2], [77, 1]], [[76, 1], [79, 1], [84, 1]], [[86, 1], [83, 1], [79, 1]]];
const SONG = [...A, ...A, ...B, ...A], TUNE = [...MA, ...MA, ...MB, ...MA];

function band(ac) {
  const out = ac.createGain(), dry = ac.createGain(), wet = ac.createGain(), rev = ac.createConvolver(), lim = ac.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 4;
  const n = ac.sampleRate * 2.2 | 0, ir = ac.createBuffer(2, n, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { l += ((Math.random() * 2 - 1) - l) * 0.35; d[i] = l * (1 - i / n) ** 3; } } rev.buffer = ir;
  wet.gain.value = 0.32; dry.connect(lim); dry.connect(rev).connect(wet).connect(lim); lim.connect(out);
  const tone = (f, t, len, g, type, att, cut) => { const o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.value = f; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + att); a.gain.exponentialRampToValueAtTime(0.0003, t + len); if (cut) { const q = ac.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = cut; o.connect(q).connect(a); } else o.connect(a); a.connect(dry); o.start(t); o.stop(t + len + 0.02); };
  const v = {
    piano(n, t, l, g) { const f = hz(n); tone(f, t, l, g, 'triangle', 0.012, 1500); tone(f * 2, t, l * 0.5, g * 0.16, 'sine', 0.006); },
    box(n, t, g) { const f = hz(n); tone(f, t, 1.9, g, 'sine', 0.004); tone(f * 3.01, t, 0.55, g * 0.22, 'sine', 0.003); tone(f * 5.4, t, 0.16, g * 0.09, 'sine', 0.002); },
    pad(n, t, g) { const o = ac.createOscillator(), o2 = ac.createOscillator(), a = ac.createGain(), q = ac.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = 750; o.type = o2.type = 'sawtooth'; o.frequency.value = hz(n); o2.frequency.value = hz(n) * 1.004; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.7); a.gain.linearRampToValueAtTime(g * 0.8, t + BAR); a.gain.linearRampToValueAtTime(0, t + BAR + 0.7); o.connect(q); o2.connect(q); q.connect(a).connect(dry); [o, o2].forEach((x) => { x.start(t); x.stop(t + BAR + 0.75); }); },
    bell(t, g) { for (const f of [5200, 6730, 8110]) tone(f, t, 0.13, g, 'sine', 0.003); },
  };
  function bar(i, t) {
    const k = i % 32, part = k >> 3, turn = (i / 32 | 0) % 2, [low, ch] = SONG[k], j = () => (Math.random() - 0.5) * 0.014 + 0.01;
    v.piano(low, t + j(), 1.7, 0.2); for (const b of [1, 2]) ch.forEach((n, x) => v.piano(n - 12 * (x === 2), t + b * BEAT + x * 0.012 + j(), 0.75, b === 1 ? 0.055 : 0.045));
    if (part || turn) ch.forEach((n) => v.pad(n - 12, t, 0.011));
    let at = 0; for (const [n, l] of TUNE[k]) { const s = t + at * BEAT + j(); if (part === 2 || (turn && part === 1)) { v.piano(n, s, l * BEAT + 0.9, 0.15); if (l >= 1) v.box(n + 12, s + 0.02, 0.022); } else v.box(n, s, 0.13); at += l; }
    if (part === 3 || turn) { v.bell(t + BEAT, 0.0045); v.bell(t + 2 * BEAT, 0.0045); }
    if (k % 8 === 7) [0, 1, 2, 3].forEach((x) => v.box([76, 79, 84, 88][x], t + (1 + x * 0.5) * BEAT, 0.03));
  }
  return { out, dry, tone, bar };
}
let ac, b, timer, on = false, idx = 0, next = 0;
const feed = () => { if (next < ac.currentTime) next = ac.currentTime + 0.1; while (next < ac.currentTime + 2.6) { b.bar(idx++, next); next += BAR; } };
export function setSound(want) {
  if (want === on) return on; on = want;
  if (!ac) { ac = new AudioContext(); b = band(ac); b.out.gain.value = 0; b.out.connect(ac.destination);
    const n = ac.sampleRate * 4, u = ac.createBuffer(1, n, ac.sampleRate), d = u.getChannelData(0); let l = 0; for (let i = 0; i < n; i++) { l = l * 0.985 + (Math.random() - 0.5) * 0.02; d[i] += l; if (Math.random() < 0.00008) for (let j = 0; j < 260 && i + j < n; j++) d[i + j] += (Math.random() - 0.5) * 0.2 * (1 - j / 260); } const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = u; s.loop = true; g.gain.value = 0.16; s.connect(g).connect(b.out); s.start();
    document.addEventListener('visibilitychange', () => { if (document.hidden) ac.suspend(); else if (on) ac.resume(); }); }
  const t = ac.currentTime; b.out.gain.cancelScheduledValues(t); b.out.gain.setTargetAtTime(on ? 1.2 : 0, t, on ? 0.5 : 0.15); clearInterval(timer);
  if (on) { ac.resume(); feed(); timer = setInterval(feed, 500); } else setTimeout(() => { if (!on) ac.suspend(); }, 900);
  return on;
}
export const isOn = () => on;
export const state = () => ({ on, state: ac?.state, idx });
// 말소리·건배 소리도 음악과 같은 음계로 낸다
export function blip(id, near) { if (!on || !near || ac.state !== 'running') return; const P = [67, 69, 72, 74, 76, 79, 81, 84, 86], q = id === 'cheer' ? 2 : (id.charCodeAt(1) + id.charCodeAt(2)) % 4; (id === 'cheer' ? [0, 1, 2, 3, 4, 5, 6] : [0, 2, 1, 3]).forEach((x, i) => b.tone(hz(P[q + x]), ac.currentTime + 0.02 + i * 0.09, 0.16, 0.022, 'triangle', 0.01, 1800)); }
// 확인용: 연주를 파일로 뽑는다
export async function renderSong(bars, from = 0) { const o = new OfflineAudioContext(2, 44100 * (bars * BAR + 2.5), 44100), x = band(o); x.out.gain.value = 1.2; x.out.connect(o.destination); for (let i = 0; i < bars; i++) x.bar(from + i, 0.05 + i * BAR); return o.startRendering(); }
