/**
 * Firestore 보안 규칙을 **배포 전에** 검증한다.
 *
 * 규칙은 지금까지 배포한 뒤 화면에서 눌러 봐야 확인됐다. 그런데 규칙이 막으면
 * 저장이 조용히 실패하고, 화면은 "저장했습니다"라고 말한다 — 사람이 눌러 보기
 * 전까지 아무도 모른다(2026-07-28 '관심 주제 빠지기' 스위치가 그 상태였다).
 *
 * Firebase Security Rules API 의 test 엔드포인트가 규칙 원문을 그대로 평가해 준다.
 * 에뮬레이터(자바 필요)도, 사용자 계정도 필요 없다 — 서비스 계정 하나로 된다.
 *
 *   node scripts/test_rules.js
 *
 * 종료 코드 0 이면 모든 경우가 기대와 같다. 다르면 1 과 함께 어느 경우가 어긋났는지
 * 출력한다.
 *
 * 서비스 계정에 `firebaserules.rulesets.test` 권한이 필요하다. 2026-07-28 에는
 * 403 이 와서 이 스크립트가 돌지 못했고, 그동안 규칙 변경은 사람이 화면에서
 * 눌러 확인하는 수밖에 없었다. **2026-08-22 확인: 권한이 주어져 돈다.** 다시
 * 403 이 오면 콘솔에서 서비스 계정에 `roles/firebaserules.admin` 을 준다:
 *   https://console.cloud.google.com/iam-admin/iam?project=katok-crawling-project
 *
 * `firebase.json` 의 firestore predeploy 에 걸려 있다 — 규칙을 배포하려면 반드시
 * 이 검사를 지나야 한다. CI 에서는 돌지 않는다(서비스 계정 키가 필요하고, 그
 * 키를 깃허브에 두지 않는다). 그래서 배포 시점이 유일한 관문이고, 그래서 관문에
 * 걸어 두었다.
 *
 * 검사 범위: preferences 말고도 발행본 다섯 갈래(meta·threads·media·digests·graph),
 * chunks, myMessages, settings, messagesSource, members, claims, deletionRequests,
 * asks·status(AI 에게 묻기), usageEvents(사용 통계), 그리고 마지막 catch-all. 예전에는
 * preferences 9건만 봤다.
 */
const fs = require("fs");
const path = require("path");
const { GoogleAuth } = require("google-auth-library");

const ROOT = path.resolve(__dirname, "..");
const KEY = require("./sa_key");   // 프로젝트 밖으로 옮겼다 — sa_key.js 참고
const RULES = path.join(ROOT, "firestore.rules");
const PROJECT = JSON.parse(fs.readFileSync(KEY, "utf8")).project_id;

const MEMBER = "member@example.com";
const OUTSIDER = "nobody@example.com";

/** 로그인한 요청의 auth 부분.
 *
 *  **Firestore 규칙의 `isMember()` 는 커스텀 클레임을 보지 않는다** — `members`
 *  명부에 그 이메일 문서가 있는지 `exists()` 로 본다(저장소 규칙은 클레임을 쓰는데,
 *  두 방식이 서비스마다 다르다). 그래서 여기서는 클레임이 아니라 아래 `mocks()` 로
 *  명부에 있는지 없는지를 흉내 낸다.
 */
function auth(email) {
  return {
    uid: "uid-" + email,
    token: {
      email,
      email_verified: true,
      sub: "uid-" + email,
      firebase: { sign_in_provider: "google.com" },
    },
  };
}

/** 규칙 안의 exists()/get() 을 흉내 낸다. 검증 API 에는 실제 DB 가 없다. */
function mocks(email, isMember, role) {
  const p = "/databases/(default)/documents/members/" + email;
  return [
    { function: "exists", args: [{ exactValue: p }], result: { value: !!isMember } },
    {
      function: "get",
      args: [{ exactValue: p }],
      result: { value: { data: { role: role || "user" } } },
    },
  ];
}

/** 테스트 한 건. `name` 은 우리가 읽기 위한 것이라 API 로 보내지 않는다
 *  (보내면 400 Unknown name — 실측 2026-07-28). */
function testCase(name, expectation, request, functionMocks) {
  return { name, expectation, request, functionMocks };
}

function forApi(c) {
  const out = { expectation: c.expectation, request: c.request };
  if (c.functionMocks) out.functionMocks = c.functionMocks;
  return out;
}

const NOW = "2026-07-28T12:00:00Z";
// NOW 의 한국 날짜. 사용 기록의 day 는 이것 무렵이어야 받는다(usageDayOk).
const NOW_DAY = "2026-07-28";

/** preferences 문서에 쓰는 요청.
 *
 *  쓰려는 값은 `resource.data` 로 넘긴다 — 이 API 의 request 는 규칙 안의 `request`
 *  변수와 같은 모양이라, `data` 로 넘기면 규칙의 `request.resource.data` 가 없어서
 *  "Property resource is undefined" 가 난다(실측).
 */
