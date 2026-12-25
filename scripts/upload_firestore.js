#!/usr/bin/env node
/**
 * firestore-payload/ 를 Firestore·Storage 에 적재하는 얇은 업로더.
 *
 * 변환 로직은 파이썬(scripts/build_firestore_payload.py)이 이미 끝냈고, 이 파일은
 * 네트워크 I/O만 담당한다. Admin SDK 는 보안 규칙을 우회하므로 클라이언트 쓰기를
 * 전면 금지한 규칙과 공존한다.
 *
 * 준비
 *   npm install
 *   Firebase 콘솔 > 프로젝트 설정 > 서비스 계정 > 새 비공개 키 생성
 *     → serviceAccountKey.json 으로 저장 (git 제외됨)
 *
 * 바뀐 것만 올린다
 *   예전에는 매번 전부 다시 썼다. 새 글이 3건인 날에도 원문 1,509건을 통째로
 *   set 하고, 사진 41MB 를 다시 올렸다. 지금은 문서마다 해시를 대장
 *   (output/upload-state.json)에 적어 두고 달라진 것만 쓴다. 사진·첨부는 저장소
 *   목록을 한 번 받아 크기가 같으면 건너뛴다.
 *
 *   대장이 원격과 어긋나면 안 쓰고 넘어가는 사고가 난다. 그래서
 *     - 대장이 없거나 깨졌거나 프로젝트가 다르면 자동으로 전량 모드
 *     - FULL_EVERY_DAYS 마다 한 번은 전량 모드로 맞춘다
 *     - 대장은 적재가 끝까지 성공한 뒤에만 쓴다. 중간에 실패하면 옛 대장이
 *       남아 다음 실행이 더 많이 쓴다 — 덜 쓰는 쪽이 아니라 더 쓰는 쪽으로 틀린다
 *     - --full 로 언제든 강제할 수 있다
 *
 * 사용
 *   node scripts/upload_firestore.js              # 바뀐 것만 적재
 *   node scripts/upload_firestore.js --full       # 전량 적재 + 대장 다시 만들기
 *   node scripts/upload_firestore.js --dry-run    # 계획만 출력
 *   node scripts/upload_firestore.js --skip-images
 *   node scripts/upload_firestore.js --keep-orphans   # 발행에서 빠진 사진·첨부를 지우지 않음
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const admin = require("firebase-admin");

const ROOT = path.resolve(__dirname, "..");
const PAYLOAD = path.join(ROOT, "firestore-payload");
const KEY = require("./sa_key");   // 프로젝트 밖으로 옮겼다 — sa_key.js 참고
const STATE_PATH = path.join(ROOT, "output", "upload-state.json");
const PROJECT_ID = "katok-crawling-project";
const BUCKET = "katok-crawling-project.firebasestorage.app";
const STATE_VERSION = 1;
const FULL_EVERY_DAYS = 7;

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const SKIP_IMAGES = args.includes("--skip-images");
const KEEP_ORPHANS = args.includes("--keep-orphans");
const FORCE_FULL = args.includes("--full");
const BATCH_LIMIT = 450; // Firestore 배치 상한 500 아래로 여유

function readPayload(name) {
  const p = path.join(PAYLOAD, name);
  if (!fs.existsSync(p)) {
    throw new Error(`페이로드 없음: ${name} — 먼저 python -m scripts.build_firestore_payload`);
  }
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function credentialHelp() {
  return (
    "인증 정보를 찾지 못했습니다. 아래 중 하나를 준비하세요.\n\n" +
    "  (A) 서비스 계정 키 — 권장\n" +
    "      Firebase 콘솔 > 프로젝트 설정 > 서비스 계정 > 새 비공개 키 생성\n" +
    `      → ${KEY} 로 저장 (git 제외됨)\n\n` +
    "  (B) gcloud 애플리케이션 기본 자격증명\n" +
    "      gcloud auth application-default login\n"
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 토큰을 못 받았을 때 얼마나 더 기다려 볼 것인가 (합계 67초).
//
// 실측 2026-09-12 00:00:59: 이 PC 의 DNS 가 30초쯤 먹통이 되어
// oauth2.googleapis.com 을 풀지 못했고, 적재는 하필 그 한가운데에 걸려 죽었다.
// 그 직전(23:40)과 직후(00:01:27)에는 **같은 키로** Firestore 읽기·쓰기가
// 멀쩡히 됐다. 21분을 돌고 온 갱신을 30초짜리 끊김 때문에 통째로 버리는 것은
// 손해가 너무 크다. 기다리는 것은 공짜다.
const CRED_RETRY_WAITS_MS = [2000, 5000, 10000, 20000, 30000];

/** 자격증명 탓인가, 네트워크 탓인가.
 *
 *  이 구분이 없으면 로그가 거짓말을 한다. 위 실측에서 남은 말은 "인증 정보를
 *  찾지 못했습니다 — 새 비공개 키를 생성하세요" 였는데, 키는 멀쩡했다.
 *  그 안내를 따랐다면 멀쩡한 키를 갈아 끼우며 엉뚱한 곳을 뒤졌을 것이다. */
function looksLikeNetwork(e) {
  const code = String((e && (e.code || (e.cause && e.cause.code))) || "");
  const msg = String((e && e.message) || "");
  const both = code + " " + msg;
  return (
    /EAI_AGAIN|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE|ECONNABORTED|ENETDOWN/.test(both) ||
    /getaddrinfo|socket hang up|network error|network timeout|timed out|Client network/i.test(msg)
  );
}

/** 자격증명이 실제로 쓸 수 있는지 미리 확인한다.
 *  ADC 는 initializeApp 시점에 실패하지 않고 첫 사용에서 터지므로,
 *  토큰을 한 번 받아보고 적재를 시작한다.
 *
 *  여기서 멈춰도 반쪽 적재는 생기지 않는다 — 쓰기 전의 사전 확인이다. */
