/**
 * web/recap-calc.js — '나의 2026' 리캡 계산.
 *
 * 화면이 무엇을 보여 줄지 정하는 갈래를 본다: 기록이 많은 사람·적은 사람·없는 사람,
 * 문제를 낼지 말지(정답이 뚜렷할 때만), 보기가 정답과 헷갈리지 않는지,
 * 남의 이름이 결과에 실려 나가지 않는지.
 *
 * 이름은 모두 지어낸 것이다(저장소는 공개 — 실명을 적지 않는다).
 */
const test = require("node:test");
const assert = require("node:assert");
const R = require("../web/recap-calc.js");

const CATS = [
  { id: "projects", label: "프로젝트" },
  { id: "ai-tools", label: "AI 도구" },
  { id: "events", label: "모임" },
  { id: "hwp", label: "한글 문서" },
  { id: "chat", label: "잡담" },
  { id: "members", label: "인사" },
];

let seq = 0;
function thread(o) {
  seq++;
  return Object.assign({
    id: "t-" + seq, category: "projects", title: "주제 " + seq, summary: "요지 " + seq,
    start_msg: "msg-" + seq, count: 10, participants: ["멤버가"],
    start_date: "2026-05-01", end_date: "2026-05-01",
  }, o);
}

test("기록이 없으면 'none' — 방의 큰 이야기만 남는다", () => {
  const threads = [thread({}), thread({ category: "ai-tools" })];
  const d = R.build({ names: ["처음온이"], threads, categories: CATS, items: null });
  assert.equal(d.tier, "none");
  assert.equal(d.joinedCount, 0);
  assert.equal(d.big.length, 2);
  assert.equal(d.slot, null);
  assert.equal(d.season, null);
  assert.equal(d.catQuiz, null);
});

test("적게 함께한 사람은 'light' — 함께하지 못한 큰 이야기를 받는다", () => {
  const threads = [];
  for (let i = 0; i < 12; i++) threads.push(thread({ participants: ["멤버가", "멤버나", "멤버다"], count: 30 + i }));
  threads.push(thread({ participants: ["조용한이", "멤버가"] }));
  const d = R.build({ names: ["조용한이"], threads, categories: CATS, items: null });
  assert.equal(d.tier, "light");
  assert.equal(d.joinedCount, 1);
  assert.ok(d.missed.length > 0);
  // 함께하지 못한 이야기에 내가 낀 주제나, 이미 '큰 이야기' 에 나온 주제가 섞이면 안 된다
  const bigIds = d.big.map((t) => t.id);
  d.missed.forEach((t) => {
    assert.ok(!t.participants.includes("조용한이"));
    assert.ok(!bigIds.includes(t.id));
  });
});

test("많이 함께한 사람은 'full' — 함께하지 못한 이야기 카드는 없다", () => {
  const threads = [];
  for (let i = 0; i < 6; i++) threads.push(thread({ participants: ["부지런한이", "멤버가"] }));
  const d = R.build({ names: ["부지런한이"], threads, categories: CATS, items: null });
  assert.equal(d.tier, "full");
  assert.deepEqual(d.missed, []);
});

test("다른 해의 주제·글은 세지 않는다", () => {
  const threads = [
    thread({ participants: ["작년사람"], start_date: "2025-11-02" }),
    thread({ participants: ["작년사람"], start_date: "2026-01-05" }),
  ];
  const items = [{ id: "x1", date: "2025-11-02", time: "10:00" }, { id: "x2", date: "2026-01-05", time: "10:00" }];
  const d = R.build({ names: ["작년사람"], threads, categories: CATS, items });
  assert.equal(d.joinedCount, 1);
  assert.equal(d.msgs, 1);
  assert.equal(d.totalTopics, 1);
});

test("이름을 바꾼 사람은 두 이름을 다 내 것으로 센다", () => {
  const threads = [thread({ participants: ["옛이름"] }), thread({ participants: ["새이름"] })];
  const d = R.build({ names: ["옛이름", "새이름"], threads, categories: CATS, items: null });
  assert.equal(d.joinedCount, 2);
});

