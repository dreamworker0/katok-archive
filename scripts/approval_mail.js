#!/usr/bin/env node
/**
 * 열람 신청이 승인되면 신청한 사람에게 메일로 알린다 (2026-12-22).
 *
 * 왜 필요한가
 *   신청한 사람은 '승인 대기 중' 화면을 다시 열어 봐야만 승인된 줄 안다.
 *
 * 어디서 도는가
 *   refresh_watcher.js 에 얹는다(claim_alert.js 와 같다). 승인은 관리 탭과
 *   approve_claims.js 두 길이지만 둘 다 members 문서를 쓰므로, 여기서 '새로 생긴
 *   멤버' 만 보면 어느 길이든 잡힌다. PC 가 꺼져 있으면 켜진 뒤에 보낸다.
 *
 * 엉뚱한 메일을 보내지 않는다
 *   보낸 사람을 output/approval-mail.json 에 해시로 적는다. 그 파일이 없으면(처음,
 *   또는 잃었을 때) 지금 멤버 전원을 '이미 알린 사람' 으로 적기만 한다 — 기존
 *   멤버에게 한꺼번에 나가면 안 된다. 승인한 지 MAX_AGE_MS 가 지난 사람과 승인
 *   시각이 없는 사람에게도 보내지 않는다.
 *
 * 보내는 계정
 *   %USERPROFILE%\.katok-archive\mail.json 의 { user, pass }. pass 는 Gmail 앱
 *   비밀번호다. 저장소에 넣지 않는다. 파일이 없으면 기능이 꺼진 것이다.
 *
 * 사용
 *   node scripts/approval_mail.js --setup    # 보내는 주소와 앱 비밀번호 저장
 *   node scripts/approval_mail.js --test     # 보내는 주소 자신에게 시험 메일 한 통
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { maskEmail } = require("./admin_alert.js");

const ROOT = path.resolve(__dirname, "..");
const STATE = path.join(ROOT, "output", "approval-mail.json");
const CONFIG = process.env.KATOK_MAIL_CONFIG ||
  path.join(os.homedir(), ".katok-archive", "mail.json");
const SITE = "https://sw-ai-archive.web.app/";
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
// 로그인이 거절되면 비밀번호가 틀린 것이다. 자주 두드리면 계정이 잠긴다.
const RETRY_AUTH_MS = 60 * 60 * 1000;

function keyOf(email) {
  return crypto.createHash("sha256").update(String(email).toLowerCase()).digest("hex").slice(0, 16);
}

function loadMailConfig(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file || CONFIG, "utf8"));
    const user = String(c.user || "").trim();
    const pass = String(c.pass || "").replace(/\s+/g, "");
    return user.includes("@") && pass ? { user, pass } : null;
  } catch (e) {
    return null;
  }
}

function buildMail() {
  return {
    subject: "[우리의 기록] 열람 신청이 승인되었습니다",
    text: [
      "안녕하세요.",
      "",
      "사회복지 바이브코딩 아카이브 '우리의 기록' 열람 신청이 승인되었습니다.",
      "이 메일을 받은 구글 계정으로 로그인하면 바로 보실 수 있습니다.",
      "",
      SITE,
      "",
      "이미 열어 두셨다면 화면을 새로고침해 주세요.",
      "신청하신 적이 없다면 이 메일에 답장으로 알려 주세요.",
    ].join("\n"),
  };
}

async function sendMail(cfg, to, mail) {
  // 여기서 부른다 — 설치가 빠진 PC 에서도 감시 전체가 죽지 않게.
  const transport = require("nodemailer").createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000,
  });
  await transport.sendMail({ from: { name: "우리의 기록", address: cfg.user }, to, ...mail });
}

function membersFrom(docs) {
  return docs.map((d) => {
    const v = (d.data && d.data()) || {};
    return { email: String(d.id).toLowerCase(), at: Date.parse(String(v.approvedAt || "")) };
  });
}

/** 알린 사람 목록. 파일이 없거나 깨졌으면 null — '처음' 으로 본다. */
function readState(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file || STATE, "utf8"));
    return Array.isArray(raw.notified) ? raw.notified : null;
  } catch (e) {
    return null;
  }
}

function writeState(keys, file) {
  const p = file || STATE;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p + ".tmp", JSON.stringify(
    { at: new Date().toISOString(), notified: [...keys].sort() }, null, 2), "utf8");
  fs.renameSync(p + ".tmp", p);
}

