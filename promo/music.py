"""소개 영상 임시 음악 + 효과음 합성 (numpy 만 쓴다).

    python promo/music.py        → promo/out/music.wav (-16 LUFS 로 맞춤)

timeline.js 의 박자표(105 BPM, 장면 마디, 효과음 위치)를 그대로 읽으므로 화면과 박자가 맞는다.
악기는 전부 합성이다 — 마림바(배음 3.93·9.2배), FM 전자피아노, 패드, 베이스, 킥·박수·셰이커.
음원 라이브러리 곡으로 바꿀 때는 이 파일 대신 그 곡을 out/music.wav 로 두면 render.mjs 가 합친다.

구성 (마디)
  0–5   도입: 먹먹한(저역통과) 마림바 + 패드, 말풍선 톡톡, 타자 소리
  5–17  본편: 로고에서 비트가 들어온다
  17–21 비움: 드럼·베이스를 빼고 패드와 전자피아노만 — 개인정보 이야기를 조용히
  21–23 다시 고조: 몽타주
  23–25 한 문장: 드럼 없이 성기게
  25–   마무리 화음, 울림만 남기고 끝까지 줄어든다
"""
import json
import pathlib
import subprocess
import wave

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "out"
SR = 48000

# 머리말 주석에도 같은 글자가 있으므로 줄 맨 앞의 것만 찾는다
TL = json.loads((ROOT / "timeline.js").read_text(encoding="utf-8").split("\nwindow.TIMELINE =", 1)[1].strip().rstrip(";"))
BAR = 240.0 / TL["bpm"]
BEAT = BAR / 4
END = TL["endBar"] * BAR
N = int(END * SR) + SR * 2
rng = np.random.default_rng(11)

L = np.zeros(N)
R = np.zeros(N)
WET = np.zeros((2, N))   # 잔향으로 보낼 몫


def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def place(sig, t, pan=0.0, gain=1.0, wet=0.0):
    """sig 를 t초 자리에 더한다. pan -1(왼)~1(오), 등전력."""
    i = int(round(t * SR))
    if i >= N or len(sig) == 0:
        return
    sig = sig[: N - i] * gain
    a = (pan + 1) * np.pi / 4
    gl, gr = np.cos(a), np.sin(a)
    L[i : i + len(sig)] += sig * gl
    R[i : i + len(sig)] += sig * gr
    if wet:
        WET[0, i : i + len(sig)] += sig * gl * wet
        WET[1, i : i + len(sig)] += sig * gr * wet


def fft_filter(x, lo=None, hi=None, order=2):
    """버터워스 모양의 진폭 마스크를 주파수 영역에서 곱한다(위상 0)."""
    n = len(x)
    if n == 0:
        return x
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    m = np.ones_like(f)
    if hi:
        m *= 1 / np.sqrt(1 + (f / hi) ** (2 * order))
    if lo:
        with np.errstate(divide="ignore"):
            m *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-6)) ** (2 * order))
    return np.fft.irfft(X * m, n)


def tt(dur):
    return np.arange(int(dur * SR)) / SR


def noise(dur):
    return rng.standard_normal(int(dur * SR))


# ---------------------------------------------------------------- 악기

def marimba(f, amp=1.0, dur=1.4):
    t = tt(dur)
    y = (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.42)
         + 0.22 * np.sin(2 * np.pi * 3.93 * f * t) * np.exp(-t / 0.09)
         + 0.05 * np.sin(2 * np.pi * 9.2 * f * t) * np.exp(-t / 0.025))
    return y * np.minimum(1, t / 0.002) * amp


def epiano(f, amp=1.0, dur=2.6):
    """FM 전자피아노 — 변조 지수가 줄면서 둥글어진다."""
    t = tt(dur)
    idx = 1.4 * np.exp(-t / 0.35) + 0.15
    y = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * t))
    y += 0.12 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.5)
    return y * np.exp(-t / 1.1) * np.minimum(1, t / 0.004) * amp


def bell(f, amp=1.0, dur=1.8):
    t = tt(dur)
    idx = 2.2 * np.exp(-t / 0.25)
    y = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * 3.5 * f * t))
    return y * np.exp(-t / 0.55) * np.minimum(1, t / 0.002) * amp


