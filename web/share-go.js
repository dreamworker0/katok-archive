/* 공유 주소(/s/…)로 온 사람을 진짜 화면으로 보낸다. 미리보기를 만드는 로봇은
 * 스크립트를 돌리지 않으므로 그 페이지의 제목만 읽고 간다(functions/share.js).
 * CSP 가 문서 속 스크립트를 막아 파일로 둔다. */
(function () {
  "use strict";
  var m = /^\/s\/(timeline|gallery|files)\/([A-Za-z0-9_-]+)/.exec(location.pathname);
  if (m) location.replace("/" + m[1] + "?id=" + encodeURIComponent(m[2]));
})();
