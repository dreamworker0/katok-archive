// 새 열람 신청 알림 — claim_alert.js.
//
// 왜 검사하는가: 신청은 드물게 온다. 잘못 고쳐도 평소에는 조용해 보이고, 정작 누가
// 신청한 날 관리자가 모르거나, 같은 신청이 감시를 다시 켤 때마다 또 울린다.
//
// 실제 웹훅은 절대 울리지 않는다 — 전송은 가짜 send 로 바꾸고, 환경 변수로도 막는다
// (2026-11-01 시험에서 가짜 알림이 실제 채널로 나간 적이 있다).
process.env.KATOK_NOTIFY_WEBHOOK = "nope";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ca = require("../scripts/claim_alert.js");
const rr = require("../scripts/report_run.js");

const CFG = { url: "https://discord.com/api/webhooks/1/abc", on: ["failed"], claims: true };
const quiet = () => {};
// 저장소가 공개라 실명·실제 주소를 쓰지 않는다.
const A = "tester.one@example.org";
const B = "tester.two@example.com";

function tmpState() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "claim-alert-")), "claim-alert.json");
}

function recorder() {
  const sent = [];
  return { sent, send: async (_cfg, text) => { sent.push(text); } };
}

test("새 신청 하나에 알림 한 번, 가린 이메일만 싣는다", async () => {
  const file = tmpState();
  const r = recorder();
  const docs = [{ id: A, data: () => ({ nickname: "시험이름", displayName: "구글이름", requestedAt: "2026-11-26T05:03:00Z" }) }];
  const out = await ca.checkClaims(ca.claimsFrom(docs), { file, cfg: CFG, send: r.send, say: quiet, host: "PC" });

  assert.equal(out.sent, true);
  assert.equal(r.sent.length, 1);
  const text = r.sent[0];
  assert.match(text, /새 열람 신청 1건/);
  assert.match(text, /te\*\*\*@example\.org/);
  assert.match(text, /대기 1건/);
  assert.ok(!text.includes(A), "이메일 원문이 알림에 들어갔다");
  assert.ok(!text.includes("시험이름"), "대화방 이름이 알림에 들어갔다");
  assert.ok(!text.includes("구글이름"), "구글 이름이 알림에 들어갔다");
});

test("같은 신청은 다시 알리지 않는다 — 감시를 다시 켜도, 이름을 고쳐도", async () => {
  const file = tmpState();
  const r = recorder();
  const o = { file, cfg: CFG, send: r.send, say: quiet };
  await ca.checkClaims([{ email: A, at: 1 }], o);
  // 감시 재시작 = 같은 기록 파일로 다시 비교
  await ca.checkClaims([{ email: A, at: 1 }], o);
  // '이름 수정' 은 같은 문서를 새 시각으로 다시 쓴다
  await ca.checkClaims([{ email: A, at: 2 }], o);
  assert.equal(r.sent.length, 1);
});

test("새로 온 것만 알리고, 대기 건수는 전체를 센다", async () => {
  const file = tmpState();
  const r = recorder();
  const o = { file, cfg: CFG, send: r.send, say: quiet };
  await ca.checkClaims([{ email: A, at: 1 }], o);
  const out = await ca.checkClaims([{ email: A, at: 1 }, { email: B, at: 2 }], o);
  assert.equal(out.fresh.length, 1);
  assert.equal(r.sent.length, 2);
  assert.match(r.sent[1], /새 열람 신청 1건/);
  assert.match(r.sent[1], /te\*\*\*@example\.com/);
  assert.ok(!r.sent[1].includes("@example.org"), "이미 알린 신청이 또 실렸다");
  assert.match(r.sent[1], /대기 2건/);
});

test("승인·반려로 사라진 뒤 다시 신청하면 새 신청으로 알린다", async () => {
  const file = tmpState();
  const r = recorder();
  const o = { file, cfg: CFG, send: r.send, say: quiet };
  await ca.checkClaims([{ email: A, at: 1 }], o);
  await ca.checkClaims([], o);
  await ca.checkClaims([{ email: A, at: 3 }], o);
  assert.equal(r.sent.length, 2);
});

test("보내기에 실패하면 적지 않고 retry 를 돌려준다 — 다음에 다시 보낸다", async () => {
  const file = tmpState();
  const fail = async () => { throw new Error("HTTP 500"); };
  const out = await ca.checkClaims([{ email: A, at: 1 }], { file, cfg: CFG, send: fail, say: quiet });
  assert.equal(out.sent, false);
  assert.equal(out.retry, true);

  const r = recorder();
  const again = await ca.checkClaims([{ email: A, at: 1 }], { file, cfg: CFG, send: r.send, say: quiet });
  assert.equal(again.sent, true);
  assert.equal(r.sent.length, 1);
});