def pad(freqs, dur, amp=1.0, att=0.5, rel=0.8):
    t = tt(dur + rel)
    y = np.zeros_like(t)
    for f in freqs:
        for c in (-7, 0, 7):
            ff = f * 2 ** (c / 1200)
            ph = rng.uniform(0, 2 * np.pi)
            y += np.sin(2 * np.pi * ff * t + ph) + 0.25 * np.sin(4 * np.pi * ff * t + ph)
    env = np.minimum(1, t / att) * np.clip((dur + rel - t) / rel, 0, 1)
    return fft_filter(y * env, hi=1800) * amp / (len(freqs) * 3)


def bass(f, dur, amp=1.0):
    t = tt(dur + 0.08)
    y = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t)
    env = np.minimum(1, t / 0.006) * (0.6 + 0.4 * np.exp(-t / 0.18)) * np.clip((dur + 0.08 - t) / 0.08, 0, 1)
    return np.tanh(1.6 * y * env) * amp


def kick(amp=1.0):
    t = tt(0.55)
    f = 46 + 120 * np.exp(-t / 0.035)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.26)
    click = np.zeros_like(t)
    click[: int(0.004 * SR)] = fft_filter(noise(0.004), lo=1500) * 0.4
    return (y + click) * amp


def clap(amp=1.0):
    t = tt(0.35)
    env = np.zeros_like(t)
    for d in (0, 0.009, 0.018):
        env += (t >= d) * np.exp(-np.maximum(t - d, 0) / (0.012 if d < 0.018 else 0.09))
    y = fft_filter(noise(0.35), lo=900, hi=4500) * env * 0.5
    y += np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05) * 0.35
    return y * amp


def shaker(amp=1.0):
    t = tt(0.08)
    return fft_filter(noise(0.08), lo=6000) * np.minimum(1, t / 0.004) * np.exp(-t / 0.03) * amp


# ---------------------------------------------------------------- 효과음

def tick(amp=1.0):
    t = tt(0.03)
    y = fft_filter(noise(0.03), lo=2500) * np.exp(-t / 0.004) * 0.6
    y += np.sin(2 * np.pi * 2800 * t) * np.exp(-t / 0.006) * 0.25
    return y * amp


def pop(amp=1.0):
    t = tt(0.09)
    f = 420 + 380 * np.exp(-t / 0.02)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.035) * np.minimum(1, t / 0.002) * amp


def sweep_noise(dur, f0, f1, env):
    """대역통과 중심을 f0→f1 로 옮기며 걸러 낸 잡음 (40ms 조각마다)."""
    x = noise(dur)
    out = np.zeros_like(x)
    hop = int(0.04 * SR)
    win = np.hanning(hop * 2)
    for s in range(0, len(x) - hop, hop):
        seg = x[s : s + hop * 2]
        if len(seg) < hop * 2:
            break
        p = s / len(x)
        fc = f0 * (f1 / f0) ** p
        out[s : s + hop * 2] += fft_filter(seg * win, lo=fc / 1.6, hi=fc * 1.6)
    return out * env(np.linspace(0, 1, len(x)))


def whoosh(amp=1.0):
    return sweep_noise(0.55, 350, 2600, lambda p: np.sin(np.pi * np.clip(p, 0, 1)) ** 2) * amp


def riser(dur, amp=1.0):
    y = sweep_noise(dur, 300, 7000, lambda p: p ** 2.2)
    t = tt(dur)
    f = 200 * (8 ** (t / dur))
    y += 0.15 * np.sin(2 * np.pi * np.cumsum(f) / SR) * (t / dur) ** 2
    return y * amp


def paper(amp=1.0):
    d = 0.5
    t = tt(d)
    env = np.zeros_like(t)
    for _ in range(7):
        c, w = rng.uniform(0.02, 0.42), rng.uniform(0.015, 0.05)
        env += rng.uniform(0.4, 1) * np.exp(-((t - c) / w) ** 2)
    return fft_filter(noise(d), lo=1800, hi=7500) * env * amp


def mouse_click(amp=1.0):
    t = tt(0.12)
    y = np.zeros_like(t)
    for d, a in ((0, 1.0), (0.075, 0.55)):
        i = int(d * SR)
        n = int(0.012 * SR)
        tn = t[:n]
        y[i : i + n] += a * (fft_filter(noise(0.012), lo=2000) * 0.5 + np.sin(2 * np.pi * 1700 * tn) * 0.4) * np.exp(-tn / 0.003)
    return y * amp


