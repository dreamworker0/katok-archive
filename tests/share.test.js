/* 공유 미리보기(functions/share.js) — 밖으로 나가는 것이 제목 하나뿐인지 본다. */
const test = require("node:test");
const assert = require("node:assert/strict");
const share = require("../functions/share");

const KEY = "0123456789abcdef";
const ITEMS = [{ k: KEY, id: "t-943", title: '모아 <메일> "공개"' }];

async function get(path, load = async () => ITEMS, host = "sw-ai-archive.web.app") {
  const out = { headers: {} };
  await share.handle({ path, headers: { "x-forwarded-host": host } }, {
    set(k, v) { out.headers[k] = v; }, status(c) { out.code = c; return this; },
    send(b) { out.body = b; }, redirect(c, to) { out.code = c; out.to = to; },
  }, load);
  return out;
}

test("열쇠가 맞으면 제목이 미리보기에 뜬다 — 태그는 풀어 쓴다", async () => {
  const r = await get("/s/timeline/t-943/" + KEY);
  assert.equal(r.code, 200);
  assert.match(r.body, /og:title" content="모아 &lt;메일&gt; &quot;공개&quot;"/);
  assert.match(r.body, /href="\/timeline\?id=t-943"/);
});

test("열쇠가 없거나 틀리거나 다른 번호의 것이면 제목을 내주지 않는다", async () => {
  for (const p of ["/s/timeline/t-943", "/s/timeline/t-943/ffffffffffffffff",
                   "/s/timeline/t-942/" + KEY, "/s/gallery/t-943/" + KEY]) {
    const r = await get(p);
    assert.equal(r.code, 200, p);
    assert.doesNotMatch(r.body, /모아/, p);
    assert.equal(r.headers["Cache-Control"], "no-store", p);
  }
});

test("사진·첨부는 종류만 보인다", async () => {
  assert.match((await get("/s/gallery/img-001549-01")).body, /og:title" content="갤러리 사진"/);
  assert.match((await get("/s/files/msg-001555")).body, /og:title" content="첨부파일"/);
});

test("제목 목록을 못 읽어도 링크는 열린다", async () => {
  const r = await get("/s/timeline/t-943/" + KEY, async () => { throw new Error("끊김"); });
  assert.equal(r.code, 200);
  assert.match(r.body, /타임라인 이야기/);
});

test("모르는 주소는 첫 화면으로, 모르는 호스트는 우리 주소로", async () => {
  assert.equal((await get("/s/admin/x")).to, "/");
  assert.equal((await get('/s/timeline/"><script>')).to, "/");
  assert.doesNotMatch((await get("/s/files/msg-1", undefined, "evil.example")).body, /evil/);
});