async function verifyCredential() {
  let last = null;
  for (let i = 0; i <= CRED_RETRY_WAITS_MS.length; i++) {
    try {
      await admin.app().options.credential.getAccessToken();
      if (i > 0) console.log(`인증 확인: ${i}번째 재시도에서 성공했습니다.`);
      return;
    } catch (e) {
      last = e;
      // 네트워크가 아니라면(키가 잘못됐다면) 기다려도 달라지지 않는다 — 바로 멈춘다.
      if (!looksLikeNetwork(e) || i === CRED_RETRY_WAITS_MS.length) break;
      console.error(
        `토큰을 받지 못했습니다 (${e.message}) — 일시적인 네트워크 문제로 보입니다. ` +
          `${CRED_RETRY_WAITS_MS[i] / 1000}초 뒤 다시 시도합니다 ` +
          `(${i + 1}/${CRED_RETRY_WAITS_MS.length}).`
      );
      await sleep(CRED_RETRY_WAITS_MS[i]);
    }
  }

  // 포기한다. **진짜 이유를 반드시 남긴다** — 예전에는 이것을 삼켜서
  // 로그만 보고는 원인을 알 수 없었다.
  const code = last && (last.code || (last.cause && last.cause.code));
  console.error("\n토큰을 받지 못해 적재를 멈춥니다.");
  console.error(`  실제 오류: ${(last && last.name) || "?"}: ${(last && last.message) || "?"}`);
  if (code) console.error(`  코드: ${code}`);
  if (looksLikeNetwork(last)) {
    const waited = CRED_RETRY_WAITS_MS.reduce((a, b) => a + b, 0) / 1000;
    console.error(
      `\n구글에 닿지 못했습니다(${waited}초 동안 재시도) — **자격증명 문제가 아닙니다.**\n` +
        "  인터넷 연결과 DNS 를 확인한 뒤 다시 돌리세요. 키를 새로 만들 필요가 없습니다.\n"
    );
  } else {
    console.error("\n" + credentialHelp());
  }
  process.exit(1);
}

function init() {
  // 1순위: 서비스 계정 키 파일
  if (fs.existsSync(KEY)) {
    const sa = require(KEY);
    if (sa.project_id && sa.project_id !== PROJECT_ID) {
      console.error(
        `키의 프로젝트(${sa.project_id})가 대상(${PROJECT_ID})과 다릅니다. 확인하세요.`
      );
      process.exit(1);
    }
    admin.initializeApp({
      credential: admin.credential.cert(sa),
      storageBucket: BUCKET,
      projectId: PROJECT_ID,
    });
    console.log("인증: serviceAccountKey.json");
    return;
  }

  // 2순위: 애플리케이션 기본 자격증명
  //   GOOGLE_APPLICATION_CREDENTIALS 환경변수 또는
  //   gcloud auth application-default login 을 이미 해둔 경우
  try {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      storageBucket: BUCKET,
      projectId: PROJECT_ID,
    });
    console.log("인증: 애플리케이션 기본 자격증명(ADC)");
    return;
  } catch (e) {
    console.error("\n" + credentialHelp());
    process.exit(1);
  }
}

/* ---------- 대장(무엇을 이미 올렸는가) ---------- */

/** 키 순서가 달라도 같은 해시가 나오도록 정렬해 직렬화한다. */
function stableStringify(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
  return "{" + Object.keys(v).sort().map(
    (k) => JSON.stringify(k) + ":" + stableStringify(v[k])
  ).join(",") + "}";
}

function docHash(data) {
  return crypto.createHash("sha1").update(stableStringify(data)).digest("hex").slice(0, 16);
}

/** 대장을 읽는다. 믿을 수 없으면 null — 부르는 쪽이 전량 모드로 간다. */
function loadState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    if (s.state_version !== STATE_VERSION || s.project !== PROJECT_ID) return null;
    if (!s.collections || typeof s.collections !== "object") return null;
    return s;
  } catch (e) {
    return null;
  }
}

/** 마지막 전량 동기화가 오래됐으면 이번엔 전량으로 맞춘다. */
function staleState(state, now, days) {
  if (!state || !state.last_full) return true;
  const age = (now - Date.parse(state.last_full)) / 86400000;
  return !(age >= 0) || age >= days;
}

/** 무엇을 쓰고 무엇을 지울지 미리 셈한다. prev 가 없으면 전부 쓴다. */
// 한 문서에 담을 상한. Firestore 한도는 1MiB 지만 여유를 크게 둔다 — 편 하나가
// 유난히 길어도 넘지 않아야 하고, 넘으면 그날 적재가 통째로 실패한다.
const CHUNK_BYTES = 600 * 1024;

/** 항목을 크기 기준으로 나눠 문서 목록으로 만든다. id 는 000, 001, … 이다.
 *
 * 개수가 아니라 **바이트**로 나눈다. 편마다 길이가 제각각이라 개수로 자르면
 * 어떤 묶음은 텅 비고 어떤 묶음은 한도를 넘는다.
 *
 * 항목이 없으면 빈 문서 하나를 남긴다 — 컬렉션이 통째로 사라지면 화면이 '아직
 * 적재되지 않았다' 와 '검증 주석이 없다' 를 구분하지 못한다.
 */
function chunkDocs(items, maxBytes) {
  const cap = maxBytes || CHUNK_BYTES;
  const docs = [];
  let cur = [];
  let size = 2;                       // "[]"
  for (const it of items) {
    const n = Buffer.byteLength(JSON.stringify(it), "utf8") + 1;
    if (cur.length && size + n > cap) {
      docs.push(cur);
      cur = [];
      size = 2;
    }
    cur.push(it);
    size += n;
  }
  docs.push(cur);
  return docs.map((items, i) => ({ id: String(i).padStart(3, "0"), items }));
}