test("시간대 문제: 정답이 뚜렷할 때만 낸다", () => {
  const night = [];
  for (let i = 0; i < 12; i++) night.push({ id: "n" + i, date: "2026-03-0" + ((i % 9) + 1), time: "22:1" + (i % 10) });
  night.push({ id: "m1", date: "2026-03-01", time: "09:00" });
  const d = R.build({ names: ["밤사람"], threads: [], categories: CATS, items: night });
  assert.equal(d.slot.answer, "night");
  assert.deepEqual(d.slot.options, ["morning", "day", "night"]);

  // 아침·낮·밤이 고르게 섞이면 문제를 내지 않는다
  const even = [];
  ["08:00", "13:00", "20:00"].forEach((t) => {
    for (let i = 0; i < 5; i++) even.push({ id: t + i, date: "2026-04-01", time: t });
  });
  assert.equal(R.build({ names: ["고른사람"], threads: [], categories: CATS, items: even }).slot, null);

  // 글이 너무 적어도 내지 않는다 — 세 건으로 "밤의 사람" 이라고 말할 수 없다
  const few = [{ id: "a", date: "2026-04-01", time: "23:00" }, { id: "b", date: "2026-04-02", time: "23:30" }];
  assert.equal(R.build({ names: ["적은사람"], threads: [], categories: CATS, items: few }).slot, null);
});

test("시간대 경계: 5시는 아침, 12시는 낮, 18시·새벽 4시는 저녁·밤", () => {
  assert.equal(R.slotOf("05:00"), "morning");
  assert.equal(R.slotOf("11:59"), "morning");
  assert.equal(R.slotOf("12:00"), "day");
  assert.equal(R.slotOf("18:00"), "night");
  assert.equal(R.slotOf("04:59"), "night");
  assert.equal(R.slotOf(""), null);
});

test("계절 문제: 보기는 셋, 정답 + 가장 적었던 둘, 달력 순서", () => {
  const items = [];
  for (let i = 0; i < 10; i++) items.push({ id: "a" + i, date: "2026-10-1" + i, time: "10:00" });  // 가을
  for (let i = 0; i < 4; i++) items.push({ id: "b" + i, date: "2026-09-0" + (i + 1), time: "10:00" }); // 가을
  for (let i = 0; i < 3; i++) items.push({ id: "c" + i, date: "2026-07-0" + (i + 1), time: "10:00" }); // 여름
  items.push({ id: "d", date: "2026-04-01", time: "10:00" });                                         // 봄 1
  const d = R.build({ names: ["가을사람"], threads: [], categories: CATS, items });
  assert.equal(d.season.answer, "autumn");
  // 여름(3건)은 정답과 헷갈릴 만큼 가깝지 않지만, 더 적은 봄(1)·겨울(0)을 보기로 쓴다
  assert.deepEqual(d.season.options, ["spring", "autumn", "winter"]);
  assert.equal(d.months[9], 10);
  assert.equal(d.topMonth, 9);
});

test("분야 문제: 1등이 2등보다 2개 이상 많을 때만, 잡담·인사는 보기에서 뺀다", () => {
  const threads = [];
  for (let i = 0; i < 5; i++) threads.push(thread({ category: "hwp", participants: ["문서사람"] }));
  threads.push(thread({ category: "projects", participants: ["문서사람"] }));
  const d = R.build({ names: ["문서사람"], threads, categories: CATS, items: null });
  assert.equal(d.catQuiz.answer, "hwp");
  assert.equal(d.catQuiz.options.length, 3);
  assert.ok(d.catQuiz.options.includes("hwp"));
  assert.ok(!d.catQuiz.options.includes("chat"));
  assert.ok(!d.catQuiz.options.includes("members"));
  // 내가 간 적 있는 projects 보다 한 번도 안 간 분야가 보기로 먼저 온다
  assert.ok(!d.catQuiz.options.includes("projects"));

  const tie = [];
  for (let i = 0; i < 3; i++) tie.push(thread({ category: "hwp", participants: ["비긴사람"] }));
  for (let i = 0; i < 2; i++) tie.push(thread({ category: "events", participants: ["비긴사람"] }));
  assert.equal(R.build({ names: ["비긴사람"], threads: tie, categories: CATS, items: null }).catQuiz, null);
});

test("큰 이야기: 잡담·인사는 빼고, 분야가 겹치지 않게 먼저 고른다", () => {
  const threads = [
    thread({ category: "chat", participants: ["a", "b", "c", "d", "e", "f"], count: 80 }),
    thread({ category: "projects", participants: ["a", "b", "c", "d"], count: 50 }),
    thread({ category: "projects", participants: ["a", "b", "c", "d"], count: 49 }),
    thread({ category: "events", participants: ["a", "b"], count: 10 }),
  ];
  const d = R.build({ names: [], threads, categories: CATS, items: null });
  assert.ok(!d.big.some((t) => t.category === "chat"));
  assert.equal(d.big[0].category, "projects");
  assert.equal(d.big[1].category, "events");   // 같은 분야 둘째보다 다른 분야가 먼저
  assert.equal(d.big.length, 3);
});