function prefWrite(email, data, asEmail) {
  return {
    method: "update",
    path: "/databases/(default)/documents/preferences/" + email,
    resource: { data },
    auth: auth(asEmail || email),
    time: NOW,
  };
}

/* ── 아래 헬퍼들은 preferences 밖의 경로를 두드리기 위한 것 ──
 *
 * `prefWrite` 하나로는 발행본 읽기·목록·삭제를 표현할 수 없다. 규칙이 막는
 * 방식이 경로마다 달라서(read / list / create / delete) 방법을 골라 보낼 수
 * 있어야 한다.
 *
 * path 는 `threads/all` 처럼 짧게 적고 여기서 접두사를 붙인다 — 케이스마다
 * `/databases/(default)/documents/` 를 되풀이하면 무엇을 검사하는지가 안 보인다.
 */
const DOCS = "/databases/(default)/documents/";

/** 읽기 요청. `method` 는 'get'(문서 한 장) 또는 'list'(컬렉션 훑기).
 *
 *  규칙의 `allow read` 는 둘을 함께 허용하지만, myMessages·members·claims 는
 *  일부러 get 과 list 를 갈라 놓았다 — 본인 것 한 장은 봐도 목록은 못 본다.
 *  그 구분이 살아 있는지 보려면 방법을 따로 보내야 한다. */
function read(path, asEmail, method) {
  // list 는 **문서 패턴** 경로로 보내야 한다. 컬렉션 경로(`myMessages`)를 그대로
  // 주면 어느 match 블록에도 걸리지 않아 마지막 catch-all 이 막는다 — 규칙이
  // 제대로 막은 것처럼 보이지만 실은 검사하려던 `allow list` 를 건드리지도
  // 못한 것이다(실측 2026-08-22: '멤버는 못 훑는다' 가 이렇게 거짓 통과했고,
  // 같은 표기로 '관리자는 훑는다' 는 어긋나서야 드러났다).
  // 그래서 여기서 붙인다. 부르는 쪽은 컬렉션 이름만 준다.
  const p = method === "list" ? path + "/{document}" : path;
  return {
    method: method || "get",
    path: DOCS + p,
    auth: auth(asEmail),
    time: NOW,
  };
}

/** 쓰기 요청. `method` 는 'update'(기본) 또는 'create'. */
function write(path, data, asEmail, method) {
  return {
    method: method || "update",
    path: DOCS + path,
    resource: { data },
    auth: auth(asEmail),
    time: NOW,
  };
}

/** 삭제 요청. 규칙에서 delete 만 따로 허용/금지하는 경로가 둘 있다
 *  (claims 는 막고, deletionRequests 는 본인에게만 허용한다). */
function del(path, asEmail) {
  return { method: "delete", path: DOCS + path, auth: auth(asEmail), time: NOW };
}

/** 로그인하지 않은 요청. auth 를 아예 안 붙인다 — signedIn() 의 첫 조건이
 *  `request.auth != null` 이라 그것부터 걸려야 한다. */
function anon(path) {
  return { method: "get", path: DOCS + path, time: NOW };
}

/** 로그인은 했지만 이메일이 미인증인 요청. */
function unverified(path, asEmail) {
  const a = auth(asEmail);
  a.token.email_verified = false;
  return { method: "get", path: DOCS + path, auth: a, time: NOW };
}

/** 상한을 넘는 messageIds 목록을 만든다(규칙의 1000건 제한 검사용). */
function manyIds(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push("msg-" + String(i).padStart(6, "0"));
  return out;
}

const OTHER = "other@example.com";       // 남의 문서를 두드릴 때 쓰는 제3자
const ADMIN_ROLE = "admin";

const IN = mocks(MEMBER, true);          // 명부에 있는 멤버
const OUT = mocks(MEMBER, false);        // 명부에 없는 사람
// 관리자. isAdmin() 은 exists() 로 명부에 있는지 보고 get() 으로 role 을 읽으므로
// 목(mock) 둘을 함께 줘야 한다 — exists 만 주면 get 에서 규칙이 멈춘다.
const ADMIN = mocks(MEMBER, true, ADMIN_ROLE);

/** '내 글' 머리 문서가 있는지 — 조각(parts) 규칙의 exists() 를 흉내 낸다. */
function headMock(email, present) {
  return [{
    function: "exists",
    args: [{ exactValue: "/databases/(default)/documents/myMessages/" + email }],
    result: { value: !!present },
  }];
}