/* ---------- '내 글' 나눠 담기 (2026-11-11) ---------- */

/** '내 글' 을 머리 문서와 조각 문서로 나눈다.
 *
 *  왜: 한 사람분을 문서 한 장(myMessages/{이메일})에 담았는데, 가장 많이 쓴 사람이
 *  366KB 였다(2026-11-11). 검사 한도(700KB)에 닿으면 그 밤 발행이 멈춘다. 글은
 *  줄지 않으므로 threads 처럼 크기로 나눠 담는다.
 *
 *  모양
 *    myMessages/{이메일}              머리 — 첫 조각 items + parts(조각 수) + fp(판 지문)
 *                                     + nicknames(아래 mineDocs 주석)
 *    myMessages/{이메일}/parts/001…   나머지 조각 — items + fp
 *
 *  머리에 첫 조각을 그대로 싣는 까닭: 대부분은 1조각이라 **읽기가 1회 그대로**다.
 *  조각이 하나뿐인 사람은 parts 문서가 아예 없다.
 *
 *  fp 는 이 사람 글 전체와 표시명의 지문이다. 화면은 머리와 조각의 fp 가 같을 때만
 *  이어 붙인다 — 적재가 조각을 먼저 쓰고 머리를 나중에 쓰므로, 그 사이에 들어온
 *  사람은 옛 머리와 새 조각을 섞어 볼 수 있다. 어긋나면 잠깐 뒤 다시 읽는다.
 *  표시명을 지문에 넣는 이유: 연결을 고치면 guards 가 머리와 조각을 다 지운다. 글
 *  목록이 그대로여도 지문이 바뀌어야 대장이 조각을 다시 쓴다.
 *
 *  조각의 대장 id 는 "{이메일}/parts/{001}" 이다 — collection("myMessages").doc(그 id)
 *  가 그대로 하위 컬렉션 문서를 가리킨다.
 */
function mineDocsFor(mine, members, cap) {
  const nicknamesOf = new Map((members || []).map((m) => [m.email, m.nicknames || []]));
  const heads = [];
  const parts = [];
  for (const email of Object.keys(mine)) {
    const items = mine[email];
    const nicknames = nicknamesOf.get(email) || [];
    const chunks = chunkDocs(items, cap);
    const fp = docHash({ items, nicknames });
    heads.push({ id: email, items: chunks[0].items, nicknames, parts: chunks.length, fp });
    chunks.slice(1).forEach((c) => parts.push({ id: `${email}/parts/${c.id}`, items: c.items, fp }));
  }
  return { heads, parts };
}

/** '나의 2026' 한 사람 글(scripts/recap_notes.py)을 '내 글' 조각 자리에 한 장씩 둔다.
 *
 *  자리는 myMessages/{이메일}/parts/recap 이다. 새 컬렉션을 두지 않은 까닭: 이 자리는
 *  이미 **본인만** 읽고(규칙의 parts — 머리 문서가 있을 때만), 연결을 고치거나
 *  탈퇴하면 보호 장치가 조각째 지운다(functions/guards.js 가 parts 를 모두 훑는다).
 *  새 컬렉션이면 규칙·보호 장치·탈퇴 처리를 모두 한 벌 더 맞춰야 한다.
 *  화면의 loadMine 은 001… 만 읽으므로 'recap' 은 섞이지 않는다.
 *  머리 문서가 없는 사람 것은 싣지 않는다 — 규칙상 읽을 수 없다. */
function recapDocsFor(recap, mine) {
  return Object.keys(recap || {})
    .filter((email) => mine && mine[email])
    .map((email) => ({ id: `${email}/parts/recap`, recap: recap[email] }));
}

/** 전량 모드에서 원격의 '내 글' 조각 id 를 모두 찾는다.
 *
 *  하위 컬렉션은 컬렉션 목록(select)에 나오지 않는다. listDocuments 는 머리 문서가
 *  지워졌어도 조각이 남은 자리(빈 부모)까지 돌려주므로, 머리 없이 남은 조각도 찾는다. */
async function listMineParts(db) {
  const ids = [];
  const heads = await db.collection("myMessages").listDocuments();
  for (const h of heads) {
    const ps = await h.collection("parts").listDocuments();
    ps.forEach((p) => ids.push(`${h.id}/parts/${p.id}`));
  }
  return ids;
}

/* ---------- 발행 순서 ---------- */

/** 컬렉션을 어떤 차례로 쓸지 정한다. **meta 가 마지막인 것이 이 함수의 요점이다.**
 *
 * 왜 순서가 문제인가 (2026-09-05)
 *   화면(boot.js)은 meta.content_hash 를 조각 캐시의 지문으로 쓴다. 지문이 같으면
 *   조각을 받지 않는다. 그런데 적재는 meta 를 **먼저** 쓰고 나머지를 순차로 썼다.
 *   그 사이(수십 초)에 들어온 멤버는 이렇게 된다.
 *
 *     meta → 새 지문      threads → 아직 옛 데이터
 *     → 옛 데이터를 **새 지문으로** IndexedDB 에 박는다
 *
 *   이 캐시는 스스로 낫지 않는다. 다음 방문에 meta 를 읽어도 지문이 같으니
 *   "최신이다" 로 판정하고 옛 조각을 계속 쓴다. 발행 사유는 데이터 변화만 보므로
 *   (publish_state.WATCHED) 다음 지문이 언제 올지도 알 수 없다 — 하루 이상 옛
 *   화면을 보는 사람이 생긴다.
 *
 *   순서를 뒤집으면 같은 사고가 **스스로 낫는 쪽**으로 틀린다.
 *
 *     threads → 새 데이터   meta → 아직 옛 지문
 *     → 새 데이터를 **옛 지문으로** 둔다 → 다음 방문에 지문이 어긋나 다시 받는다
 *
 *   한 번 더 받는 낭비는 남지만, 틀린 것이 남지는 않는다. 끈적한 오염이
 *   자가치유되는 낭비로 바뀐다. 그것이 이 저장소 규모에 맞는 답이다.
 *
 *   meta 를 쓰는 순간이 곧 **새 판을 켜는 순간**이다. 그래서 사진 업로드까지 끝난
 *   뒤에 쓴다(main 참고) — 새 주제가 가리키는 사진이 아직 안 올라갔으면 그것도
 *   반쪽이다.
 */
