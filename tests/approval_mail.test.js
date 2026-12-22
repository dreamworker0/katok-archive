// 승인 메일 — approval_mail.js. 실제 메일은 절대 보내지 않는다(가짜 send).
// 가장 무서운 고장은 기존 멤버 전원에게 한꺼번에 나가는 것이라 그것부터 본다.
process.env.KATOK_MAIL_CONFIG = "nope";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const am = require("../scripts/approval_mail.js");

const NOW = Date.parse("2026-12-22T03:00:00Z");
const A = { email: "tester.one@example.org", at: NOW - 1000 };
const B = { email: "tester.two@example.com", at: NOW - 1000 };
const CFG = { user: "sender@example.org", pass: "x" };

function setup(send) {
  const sent = [];
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "approval-")), "s.json");
  const opts = { file, cfg: CFG, now: NOW, say: () => {},
    send: send || (async (_c, to, mail) => { sent.push({ to, mail }); }) };
  return { sent, file, run: (members, more) => am.checkMembers(members, { ...opts, ...more }) };
}

test("처음에는 기존 멤버를 적기만 하고 아무에게도 보내지 않는다", async () => {
  const t = setup();
  await t.run([A, B]);
  assert.equal(t.sent.length, 0);
  await t.run([A, B]);
  assert.equal(t.sent.length, 0);
});

test("새로 승인된 사람에게만 한 번 보낸다", async () => {
  const t = setup();
  await t.run([A]);
  await t.run([A, B]);
  await t.run([A, B]);
  assert.deepEqual(t.sent.map((s) => s.to), [B.email]);
  assert.match(t.sent[0].mail.text, /https:\/\/sw-ai-archive\.web\.app\//);
  assert.doesNotMatch(fs.readFileSync(t.file, "utf8"), /@/, "기록에 이메일 원문을 두지 않는다");
});

test("명부가 비어 보여도 기록을 지우지 않는다", async () => {
  const t = setup();
  await t.run([A, B]);
  await t.run([]);
  await t.run([A, B]);
  assert.equal(t.sent.length, 0);
});

test("오래된 승인·승인 시각 없는 멤버에게는 보내지 않는다", async () => {
  const t = setup();
  await t.run([A]);
  await t.run([A, { ...B, at: NOW - am.MAX_AGE_MS - 1 }, { email: "c@example.org", at: NaN }]);
  assert.equal(t.sent.length, 0);
});

test("못 보냈으면 적지 않고 다시 보낸다. 로그인 거절은 더 뜸하게", async () => {
  let err = Object.assign(new Error("끊김"), { code: "ECONNECTION" });
  let ok = 0;
  const t = setup(async () => { if (err) throw err; ok += 1; });
  await t.run([A]);
  assert.equal((await t.run([A, B])).retryMs, am.RETRY_MS);
  err = Object.assign(new Error("거절"), { code: "EAUTH", responseCode: 535 });
  assert.equal((await t.run([A, B])).retryMs, am.RETRY_AUTH_MS);
  err = null;
  await t.run([A, B]);
  assert.equal(ok, 1);
});

test("없는 주소면 되풀이하지 않는다", async () => {
  let n = 0;
  const t = setup(async () => { n += 1; throw Object.assign(new Error("x"), { responseCode: 550 }); });
  await t.run([A]);
  await t.run([A, B]);
  await t.run([A, B]);
  assert.equal(n, 1);
});

test("멤버에서 빠졌다가 다시 승인되면 다시 알린다", async () => {
  const t = setup();
  await t.run([A, B]);
  await t.run([A]);
  await t.run([A, B]);
  assert.equal(t.sent.length, 1);
});

test("감시가 이 리스너를 켠다", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/refresh_watcher.js"), "utf8");
  assert.match(src, /approvalMail\.start\(admin\.firestore\(\)/);
});
