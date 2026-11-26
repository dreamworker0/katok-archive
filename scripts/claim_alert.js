#!/usr/bin/env node
/**
 * 새 열람 신청이 들어오면 디스코드로 알린다 (2026-11-26).
 *
 * 왜 필요한가
 *   웹의 '열람 신청' 은 claims/{이메일} 문서 하나를 쓰고 끝난다. 그것을 보는 곳은
 *   관리 탭의 '열람 신청 N건' 카드뿐이라, 관리자가 탭을 열기 전에는 아무도 모른다.
 *   신청한 사람은 '관리자 확인' 화면에서 며칠이고 기다린다.
 *
 * 어디서 도는가
 *   refresh_watcher.js 에 얹는다. 이 PC 에 늘 떠 있는 리스너가 그것뿐이고, 웹훅도
 *   이미 config/notify.json 에 있다(admin_alert.js·missed_run.js 와 같은 이유).
 *   onSnapshot 이라 신청이 들어오는 즉시 온다. **PC 가 꺼져 있는 동안은 못 알린다** —
 *   다시 켜져 붙는 순간 그 사이에 쌓인 신청을 한 번에 알린다.
 *
 * 같은 신청을 두 번 알리지 않는다
 *   알린 신청을 output/claim-alert.json 에 적는다. 신청 문서는 1인 1건(문서 ID =
 *   이메일)이라 이메일이 열쇠다. 신청자가 '이름 수정' 으로 문서를 다시 써도 같은
 *   신청으로 본다. 승인·반려로 문서가 사라지면 기록에서도 지운다 — 그 사람이 나중에
 *   다시 신청하면 새 신청으로 알린다.
 *   기록에는 이메일 원문 대신 해시만 둔다. 알림을 못 보냈으면 적지 않는다 —
 *   잠시 뒤 다시 보낸다(admin_alert.checkRoster 와 같은 원칙).
 *
 * 알림에 무엇을 싣는가
 *   가린 이메일(앞 두 글자 + 도메인)과 신청 시각, 지금 대기 건수뿐이다. 신청서의
 *   대화방 이름·구글 이름은 싣지 않는다 — 알림 채널에 누가 있는지 이 코드는 모르고,
 *   이름은 관리 탭에서 보면 된다.
 *
 * 켜고 끄기
 *   config/notify.json 에 웹훅이 있으면 켜진다. 끄려면 "claim_alert": false.
 *   갱신 실패 알림(notify_on)과는 따로 논다.
 *
 * 사용
 *   node scripts/claim_alert.js            # 지금 대기 중인 신청을 한 번 비교하고 끝
 *   node scripts/claim_alert.js --dry-run  # 보내지도 적지도 않고 무엇을 할지만
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadNotifyConfig, sendNotice } = require("./report_run.js");
const { maskEmail } = require("./admin_alert.js");

const ROOT = path.resolve(__dirname, "..");
const STATE = path.join(ROOT, "output", "claim-alert.json");
// 한 알림에 줄로 적는 신청 수. 나머지는 '외 N건' 으로 줄인다.
const MAX_LINES = 5;
// 보내기에 실패하면 이만큼 뒤에 다시 시도한다. 스냅샷은 바뀔 때만 오므로 기다리면 안 된다.
const RETRY_MS = 10 * 60 * 1000;

function keyOf(email) {
  return crypto.createHash("sha256").update(String(email).toLowerCase()).digest("hex").slice(0, 16);
}

function millisOf(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  const t = Date.parse(String(value));
  return Number.isNaN(t) ? null : t;
}

/** claims 문서 묶음 → [{ email, at }]. 이름은 일부러 꺼내지 않는다. */
function claimsFrom(docs) {
  return docs.map((d) => {
    const v = (d.data && d.data()) || {};
    return { email: String(d.id).toLowerCase(), at: millisOf(v.requestedAt) };
  });
}

function readState(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file || STATE, "utf8"));
    return Array.isArray(raw.notified) ? raw.notified : [];
  } catch (e) {
    return [];
  }
}

function writeState(keys, file) {
  const p = file || STATE;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify({ at: new Date().toISOString(), notified: keys.slice().sort() }, null, 2), "utf8");
}