test("claim_alert 를 끄면 보내지 않고, 다시 켜도 묵은 신청을 쏟지 않는다", async () => {
  const file = tmpState();
  const r = recorder();
  await ca.checkClaims([{ email: A, at: 1 }], { file, cfg: { ...CFG, claims: false }, send: r.send, say: quiet });
  await ca.checkClaims([{ email: A, at: 1 }], { file, cfg: CFG, send: r.send, say: quiet });
  assert.equal(r.sent.length, 0);
});

test("dry-run 은 보내지도 적지도 않는다", async () => {
  const file = tmpState();
  const r = recorder();
  await ca.checkClaims([{ email: A, at: 1 }], { file, cfg: CFG, send: r.send, say: quiet, dry: true });
  assert.equal(r.sent.length, 0);
  assert.equal(fs.existsSync(file), false);
});

test("기록 파일에 이메일 원문을 두지 않는다", async () => {
  const file = tmpState();
  await ca.checkClaims([{ email: A, at: 1 }], { file, cfg: CFG, send: async () => {}, say: quiet });
  assert.ok(!fs.readFileSync(file, "utf8").includes("example.org"));
});

test("신청이 많으면 줄을 줄이고 '외 N건' 으로 적는다", () => {
  const many = Array.from({ length: ca.MAX_LINES + 3 }, (_, i) => ({ email: `t${i}@example.org`, at: i }));
  const text = ca.buildClaimNotice(many, many.length, "PC");
  assert.match(text, new RegExp(`새 열람 신청 ${many.length}건`));
  assert.match(text, /외 3건/);
});

test("notify.json 의 claim_alert 는 적지 않으면 켜지고 false 면 꺼진다", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notify-"));
  const write = (obj) => {
    const p = path.join(dir, Math.random().toString(36).slice(2) + ".json");
    fs.writeFileSync(p, JSON.stringify(obj), "utf8");
    return p;
  };
  const prev = process.env.KATOK_NOTIFY_WEBHOOK;
  delete process.env.KATOK_NOTIFY_WEBHOOK;
  try {
    const url = "https://discord.com/api/webhooks/1/abc";
    assert.equal(rr.loadNotifyConfig(write({ discord_webhook: url })).claims, true);
    assert.equal(rr.loadNotifyConfig(write({ discord_webhook: url, claim_alert: false })).claims, false);
  } finally {
    process.env.KATOK_NOTIFY_WEBHOOK = prev;
  }
});

test("시험 중에는 실제 웹훅 설정을 읽어도 보낼 곳이 없다", () => {
  // KATOK_NOTIFY_WEBHOOK=nope 가 config/notify.json 보다 앞서 null 이 된다.
  assert.equal(rr.loadNotifyConfig(), null);
});

test("감시에 얹은 리스너: 신청이 들어온 스냅샷마다 한 번, 같은 스냅샷이 다시 와도 한 번", async () => {
  const file = tmpState();
  const r = recorder();
  let push = null;
  const fakeDb = { collection: (name) => {
    assert.equal(name, "claims");
    return { onSnapshot: (onNext) => { push = onNext; return () => {}; } };
  } };
  let settled = Promise.resolve();
  ca.start(fakeDb, { say: quiet, file, cfg: CFG, send: r.send, onSettled: (p) => { settled = p; } });

  const snap = (ids) => ({ docs: ids.map((id) => ({ id, data: () => ({ nickname: "시험", requestedAt: "2026-11-26T05:00:00Z" }) })) });
  push(snap([]));          // 붙자마자 오는 첫 스냅샷 — 대기 없음
  push(snap([A]));         // 신청 하나 들어옴
  push(snap([A]));         // 같은 문서가 다시 바뀜(이름 수정)
  await settled;
  assert.equal(r.sent.length, 1);
  assert.match(r.sent[0], /새 열람 신청 1건/);
});

test("신청 시각은 '11월 26일 19:18' 처럼 짧게 — 연도·초는 뺀다", () => {
  const ms = new Date(2026, 10, 26, 19, 8, 36).getTime();
  assert.equal(ca.fmt(ms), "11월 26일 19:08");
  assert.equal(ca.fmt(null), "시각 모름");
  const text = ca.buildClaimNotice([{ email: A, at: ms }], 1, "PC");
  assert.match(text, /te\*\*\*@example\.org · 11월 26일 19:08\n/);
});