function publishPlan(p) {
  return [
    // 주제 하나에 문서 하나씩 두지는 않는다 — 그러면 전체 로드에 400회 읽기가
    // 붙는다. 한 문서도 더는 안 된다(threadDocs 주석 참고). 그 사이가 여기다.
    // 예전 threads/all 문서는 sync 가 '새 목록에 없는 문서' 로 보고 지운다.
    { name: "threads", docs: p.threadDocs },
    // 공유 링크 미리보기에 내보낼 제목(functions/share.js 만 읽는다. 규칙은 모두 막음).
    { name: "shareTitles", docs: [{ id: "all", items: p.shareTitles || [] }] },
    { name: "aiReports", docs: p.aiDocs },
    // 예전 media/all 문서도 마찬가지로 지워진다.
    { name: "media", docs: p.mediaDocs },
    // '내 글' 조각을 머리보다 **먼저** 쓴다 — meta 와 같은 까닭이다. 머리가 새 조각
    // 수·지문을 가리키는 순간 그 조각들이 이미 있어야 한다. 대장 이름은 따로(조각만의
    // 해시 목록), 실제 자리는 myMessages/{이메일}/parts/{001} 이다.
    // '나의 2026' 한 사람 글도 같은 대장·자리에 둔다(recapDocsFor).
    { name: "myMessagesParts", collection: "myMessages",
      docs: (p.mineParts || []).concat(p.mineRecaps || []), listIds: listMineParts },
    { name: "myMessages", docs: p.mineDocs },
    // chunks 는 더 이상 발행하지 않는다. 예전 적재분을 지운다.
    { name: "chunks", docs: [] },
    { name: "digests", docs: p.digestDocs },
    { name: "graph", docs: [
      { id: "nodes", items: p.graph.nodes },
      { id: "edges", items: p.graph.edges },
    ] },
    // members 는 여기 없다.
    //
    // 멤버 명부의 주인은 Firestore 다 — 관리자 페이지(approveClaim Function)와
    // approve_claims.js 가 Admin SDK 로 직접 쓴다. 예전처럼 config/members.json 을
    // 기준으로 동기화하면, 웹에서 승인한 사람이 그 파일에 없어 '구문서'로 판정되고
    // 그날 밤 발행에서 조용히 삭제된다. 승인한 다음 날 권한이 사라지는 셈이다.
    //
    // config/members.json 은 로컬 거울이다. scripts/sync_members.js 가 Firestore
    // 에서 끌어와 갱신하고, 파이프라인은 닉네임 대조용으로만 읽는다.
    // messagesSource 는 더 이상 적재하지 않는다 (2026-10-08). 빈 목록으로 남겨 두면
    // chunks 처럼 예전 적재분을 지운다.
    //
    // 대화 원문 전체가 관리자 전용으로 올라가 있었는데, 화면도 스크립트도 읽지 않았다.
    // 그런데 원장 그대로라 제외·삭제 요청·개인정보 가리기가 하나도 반영되지 않았다 —
    // 멤버가 '내 글 지워 줘' 해도 여기에는 남는다. 관리자 계정 하나만 털려도 통째로
    // 나간다. "원래 뭐였나" 는 이 PC 의 output/messages.jsonl 로 확인한다.
    { name: "messagesSource", docs: [] },
    // ── 여기부터가 새 판이다. 위가 다 끝나야 켠다. ──
    // meta 의 updatedAt 은 매번 달라진다. 마지막 발행 시각을 남기는 자리다 (1건).
    // 사랑방(web/sarangbang) 문서도 이 단계에 함께 싣는다. meta 를 따로 맞추면 전량
    // 동기화가 '목록에 없는 문서' 로 보고 서로를 지운다.
    { name: "meta", docs: [{ id: "archive", ...p.meta, updatedAt: p.now }]
      .concat(p.sarangbang ? [{ id: "sarangbang", ...p.sarangbang }] : []) },
  ];
}

/** 발행을 켜는 단계와 그 앞 단계를 가른다. */
function splitPlan(plan) {
  const i = plan.findIndex((s) => s.name === "meta");
  if (i === -1) throw new Error("발행 계획에 meta 가 없습니다.");
  return { before: plan.slice(0, i).concat(plan.slice(i + 1)), activate: plan[i] };
}

function planWrites(prev, docs) {
  const next = {};
  const writes = [];
  docs.forEach((d) => {
    const { id, ...data } = d;
    const h = docHash(data);
    next[id] = h;
    if (!prev || prev[id] !== h) writes.push(d);
  });
  // prev 에만 있는 id 는 이번 발행에서 빠진 것 — 지운다
  const deletes = prev ? Object.keys(prev).filter((id) => !(id in next)) : [];
  return { writes, deletes, next, unchanged: docs.length - writes.length };
}

/** 컬렉션을 페이로드 상태로 동기화한다. 바뀐 문서만 쓴다.
 *
 *  full 이면 전부 쓰고, 대장에 없는 구문서까지 찾으려고 원격 목록을 한 번 읽는다.
 *  평소에는 대장이 지난 id 를 알고 있으므로 그 읽기(원문이면 1,500회)를 건너뛴다.
 */