/** '11월 26일 19:18' — 알림 한 줄에 들어갈 만큼만. 연도·초는 뺀다(신청은 막 들어온 것이다). */
function fmt(ms) {
  if (ms === null) return "시각 모름";
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function buildClaimNotice(fresh, pending, host) {
  const lines = ["\u{1F4EC} 카톡 아카이브에 **새 열람 신청 " + fresh.length + "건**이 들어왔습니다"];
  const sorted = fresh.slice().sort((a, b) => (a.at || 0) - (b.at || 0));
  for (const c of sorted.slice(0, MAX_LINES)) lines.push("• " + maskEmail(c.email) + " · " + fmt(c.at));
  if (sorted.length > MAX_LINES) lines.push("• 외 " + (sorted.length - MAX_LINES) + "건");
  lines.push("관리 탭 '열람 신청' 에서 승인하거나 반려하세요. 지금 대기 " + pending + "건 · " + host);
  return lines.join("\n");
}

/**
 * 지금 대기 중인 신청 목록을 받아, 처음 보는 것만 알리고 기록을 고친다.
 * 돌려주는 값의 retry 가 true 면 보내기에 실패한 것이다 — 부른 쪽이 나중에 다시 부른다.
 */
async function checkClaims(claims, opts) {
  const o = opts || {};
  const say = o.say || ((m) => console.log(m));
  const send = o.send || sendNotice;
  const prev = new Set(readState(o.file));
  const curKeys = claims.map((c) => keyOf(c.email));
  const fresh = claims.filter((c) => !prev.has(keyOf(c.email)));
  // 사라진 신청(승인·반려)은 기록에서 뺀다. 기록이 바뀔 때만 쓴다.
  const changed = curKeys.length !== prev.size || curKeys.some((k) => !prev.has(k));

  if (!fresh.length) {
    if (changed && !o.dry) writeState(curKeys, o.file);
    return { fresh: [], sent: false, retry: false };
  }

  const text = buildClaimNotice(fresh, claims.length, o.host || os.hostname());
  say(`새 열람 신청 ${fresh.length}건 (대기 ${claims.length}건).`);
  if (o.dry) {
    say("[dry-run] 보낼 알림:\n" + text);
    return { fresh, sent: false, retry: false };
  }

  const cfg = o.cfg !== undefined ? o.cfg : loadNotifyConfig();
  if (!cfg || !cfg.claims) {
    // 보낼 길이 없거나 꺼 두었다. 알린 것으로 적어 둔다 — 나중에 켰을 때 묵은 신청이
    // 한꺼번에 쏟아지지 않게.
    say("디스코드 웹훅이 없거나 claim_alert 가 꺼져 있어 열람 신청을 알리지 않았습니다(config/notify.json).");
    writeState(curKeys, o.file);
    return { fresh, sent: false, retry: false };
  }
  try {
    await send(cfg, text);
  } catch (e) {
    say(`열람 신청 알림 실패 — ${Math.round(RETRY_MS / 60000)}분 뒤 다시 보냅니다: ${e.message}`, "ERROR");
    return { fresh, sent: false, retry: true };
  }
  writeState(curKeys, o.file);
  return { fresh, sent: true, retry: false };
}

function claimsRef(db) {
  return db.collection("claims");
}

/**
 * refresh_watcher.js 가 부른다. 다른 리스너와 따로 끊기고 따로 다시 붙는다.
 * 스냅샷이 잇달아 오면 비교가 겹쳐 같은 알림이 두 번 갈 수 있으므로 줄 세운다.
 */
function start(db, { say, dry = false, backoff, file, cfg, send, onSettled } = {}) {
  const BACKOFF = backoff || [1000, 2000, 5000, 15000, 30000, 60000, 120000, 300000];
  let attempt = 0;
  let chain = Promise.resolve();
  let latest = null;
  let retryTimer = null;

  const run = () => {
    const claims = latest;
    chain = chain
      .then(() => checkClaims(claims, { dry, say, file, cfg, send }))
      .then((r) => {
        if (r.retry && !retryTimer) {
          retryTimer = setTimeout(() => { retryTimer = null; run(); }, RETRY_MS);
        }
      })
      .catch((e) => say(`열람 신청 확인 오류: ${e.message}`, "ERROR"));
  };

  const watch = () => {
    claimsRef(db).onSnapshot((snap) => {
      attempt = 0;
      latest = claimsFrom(snap.docs);
      run();
      if (onSettled) onSettled(chain);
    }, (e) => {
      const wait = BACKOFF[Math.min(attempt, BACKOFF.length - 1)];
      attempt += 1;
      say(`열람 신청 리스너 오류: ${e.message} — ${Math.round(wait / 1000)}초 뒤 다시 붙습니다.`, "WARN");
      setTimeout(watch, wait);
    });
  };
  watch();
}

module.exports = { keyOf, claimsFrom, buildClaimNotice, checkClaims, start, fmt, STATE, MAX_LINES };

if (require.main === module) {
  const admin = require("firebase-admin");
  const KEY = require("./sa_key");
  const DRY = process.argv.includes("--dry-run");
  admin.initializeApp({
    credential: fs.existsSync(KEY)
      ? admin.credential.cert(require(KEY))
      : admin.credential.applicationDefault(),
    projectId: "katok-crawling-project",
  });
  claimsRef(admin.firestore()).get()
    .then((snap) => checkClaims(claimsFrom(snap.docs), { dry: DRY }))
    .then((r) => {
      console.log(r.fresh.length ? `새 신청 ${r.fresh.length}건 · 보냄=${r.sent}` : "새 신청 없음");
    }, (e) => {
      console.error("열람 신청 확인 실패:", e.message);
      process.exitCode = 1;
    })
    // process.exit() 로 끊지 않는다 — fetch 직후 끊으면 Windows 의 Node 가 죽는다
    // (admin_alert.js 실측 2026-10-08).
    .finally(() => admin.app().delete());
}