const CASES = [
  // ── '관심 주제 빠지기' 스위치가 실제로 저장되는가 ──
  testCase(
    "멤버가 수집 설정과 관심주제 숨김을 함께 저장한다",
    "ALLOW",
    prefWrite(MEMBER, { collection: "public", hideInterests: true, updatedAt: NOW }),
    IN
  ),
  testCase(
    "관심주제 숨김을 끈 상태로도 저장된다",
    "ALLOW",
    prefWrite(MEMBER, { collection: "unpublished", hideInterests: false, updatedAt: NOW }),
    IN
  ),
  // 예전 형태(두 필드)도 계속 되어야 한다 — 옛 화면이 남아 있을 수 있다
  testCase(
    "hideInterests 없이 예전 형태로도 저장된다",
    "ALLOW",
    prefWrite(MEMBER, { collection: "public", updatedAt: NOW }),
    IN
  ),
  // ── 막아야 하는 것 ──
  testCase(
    "hideInterests 가 불리언이 아니면 막는다",
    "DENY",
    prefWrite(MEMBER, { collection: "public", hideInterests: "yes", updatedAt: NOW }),
    IN
  ),
  testCase(
    "모르는 필드를 끼워 넣으면 막는다",
    "DENY",
    prefWrite(MEMBER, { collection: "public", hideInterests: true, updatedAt: NOW, admin: true }),
    IN
  ),
  testCase(
    "남의 문서에는 쓰지 못한다",
    "DENY",
    prefWrite(OUTSIDER, { collection: "public", hideInterests: true, updatedAt: NOW }, MEMBER),
    IN
  ),
  testCase(
    "명부에 없는 사람은 막는다",
    "DENY",
    prefWrite(MEMBER, { collection: "public", hideInterests: true, updatedAt: NOW }),
    OUT
  ),
  testCase(
    "collection 값이 목록에 없으면 막는다",
    "DENY",
    prefWrite(MEMBER, { collection: "secret", hideInterests: true, updatedAt: NOW }),
    IN
  ),
  // updatedAt 을 서버 시각이 아닌 값으로 위조하면 막는다(규칙이 request.time 을 요구)
  testCase(
    "updatedAt 을 다른 시각으로 위조하면 막는다",
    "DENY",
    prefWrite(MEMBER, { collection: "public", hideInterests: true,
                        updatedAt: "2020-01-01T00:00:00Z" }),
    IN
  ),
  // ══════════════════════════════════════════════════════════════════════
  // 아래는 preferences 밖의 규칙들. 예전에는 `preferences` 9건만 봤다 —
  // 그때 고친 규칙이 그것뿐이었기 때문이다. 그런데 이 파일이 지키는 것은
  // "멤버 아닌 사람은 아카이브를 못 본다" 이고, 그 문장은 발행본 다섯 갈래와
  // myMessages·settings·members·claims·deletionRequests 에 흩어져 있다.
  // 한 곳만 검사하면 나머지 아홉 곳은 사람이 화면에서 눌러 보는 수밖에 없다.
  // ══════════════════════════════════════════════════════════════════════

  // ── 발행본 여섯 갈래: 멤버만 읽는다 ──
  //
  // 여섯을 모두 적는다. 규칙이 줄마다 따로 쓰여 있어(공용 함수가 아니다)
  // 한 줄을 지우거나 오타를 내도 나머지는 통과한다. aiReports 는 2026-11-11 에 더했다
  // — AI 검증 주석을 따로 담은 뒤로 검사에서 빠져 있었다(외부 평가 지적).
  ...["meta", "threads", "media", "digests", "graph", "aiReports"].flatMap((col) => [
    testCase(`${col}: 멤버는 읽는다`, "ALLOW", read(`${col}/x`, MEMBER), IN),
    testCase(`${col}: 명부에 없으면 못 읽는다`, "DENY", read(`${col}/x`, OUTSIDER), OUT),
    testCase(`${col}: 클라이언트 쓰기는 막힌다`, "DENY",
      write(`${col}/x`, { any: 1 }, MEMBER), IN),
  ]),

  // 로그인 자체가 없으면 막힌다 — signedIn() 이 첫 관문이다.
  testCase("로그인 없이는 발행본을 못 읽는다", "DENY", anon("threads/all")),
  // 이메일 미인증 계정도 막는다. 구글 로그인은 대개 인증되어 오지만,
  // 규칙이 email_verified 를 요구하는 것에는 이유가 있다 — 남의 이메일로
  // 계정을 만들어 명부에 걸리는 것을 막는다.
  testCase("이메일 미인증 계정은 못 읽는다", "DENY", unverified("threads/all", MEMBER), IN),

  // ── 옛 원문 청크: 되살아나도 아무도 못 읽는다 ──
  testCase("chunks 는 멤버도 못 읽는다", "DENY", read("chunks/c-1", MEMBER), IN),
  testCase("chunks 는 관리자도 못 읽는다", "DENY", read("chunks/c-1", MEMBER), ADMIN),

  // ── 내가 쓴 글: 본인만 ──
  testCase("내 글은 본인이 읽는다", "ALLOW", read(`myMessages/${MEMBER}`, MEMBER), IN),
  testCase("남의 글은 못 읽는다", "DENY", read(`myMessages/${OTHER}`, MEMBER), IN),
  // 탈퇴·연결 해제된 계정 — 본인 이메일이어도 명부에 없으면 못 읽는다(2026-11-11)
  testCase("명부에 없으면 내 글이어도 못 읽는다", "DENY",
    read(`myMessages/${OUTSIDER}`, OUTSIDER), OUT),
  // 관리자도 남의 원문은 못 본다(2026-11-11). 가리기 전 원문이라, 관리자 계정
  // 하나가 털리면 방 전체가 나간다 — messagesSource 를 닫은 것과 같은 까닭.
  testCase("관리자도 남의 글은 못 읽는다", "DENY",
    read(`myMessages/${OTHER}`, MEMBER), ADMIN),
  testCase("관리자도 자기 글은 읽는다", "ALLOW",
    read(`myMessages/${MEMBER}`, MEMBER), ADMIN),
  testCase("멤버는 내 글 컬렉션을 훑지 못한다", "DENY",
    read("myMessages", MEMBER, "list"), IN),
  testCase("관리자도 내 글 컬렉션을 훑지 못한다", "DENY",
    read("myMessages", MEMBER, "list"), ADMIN),
  testCase("내 글에는 클라이언트가 쓰지 못한다", "DENY",
    write(`myMessages/${MEMBER}`, { items: [] }, MEMBER), IN),

  // ── 내 글 조각(parts): 머리 문서와 같은 사람만, 머리 문서가 있을 때만 (2026-11-11) ──
  //
  // 하위 컬렉션은 부모 match 를 물려받지 않는다 — 규칙에 따로 적지 않으면 catch-all
  // 이 막아 큰 사람의 글이 화면에서 반쯤 사라진다. 반대로 너무 열면 남의 조각이 읽힌다.
  testCase("내 글 조각은 본인이 읽는다", "ALLOW",
    read(`myMessages/${MEMBER}/parts/001`, MEMBER), IN.concat(headMock(MEMBER, true))),
  testCase("머리 문서가 지워졌으면 남은 조각도 못 읽는다", "DENY",
    read(`myMessages/${MEMBER}/parts/001`, MEMBER), IN.concat(headMock(MEMBER, false))),
  testCase("남의 글 조각은 못 읽는다", "DENY",
    read(`myMessages/${OTHER}/parts/001`, MEMBER), IN.concat(headMock(OTHER, true))),
  testCase("관리자도 남의 글 조각은 못 읽는다", "DENY",
    read(`myMessages/${OTHER}/parts/001`, MEMBER), ADMIN.concat(headMock(OTHER, true))),
  testCase("명부에 없으면 내 글 조각이어도 못 읽는다", "DENY",
    read(`myMessages/${OUTSIDER}/parts/001`, OUTSIDER),
    mocks(OUTSIDER, false).concat(headMock(OUTSIDER, true))),
  testCase("내 글 조각 목록은 본인도 훑지 못한다", "DENY",
    read(`myMessages/${MEMBER}/parts`, MEMBER, "list"), IN.concat(headMock(MEMBER, true))),
  testCase("내 글 조각에는 클라이언트가 쓰지 못한다", "DENY",
    write(`myMessages/${MEMBER}/parts/001`, { items: [] }, MEMBER),
    IN.concat(headMock(MEMBER, true))),

  // ── 운영 설정: 관리자만 ──
  //
  // settings/refresh 에 멤버가 쓸 수 있으면 누구나 파이프라인을 돌린다.
  // settings/threads 를 멤버가 읽으면 '발행에서 뺀 주제' 목록이 새어 나간다.
  testCase("일반 멤버는 운영 설정을 못 읽는다", "DENY", read("settings/refresh", MEMBER), IN),
  testCase("관리자는 운영 설정을 읽는다", "ALLOW", read("settings/refresh", MEMBER), ADMIN),
  testCase("관리자도 운영 설정에 직접 쓰지는 못한다", "DENY",
    write("settings/refresh", { status: "queued" }, MEMBER), ADMIN),

  // ── 옛 원본 메시지: 아무도 못 읽는다 (2026-10-08 적재 중단) ──
  testCase("멤버는 원본 메시지를 못 읽는다", "DENY", read("messagesSource/m-1", MEMBER), IN),
  testCase("관리자도 원본 메시지를 못 읽는다", "DENY", read("messagesSource/m-1", MEMBER), ADMIN),

  // ── 멤버 명부: 본인 문서와 관리자만 ──
  //
  // 명부가 새면 36명의 실명·소속이 통째로 나간다. 그래서 본인 문서 한 장만 본다.
  testCase("본인 명부 문서는 읽는다(역할 확인용)", "ALLOW", read(`members/${MEMBER}`, MEMBER), IN),
  testCase("남의 명부 문서는 못 읽는다", "DENY", read(`members/${OTHER}`, MEMBER), IN),
  testCase("멤버는 명부를 훑지 못한다", "DENY", read("members", MEMBER, "list"), IN),
  testCase("명부에 클라이언트가 쓰지 못한다", "DENY",
    write(`members/${MEMBER}`, { role: "admin" }, MEMBER), IN),

  // ── 열람 신청: 아직 멤버 아닌 사람이 쓸 수 있는 유일한 경로 ──
  //
  // 유일하게 열린 쓰기 경로라 가장 촘촘히 본다.
  testCase("비멤버가 본인 이름으로 신청한다", "ALLOW",
    write(`claims/${OUTSIDER}`, { nickname: "홍길동", requestedAt: NOW }, OUTSIDER, "create"),
    mocks(OUTSIDER, false)),
  testCase("표시명까지 함께 적어도 된다", "ALLOW",
    write(`claims/${OUTSIDER}`,
      { nickname: "홍길동", displayName: "홍길동(어딘가복지관)", requestedAt: NOW },
      OUTSIDER, "create"),
    mocks(OUTSIDER, false)),
  testCase("남의 이메일로는 신청하지 못한다", "DENY",
    write(`claims/${OTHER}`, { nickname: "홍길동", requestedAt: NOW }, OUTSIDER, "create"),
    mocks(OUTSIDER, false)),
  // 문서 ID 를 본인 이메일로 못박아 1인 1건이 된다. 그 못이 빠지면
  // 한 사람이 신청서를 무한히 만들어 관리 화면을 덮을 수 있다.
  testCase("한 글자 별명은 막는다", "DENY",
    write(`claims/${OUTSIDER}`, { nickname: "홍", requestedAt: NOW }, OUTSIDER, "create"),
    mocks(OUTSIDER, false)),
  testCase("정해진 필드 밖을 끼워 넣으면 막는다", "DENY",
    write(`claims/${OUTSIDER}`,
      { nickname: "홍길동", requestedAt: NOW, approved: true }, OUTSIDER, "create"),
    mocks(OUTSIDER, false)),
  testCase("신청 시각을 위조하면 막는다", "DENY",
    write(`claims/${OUTSIDER}`,
      { nickname: "홍길동", requestedAt: "2020-01-01T00:00:00Z" }, OUTSIDER, "create"),
    mocks(OUTSIDER, false)),
  // 철회·승인은 Admin SDK(approve_claims.js)로만 한다. 신청자가 스스로 지우면
  // 관리자가 대조하던 근거가 사라진다.
  testCase("신청서는 본인도 지우지 못한다", "DENY",
    del(`claims/${OUTSIDER}`, OUTSIDER), mocks(OUTSIDER, false)),

  // ── 삭제 요청: 본인 글만 ──
  testCase("멤버가 삭제 요청을 낸다", "ALLOW",
    write(`deletionRequests/${MEMBER}`,
      { messageIds: ["msg-000001"], allMessages: false, requestedAt: NOW }, MEMBER, "create"),
    IN),
  testCase("전부 지워 달라는 요청도 낸다", "ALLOW",
    write(`deletionRequests/${MEMBER}`,
      { messageIds: [], allMessages: true, requestedAt: NOW }, MEMBER, "create"),
    IN),
  testCase("남의 이름으로는 삭제 요청을 못 낸다", "DENY",
    write(`deletionRequests/${OTHER}`,
      { messageIds: [], allMessages: true, requestedAt: NOW }, MEMBER, "create"),
    IN),
  testCase("명부에 없는 사람은 삭제 요청을 못 낸다", "DENY",
    write(`deletionRequests/${MEMBER}`,
      { messageIds: [], allMessages: true, requestedAt: NOW }, MEMBER, "create"),
    OUT),
  // 1000건 상한 — 없으면 문서 하나로 적재를 밀어낼 수 있다.
  testCase("1000건을 넘는 목록은 막는다", "DENY",
    write(`deletionRequests/${MEMBER}`,
      { messageIds: manyIds(1001), allMessages: false, requestedAt: NOW }, MEMBER, "create"),
    IN),
  // 잘못 눌렀을 때 되돌릴 길은 있어야 한다.
  testCase("본인은 삭제 요청을 철회한다", "ALLOW",
    del(`deletionRequests/${MEMBER}`, MEMBER), IN),
  testCase("남의 삭제 요청은 철회하지 못한다", "DENY",
    del(`deletionRequests/${OTHER}`, MEMBER), IN),

  // ── AI 에게 묻기: 본인 질문 한 장, 답은 PC 만 ──
  testCase("멤버가 질문을 건다", "ALLOW",
    write(`asks/${MEMBER}`, { question: "한글 자동화 얘기?", state: "queued", askedAt: NOW },
      MEMBER, "create"), IN),
  testCase("새 질문으로 지난 질문을 덮는다", "ALLOW",
    write(`asks/${MEMBER}`, { question: "파이어베이스 요금", state: "queued", askedAt: NOW },
      MEMBER), IN),
  testCase("남의 이름으로는 묻지 못한다", "DENY",
    write(`asks/${OTHER}`, { question: "한글 자동화 얘기?", state: "queued", askedAt: NOW },
      MEMBER, "create"), IN),
  testCase("명부에 없는 사람은 묻지 못한다", "DENY",
    write(`asks/${MEMBER}`, { question: "한글 자동화 얘기?", state: "queued", askedAt: NOW },
      MEMBER, "create"), OUT),
  // 답을 지어 넣거나 '끝났음' 으로 바꿔 화면을 속이는 것을 막는다.
  testCase("멤버가 답을 써 넣지 못한다", "DENY",
    write(`asks/${MEMBER}`, { question: "질문", state: "queued", askedAt: NOW, answer: "가짜" },
      MEMBER), IN),
  testCase("멤버가 상태를 done 으로 바꾸지 못한다", "DENY",
    write(`asks/${MEMBER}`, { question: "질문", state: "done", askedAt: NOW }, MEMBER), IN),
  testCase("200자를 넘는 질문은 막는다", "DENY",
    write(`asks/${MEMBER}`, { question: "가".repeat(201), state: "queued", askedAt: NOW },
      MEMBER), IN),
  testCase("질문 시각을 위조하면 막는다", "DENY",
    write(`asks/${MEMBER}`, { question: "질문", state: "queued",
                              askedAt: "2020-01-01T00:00:00Z" }, MEMBER), IN),
  testCase("본인 질문과 답은 읽는다", "ALLOW", read(`asks/${MEMBER}`, MEMBER), IN),
  testCase("남의 질문은 못 읽는다", "DENY", read(`asks/${OTHER}`, MEMBER), IN),
  testCase("멤버는 질문 목록을 훑지 못한다", "DENY", read("asks", MEMBER, "list"), IN),
  testCase("질문 문서는 지우지 못한다", "DENY", del(`asks/${MEMBER}`, MEMBER), IN),

  // ── 실시간 검증: 멤버는 '확인해 달라' 표시만, 확인할 글은 PC 가 직접 읽는다 ──
  testCase("멤버가 내 답 확인을 부탁한다", "ALLOW",
    write(`verifies/${MEMBER}`, { state: "queued", askedAt: NOW }, MEMBER, "create"), IN),
  testCase("다시 부탁해 지난 확인을 덮는다", "ALLOW",
    write(`verifies/${MEMBER}`, { state: "queued", askedAt: NOW }, MEMBER), IN),
  testCase("남의 이름으로 확인을 부탁하지 못한다", "DENY",
    write(`verifies/${OTHER}`, { state: "queued", askedAt: NOW }, MEMBER, "create"), IN),
  testCase("명부에 없는 사람은 확인을 부탁하지 못한다", "DENY",
    write(`verifies/${MEMBER}`, { state: "queued", askedAt: NOW }, MEMBER, "create"), OUT),
  // 확인할 글을 멤버가 실어 보내면 아무 글이나 웹 검색 모델로 내보낼 수 있다.
  testCase("확인할 글을 멤버가 실어 보내지 못한다", "DENY",
    write(`verifies/${MEMBER}`, { state: "queued", askedAt: NOW, answer: "아무 글" }, MEMBER), IN),
  testCase("멤버가 확인 결과를 써 넣지 못한다", "DENY",
    write(`verifies/${MEMBER}`, { state: "done", askedAt: NOW }, MEMBER), IN),
  testCase("확인 부탁 시각을 위조하면 막는다", "DENY",
    write(`verifies/${MEMBER}`, { state: "queued", askedAt: "2020-01-01T00:00:00Z" }, MEMBER), IN),
  testCase("본인 확인 결과는 읽는다", "ALLOW", read(`verifies/${MEMBER}`, MEMBER), IN),
  testCase("남의 확인 결과는 못 읽는다", "DENY", read(`verifies/${OTHER}`, MEMBER), IN),
  testCase("멤버는 확인 목록을 훑지 못한다", "DENY", read("verifies", MEMBER, "list"), IN),
  testCase("확인 문서는 지우지 못한다", "DENY", del(`verifies/${MEMBER}`, MEMBER), IN),

  // ── 사용 기록: 멤버는 새로 쓰기만, 검색어·메뉴에는 이름을 못 붙인다 ──
  // 접속(visit)은 시간당 1건 문서 ID(v_YYYY-MM-DD_HH_이메일)만 허용한다.
  testCase("멤버의 접속을 시간당 1건 ID 로 남긴다", "ALLOW",
    write(`usageEvents/v_${NOW_DAY}_12_${MEMBER}`, { type: "visit", day: NOW_DAY, by: MEMBER }, MEMBER, "create"), IN),
  testCase("접속 기록을 임의 문서 ID 로 무제한 쓰지 못한다", "DENY",
    write("usageEvents/e1", { type: "visit", day: NOW_DAY, by: MEMBER }, MEMBER, "create"), IN),
  testCase("접속 문서 ID 의 시(hour)가 00~23 밖이면 막는다", "DENY",
    write(`usageEvents/v_${NOW_DAY}_25_${MEMBER}`, { type: "visit", day: NOW_DAY, by: MEMBER }, MEMBER, "create"), IN),
  testCase("접속 문서 ID 에 남의 이메일을 넣지 못한다", "DENY",
    write(`usageEvents/v_${NOW_DAY}_12_${OTHER}`, { type: "visit", day: NOW_DAY, by: MEMBER }, MEMBER, "create"), IN),
  testCase("남의 이름으로 접속을 남기지 못한다", "DENY",
    write(`usageEvents/v_${NOW_DAY}_12_${MEMBER}`, { type: "visit", day: NOW_DAY, by: OTHER }, MEMBER, "create"), IN),
  testCase("명부에 없는 사람은 기록을 남기지 못한다", "DENY",
    write(`usageEvents/v_${NOW_DAY}_12_${OUTSIDER}`, { type: "visit", day: NOW_DAY, by: OUTSIDER }, OUTSIDER, "create"), OUT),
  testCase("메뉴 누름을 남긴다", "ALLOW",
    write("usageEvents/e2", { type: "view", day: NOW_DAY, key: "timeline" }, MEMBER, "create"), IN),
  testCase("연말전(chronicle) 메뉴 누름도 남긴다", "ALLOW",
    write("usageEvents/e2c", { type: "view", day: NOW_DAY, key: "chronicle" }, MEMBER, "create"), IN),
  testCase("없는 메뉴 이름은 막는다", "DENY",
    write("usageEvents/e2x", { type: "view", day: NOW_DAY, key: "unknown_tab" }, MEMBER, "create"), IN),
  testCase("검색어를 남긴다", "ALLOW",
    write("usageEvents/e3", { type: "search", day: NOW_DAY, key: "한글 자동화" }, MEMBER, "create"), IN),
  testCase("AI 단추 누름을 남긴다", "ALLOW",
    write("usageEvents/e4", { type: "ai", day: NOW_DAY, key: "ask" }, MEMBER, "create"), IN),
  testCase("허용되지 않은 AI 단추 키는 막는다", "DENY",
    write("usageEvents/e4x", { type: "ai", day: NOW_DAY, key: "hack" }, MEMBER, "create"), IN),
  // 합계만 보기로 했다 — 검색어가 사람에게 이어지면 안 된다.
  testCase("검색어에 이름을 붙이지 못한다", "DENY",
    write("usageEvents/e3", { type: "search", day: NOW_DAY, key: "요금", by: MEMBER }, MEMBER, "create"), IN),
  testCase("검색어는 40자까지", "DENY",
    write("usageEvents/e3", { type: "search", day: NOW_DAY, key: "가".repeat(41) }, MEMBER, "create"), IN),
  testCase("모르는 종류는 막는다", "DENY",
    write("usageEvents/e5", { type: "anything", day: NOW_DAY, key: "x" }, MEMBER, "create"), IN),
  testCase("날짜 모양이 틀리면 막는다", "DENY",
    write("usageEvents/e2", { type: "view", day: "어제", key: "timeline" }, MEMBER, "create"), IN),
  // 먼 날짜로 쌓으면 밤 정리(오늘보다 앞선 날만 접는다)가 영영 못 지운다.
  testCase("어제 날짜는 받는다(자정 무렵 어긋남)", "ALLOW",
    write("usageEvents/e2", { type: "view", day: "2026-07-27", key: "timeline" }, MEMBER, "create"), IN),
  testCase("먼 미래 날짜는 막는다", "DENY",
    write("usageEvents/e2", { type: "view", day: "2099-12-31", key: "timeline" }, MEMBER, "create"), IN),
  testCase("내일 모레 날짜는 막는다", "DENY",
    write("usageEvents/e2", { type: "view", day: "2026-07-30", key: "timeline" }, MEMBER, "create"), IN),
  testCase("며칠 지난 날짜는 막는다", "DENY",
    write("usageEvents/e2", { type: "view", day: "2026-07-20", key: "timeline" }, MEMBER, "create"), IN),
  testCase("없는 날짜(13월)는 막는다", "DENY",
    write("usageEvents/e2", { type: "view", day: "2026-13-01", key: "timeline" }, MEMBER, "create"), IN),
  testCase("남긴 기록은 고치지 못한다", "DENY",
    write("usageEvents/e2", { type: "view", day: NOW_DAY, key: "stats" }, MEMBER), IN),
  testCase("남긴 기록은 지우지 못한다", "DENY", del("usageEvents/e2", MEMBER), IN),
  testCase("멤버는 사용 기록을 못 읽는다", "DENY", read("usageEvents", MEMBER, "list"), IN),
  testCase("관리자는 사용 기록을 훑는다", "ALLOW", read("usageEvents", MEMBER, "list"), ADMIN),

  // ── 공개 상태(PC 하트비트): 멤버는 읽고, 아무도 쓰지 못한다 ──
  testCase("멤버는 PC 상태를 읽는다", "ALLOW", read("status/ask", MEMBER), IN),
  testCase("명부에 없으면 PC 상태를 못 읽는다", "DENY", read("status/ask", OUTSIDER), OUT),
  testCase("PC 상태에 클라이언트가 쓰지 못한다", "DENY",
    write("status/ask", { seenAt: NOW }, MEMBER), ADMIN),

  // ── 연말 크리스마스 공유 트리(yearEndWishes): uid 문서 ID, 멤버 읽기, 본인만 쓰기/삭제 ──
  testCase("멤버는 공유 트리 오너먼트를 함께 읽는다", "ALLOW",
    read("yearEndWishes", MEMBER, "list"), IN),
  testCase("명부에 없으면 공유 트리를 못 읽는다", "DENY",
    read("yearEndWishes", OUTSIDER, "list"), OUT),
  testCase("멤버는 본인 uid 문서에 2027 희망 오너먼트를 건다", "ALLOW",
    write("yearEndWishes/uid-" + MEMBER, {
      nickname: "테스트멤버",
      message: "2027년에는 현장이 더 따뜻해지길 바랍니다",
      ornament: "gold",
      updatedAt: NOW,
    }, MEMBER, "create"), IN),
  testCase("남의 uid 문서에는 오너먼트를 걸지 못한다", "DENY",
    write("yearEndWishes/uid-" + OUTSIDER, {
      nickname: "테스트멤버",
      message: "남의 자리에 쓰기",
      ornament: "gold",
      updatedAt: NOW,
    }, MEMBER, "create"), IN),
  testCase("허용되지 않은 오너먼트 종류는 막는다", "DENY",
    write("yearEndWishes/uid-" + MEMBER, {
      nickname: "테스트멤버",
      message: "이상한 장식",
      ornament: "rainbow",
      updatedAt: NOW,
    }, MEMBER, "create"), IN),
  testCase("허용되지 않은 추가 필드는 막는다", "DENY",
    write("yearEndWishes/uid-" + MEMBER, {
      nickname: "테스트멤버",
      message: "여분 필드",
      ornament: "star",
      updatedAt: NOW,
      extra: 1,
    }, MEMBER, "create"), IN),
  testCase("멤버는 본인 오너먼트를 뗄 수 있다", "ALLOW",
    del("yearEndWishes/uid-" + MEMBER, MEMBER), IN),
  testCase("남의 오너먼트는 뗄 수 없다", "DENY",
    del("yearEndWishes/uid-" + OUTSIDER, MEMBER), IN),

  // ── 그 밖의 모든 경로는 막힌다 ──
  //
  // 마지막 catch-all 이 살아 있는지 본다. 새 컬렉션을 만들면서 규칙을 안 쓰면
  // 이 줄이 유일한 방벽이다.
  testCase("규칙에 없는 컬렉션은 못 읽는다", "DENY", read("whatever/x", MEMBER), IN),
  testCase("규칙에 없는 컬렉션에는 못 쓴다", "DENY",
    write("whatever/x", { a: 1 }, MEMBER), IN),
];

async function main() {
  const client = await new GoogleAuth({
    keyFile: KEY,
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  }).getClient();

  const res = await client.request({
    url: `https://firebaserules.googleapis.com/v1/projects/${PROJECT}:test`,
    method: "POST",
    data: {
      source: { files: [{ name: "firestore.rules", content: fs.readFileSync(RULES, "utf8") }] },
      testSuite: { testCases: CASES.map(forApi) },
    },
  });

  const results = (res.data && res.data.testResults) || [];
  let bad = 0;
  results.forEach((r, i) => {
    const name = CASES[i].name;
    const want = CASES[i].expectation;
    const ok = r.state === "SUCCESS";
    if (!ok) bad++;
    console.log(`  ${ok ? "통과" : "어긋남"} · ${want.padEnd(5)} · ${name}`);
    if (!ok && r.debugMessages) r.debugMessages.forEach((m) => console.log("      " + m));
  });
  const issues = (res.data && res.data.issues) || [];
  issues.forEach((i) => console.log(`  [규칙 경고] ${i.description}`));

  console.log(`\n규칙 검증: ${results.length - bad}/${results.length} 통과`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error("규칙 검증 실패:", (e.response && JSON.stringify(e.response.data)) || e.message);
  process.exit(1);
});