/** 멤버 목록에서 새로 승인된 사람에게만 보낸다. retryMs 가 있으면 그만큼 뒤 다시 부른다. */
async function checkMembers(members, opts) {
  const o = opts || {};
  const say = o.say || ((m) => console.log(m));
  const send = o.send || sendMail;
  const now = o.now || Date.now();
  // 명부가 통째로 비어 보이는 것은 고장이다. 기록을 비우면 다음에 전원이 새 멤버가 된다.
  if (!members.length) return { sent: 0, retryMs: 0 };

  const current = new Set(members.map((m) => keyOf(m.email)));
  const prev = readState(o.file);
  if (!prev) {
    if (!o.dry) writeState(current, o.file);
    say(`승인 메일: 지금 멤버 ${members.length}명을 기준으로 삼았습니다. 다음 승인부터 보냅니다.`);
    return { sent: 0, retryMs: 0, seeded: true };
  }

  // 멤버에서 빠진 사람은 기록에서도 뺀다 — 다시 승인되면 다시 알린다.
  const done = new Set(prev.filter((k) => current.has(k)));
  let dirty = done.size !== prev.length;
  let sent = 0;
  let retryMs = 0;
  const cfg = o.cfg !== undefined ? o.cfg : loadMailConfig();

  for (const m of members) {
    const key = keyOf(m.email);
    if (done.has(key)) continue;
    const who = maskEmail(m.email);
    if (!(now - m.at <= MAX_AGE_MS)) {
      say(`승인 메일: ${who} 은 최근 승인이 아니라 보내지 않습니다.`);
    } else if (!cfg) {
      say(`승인 메일: 보내는 계정이 없어 ${who} 에게 못 보냈습니다(approval_mail.js --setup).`, "WARN");
    } else if (o.dry) {
      say(`[dry-run] 승인 메일: ${who}`);
      continue;
    } else {
      try {
        await send(cfg, m.email, buildMail());
        sent += 1;
        say(`승인 메일을 보냈습니다: ${who}`);
      } catch (e) {
        const auth = e.code === "EAUTH";
        if (auth || !(e.responseCode >= 500)) {
          retryMs = Math.max(retryMs, auth ? RETRY_AUTH_MS : RETRY_MS);
          say(`승인 메일 실패(${who}) — ${Math.round(retryMs / 60000)}분 뒤 다시 보냅니다: ${e.code || e.message}`, "ERROR");
          if (auth) break;            // 다음 사람도 같은 비밀번호다
          continue;
        }
        say(`승인 메일을 받지 못하는 주소입니다(${who}): ${e.responseCode}`, "ERROR");
      }
    }
    done.add(key);
    dirty = true;
    // 한 사람마다 적는다 — 중간에 꺼져도 이미 받은 사람이 또 받지 않게.
    if (!o.dry) { writeState(done, o.file); dirty = false; }
  }
  if (dirty && !o.dry) writeState(done, o.file);
  return { sent, retryMs };
}

/** refresh_watcher.js 가 부른다. 스냅샷이 잇달아 와도 겹치지 않게 줄 세운다. */
function start(db, { say, dry = false, backoff, file, cfg, send, onSettled } = {}) {
  const BACKOFF = backoff || [1000, 2000, 5000, 15000, 30000, 60000, 120000, 300000];
  let attempt = 0;
  let chain = Promise.resolve();
  let latest = [];
  let retryTimer = null;

  const run = () => {
    chain = chain
      .then(() => checkMembers(latest, { dry, say, file, cfg, send }))
      .then((r) => {
        if (r.retryMs && !retryTimer) {
          retryTimer = setTimeout(() => { retryTimer = null; run(); }, r.retryMs);
        }
      })
      .catch((e) => say(`승인 메일 확인 오류: ${e.message}`, "ERROR"));
  };
  const watch = () => {
    db.collection("members").onSnapshot((snap) => {
      attempt = 0;
      latest = membersFrom(snap.docs);
      run();
      if (onSettled) onSettled(chain);
    }, (e) => {
      const wait = BACKOFF[Math.min(attempt, BACKOFF.length - 1)];
      attempt += 1;
      say(`승인 메일 리스너 오류: ${e.message} — ${Math.round(wait / 1000)}초 뒤 다시 붙습니다.`, "WARN");
      setTimeout(watch, wait);
    });
  };
  watch();
}

module.exports = { keyOf, loadMailConfig, buildMail, membersFrom, checkMembers, start,
                   MAX_AGE_MS, RETRY_MS, RETRY_AUTH_MS };

async function setup() {
  const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const ask = (q) => new Promise((done) => rl.question(q, done));
  const user = (await ask("보내는 Gmail 주소: ")).trim();
  process.stdout.write("앱 비밀번호 16자리(화면에 보이지 않습니다): ");
  rl._writeToOutput = () => {};
  const pass = (await ask("")).replace(/\s+/g, "");
  rl.close();
  if (!user.includes("@") || !/^[a-z]{16}$/i.test(pass)) {
    throw new Error("주소 또는 앱 비밀번호(영문 16자)의 꼴이 맞지 않아 저장하지 않았습니다.");
  }
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify({ user, pass }, null, 2), { encoding: "utf8", mode: 0o600 });
  console.log("\n저장했습니다: " + CONFIG);
}

async function main() {
  if (process.argv.includes("--setup")) return setup();
  if (process.argv.includes("--test")) {
    const cfg = loadMailConfig();
    if (!cfg) throw new Error("보내는 계정이 없습니다. --setup 을 먼저 하세요.");
    const mail = buildMail();
    await sendMail(cfg, cfg.user, { ...mail, subject: "[시험] " + mail.subject });
    console.log("시험 메일을 보내는 주소 자신에게 보냈습니다.");
    return undefined;
  }
  console.log("사용법: node scripts/approval_mail.js --setup | --test");
  return undefined;
}

if (require.main === module) {
  main().catch((e) => { console.error("실패:", e.message); process.exitCode = 1; });
}