def hit(amp=1.0):
    t = tt(1.6)
    boom = np.sin(2 * np.pi * np.cumsum(42 + 60 * np.exp(-t / 0.06)) / SR) * np.exp(-t / 0.55)
    crash = fft_filter(noise(1.6), lo=2500, hi=11000) * np.exp(-t / 0.45) * 0.28
    return (boom * 0.9 + crash) * amp


# ---------------------------------------------------------------- 악보

PROG = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]]   # Cmaj7 Am7 Fmaj7 G6
ROOTS = [36, 45, 41, 43]
ARP = [0, 2, 1, 3, 2, 1, 3, 2]
ARP_B = [0, 2, 3, 2, 1, 3, 2, 3]
INTRO_END, BREAK, REBUILD, QUOTE, OUTRO = 5, 17, 21, 23, 25

intro_mar = np.zeros(N)          # 도입 마림바는 따로 모아서 먹먹하게 거른다
intro_mar_r = np.zeros(N)


def bar_t(b):
    return b * BAR


for b in range(int(TL["endBar"]) + 1):
    t0 = bar_t(b)
    ch = PROG[b % 4]
    full = INTRO_END <= b < BREAK or REBUILD <= b < QUOTE

    # 패드 — 마무리 전까지 깔린다
    if b < OUTRO:
        place(pad([mtof(m) for m in ch], BAR, amp=0.9 if b >= INTRO_END else 0.6), t0, gain=0.55, wet=0.5)

    # 마림바 아르페지오
    if b < BREAK or REBUILD <= b < QUOTE:
        pat = ARP_B if b % 4 == 3 else ARP
        for k, ni in enumerate(pat):
            m = ch[ni] + 12 + (12 if (b >= REBUILD and k % 4 == 3) else 0)
            sig = marimba(mtof(m), amp=0.9 if k % 2 == 0 else 0.65)
            pan = -0.35 if k % 2 == 0 else 0.35
            if b < INTRO_END:
                i = int((t0 + k * BEAT / 2) * SR)
                s = sig[: N - i]
                a = (pan + 1) * np.pi / 4
                intro_mar[i : i + len(s)] += s * np.cos(a)
                intro_mar_r[i : i + len(s)] += s * np.sin(a)
            else:
                place(sig, t0 + k * BEAT / 2, pan, gain=0.20, wet=0.25)
    elif QUOTE <= b < OUTRO:
        for k in range(4):
            place(marimba(mtof(ch[[0, 2, 1, 3][k]] + 12), amp=0.7), t0 + k * BEAT, (-0.3, 0.3)[k % 2], gain=0.16, wet=0.4)

    # 전자피아노 — 비움 구간과 한 문장 구간
    if BREAK <= b < REBUILD or QUOTE <= b < OUTRO:
        for j, m in enumerate(ch):
            place(epiano(mtof(m)), t0 + j * 0.035, (j - 1.5) * 0.25, gain=0.10, wet=0.6)
        place(epiano(mtof(ch[3] + 12)), t0 + 2 * BEAT, 0.2, gain=0.08, wet=0.6)
        if b % 2 == 1:
            place(epiano(mtof(ch[1] + 12)), t0 + 3 * BEAT, -0.2, gain=0.07, wet=0.6)

    # 드럼·베이스
    if full:
        root = mtof(ROOTS[b % 4])
        for beat in (0, 2):
            place(kick(), t0 + beat * BEAT, gain=0.62)
        place(kick(0.55), t0 + 2.5 * BEAT, gain=0.62)
        for beat in (1, 3):
            place(clap(), t0 + beat * BEAT, 0.08, gain=0.30, wet=0.3)
        for s16 in range(16):
            acc = (0.5, 0.25, 1.0, 0.3)[s16 % 4]
            place(shaker(acc * rng.uniform(0.8, 1.0)), t0 + s16 * BEAT / 4, 0.45, gain=0.11)
        for st, du, mult in ((0, 1.4, 1), (1.5, 0.4, 1), (2, 0.9, 1), (3, 0.9, 1.5)):
            place(bass(root * mult, du * BEAT), t0 + st * BEAT, gain=0.30)
    elif 3 <= b < INTRO_END:
        for s16 in range(16):
            if s16 % 2 == 0:
                place(shaker((0.5, 1.0)[(s16 // 2) % 2] * 0.7), t0 + s16 * BEAT / 4, 0.45, gain=0.09)

# 도입 마림바: 0–3마디는 아주 먹먹하게, 3–5마디는 조금 열어서
cut = int(bar_t(3) * SR)
for lo_i, hi_i, cutoff in ((0, cut, 650), (cut, N, 1600)):
    seg_l = fft_filter(intro_mar[lo_i:hi_i], hi=cutoff, order=3)
    seg_r = fft_filter(intro_mar_r[lo_i:hi_i], hi=cutoff, order=3)
    L[lo_i:hi_i] += seg_l * 0.24
    R[lo_i:hi_i] += seg_r * 0.24
    WET[0, lo_i:hi_i] += seg_l * 0.06
    WET[1, lo_i:hi_i] += seg_r * 0.06

# 마무리 화음 (Cmaj9) — 끝까지 울린다
t_out = bar_t(OUTRO)
final = [48, 55, 59, 62, 64, 67]
place(pad([mtof(m) for m in final], END - t_out - 0.6, amp=1.1, att=0.25, rel=1.6), t_out, gain=0.6, wet=0.6)
for j, m in enumerate(final):
    place(epiano(mtof(m + 12), dur=4.5), t_out + j * 0.06, (j - 2.5) * 0.2, gain=0.09, wet=0.7)
place(bass(mtof(36), 2.2), t_out, gain=0.25)

# ---------------------------------------------------------------- 효과음 배치
for cue in TL["sfx"]:
    t = cue["bar"] * BAR
    kind = cue["type"]
    if kind == "bubbles":
        # 말풍선 톡톡 — 화면이 빨라질수록 촘촘하게
        te = cue["until"] * BAR
        x = t + 0.15
        while x < te:
            place(pop(rng.uniform(0.5, 1.0)), x, rng.uniform(-0.7, 0.7), gain=0.07, wet=0.3)
            x += 1 / (2.2 + 6 * (x / te) ** 2) * rng.uniform(0.6, 1.4)
    elif kind == "typing":
        for k in range(cue["chars"]):
            place(tick(rng.uniform(0.6, 1.0)), t + k / cue["cps"] + rng.uniform(-0.006, 0.006), rng.uniform(-0.2, 0.2), gain=0.16)
    elif kind == "paper":
        place(paper(), t, rng.uniform(-0.3, 0.3), gain=0.16, wet=0.2)
    elif kind == "riser":
        d = (cue["until"] - cue["bar"]) * BAR
        place(riser(d), t, 0, gain=0.22, wet=0.3)
    elif kind == "hit":
        place(hit(), t, 0, gain=0.55, wet=0.4)
    elif kind == "whoosh":
        place(whoosh(), t - 0.30, rng.choice([-0.4, 0.4]), gain=0.20, wet=0.2)
    elif kind == "click":
        place(mouse_click(), t, 0.3, gain=0.30)
    elif kind == "ding":
        place(bell(mtof(88)), t, 0.2, gain=0.10, wet=0.5)
        place(bell(mtof(95), dur=1.2), t + 0.07, 0.25, gain=0.05, wet=0.5)
    elif kind == "chime":
        for j, m in enumerate((84, 88, 91, 96)):
            place(bell(mtof(m)), t + j * 0.09, -0.3 + j * 0.2, gain=0.07, wet=0.7)

# ---------------------------------------------------------------- 잔향·마스터
ir_t = tt(1.8)
ir = np.stack([rng.standard_normal(len(ir_t)) * np.exp(-ir_t / 0.5) for _ in range(2)])
ir = np.stack([fft_filter(ch, hi=5000) for ch in ir])
ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
size = 1 << int(np.ceil(np.log2(N + len(ir_t))))
for c, dry in ((0, L), (1, R)):
    w = np.fft.irfft(np.fft.rfft(WET[c], size) * np.fft.rfft(ir[c], size), size)[:N]
    dry += w * 0.35

mix = np.stack([L, R])[:, : int(END * SR)]
mix = fft_filter(mix[0], lo=28), fft_filter(mix[1], lo=28)
mix = np.stack(mix)
fade = int(1.4 * SR)
mix[:, -fade:] *= np.linspace(1, 0, fade) ** 1.5
mix[:, : int(0.01 * SR)] *= np.linspace(0, 1, int(0.01 * SR))
mix = np.tanh(mix / (np.abs(mix).max() + 1e-9) * 1.4) / np.tanh(1.4) * 0.89

OUT.mkdir(exist_ok=True)
raw = OUT / "music_raw.wav"
with wave.open(str(raw), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix.T * 32767).astype("<i2").tobytes())

final_wav = OUT / "music.wav"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ar", str(SR), str(final_wav)], check=True)
print(f"음악: {final_wav}  ({END:.2f}초)")