// 배치 한 번에 실어 보낼 바이트 상한. Firestore 요청 하나는 10MiB 가 한도다 —
// 문서 수(BATCH_LIMIT)만 세면 600KB 짜리 조각 열여섯 장이 한 배치에 실려 터진다.
const BATCH_BYTES = 8 * 1024 * 1024;

/** 쓸 문서를 배치로 묶는다 — 문서 수와 바이트를 함께 센다. */
function writeBatches(writes, maxDocs, maxBytes) {
  const out = [];
  let cur = [], size = 0;
  for (const d of writes) {
    const n = Buffer.byteLength(JSON.stringify(d), "utf8");
    if (cur.length && (cur.length >= maxDocs || size + n > maxBytes)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(d);
    size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** opts.collection — 실제 Firestore 컬렉션(기본은 name). 대장 이름과 자리가 다른
 *  경우('내 글' 조각: 대장 myMessagesParts, 자리 myMessages/{이메일}/parts)에 쓴다.
 *  opts.listIds — 전량 모드에서 원격 id 를 찾는 함수(기본은 컬렉션 select). */
async function syncCollection(db, name, docs, opts) {
  const o = opts || {};
  const coll = o.collection || name;
  const prev = o.full ? null : (o.prev || null);
  const plan = planWrites(prev, docs);
  let written = 0;

  for (const group of writeBatches(plan.writes, BATCH_LIMIT, BATCH_BYTES)) {
    const batch = db.batch();
    for (const d of group) {
      const { id, ...data } = d;
      batch.set(db.collection(coll).doc(id), data);
    }
    await batch.commit();
    written += group.length;
    process.stdout.write(`  ${name}: ${written}/${plan.writes.length}\r`);
  }

  let stale = plan.deletes.slice();
  if (prev === null) {
    // 대장을 믿을 수 없는 상황 — 원격을 훑어 페이로드에 없는 문서를 찾는다
    const ids = new Set(docs.map((d) => d.id));
    const existing = o.listIds
      ? await o.listIds(db)
      : (await db.collection(coll).select().get()).docs.map((d) => d.id);
    existing.forEach((id) => { if (!ids.has(id) && stale.indexOf(id) === -1) stale.push(id); });
  }
  for (let i = 0; i < stale.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    stale.slice(i, i + BATCH_LIMIT).forEach((id) => batch.delete(db.collection(coll).doc(id)));
    await batch.commit();
  }

  console.log(
    `  ${name}: ${plan.writes.length}건 적재` +
    (plan.unchanged ? `, ${plan.unchanged}건 그대로` : "") +
    (stale.length ? `, 구문서 ${stale.length}건 삭제` : "")
  );
  return plan.next;
}

const FILE_TYPES = {
  ".pdf": "application/pdf",
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".zip": "application/zip",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".hwp": "application/x-hwp",
  ".hwpx": "application/haansofthwpx",
};

/** 저장소에 이미 무엇이 있는지 한 번에 받아 둔다.
 *
 *  파일마다 exists()+getMetadata() 를 부르면 왕복이 파일 수만큼 난다. 목록은 어차피
 *  고아 정리(pruneOrphans)에서도 필요하므로 한 번 받아 둘로 쓴다.
 */
async function remoteIndex(bucket, prefix) {
  const [objects] = await bucket.getFiles({ prefix });
  const size = new Map();
  objects.forEach((o) => size.set(o.name, Number((o.metadata || {}).size)));
  return { size, objects };
}

/** 올릴 것과 건너뛸 것을 가른다. 크기가 같으면 같은 파일로 본다 —
 *  매니페스트가 sha256 을 들고 있지만 매번 원격 해시를 받아오는 편이 더 비싸다. */
function planUploads(rels, remoteSize, localSize) {
  const put = [], skip = [], missing = [];
  rels.forEach((rel) => {
    const size = localSize(rel);
    if (size == null) { missing.push(rel); return; }
    const dest = rel.replace(/^assets\//, "");
    if (remoteSize.get(dest) === size) skip.push(rel);
    else put.push(rel);
  });
  return { put, skip, missing };
}

function localSizeOf(rel) {
  const local = path.join(ROOT, rel);
  return fs.existsSync(local) ? fs.statSync(local).size : null;
}

/** 대화방에서 공유된 첨부 파일. 80MB 짜리 PDF 가 섞여 있어 매번 전부 다시 올리면
 *  일일 자동화가 느려지고 송신 비용도 든다. */
async function uploadFiles(bucket, files, remoteSize) {
  const plan = planUploads(files, remoteSize, localSizeOf);
  plan.missing.forEach((rel) => console.warn(`  [건너뜀] 파일 없음: ${rel}`));
  let done = 0;
  const skipped = plan.skip.length;
  for (const rel of plan.put) {
    const local = path.join(ROOT, rel);
    const dest = rel.replace(/^assets\//, "");
    const size = fs.statSync(local).size;

    await bucket.upload(local, {
      destination: dest,
      resumable: size > 5 * 1024 * 1024,
      metadata: {
        contentType: FILE_TYPES[path.extname(rel).toLowerCase()] || "application/octet-stream",
        cacheControl: "private, max-age=86400",
        // 브라우저가 열지 않고 내려받게 한다 (html 첨부가 실행되면 곤란하다)
        contentDisposition: "attachment",
      },
    });
    done++;
    process.stdout.write(`  files: ${done} 올림 (${path.basename(rel)})\n`);
  }
  console.log(`  files: ${done}건 업로드, ${skipped}건 이미 있음`);
}

/** 발행본에서 빠진 사진·첨부를 Storage 에서도 지운다.
 *
 *  "내 사진 내려주세요"를 처리했는데 파일이 저장소에 그대로 있으면 반쪽이다.
 *  발행본에 없으면 앱에서 경로를 알 수 없지만, 남아 있다는 사실 자체가 약속을
 *  지키지 않은 것이다.
 *
 *  되돌릴 수 없는 삭제이므로 안전장치를 둔다. 발행 목록이 비어 있으면(빌드 실패나
 *  매니페스트 누락일 수 있다) 아무것도 지우지 않는다 — 그 상태로 정리하면 전부
 *  날아간다.
 */
async function pruneOrphans(bucket, prefix, keepPaths, label, listed) {
  const keep = new Set(keepPaths.map((p) => p.replace(/^assets\//, "")));
  if (!keep.size) {
    console.warn(`  [건너뜀] ${label} 발행 목록이 비어 있어 정리하지 않습니다.`);
    return;
  }
  const objects = listed || (await bucket.getFiles({ prefix }))[0];
  const orphans = objects.filter((o) => !keep.has(o.name));
  if (!orphans.length) {
    console.log(`  ${label}: 정리할 것 없음 (보관 ${keep.size}건)`);
    return;
  }
  for (const o of orphans) {
    await o.delete();
    console.log(`  ${label} 삭제: ${o.name}`);
  }
  console.log(`  ${label}: ${orphans.length}건 삭제, ${keep.size}건 보관`);
}

/** 사진. 첨부와 마찬가지로 이미 같은 크기로 올라가 있으면 건너뛴다 —
 *  예전에는 매일 밤 41MB 를 통째로 다시 올렸다. */
async function uploadImages(bucket, images, remoteSize) {
  const plan = planUploads(images, remoteSize, localSizeOf);
  plan.missing.forEach((rel) => console.warn(`  [건너뜀] 파일 없음: ${rel}`));
  let done = 0;
  for (const rel of plan.put) {
    // assets/images/2026-05/x.png -> images/2026-05/x.png
    const dest = rel.replace(/^assets\//, "");
    const ext = path.extname(rel).toLowerCase();
    // 갤러리용 작은 사진은 webp 다. 타입을 틀리게 주면 브라우저가 그림으로 읽지 않는다.
    // 동영상도 이 목록으로 올라간다 — mp4 를 image/jpeg 로 올리면 재생되지 않는다.
    const TYPES = {
      ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
      ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
    };
    await bucket.upload(path.join(ROOT, rel), {
      destination: dest,
      metadata: {
        contentType: TYPES[ext] || "image/jpeg",
        cacheControl: "private, max-age=86400",
      },
    });
    done++;
    process.stdout.write(`  images: ${done}/${plan.put.length}\r`);
  }
  console.log(`  images: ${done}건 업로드, ${plan.skip.length}건 이미 있음 ` +
    "(비공개 — 멤버만 접근)");
}

/* 화면 캐시의 지문 (2026-09-02)
 *
 * boot.js 는 meta.content_hash 로 IndexedDB 의 조각 셋이 낡았는지 판단한다. 지문이
 * 없으면 **저장을 건너뛴다** — 캐시가 없던 때처럼 매 방문 3.5MB 를 다시 받는다.
 *
 * 실제로 그 상태로 반나절을 돌았다. 캐시 코드를 배포한 날, 발행본은 그 코드보다
 * 먼저 만들어져 지문이 없었다. 화면도 로그도 조용했다 — boot.js 는 지문이 없으면
 * 조용히 예전 길로 가고, 적재는 그것을 볼 이유가 없었기 때문이다.
 *
 * 더 나쁜 것은 스스로 낫지 않는다는 점이다. 발행 사유는 데이터 변화만 본다
 * (publish_state.WATCHED) — 코드가 바뀌어도 새 메시지가 없는 날이면 발행을
 * 건너뛰고, 지문은 다음 데이터 변화까지 안 올라간다.
 *
 * 그래서 적재가 말한다. 막지는 않는다 — 지문이 없어도 아카이브는 정상으로 돈다.
 */
function cacheHashWarning(meta) {
  if (meta && typeof meta.content_hash === "string" && meta.content_hash) return null;
  return "[주의] 발행본 meta 에 content_hash 가 없습니다 — 화면 캐시가 꺼진 채 " +
    "돌아갑니다(매 방문 전량 다시 받음). python -m scripts.build_firestore_payload 로 " +
    "발행본을 다시 만든 뒤 적재하세요.";
}

async function main() {
  const meta = readPayload("meta.json");
  const media = readPayload("media.json");
  /* 미디어도 나눠 담는다(2026-09-02). 아직 97KB 라 한 문서로 충분하지만, threads 가
   * 700KB 안전선에 닿아 밤 갱신이 멈춘 다음 날 규칙을 하나로 정했다 — 목록으로
   * 늘어나는 것은 전부 크기로 나눠 담는다. 화면(boot.js)은 media 컬렉션 전체를
   * 이어 붙이므로 손댈 것이 없고, 지금은 여전히 문서 하나(000)다. */
  const mediaDocs = chunkDocs(media);
  const mine = readPayload("my-messages.json");
  const threads = readPayload("threads.json");
  /* 스레드 요약이 멤버가 보는 본문이다. 한 문서(threads/all)로 발행하다가
   * 2026-09-01 밤 갱신이 여기서 멈췄다 — 주제가 396→400 개로 늘며 702,851 바이트가
   * 되어 안전선(700KB)을 2,851 바이트 넘었다. 절반 이상이 보고서 본문이고, 주제는
   * 줄어들 리 없으므로 고쳐도 다시 닿는다. AI 검증 주석과 같은 길로 보낸다 —
   * 크기로 나눠 담는다. 화면(boot.js)은 이미 컬렉션 전체를 훑어 이어 붙이고 id 로
   * 정렬하므로 손댈 것이 없다. 읽기는 문서 수만큼 는다(1→2). */
  const threadDocs = chunkDocs(threads);
  const aiReports = readPayload("ai-reports.json");
  // AI 검증 주석은 계속 늘어난다. 한 문서에 다 담으면 Firestore 1MiB 한도에
  // 닿는다(실측 2026-08-27: 363편을 더 쓰면 1,129KB). 화면(boot.js)은 이미
  // 컬렉션 전체를 훑어 이어 붙이므로 나눠 담아도 손댈 것이 없다.
  const aiDocs = chunkDocs(aiReports);
  const digests = readPayload("digests.json");
  const graph = readPayload("graph.json");
  const members = readPayload("members.json");
  const images = readPayload("images.json");
  const files = readPayload("files.json");

  const digestDocs = Object.keys(digests).map((k) => ({ id: k, ...digests[k] }));
  /* '내 글' 문서에 **어떤 표시명으로 모았는지**를 함께 싣는다 (2026-09-05).
   *
   * 관리자가 표시명 연결을 고치면 setMemberNicknames 가 그 자리에서 이 문서를
   * 지운다 — 고친 뒤에도 남의 원문이 하루 동안 계속 보이던 자리다. 그러면 다음
   * 발행이 다시 만들어 채워야 하는데, 대장은 **페이로드의 해시**만 본다. 새로
   * 묶은 표시명에 글이 한 건도 없으면 items 가 그대로라 해시도 그대로고, 지워진
   * 문서는 전량 동기화(7일)까지 비어 있게 된다.
   *
   * 표시명을 문서에 실으면 연결이 바뀐 순간 해시도 바뀐다 — 글 목록이 그대로여도
   * 다음 발행이 다시 쓴다. 이 표시명은 items 를 모을 때 쓴 바로 그 목록이다
   * (둘 다 config/members.json 거울에서 나온다). 화면은 items 만 읽으므로
   * 손댈 것이 없다.
   *
   * 한 사람분이 문서 한 장을 넘으면 조각으로 나눈다(2026-11-11, mineDocsFor).
   */
  const { heads: mineDocs, parts: mineParts } = mineDocsFor(mine, members);
  // 예전 페이로드에는 이 파일이 없다 — 없으면 한 사람 글 없이 올린다.
  const recapPath = path.join(PAYLOAD, "my-recap.json");
  const mineRecaps = recapDocsFor(
    fs.existsSync(recapPath) ? readPayload("my-recap.json") : {}, mine);
  const sharePath = path.join(PAYLOAD, "share-titles.json");
  const shareTitles = fs.existsSync(sharePath) ? readPayload("share-titles.json") : [];
  const roomPath = path.join(PAYLOAD, "sarangbang.json");
  const sarangbang = fs.existsSync(roomPath) ? readPayload("sarangbang.json") : null;
  /* 이번 실행이 전량인지 먼저 정한다 — 계획 출력에도 그대로 쓴다. */
  const prevState = loadState(STATE_PATH);
  const needFull = FORCE_FULL || !prevState || staleState(prevState, Date.now(), FULL_EVERY_DAYS);
  const fullWhy = FORCE_FULL ? "--full"
    : !prevState ? "대장 없음·읽을 수 없음"
    : "마지막 전량 동기화가 " + FULL_EVERY_DAYS + "일 지남";

  // 나눠 담은 컬렉션은 문서 수를 그대로 센다 — '읽기 N회' 가 실제와 달라지면
  // 이 줄을 보고 판단할 수가 없다.
  const docCount = 1 + threadDocs.length + aiDocs.length + mediaDocs.length + digestDocs.length + 2;
  console.log("적재 계획 (문서 수)");
  console.log(`  meta 1 / threads ${threadDocs.length}문서 (${threads.length}건) / aiReports ${aiDocs.length}문서 (${aiReports.length}편) / media ${mediaDocs.length}문서 (${media.length}건)`);
  console.log(`  digests ${digestDocs.length} / graph 2` +
    (sarangbang ? ` / 사랑방 1 (${sarangbang.people.length}명)` : ""));
  console.log(`  members ${members.length}명 — 적재하지 않음 (Firestore 가 주인)`);
  const mineMaxParts = mineDocs.reduce((m, d) => Math.max(m, d.parts), 0);
  console.log(`  myMessages ${mineDocs.length}명분 (본인만 읽음)` +
    (mineParts.length ? ` + 조각 ${mineParts.length}장 (가장 큰 사람 ${mineMaxParts}조각)` : " — 모두 1조각") +
    (mineRecaps.length ? ` + '나의 2026' 글 ${mineRecaps.length}명` : ""));
  console.log("  messagesSource 적재하지 않음 — 원문은 이 PC 에만 둔다 (남은 것은 지운다)");
  console.log(`  → 멤버가 전체를 읽을 때: ${docCount + 1}회 읽기`);
  console.log(`  이미지 ${images.length}장 (Storage, 지연 로딩)`);
  console.log(`  첨부 파일 ${files.length}개 (Storage, 내려받기)`);

  if (needFull) {
    console.log(`  방식: 전량 (${fullWhy}) — 쓰기 ${docCount}건`);
  } else {
    // 대장과 견줘 실제로 몇 건이 바뀌는지 미리 알려 준다 (dry-run 의 값어치)
    const changed =
      planWrites(prevState.collections.threads, threadDocs).writes.length +
      planWrites(prevState.collections.aiReports, aiDocs).writes.length +
      planWrites(prevState.collections.media, mediaDocs).writes.length +
      planWrites(prevState.collections.myMessages, mineDocs).writes.length +
      planWrites(prevState.collections.myMessagesParts, mineParts.concat(mineRecaps)).writes.length +
      planWrites(prevState.collections.digests, digestDocs).writes.length;
    console.log(`  방식: 변경분만 (대장 ${prevState.updated_at || "?"} 기준) — ` +
      `meta 1 + 그래프 최대 2 + 바뀐 문서 ${changed}건`);
  }

  const hashWarn = cacheHashWarning(meta);
  if (hashWarn) console.warn("\n" + hashWarn);

  if (!members.length) {
    // 거울이 비었을 뿐 Firestore 명부는 멀쩡할 수 있다. 닉네임 대조만 못 하게 된다.
    console.warn("\n[주의] 로컬 거울(config/members.json)이 비어 있습니다. " +
      "node scripts/sync_members.js 로 Firestore 에서 끌어오세요.");
  }
  if (DRY) {
    console.log("\n--dry-run: 실제 쓰기 없음");
    return;
  }

  init();
  await verifyCredential();
  const db = admin.firestore();

  console.log("\nFirestore 적재" + (needFull ? ` — 전량 (${fullWhy})` : " — 변경분만"));
  const prev = (name) => (prevState && prevState.collections[name]) || null;
  const nextState = { state_version: STATE_VERSION, project: PROJECT_ID, collections: {} };
  const sync = async (step) => {
    nextState.collections[step.name] = await syncCollection(db, step.name, step.docs,
      { full: needFull, prev: prev(step.name), collection: step.collection,
        listIds: step.listIds });
  };

  /* 발행 순서 (2026-09-05 고침)
   *
   *   ① 내용을 다 쓴다 (meta 빼고)   ② 사진·첨부를 **올린다**
   *   ③ meta 를 쓴다 ← 새 판을 켜는 순간   ④ 빠진 사진·첨부를 **지운다**
   *
   * 더하는 일은 켜기 전에, 지우는 일은 켠 뒤에. 어느 단계에서 터져도 meta 가 아직
   * 옛 지문이므로 멤버는 **완성된 지난 판**을 그대로 본다. 다시 돌리면 이어서
   * 마저 쓴다(문서 해시가 같은 것은 건너뛴다 — 재실행이 안전한 이유다).
   * publishPlan 의 긴 주석을 함께 볼 것.
   */
  const { before, activate } = splitPlan(publishPlan({
    meta, threadDocs, aiDocs, mediaDocs, mineDocs, mineParts, mineRecaps, digestDocs, graph, shareTitles,
    sarangbang,
    now: new Date().toISOString(),
  }));

  for (const step of before) await sync(step);

  let pruneLater = null;
  if (!SKIP_IMAGES) {
    console.log("Storage 업로드");
    const bucket = admin.storage().bucket();
    // 목록을 한 번 받아 '건너뛸지'와 '고아인지'에 함께 쓴다
    const imgRemote = await remoteIndex(bucket, "images/");
    // 갤러리용 작은 사진은 thumbs/ 밑에 따로 있다. 이 목록을 안 받으면 '이미 있음'
    // 판정을 못 해 매일 밤 312장을 다시 올린다.
    const thumbRemote = await remoteIndex(bucket, "thumbs/");
    // 동영상도 같다. 이 목록이 없으면 '이미 있음' 판정을 못 해 매일 밤 14MB 를
    // 다시 올린다(2026-07-28 실측 — 위 thumbs 주석과 똑같은 함정에 또 빠졌다).
    const videoRemote = await remoteIndex(bucket, "videos/");
    const fileRemote = await remoteIndex(bucket, "files/");
    const imgSize = new Map([...imgRemote.size, ...thumbRemote.size,
                             ...videoRemote.size]);
    await uploadImages(bucket, images, imgSize);
    if (files.length) await uploadFiles(bucket, files, fileRemote.size);

    // 발행본에서 빠진 것은 저장소에서도 지운다 (삭제 요청·수집 거부 반영).
    // **켠 뒤에** 지운다 — 켜기 전에 지우면 지난 판을 보고 있는 사람의 사진이
    // 먼저 사라진다. 켜는 것과 지우는 것 사이는 몇 초다.
    if (KEEP_ORPHANS) {
      console.log("  --keep-orphans: 저장소 정리를 건너뜁니다.");
    } else {
      pruneLater = async () => {
        await pruneOrphans(bucket, "images/", images, "images", imgRemote.objects);
        await pruneOrphans(bucket, "thumbs/", images, "thumbs", thumbRemote.objects);
        await pruneOrphans(bucket, "videos/", images, "videos", videoRemote.objects);
        await pruneOrphans(bucket, "files/", files, "files", fileRemote.objects);
      };
    }
  }

  // ── 새 판을 켠다 ──
  console.log("발행 전환 (meta)");
  await sync(activate);

  if (pruneLater) {
    console.log("Storage 정리 (지난 판에서 빠진 것)");
    await pruneLater();
  }

  /* 대장은 여기까지 다 성공했을 때만 쓴다. 중간에 터지면 옛 대장이 남고, 다음
     실행은 이미 올린 것까지 다시 쓴다 — 덜 쓰는 쪽이 아니라 더 쓰는 쪽으로 틀린다. */
  nextState.updated_at = new Date().toISOString();
  nextState.last_full = needFull ? nextState.updated_at
    : (prevState && prevState.last_full) || nextState.updated_at;
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  // 옆에 임시 파일로 다 쓴 뒤 바꿔 끼운다(2026-11-11). 대장이 반쯤 잘리면 다음 실행이
  // 못 읽어 전량 동기화로 돌고, publish_state 는 마지막 적재 시각을 잃는다.
  const tmp = STATE_PATH + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(nextState) + "\n", "utf8");
  fs.renameSync(tmp, STATE_PATH);

  console.log("\n완료. 다음: firebase deploy");
}

module.exports = { stableStringify, docHash, planWrites, planUploads, loadState, staleState,
                   syncCollection, cacheHashWarning, publishPlan, splitPlan,
                   chunkDocs, mineDocsFor, recapDocsFor, listMineParts, writeBatches, CHUNK_BYTES,
                   looksLikeNetwork, CRED_RETRY_WAITS_MS,
                   STATE_VERSION, STATE_PATH };

if (require.main === module) {
  main().catch((e) => {
    console.error("\n실패:", e.message);
    process.exit(1);
  });
}