test("내 한마디로 시작된 이야기는 원문이 있을 때만 센다", () => {
  const threads = [thread({ start_msg: "msg-mine", participants: ["말꺼낸이"], count: 40 }),
                   thread({ start_msg: "msg-other", participants: ["말꺼낸이"] })];
  const items = [{ id: "msg-mine", date: "2026-05-01", time: "10:00", text: "이거 해 볼까요" }];
  assert.equal(R.build({ names: ["말꺼낸이"], threads, categories: CATS, items }).opened.length, 1);
  assert.deepEqual(R.build({ names: ["말꺼낸이"], threads, categories: CATS, items: null }).opened, []);
});

test("함께한 사람은 숫자로만 — 결과에 남의 이름 목록을 싣지 않는다", () => {
  const threads = [thread({ participants: ["나", "남하나", "남둘"] })];
  const d = R.build({ names: ["나"], threads, categories: CATS, items: null });
  assert.equal(d.mates, 2);
  assert.equal(typeof d.mates, "number");
});

test("나눈 것: 사진은 장 수로, 올해 것만", () => {
  const media = [
    { kind: "image", images: ["a", "b", "c"], nickname: "사진사람", date: "2026-02-01" },
    { kind: "image", count: 2, nickname: "사진사람", date: "2025-12-01" },
    { kind: "file", nickname: "사진사람", date: "2026-02-02" },
    { kind: "image", count: 5, nickname: "남", date: "2026-02-01" },
  ];
  const threads = [thread({ participants: ["사진사람"], links: [
    { nickname: "사진사람", date: "2026-05-01" }, { nickname: "남", date: "2026-05-01" }] })];
  const d = R.build({ names: ["사진사람"], threads, media, categories: CATS, items: null });
  assert.equal(d.shares.photos, 3);
  assert.equal(d.shares.files, 1);
  assert.equal(d.shares.links, 1);
  assert.equal(d.shares.total, 5);
});

// ---- 자주 꺼낸 이야기 (2026-12-07) — 숫자 대신 무슨 이야기를 했는지
test("자주 꺼낸 이야기: 흔한 꼬리표와 사람 이름이 든 키워드는 빠진다", () => {
  const me = "나무늘보";
  const threads = [
    thread({ participants: [me, "바람개비"], keywords: ["사진 공유", "바람개비 사례", "급식 앱"] }),
    thread({ participants: [me], keywords: ["사진 공유", "바람개비 사례", "급식 앱"] }),
    thread({ participants: [me], keywords: ["급식 앱", "한 번만"] }),
    thread({ participants: ["바람개비"], keywords: ["다른 이야기"] }),
  ];
  const d = R.build({ names: [me], threads, categories: CATS, items: null });
  assert.deepEqual(d.themes, ["급식 앱"]);
});

test("자주 꺼낸 이야기: 방 전체에 흔한 말보다 나에게 쏠린 말을 앞에 둔다", () => {
  const me = "나무늘보";
  const threads = [];
  // 방 전체 10주제에 '보안' — 나는 그중 2개에
  for (let i = 0; i < 10; i++) threads.push(thread({ participants: i < 2 ? [me] : ["다람쥐"], keywords: ["보안"] }));
  // '점자 안내' 는 나만, 2주제
  threads.push(thread({ participants: [me], keywords: ["점자 안내"] }));
  threads.push(thread({ participants: [me], keywords: ["점자 안내"] }));
  const d = R.build({ names: [me], threads, categories: CATS, items: null });
  assert.deepEqual(d.themes, ["점자 안내", "보안"]);
});

test("자주 꺼낸 이야기: 잡담·인사 주제의 키워드는 세지 않는다", () => {
  const me = "나무늘보";
  const threads = [
    thread({ category: "chat", participants: [me], keywords: ["점심"] }),
    thread({ category: "members", participants: [me], keywords: ["점심"] }),
  ];
  const d = R.build({ names: [me], threads, categories: CATS, items: null });
  assert.deepEqual(d.themes, []);
});
