/**
 * 공유 링크의 미리보기 페이지 (2026-12-22)
 *
 * 카톡·페이스북은 링크를 로그인 없이 읽어 미리보기를 만든다. 화면 주소
 * (/timeline?id=…)는 누구에게나 같은 껍데기를 주므로 어떤 글을 건네도 대표 그림만
 * 떴다. 그래서 건네는 주소를 따로 둔다:
 *
 *   /s/timeline/t-943/3f9c…   제목이 보인다 (열쇠가 맞을 때만)
 *   /s/gallery/img-001549-01  종류만 보인다
 *
 * 밖으로 나가는 것은 **주제 제목 하나**다(사용자 결정). 요약·본문·사람·사진·파일
 * 이름은 내보내지 않는다. 주제 번호는 차례대로라 번호만으로 제목을 주면 아무나
 * 1번부터 전부 훑을 수 있다 — 그래서 번호마다 추측할 수 없는 열쇠를 요구한다.
 * 열쇠는 발행 때 만들어 멤버에게만 내려간다(build_firestore_payload.share_key).
 *
 * 사람이 열면 share-go.js 가 진짜 화면으로 보낸다. 거기서부터는 로그인이 문지기다.
 */
const KINDS = {
  timeline: "타임라인 이야기",
  gallery: "갤러리 사진",
  files: "첨부파일",
};
const HOSTS = ["sw-ai-archive.web.app", "katok-crawling-project.web.app"];
const PATH_RE = /^\/s\/(timeline|gallery|files)\/([A-Za-z0-9_-]{1,60})(?:\/([0-9a-f]{16}))?\/?$/;

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** 주소를 읽는다. 모르는 꼴이면 null. */
function parse(path) {
  const m = PATH_RE.exec(String(path || ""));
  return m ? { view: m[1], id: m[2], key: m[3] || "" } : null;
}

/** 열쇠에 맞는 제목. 번호까지 맞아야 한다. 없으면 "". */
function titleFor(ref, items) {
  if (!ref || ref.view !== "timeline" || !ref.key) return "";
  const hit = (items || []).find((x) => x.k === ref.key && x.id === ref.id);
  return hit ? String(hit.title || "") : "";
}

function page(ref, title, host) {
  const base = "https://" + (HOSTS.includes(host) ? host : HOSTS[0]);
  const head = title || KINDS[ref.view];
  const desc = (title ? "우리의 기록 · " : "") + "멤버로 로그인하면 볼 수 있어요";
  const to = "/" + ref.view + "?id=" + encodeURIComponent(ref.id);
  const url = base + "/s/" + ref.view + "/" + ref.id + (ref.key ? "/" + ref.key : "");
  const image = base + "/art/og-our-records-v4.png";
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="ko_KR" />
  <meta property="og:site_name" content="우리의 기록" />
  <meta property="og:title" content="${esc(head)}" />
  <meta property="og:description" content="${esc(desc)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${image}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <title>${esc(head)} · 우리의 기록</title>
  <script src="/share-go.js"></script>
</head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#FBF6EE;color:#3C332C;font-family:sans-serif;text-align:center">
  <p><a href="${esc(to)}" style="color:#CA7154">우리의 기록에서 열기</a></p>
</body>
</html>
`;
}

/** 요청 하나를 처리한다. loadItems 는 제목 목록을 주는 함수 — 실패해도 링크는 열려야 한다. */
async function handle(req, res, loadItems) {
  const ref = parse(req.path);
  if (!ref) { res.redirect(302, "/"); return; }
  let title = "";
  if (ref.key) {
    try { title = titleFor(ref, await loadItems()); }
    catch (e) { console.warn("공유 제목을 못 읽었습니다:", e && e.message); }
  }
  // 못 찾은 것은 오래 붙들지 않는다 — 다음 발행 뒤에는 제목이 나와야 한다.
  res.set("Cache-Control", title ? "public, max-age=300, s-maxage=600" : "no-store");
  res.set("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(page(ref, title, String(req.headers["x-forwarded-host"] || "")));
}

module.exports = { parse, titleFor, page, handle };
