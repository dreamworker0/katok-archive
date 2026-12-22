// 소개 영상 렌더러 — 설치 없이 돈다 (Node 내장 WebSocket + 크롬 DevTools 프로토콜 + ffmpeg).
//
//   node promo/render.mjs                    전체 영상 → out/video_silent.mp4 (+ music.wav 가 있으면 합본)
//   node promo/render.mjs --stills 1,5.5,12  그 초의 정지 화면 → out/stills/*.png
//   node promo/render.mjs --from 20 --to 30  구간만 (확인용)
//
// index.html?render 를 1920×1080 으로 열고, 프레임마다 seek(t) → 화면 캡처 → ffmpeg 로 흘려 보낸다.
// 실제 시계를 쓰지 않으므로 느린 컴퓨터에서도 프레임이 빠지지 않는다.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, "out");
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const FINAL = path.join(OUT, "우리의기록_소개영상.mp4");

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const stills = arg("--stills")?.split(",").map(Number);
const from = Number(arg("--from") ?? 0);
const to = arg("--to") !== undefined ? Number(arg("--to")) : undefined;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".webp": "image/webp",
  ".wav": "audio/wav", ".png": "image/png", ".svg": "image/svg+xml" };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html";
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

async function launchChrome() {
  const udd = fs.mkdtempSync(path.join(os.tmpdir(), "promo-chrome-"));
  const proc = spawn(CHROME, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${udd}`, "--no-first-run",
    "--no-default-browser-check", "--hide-scrollbars", "--mute-audio", "--force-device-scale-factor=1",
    "--window-size=1920,1080", "about:blank",
  ], { stdio: "ignore" });
  const portFile = path.join(udd, "DevToolsActivePort");
  for (let i = 0; i < 200 && !fs.existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 50));
  let lines = [];
  for (let i = 0; i < 50; i++) {
    lines = fs.readFileSync(portFile, "utf8").trim().split("\n");
    if (lines.length >= 2) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  return { proc, udd, ws: `ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}` };
}

function cdp(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const wait = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && wait.has(m.id)) {
      const { res, rej } = wait.get(m.id); wait.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const mid = ++id; wait.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return new Promise((resolve, reject) => { ws.onopen = () => resolve({ send, close: () => ws.close() }); ws.onerror = reject; });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve();
  const chrome = await launchChrome();
  const c = await cdp(chrome.ws);
  const { targetId } = await c.send("Target.createTarget", { url: "about:blank" });
  const { sessionId: s } = await c.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (m, p) => c.send(m, p, s);
  const evalJs = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

  try {
    await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.navigate", { url: `http://127.0.0.1:${srv.address().port}/index.html?render` });
    for (let i = 0; i < 300 && !(await evalJs("window.READY === true").catch(() => false)); i++) await new Promise((r) => setTimeout(r, 100));
    const tl = await evalJs("({ fps: TIMELINE.fps, dur: DURATION })");
    const frame = async (t, format) => {
      await evalJs(`seek(${t}); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const { data } = await send("Page.captureScreenshot", format === "png" ? { format: "png" } : { format: "jpeg", quality: 93 });
      return Buffer.from(data, "base64");
    };

    if (stills) {
      const dir = path.join(OUT, "stills"); fs.mkdirSync(dir, { recursive: true });
      for (const t of stills) {
        const f = path.join(dir, `t${t.toFixed(2).padStart(6, "0")}.png`);
        fs.writeFileSync(f, await frame(t, "png"));
        console.log(f);
      }
      return;
    }

    const end = Math.min(to ?? tl.dur, tl.dur);
    const n0 = Math.round(from * tl.fps), n1 = Math.floor(end * tl.fps);
    const partial = from > 0 || to !== undefined;
    const silent = path.join(OUT, partial ? "part_silent.mp4" : "video_silent.mp4");
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(tl.fps), "-c:v", "mjpeg", "-i", "-",
      "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", silent],
      { stdio: ["pipe", "inherit", "inherit"] });
    const started = Date.now();
    for (let n = n0; n < n1; n++) {
      const buf = await frame(n / tl.fps, "jpeg");
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
      if ((n - n0) % 60 === 0) {
        const done = n - n0 + 1, total = n1 - n0;
        const eta = ((Date.now() - started) / done) * (total - done) / 1000;
        process.stdout.write(`\r프레임 ${done}/${total} · 남은 시간 약 ${Math.round(eta)}초   `);
      }
    }
    ff.stdin.end();
    await new Promise((r) => ff.on("close", r));
    console.log(`\n영상: ${silent}`);

    const music = path.join(OUT, "music.wav");
    if (!partial && fs.existsSync(music)) {
      await new Promise((r) => spawn("ffmpeg", ["-y", "-loglevel", "error", "-i", silent, "-i", music, "-c:v", "copy",
        "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", FINAL], { stdio: "inherit" }).on("close", r));
      console.log(`합본: ${FINAL}`);
    }
  } finally {
    c.close();
    chrome.proc.kill();
    srv.close();
    setTimeout(() => { try { fs.rmSync(chrome.udd, { recursive: true, force: true }); } catch {} }, 500);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
