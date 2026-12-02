/* ============ 2026 연말전 · 겨울 오르골 & 효과음 엔진 (web/chronicle-audio.js) ============
 *
 * 외부 음원 파일 없이 Web Audio API 로 잔잔한 겨울밤 오르골·펠트 피아노 화음과
 * 별/오너먼트 클릭 딸랑임 효과음을 합성한다.
 * - 브라우저 자동재생 정책을 존중해 첫 클릭·터치 또는 음소거 버튼으로 부드럽게 시작.
 * - 전시를 닫으면 즉시 페이드아웃하고 타이머·노드를 정리한다.
 */
(function () {
  "use strict";

  var MUTE_KEY = "archive-chronicle-muted";

  function midiToHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // F장조 겨울 왈츠 진행 (따뜻하고 포근한 중저음대, 3/4박 느낌)
  var CHORDS = [
    { bass: 53, pad: [60, 64, 69], melody: [72, 76, 77, 81, 77, 76] }, // Fmaj7
    { bass: 50, pad: [57, 60, 64], melody: [74, 72, 69, 72, 74, 76] }, // Dm9
    { bass: 46, pad: [58, 62, 65], melody: [74, 77, 81, 77, 74, 70] }, // Bbmaj7
    { bass: 48, pad: [58, 60, 65], melody: [72, 74, 76, 72, 69, 67] }, // C7sus4 -> C
    { bass: 57, pad: [60, 64, 67], melody: [76, 79, 81, 79, 76, 72] }, // Am7
    { bass: 50, pad: [57, 60, 65], melody: [74, 77, 76, 74, 72, 69] }, // Dm7
    { bass: 55, pad: [58, 62, 65], melody: [70, 74, 77, 74, 72, 70] }, // Gm7
    { bass: 48, pad: [55, 58, 64], melody: [72, 76, 79, 76, 72, 69] }, // C9
  ];

  function createAudioEngine() {
    var ctx = null;
    var master = null;
    var lpf = null;
    var playing = false;
    var muted = false;
    var timer = null;
    var step = 0;
    var lastActSfxAt = 0;
    var listeners = [];

    try {
      muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch (e) { muted = false; }

    function notify() {
      var st = { playing: playing, muted: muted };
      listeners.forEach(function (fn) { try { fn(st); } catch (e) {} });
    }

    function ensureContext() {
      if (ctx) {
        if (ctx.state === "suspended") {
          try { ctx.resume(); } catch (e) {}
        }
        return ctx;
      }
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0.0001 : 0.24;

      lpf = ctx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.value = 2600;
      lpf.Q.value = 0.6;

      lpf.connect(master);
      master.connect(ctx.destination);
      return ctx;
    }

    // 맑고 포근한 오르골/첼레스타 한 음
    function playBell(midi, time, dur, vol) {
      if (!ctx || !lpf) return;
      var freq = midiToHz(midi);
      var osc = ctx.createOscillator();
      var over = ctx.createOscillator();
      var g = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, time);
      // 살짝 반짝이는 2배음 (오르골 느낌)
      over.type = "triangle";
      over.frequency.setValueAtTime(freq * 2, time);

      var og = ctx.createGain();
      og.gain.setValueAtTime(0.18, time);
      og.gain.exponentialRampToValueAtTime(0.001, time + Math.min(dur * 0.45, 0.45));

      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(vol, time + 0.016);
      g.gain.exponentialRampToValueAtTime(0.0008, time + dur);

      osc.connect(g);
      over.connect(og);
      og.connect(g);
      g.connect(lpf);

      osc.start(time);
      over.start(time);
      osc.stop(time + dur + 0.05);
      over.stop(time + dur + 0.05);
    }

    // 따뜻한 펠트 패드 화음
    function playPad(midis, time, dur, vol) {
      if (!ctx || !lpf) return;
      midis.forEach(function (m) {
        var osc = ctx.createOscillator();
        var g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(midiToHz(m), time);

        g.gain.setValueAtTime(0.0001, time);
        g.gain.linearRampToValueAtTime(vol, time + 0.35);
        g.gain.exponentialRampToValueAtTime(0.0008, time + dur);

        osc.connect(g);
        g.connect(lpf);
        osc.start(time);
        osc.stop(time + dur + 0.08);
      });
    }

    function tick() {
      if (!playing || !ctx) return;
      if (ctx.state === "suspended") return;
      var bar = Math.floor(step / 6) % CHORDS.length;
      var beat = step % 6;
      var chord = CHORDS[bar];
      var now = ctx.currentTime + 0.04;

      if (beat === 0) {
        playPad([chord.bass].concat(chord.pad), now, 3.6, 0.055);
      }
      var note = chord.melody[beat];
      // 숨 쉴 틈을 주기 위해 가끔 한 박자를 비운다
      if (note && !(beat === 5 && bar % 2 === 1)) {
        var accent = beat === 0 ? 0.14 : (beat === 3 ? 0.11 : 0.085);
        playBell(note, now, 1.9, accent);
      }
      step++;
    }

    function start() {
      if (muted) return;
      if (!ensureContext()) return;
      if (playing) return;
      playing = true;
      if (master && ctx) {
        var now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), now);
        master.gain.linearRampToValueAtTime(0.24, now + 0.8);
      }
      tick();
      timer = setInterval(tick, 620);
      notify();
    }

    function stop() {
      playing = false;
      if (timer) { clearInterval(timer); timer = null; }
      if (master && ctx) {
        try {
          var now = ctx.currentTime;
          master.gain.cancelScheduledValues(now);
          master.gain.setValueAtTime(master.gain.value, now);
          master.gain.linearRampToValueAtTime(0.0001, now + 0.35);
        } catch (e) {}
      }
      notify();
    }

    function toggleMute() {
      muted = !muted;
      try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch (e) {}
      if (muted) {
        stop();
      } else {
        start();
      }
      notify();
      return !muted;
    }

    function unlock() {
      if (muted || playing) return;
      start();
    }

    // 별/카드 클릭 시 맑은 딸랑임
    function playChime(idx) {
      if (muted) return;
      if (!ensureContext()) return;
      var scale = [77, 81, 84, 86, 88, 89]; // F5 A5 C6 D6 E6 F6
      var note = scale[Math.abs(idx || 0) % scale.length];
      var now = ctx.currentTime + 0.01;
      playBell(note, now, 1.1, 0.16);
      playBell(note + 12, now + 0.06, 0.7, 0.06);
    }

    // 크리스마스 트리에 오너먼트 걸 때 반짝이는 아르페지오
    function playOrnamentHang() {
      if (muted) return;
      if (!ensureContext()) return;
      var now = ctx.currentTime + 0.01;
      [77, 81, 84, 89, 93].forEach(function (m, i) {
        playBell(m, now + i * 0.085, 1.8, 0.15 - i * 0.015);
      });
    }

    // 막(Act) 전환 시 아주 은은한 하프 울림
    function playActShift(actIdx) {
      if (muted || !playing) return;
      var t = Date.now();
      if (t - lastActSfxAt < 1100) return;
      lastActSfxAt = t;
      if (!ensureContext()) return;
      var roots = [65, 69, 72, 74, 76, 77];
      var base = roots[Math.abs(actIdx || 0) % roots.length];
      var now = ctx.currentTime + 0.02;
      playBell(base, now, 1.5, 0.08);
      playBell(base + 7, now + 0.12, 1.4, 0.06);
    }

    // 밤하늘 클릭 별빛 파동 (클릭 가로 위치에 따라 음정이 달라지는 하프)
    function playRipple(xNorm) {
      if (muted) return;
      if (!ensureContext()) return;
      var scale = [65, 67, 69, 72, 74, 77, 79, 81, 84];
      var t = Math.max(0, Math.min(1, ((xNorm || 0) + 1) * 0.5));
      var idx = Math.min(scale.length - 1, Math.floor(t * scale.length));
      var now = ctx.currentTime + 0.01;
      playBell(scale[idx], now, 1.25, 0.14);
      playBell(scale[idx] + 12, now + 0.07, 0.9, 0.05);
    }

    // 2막 타임머신 데이터 사운드 (대화량 비율 0..1 에 따라 음정이 상승)
    function playDataNote(ratio) {
      if (muted) return;
      if (!ensureContext()) return;
      var scale = [65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89];
      var r = Math.max(0, Math.min(1, ratio || 0));
      var idx = Math.min(scale.length - 1, Math.round(r * (scale.length - 1)));
      var now = ctx.currentTime + 0.01;
      playBell(scale[idx], now, 1.15, 0.15);
      if (r >= 0.85) {
        // 최고점(1,300건 등)에서는 따뜻한 F장조 화음으로 빛남
        playBell(scale[idx] - 5, now + 0.06, 1.6, 0.11);
        playBell(scale[idx] + 4, now + 0.12, 1.8, 0.10);
      }
    }

    // 6막 트리 꼭대기 별 클릭 이스터에그 — 크리스마스 종소리 캐스케이드
    function playStarBlessing() {
      if (muted) return;
      if (!ensureContext()) return;
      var now = ctx.currentTime + 0.01;
      [77, 81, 84, 88, 89, 93, 96].forEach(function (m, i) {
        playBell(m, now + i * 0.09, 2.2, 0.14 - i * 0.012);
      });
    }

    function destroy() {
      stop();
      listeners = [];
      if (ctx) {
        try { ctx.close(); } catch (e) {}
        ctx = null; master = null; lpf = null;
      }
    }

    return {
      start: start,
      stop: stop,
      unlock: unlock,
      toggleMute: toggleMute,
      isMuted: function () { return muted; },
      isPlaying: function () { return playing; },
      onChange: function (fn) { listeners.push(fn); },
      playChime: playChime,
      playOrnamentHang: playOrnamentHang,
      playActShift: playActShift,
      playRipple: playRipple,
      playDataNote: playDataNote,
      playStarBlessing: playStarBlessing,
      destroy: destroy,
    };
  }

  window.ArchiveChronicleAudio = createAudioEngine;
})();
