/* ============ 부팅 — 로그인 게이트 + Firestore 로더 ============
 *
 * 흐름
 *   1) Google 로그인 (Auth)
 *   2) members/{내이메일} 문서 조회
 *        있음   → 3)
 *        없음   → claims/{내이메일} 조회 → 신청 폼 또는 "승인 대기 중" 화면
 *   3) meta/archive 를 읽고, 주제·사진·관계망은 IndexedDB 에 둔 것이 같은 내용이면
 *      거기서, 아니면 Firestore 에서 → window.ARCHIVE → 앱 시작
 *      요지와 AI 검증 주석은 화면이 뜬 뒤에 같은 방식으로 받아 앱에 건넨다
 *   4) 이미지 로더를 Storage 모드로 전환하고 앱 시작
 *
 * 데이터를 정적 파일(data.js)로 내려주지 않는 것이 이 단계의 핵심이다. 대화 전문은
 * 로그인하고 멤버 명부에 있는 사람에게만 전송된다.
 */
(function () {
  "use strict";

  var CFG = window.FIREBASE_CONFIG;
  var el = {
    gate: document.getElementById("gate"),
    gateBody: document.getElementById("gateBody"),
    app: document.getElementById("appRoot"),
  };

  function show(html) {
    el.gateBody.innerHTML = html;
  }

  function gateFrame(kind, body) {
    var art = kind === "pending" ? "state-pending.webp"
      : (kind === "signin" || kind === "claim" ? "archive-hero.webp" : "state-empty.webp");
    return '<section class="gate-state gate-state--' + kind + '">' +
      '<img class="gate-visual" src="art/' + art + '" alt="" ' +
      (art === "archive-hero.webp" ? 'width="1280" height="800"' : 'width="480" height="480"') +
      ' />' +
      '<div class="gate-copy">' + body + "</div></section>";
  }

  function gateSignIn(message) {
    var desc = message ||
      "Google 계정으로 로그인하면 승인된 멤버만 기록을 열람할 수 있어요.";
    show(gateFrame("signin",
      '<p class="eyebrow">WELCOME BACK</p>' +
      '<h1 class="gate-title">반가워요</h1>' +
      '<p class="gate-desc">' + escapeHtml(desc) + "</p>" +
      '<div class="gate-actions">' +
      '<button class="btn gate-btn" id="signInBtn">Google로 계속하기</button></div>' +
      '<p class="privacy-note">대화와 사진은 회원 전용으로 보호됩니다. ' +
      "로그인 정보는 멤버 확인에만 사용합니다.</p>"
    ));
    document.getElementById("signInBtn").onclick = signIn;
  }

  function gateError(title, detail, opts) {
    show(gateFrame("error",
      '<p class="eyebrow">잠시 멈췄어요</p>' +
      '<h1 class="gate-title">' + escapeHtml(title) + "</h1>" +
      '<p class="gate-desc">요청은 반영되지 않았습니다. 아래 방법으로 다시 이어갈 수 있어요.</p>' +
      '<div class="gate-actions">' +
      (opts && opts.retry
        ? '<button class="btn gate-btn" id="retryBtn">다시 시도</button>'
        : "") +
      '<button class="btn ghost gate-btn" id="signOutBtn">다른 계정으로 로그인</button></div>' +
      '<details class="error-detail"><summary>자세한 내용</summary><p>' +
      escapeHtml(detail) + "</p></details>"
    ));
    bindSignOut();
    var rt = document.getElementById("retryBtn");
    if (rt) rt.onclick = function () { location.reload(); };
  }

  function gateLoading(msg) {
    show(gateFrame("loading",
      '<div class="gate-spinner"></div>' +
      '<h1 class="gate-title">기록을 준비하고 있어요</h1>' +
      '<p class="gate-desc">' + escapeHtml(msg) + "</p>"
    ));
  }

  function bindSignOut() {
    var so = document.getElementById("signOutBtn");
    if (so) so.onclick = signOutClean;
  }

  /* 로그아웃 — 이 브라우저에 멤버 전용 내용이 남지 않게 다 비운다. (2026-11-11)
   *
   * 전에는 번들 캐시(IndexedDB)만 비웠다. 메모리의 아카이브(window.ARCHIVE),
   * 받아 둔 사진·동영상(blob: 주소), 서비스 워커 캐시(ArchivePWA.clearCaches —
   * '로그아웃 때 부른다' 고 적어 놓고 아무도 부르지 않았다)는 탭을 닫을 때까지
   * 남았다. 공용 PC 에서 로그아웃만 누르고 자리를 뜨면 다음 사람이 볼 수 있다.
   *
   * 하나씩 찾아 지우는 대신 정리한 뒤 페이지를 새로 띄운다 — 메모리는 통째로
   * 사라지고, blob: 주소는 문서를 떠날 때 브라우저가 거둔다. 사용 통계가 한 번만
   * 붙는 문제(usage.js installed)도 함께 풀린다. */
  function signOutClean() {
    return clearBundleCache()
      .then(function () {
        return window.ArchivePWA ? window.ArchivePWA.clearCaches() : null;
      })
      .catch(function () { /* 비우기 실패가 로그아웃을 막으면 안 된다 */ })
      .then(function () { return firebase.auth().signOut(); })
      .then(function () { window.location.reload(); });
  }

  /* ---------- 열람 신청 ---------- */

  /** 신청 폼. 참여자 명단은 보여주지 않고 본인이 직접 적게 한다. */
  function gateClaim(user, prefill, warn) {
    show(gateFrame("claim",
      '<p class="eyebrow">MEMBERS ONLY</p>' +
      '<h1 class="gate-title">열람 신청</h1>' +
      '<p class="gate-desc"><b>' + escapeHtml(user.email) + "</b> 으로 로그인했습니다.<br>" +
      "대화방에서 쓰시는 이름을 적어주세요. 관리자가 확인한 뒤 열어드립니다.</p>" +
      (warn ? '<p class="gate-warn">' + escapeHtml(warn) + "</p>" : "") +
      '<input class="gate-input" id="claimNick" type="text" maxlength="40" ' +
      'autocomplete="off" placeholder="대화방 표시 이름" value="' +
      escapeHtml(prefill || "") + '" />' +
      '<div class="gate-actions"><button class="btn gate-btn" id="claimBtn">신청하기</button>' +
      '<button class="btn ghost gate-btn" id="signOutBtn">다른 계정으로 로그인</button></div>' +
      '<p class="privacy-note">적어주신 이름은 관리자에게만 보입니다.</p>'
    ));
    var input = document.getElementById("claimNick");
    document.getElementById("claimBtn").onclick = function () { submitClaim(user, input.value); };
    input.onkeydown = function (e) { if (e.key === "Enter") submitClaim(user, input.value); };
    input.focus();
    bindSignOut();
  }

  function submitClaim(user, raw) {
    var nickname = (raw || "").trim();
    if (nickname.length < 2) {
      gateClaim(user, nickname, "이름을 2자 이상 적어주세요.");
      return;
    }
    gateLoading("신청을 보내는 중…");

    var data = {
      nickname: nickname,
      // 규칙이 서버 시각만 허용한다 (위조 방지)
      requestedAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    // 관리자가 명단과 대조할 때의 힌트
    if (user.displayName) data.displayName = user.displayName.slice(0, 60);

    firebase.firestore().collection("claims").doc(user.email.toLowerCase()).set(data).then(
      function () { gatePending(user, nickname); },
      function (e) {
        gateClaim(user, nickname,
          "신청을 보내지 못했습니다: " + (e.message || String(e)));
      }
    );
  }

  function gatePending(user, nickname) {
    show(gateFrame("pending",
      '<p class="eyebrow">REQUEST RECEIVED</p>' +
      '<h1 class="gate-title">신청을 잘 받았어요</h1>' +
      '<p class="gate-desc"><b>' + escapeHtml(nickname) + "</b> 님으로 신청이 접수되었습니다.<br>" +
      "관리자가 확인하면 이곳에서 바로 기록을 만날 수 있어요.</p>" +
      '<ol class="gate-progress" aria-label="열람 승인 단계">' +
      '<li class="done"><span>1</span>신청 완료</li>' +
      '<li class="current"><span>2</span>관리자 확인</li>' +
      '<li><span>3</span>기록 열람</li></ol>' +
      '<div class="gate-actions"><button class="btn gate-btn" id="retryBtn">다시 확인</button>' +
      '<button class="btn ghost gate-btn" id="editBtn">이름 수정</button> ' +
      '<button class="btn ghost gate-btn" id="signOutBtn">다른 계정으로 로그인</button></div>'
    ));
    document.getElementById("retryBtn").onclick = function () { location.reload(); };
    document.getElementById("editBtn").onclick = function () { gateClaim(user, nickname, ""); };
    bindSignOut();
  }

  function signIn() {
    var provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    gateLoading("로그인 창을 확인해 주세요…");
    firebase.auth().signInWithPopup(provider).catch(function (e) {
      if (e && e.code === "auth/popup-blocked") {
        // 팝업이 막히면 리디렉트로 우회 (카톡 인앱 브라우저 등)
        firebase.auth().signInWithRedirect(provider);
        return;
      }
      if (e && e.code === "auth/popup-closed-by-user") {
        gateSignIn("로그인이 취소되었습니다. 다시 시도해 주세요.");
        return;
      }
      gateSignIn("로그인에 실패했습니다: " + (e && e.message ? e.message : e));
    });
  }

  /* ── 번들 캐시 (2026-09-02) ──
   *
   * 첫 화면이 받는 번들이 약 3.5MB 다(threads 2문서 · aiReports 2문서 · media ·
   * digests 12 · graph 2). 매일 밤 바뀌지만 **하루에 한 번** 바뀐다 — 그런데 방문
   * 마다 전부 다시 받았다. 발행본은 meta.content_hash 에 번들의 지문을 싣는다.
   * meta 한 장(약 57KB, 읽기 1회)을 읽어 지문이 IndexedDB 에 둔 것과 같으면
   * 나머지는 받지 않는다.
   *
   * localStorage 가 아니라 IndexedDB 인 이유: 3.5MB 는 localStorage 한도(대개
   * 5MB, 도메인 전체)에 아슬아슬하고 문자열로만 넣는다. Firestore SDK 의 오프라인
   * 지속성을 쓰지 않는 이유: get() 은 기본이 서버 우선이라 캐시가 있어도 받고,
   * 캐시 우선으로 바꾸면 '언제 낡았는가' 를 따로 알아야 한다 — 그 답이 곧
   * content_hash 이므로 그것만 있으면 저장은 단순한 쪽이 낫다.
   *
   * 실패는 전부 삼킨다. 캐시가 안 열리면(사생활 창·용량·막힘) 예전처럼 서버에서
   * 받는다. 캐시가 느려서 화면이 늦는 일은 없어야 한다.
   *
   * 로그아웃하면 지운다. 멤버 전용 내용이 공용 컴퓨터의 브라우저에 남으면 안 된다.
   */
  var BUNDLE_DB = "archive-bundles", BUNDLE_STORE = "bundles";

  /* 스토어 없는 DB 를 스스로 고친다 (2026-09-02 실측).
   *
   * `archive-bundles` 가 버전 1 로 있는데 그 안에 `bundles` 스토어가 없는 상태가
   * 실제로 만들어졌다(다른 스크립트가 같은 이름을 버전 1 로 먼저 열면 그렇게 된다).
   * 그러면 열기는 성공하고 transaction 마다 NotFoundError 가 난다. 버전이 같아
   * onupgradeneeded 가 다시 불리지 않으니 **그 브라우저에서는 캐시가 영구히 죽는다** —
   * 매 방문 3.5MB 를 다시 받으면서 콘솔에만 경고가 쌓였다.
   *
   * 지우고 한 번만 다시 연다. 두 번째도 스토어가 없으면 포기하고 서버에서 받는다
   * (캐시가 없던 때와 같게 돈다 — 캐시를 고치려다 화면이 늦어서는 안 된다).
   */
  function bundleDb(retried) {
    return new Promise(function (resolve, reject) {
      try {
        var req = indexedDB.open(BUNDLE_DB, 1);
        req.onupgradeneeded = function () { req.result.createObjectStore(BUNDLE_STORE); };
        req.onsuccess = function () {
          var db = req.result;
          if (db.objectStoreNames && !db.objectStoreNames.contains(BUNDLE_STORE)) {
            // 열어 둔 연결을 먼저 닫는다 — 열려 있으면 삭제가 blocked 로 멈춘다.
            db.close();
            if (retried) { reject(new Error("no store")); return; }
            var del = indexedDB.deleteDatabase(BUNDLE_DB);
            del.onsuccess = del.onerror = del.onblocked = function () {
              bundleDb(true).then(resolve, reject);
            };
            return;
          }
          resolve(db);
        };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error("blocked")); };
      } catch (e) { reject(e); }
    });
  }

  function bundleOp(mode, run) {
    return bundleDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx, req;
        try {
          tx = db.transaction(BUNDLE_STORE, mode);
          req = run(tx.objectStore(BUNDLE_STORE));
        } catch (e) {
          // 여기서 안 닫으면 연결이 새고, 새는 연결은 deleteDatabase 를 영구히
          // blocked 로 만든다 — 사람이 손으로 지우려 해도 안 지워졌다.
          db.close();
          reject(e);
          return;
        }
        tx.oncomplete = function () { db.close(); resolve(req ? req.result : undefined); };
        tx.onerror = function () { db.close(); reject(tx.error); };
        tx.onabort = function () { db.close(); reject(tx.error || new Error("abort")); };
      });
    });
  }

  /* 조각 셋을 따로 둔다 — core(threads·media·graph) · digests · aiReports.
     한 덩어리로 두면 지연 로드한 조각을 붙일 때마다 3.5MB 를 다시 써야 한다. */
  function readPart(key) {
    return bundleOp("readonly", function (store) { return store.get(key); })
      .then(function (v) { return v || null; })
      .catch(function (e) { console.warn("번들 캐시를 읽지 못했습니다 — 서버에서 받습니다.", e); return null; });
  }

  function writePart(key, value) {
    return bundleOp("readwrite", function (store) { return store.put(value, key); })
      .catch(function (e) { console.warn("번들 캐시를 쓰지 못했습니다 — 다음에도 서버에서 받습니다.", e); });
  }

  function clearBundleCache() {
    return bundleOp("readwrite", function (store) { return store.clear(); })
      .catch(function () { /* 없으면 없는 것 */ });
  }

  /* ── 받는 사이에 발행이 지나갔을 때 (2026-09-05) ──
   *
   * 적재는 meta 를 **마지막**에 쓴다(upload_firestore.publishPlan). 그래서 우리가
   * 처음 읽은 지문이 다 받고 나서도 그대로면, 받은 조각은 전부 같은 판의 것이다.
   * 지문이 달라졌으면 우리가 받은 것은 판이 갈린 채 섞였을 수 있다.
   *
   * 그때는 **캐시에 두지 않는다.** 화면은 이미 그려진 것을 그대로 쓰고, 다음
   * 방문에 다시 받는다. 섞인 것을 지문과 함께 박아 두면 다음 방문에도 "최신이다"
   * 로 판정되어 스스로 낫지 못한다 — 한 번 더 받는 낭비가 훨씬 싸다.
   *
   * 조각마다 묻지 않고 **한 번만 묻는다.** 세 조각(core·digests·aiReports)을
   * 손에 들고 있다가 마지막 것이 온 뒤 한 번 확인하고 함께 저장한다. 값은 조각을
   * 실제로 받은 방문에서 meta 읽기 +1 회다. 재방문은 조각을 받지 않으므로 이 길로
   * 오지 않는다 — 흔한 쪽은 그대로 2회다.
   */
  var pendingParts = [];

  /** 지문이 같은 조각은 캐시에서, 아니면 fetcher 로 받는다.
   *  받은 것은 바로 두지 않고 flushCache 가 확인한 뒤에 둔다. */
  function cachedOrFetch(key, hash, fetcher) {
    return readPart(key).then(function (c) {
      if (hash && c && c.content_hash === hash && c.data) return c.data;
      return fetcher().then(function (data) {
        if (hash && data) pendingParts.push({ key: key, hash: hash, data: data });
        return data;
      });
    });
  }

  /** 이번 방문에 받은 조각을, 판이 그대로일 때만 캐시에 둔다. */
  function flushCache(db, hash) {
    var batch = pendingParts;
    pendingParts = [];
    if (!batch.length) return Promise.resolve();
    return db.collection("meta").doc("archive").get().then(function (s) {
      return !!(s.exists && (s.data() || {}).content_hash === hash);
    }).catch(function () {
      return false;         // 못 물으면 두지 않는다 — 안 두는 쪽이 안전하다
    }).then(function (same) {
      if (!same) {
        console.warn("받는 사이에 발행이 지나갔습니다 — 이번 것은 캐시에 두지 않습니다.");
        return;
      }
      // put 은 그 시점의 값을 복제하므로 조립이 나중에 덧붙이는 것과 섞이지 않는다.
      batch.forEach(function (p) {
        writePart(p.key, { content_hash: p.hash, saved_at: new Date().toISOString(), data: p.data });
      });
    });
  }

  /* 나눠 담긴 문서(000, 001, …)를 하나로 이어 붙인다. */
  function itemsOf(snap) {
    var out = [];
    if (snap) snap.forEach(function (d) {
      var got = d.data().items;
      if (got) out = out.concat(got);
    });
    return out;
  }

  /** 첫 화면에 꼭 필요한 것 — 주제 목록·사진·관계망. 약 0.9MB. */
  function fetchCore(db) {
    return Promise.all([
      db.collection("threads").get(),
      db.collection("media").get(),
      db.collection("graph").get(),
    ]).then(function (res) {
      var graph = { nodes: [], edges: [] };
      res[2].forEach(function (d) {
        if (d.id === "nodes") graph.nodes = d.data().items || [];
        if (d.id === "edges") graph.edges = d.data().items || [];
      });
      return { threads: itemsOf(res[0]), media: itemsOf(res[1]), graph: graph };
    });
  }

  /** 요지 산문 12편, 약 1.7MB — 가장 무겁다. 요지 화면에 들어설 때만 필요하다. */
  function fetchDigests(db) {
    return db.collection("digests").get().then(function (snap) {
      var digests = {};
      snap.forEach(function (d) { digests[d.id] = d.data(); });
      return digests;
    });
  }

  /** AI 검증 주석 약 1MB — 카드의 단추를 눌러야 읽는다. **없어도 아카이브는 떠야 한다.** */
  function fetchAiReports(db) {
    return db.collection("aiReports").get().then(itemsOf).catch(function (e) {
      console.warn("AI 보고서를 불러오지 못했습니다 — 없이 진행합니다.", e);
      return null;
    });
  }

  /** meta + core → window.ARCHIVE. 캐시에서 왔든 서버에서 왔든 같은 길이다. */
  function assembleArchive(meta, core) {
    var threads = core.threads.slice();
    threads.sort(function (a, c) { return a.id < c.id ? -1 : a.id > c.id ? 1 : 0; });
    window.ARCHIVE = {
      chat_room: meta.chat_room,
      categories: meta.categories || [],
      // 분류의 상위 묶음. 요지 화면의 내비게이션이 이것으로 열두 줄을 넷으로
      // 접는다. 없으면(옛 발행본) 화면이 예전처럼 평평한 줄로 그린다.
      groups: meta.groups || [],
      stats: meta.stats || {},
      threads: threads,
      media: core.media,
      digests: {},
      // 아래 둘은 화면이 뜬 뒤에 온다. app.js 가 이 표시를 보고 자리를 비워 둔다.
      lazy: { digests: true, aiReports: true },
      tag_index: meta.tag_index || null,
      interests: meta.interests || null,
      knowledge: {
        nodes: core.graph.nodes,
        edges: core.graph.edges,
        node_types: meta.node_types || [],
        edge_types: meta.edge_types || [],
      },
    };
  }

  /* ── 두 단계로 받는다 (2026-09-02) ──
   *
   * 첫 화면이 받던 번들이 약 3.5MB 였다. 그중 요지(digests) 1.7MB 와 AI 검증 주석
   * (aiReports) 1MB 는 첫 화면이 그리지 않는다 — 요지는 요지 화면에 들어설 때,
   * 주석은 카드의 단추를 눌러야 읽는다. 그래서 주제·사진·관계망(0.9MB)만 받아 화면을
   * 띄우고, 나머지 둘은 뒤에서 받아 app.js 에 건넨다(attachDigests·attachAiReports).
   *
   * 조각마다 meta.content_hash 로 IndexedDB 에 둔다. 매일 밤 바뀌지만 하루에 한
   * 번이라, 재방문은 meta 한 장(읽기 1회, 약 57KB)만 서버에서 받는다.
   *
   * localStorage 가 아니라 IndexedDB 인 이유: 3.5MB 는 localStorage 한도(대개
   * 5MB, 도메인 전체)에 아슬아슬하고 문자열로만 넣는다. Firestore SDK 의 오프라인
   * 지속성을 쓰지 않는 이유: get() 은 기본이 서버 우선이라 캐시가 있어도 받고,
   * 캐시 우선으로 바꾸면 '언제 낡았는가' 를 따로 알아야 한다 — 그 답이 곧
   * content_hash 이므로 그것만 있으면 저장은 단순한 쪽이 낫다.
   *
   * 실패는 전부 삼킨다. 캐시가 안 열리면(사생활 창·용량·막힘) 예전처럼 서버에서
   * 받는다. 로그아웃하면 지운다 — 멤버 전용 내용이 공용 컴퓨터에 남으면 안 된다.
   */
  function loadArchive(db) {
    gateLoading("아카이브를 불러오는 중…");

    return db.collection("meta").doc("archive").get().then(function (metaSnap) {
      if (!metaSnap.exists) throw new Error("아카이브가 아직 적재되지 않았습니다.");
      var meta = metaSnap.data();
      return cachedOrFetch("core", meta.content_hash, function () { return fetchCore(db); })
        .then(function (core) {
          assembleArchive(meta, core);
          return meta;
        });
    });
  }

  /** 화면이 뜬 뒤 나머지 둘을 받아 건넨다. 어느 쪽이 실패해도 화면은 이미 떠 있다.
   *
   *  둘 다 끝난 뒤에 flushCache 를 부른다 — 세 조각을 한 번의 확인으로 함께
   *  저장하기 위해서다. 실패한 조각은 애초에 손에 들려 있지 않으니 저장되지 않는다.
   */
  function loadRest(db, meta) {
    var app = window.ArchiveApp || {};
    var digests = cachedOrFetch("digests", meta.content_hash, function () { return fetchDigests(db); })
      .then(function (d) { if (app.attachDigests) app.attachDigests(d || {}); },
            function (e) {
              console.warn("요지를 불러오지 못했습니다.", e);
              if (app.attachDigests) app.attachDigests({});
            });
    var ai = cachedOrFetch("aiReports", meta.content_hash, function () { return fetchAiReports(db); })
      .then(function (items) { if (app.attachAiReports) app.attachAiReports(items || []); },
            function (e) { console.warn("AI 보고서를 불러오지 못했습니다.", e); });
    return Promise.all([digests, ai]).then(function () {
      return flushCache(db, meta.content_hash);
    });
  }

  /** 앱에 넘길 요청 API.
   *
   *  앱 로직이 Firebase 를 직접 부르지 않게 여기서 감싼다. 로컬 미리보기(site/)는
   *  세션 자체가 없어 이 객체도 없고, 그래서 '내 글 관리' 탭이 뜨지 않는다.
   */
  function makeRequestApi(db, user) {
    var email = user.email.toLowerCase();
    var prefs = db.collection("preferences").doc(email);
    var dels = db.collection("deletionRequests").doc(email);
    var asks = db.collection("asks").doc(email);
    var verifies = db.collection("verifies").doc(email);
    var stamp = function () { return firebase.firestore.FieldValue.serverTimestamp(); };

    return {
      /** 내가 쓴 글 원문.
       *
       *  머리 문서 myMessages/{이메일} 에 첫 조각이 들어 있다. 한 사람분이 문서 한 장을
       *  넘으면(2026-11-11 부터) 나머지가 parts/{001…} 에 있고, 머리의 parts 가 조각
       *  수다. 대부분은 1조각이라 읽기가 여전히 1회다.
       *
       *  적재는 조각을 먼저, 머리를 나중에 쓴다. 그 사이에 들어오면 옛 머리와 새 조각이
       *  섞일 수 있어 지문(fp)이 모두 같을 때만 이어 붙인다. 어긋나면 잠깐 뒤 머리부터
       *  다시 읽는다 — 섞인 목록을 보여주면 지울 글을 잘못 고를 수 있다. */
      loadMine: function () {
        var head = db.collection("myMessages").doc(email);
        function once() {
          return head.get().then(function (d) {
            if (!d.exists) return [];
            var h = d.data() || {};
            var items = (h.items || []).slice();
            var n = h.parts || 1;
            if (n <= 1) return items;
            var gets = [];
            for (var i = 1; i < n; i++) {
              gets.push(head.collection("parts").doc(("00" + i).slice(-3)).get());
            }
            return Promise.all(gets).then(function (snaps) {
              for (var j = 0; j < snaps.length; j++) {
                var p = snaps[j].exists ? snaps[j].data() : null;
                if (!p || p.fp !== h.fp) return null;     // 판이 섞였다 — 다시 읽는다
                items = items.concat(p.items || []);
              }
              return items;
            });
          });
        }
        function attempt(left) {
          return once().then(function (items) {
            if (items) return items;
            if (!left) {
              throw new Error("내 글을 끝까지 불러오지 못했습니다 — 마침 새 판을 올리는 중일 수 " +
                              "있습니다. 잠시 뒤 다시 열어 주세요.");
            }
            return new Promise(function (r) { setTimeout(r, 2000); })
              .then(function () { return attempt(left - 1); });
          });
        }
        return attempt(3);
      },
      /** '나의 2026' 한 사람 글 — AI 가 그 사람의 한 해를 2~3문장으로 쓴 것.
       *  자리는 '내 글' 조각 옆(myMessages/{이메일}/parts/recap)이라 본인만 읽는다
       *  (upload_firestore.js recapDocsFor). 없거나 못 읽으면 null — 리캡은 그대로 돈다. */
      loadRecapNote: function () {
        return db.collection("myMessages").doc(email).collection("parts").doc("recap").get()
          .then(function (d) { return d.exists ? (d.data() || {}).recap || null : null; })
          .catch(function () { return null; });
      },
      load: function () {
        return Promise.all([prefs.get(), dels.get()]).then(function (r) {
          var p = r[0].exists ? r[0].data() : {};
          var d = r[1].exists ? r[1].data() : null;
          return {
            collection: p.collection || "public",
            hideInterests: p.hideInterests === true,
            deletion: d
              ? { messageIds: d.messageIds || [], allMessages: d.allMessages === true }
              : null,
          };
        });
      },
      /* 두 설정을 **항상 함께** 쓴다.
       *
       * merge 로 한 필드만 쓰면 안 된다: 규칙이 collection 값을 검사하는데,
       * 아직 아무 설정도 없는 사람이 관심주제만 끄면 병합 결과에 collection 이
       * 없어 규칙에 걸린다(그러면 저장이 조용히 실패한다). */
      savePreferences: function (mode, hideInterests) {
        return prefs.set({
          collection: mode || "public",
          hideInterests: !!hideInterests,
          updatedAt: stamp(),
        });
      },
      saveDeletion: function (messageIds, allMessages) {
        return dels.set({
          messageIds: messageIds || [],
          allMessages: !!allMessages,
          requestedAt: stamp(),
        });
      },
      clearDeletion: function () { return dels.delete(); },
      /* 'AI에게 물어보기'. 한 사람 한 문서라 새로 물으면 지난 질문을 덮는다.
       * 답은 이 PC 의 scripts/ask_worker.js 가 같은 문서에 쓴다. */
      ask: function (question) {
        return asks.set({ question: question, state: "queued", askedAt: stamp() });
      },
      /** 내 질문 문서를 듣는다. 멈추는 함수를 돌려준다. */
      watchAsk: function (cb) {
        return asks.onSnapshot(function (d) { cb(d.exists ? d.data() : null); },
                               function () { cb(null); });
      },
      /** 답을 쓰는 PC 가 마지막으로 들은 때(ISO 문자열) — 없으면 null. */
      askSeenAt: function () {
        return db.collection("status").doc("ask").get().then(function (d) {
          return d.exists ? (d.data().seenAt || null) : null;
        });
      },
      /** 확인(🔎)을 맡는 줄이 마지막으로 들은 때 — 질문 줄과 따로 끊길 수 있다(2026-11-11). */
      verifySeenAt: function () {
        return db.collection("status").doc("ask").get().then(function (d) {
          return d.exists ? (d.data().verifySeenAt || null) : null;
        });
      },
      /* '🔎 지금 기준으로 다시 확인'. '확인해 달라' 는 표시만 쓴다 — 확인할 답은 PC 가
       * asks/{내 이메일} 에서 직접 읽는다(firestore.rules verifies). */
      verify: function () {
        return verifies.set({ state: "queued", askedAt: stamp() });
      },
      watchVerify: function (cb) {
        return verifies.onSnapshot(function (d) { cb(d.exists ? d.data() : null); },
                                   function () { cb(null); });
      },
    };
  }

  /** 연말 크리스마스 공유 트리(yearEndWishes) API.
   *  문서 ID 는 이메일이 아니라 Firebase Auth uid — 목록을 읽어도 이메일이 드러나지 않는다. */
  function makeWishApi(db, user, member) {
    var col = db.collection("yearEndWishes");
    var myDoc = col.doc(user.uid);
    var stamp = function () { return firebase.firestore.FieldValue.serverTimestamp(); };
    var myName = (member.nickname || member.name || user.displayName || "멤버").slice(0, 40);

    function mapSnap(snap) {
      var list = [];
      snap.forEach(function (d) {
        var v = d.data() || {};
        var ts = v.updatedAt && typeof v.updatedAt.toMillis === "function"
          ? v.updatedAt.toMillis() : 0;
        list.push({
          id: d.id,
          mine: d.id === user.uid,
          nickname: v.nickname || "",
          message: v.message || "",
          ornament: v.ornament || "gold",
          updatedAtMs: ts,
        });
      });
      list.sort(function (a, b) { return (a.updatedAtMs || 0) - (b.updatedAtMs || 0); });
      return list;
    }

    return {
      mode: "firestore",
      uid: user.uid,
      nickname: myName,
      watch: function (cb, onErr) {
        return col.onSnapshot(
          function (snap) { cb(mapSnap(snap)); },
          function (err) { if (onErr) onErr(err); }
        );
      },
      save: function (message, ornament) {
        return myDoc.set({
          nickname: myName,
          message: String(message || "").trim().slice(0, 140),
          ornament: ornament || "gold",
          updatedAt: stamp(),
        });
      },
      remove: function () {
        return myDoc.delete();
      },
    };
  }

  /** 관리자 화면이 쓰는 API. 관리자가 아니면 만들지 않는다. */
  function makeAdminApi(db, user) {
    // Functions 는 배포 리전과 맞춰야 한다 (functions/index.js 의 setGlobalOptions)
    var fns = firebase.app().functions("asia-northeast3");
    var call = function (name, data) {
      return fns.httpsCallable(name)(data || {}).then(function (r) { return r.data; });
    };
    var rows = function (name) {
      return db.collection(name).get().then(function (snap) {
        var out = [];
        snap.forEach(function (d) { out.push(Object.assign({ id: d.id }, d.data())); });
        return out;
      });
    };

    return {
      load: function () {
        return Promise.all([
          rows("claims"), rows("members"), rows("preferences"), rows("deletionRequests"),
          db.collection("settings").doc("threads").get(),
        ]).then(function (r) {
          var st = r[4].exists ? (r[4].data().hidden || []) : [];
          return {
            claims: r[0], members: r[1], preferences: r[2], deletions: r[3],
            hiddenThreads: st,
          };
        });
      },
      approve: function (email, nicknames, role) {
        return call("approveClaim", { email: email, nicknames: nicknames, role: role });
      },
      setNicknames: function (email, nicknames) {
        return call("setMemberNicknames", { email: email, nicknames: nicknames });
      },
      removeMember: function (email) { return call("removeMember", { email: email }); },
      setThreadHidden: function (threadId, title, hidden) {
        return call("setThreadHidden",
          { threadId: threadId, title: title, hidden: hidden });
      },
      /** 발행에서 뺀 주제 목록. 발행본에 없으니 여기서만 확인·복구할 수 있다. */
      hiddenThreads: function () {
        return db.collection("settings").doc("threads").get().then(function (d) {
          return d.exists ? (d.data().hidden || []) : [];
        });
      },
      reject: function (email) { return call("rejectClaim", { email: email }); },
      setRole: function (email, role) {
        return call("setMemberRole", { email: email, role: role });
      },

      /** '지금 갱신' 요청. 실행이 아니라 요청이다 — 이 PC 의 감시 스크립트가 받는다. */
      requestRefresh: function (force) {
        return call("requestRefresh", { force: force === true });
      },

      /** 갱신 상태를 실시간으로 구독한다. 해제 함수를 돌려준다.
       *
       *  왜 get 이 아니라 구독인가: 갱신은 몇 분 걸리고, 그 사이 화면이 멈춰 있으면
       *  관리자는 새로고침을 반복하게 된다. 상태가 바뀔 때만 읽으므로 비용도 적다.
       */
      watchRefresh: function (onChange) {
        return db.collection("settings").doc("refresh").onSnapshot(
          function (d) { onChange(d.exists ? d.data() : null, null); },
          function (e) { onChange(null, e); }
        );
      },

      /* 매일 밤 스케줄러가 돈 결과. `settings/refresh` 와 따로 둔 이유가 있다.
       *
       * refresh 는 '지금 갱신' 버튼 한 건의 생애(대기→진행→끝)를 담는 문서다.
       * 야간 갱신을 여기에 섞으면 버튼을 누르지 않았는데도 "갱신 중" 이 뜨고,
       * 반대로 버튼 한 번이 지난 밤의 실패를 덮어 지운다. 둘은 서로를 지워서는
       * 안 되는 별개의 소식이라 문서를 나눴다. 쓰는 쪽은 scripts/report_run.js. */
      /* 사용 통계. 지난 날은 PC 가 접어 둔 합계(settings/usage), 아직 안 접힌 날은
       * 원본(usageEvents)을 그대로 준다 — 합치는 것은 web/usage.js 가 한다. */
      usage: function (sinceDay) {
        return Promise.all([
          db.collection("settings").doc("usage").get(),
          db.collection("usageEvents").where("day", ">=", sinceDay).get(),
        ]).then(function (r) {
          var events = [];
          r[1].forEach(function (d) { events.push(d.data()); });
          return { summary: r[0].exists ? r[0].data() : null, events: events };
        });
      },

      watchLastRun: function (onChange) {
        return db.collection("settings").doc("lastRun").onSnapshot(
          function (d) { onChange(d.exists ? d.data() : null, null); },
          function (e) { onChange(null, e); }
        );
      },
    };
  }

  /** members 에는 있는데 토큰에 클레임이 없으면 받아온다.
   *
   *  멤버는 관리자 페이지 말고도 여러 경로로 생긴다 — members.json 을 손으로 고치고
   *  업로더를 돌리는 기존 방식이 그대로 남아 있다. 그렇게 들어온 사람은 클레임이 없어
   *  이미지가 403 이 된다. 로그인할 때마다 확인해 "어느 경로로 멤버가 됐든 결국
   *  열린다"를 보장한다. 실패해도 대화는 볼 수 있으므로 진행을 막지 않는다.
   */
  function ensureClaim(user) {
    return user.getIdTokenResult().then(function (res) {
      if (res.claims && res.claims.member === true) return res.claims;
      var fns = firebase.app().functions("asia-northeast3");
      return fns.httpsCallable("ensureClaim")({}).then(function (r) {
        if (!r.data || !r.data.refreshed) return res.claims || {};
        // 새 클레임은 토큰을 강제로 다시 받아야 반영된다
        return user.getIdToken(true).then(function () {
          return user.getIdTokenResult().then(function (fresh) { return fresh.claims; });
        });
      });
    }).catch(function (e) {
      // 이미지가 안 열릴 수는 있어도 대화는 봐야 한다
      if (window.console) console.warn("클레임 확인 실패:", e && e.message);
      return {};
    });
  }

  function start(user, member) {
    // 이미지는 Storage 보호 모드로 (로그인 토큰 첨부 요청)
    window.ArchiveImages.useStorage({
      bucket: CFG.storageBucket,
      getToken: function () { return user.getIdToken(); },
    });

    el.gate.classList.add("hidden");
    el.app.classList.remove("hidden");
    window.ArchiveApp.start({
      user: {
        uid: user.uid,
        email: user.email,
        // 아카이브에서는 대화방 표시명이 가장 알아보기 쉽다
        name: member.nickname || member.name || user.displayName || user.email,
        // 아카이브 참여자 표시명 — "내 글" 같은 개인화의 열쇠.
        // 카톡에서 이름을 바꾼 사람은 여러 개를 갖는다.
        nickname: member.nickname || "",
        nicknames: (member.nicknames && member.nicknames.length)
          ? member.nicknames
          : (member.nickname ? [member.nickname] : []),
      },
      role: member.role || "user",
      signOut: function () {
        // 멤버 전용 내용이 이 브라우저에 남지 않게 먼저 지운다
        signOutClean();
      },
      requests: makeRequestApi(firebase.firestore(), user),
      wishes: makeWishApi(firebase.firestore(), user, member),
      admin: member.role === "admin"
        ? makeAdminApi(firebase.firestore(), user)
        : null,
    });
    // 관리자 '사용 통계' 의 재료(web/usage.js). 실패해도 화면은 그대로 돈다.
    if (window.ArchiveUsage) window.ArchiveUsage.install(firebase.firestore(), user);
  }

  /** 명부에 없는 계정에 옛 멤버/관리자 클레임이 남아 있으면 조용히 걷어낸다.
   *  로컬 명부 삭제로 제외된 계정이 Storage(사진·첨부) 토큰을 계속 쓰지 못하게 한다. */
  function clearStaleClaim(user) {
    return user.getIdTokenResult().then(function (res) {
      var c = (res && res.claims) || {};
      if (c.member !== true && c.admin !== true) return;
      var fns = firebase.app().functions("asia-northeast3");
      return fns.httpsCallable("ensureClaim")({}).then(function (r) {
        if (r && r.data && r.data.cleared) return user.getIdToken(true);
      });
    }).catch(function () { /* 신청 화면을 막지 않는다 */ });
  }

  function onSignedIn(user) {
    if (!user.email) {
      gateError("이메일 정보 없음", "Google 계정으로 다시 로그인해 주세요.");
      return;
    }
    gateLoading("접근 권한을 확인하는 중…");
    var db = firebase.firestore();
    var email = user.email.toLowerCase();

    db.collection("members").doc(email).get().then(
      function (snap) {
        if (!snap.exists) {
          // 탈퇴·제외된 계정일 수 있다 — 브라우저 캐시와 남은 Storage 클레임을 정리한다.
          clearBundleCache();
          clearStaleClaim(user);
          // 아직 멤버가 아니다 — 신청했는지 보고 폼 또는 대기 화면으로
          db.collection("claims").doc(email).get().then(
            function (claim) {
              if (claim.exists) gatePending(user, (claim.data() || {}).nickname || "");
              else gateClaim(user, "", "");
            },
            function (e) {
              gateClaim(user, "",
                "신청 상태를 확인하지 못했습니다: " + (e.message || String(e)));
            }
          );
          return;
        }
        var member = snap.data();
        // 이미지 권한(Custom Claims)을 먼저 확인한 뒤 아카이브를 연다
        ensureClaim(user).then(function () { return loadArchive(db); }).then(
          function (meta) {
            start(user, member);
            loadRest(db, meta);
            watchNewEdition(db, meta.content_hash);
          },
          function (e) {
            gateError("아카이브를 불러오지 못했습니다", e.message || String(e),
              { retry: true });
          }
        );
      },
      function (e) {
        // 규칙 거부(permission-denied)도 여기로 온다
        gateError(
          "접근 권한이 없습니다",
          "구성원 명부 확인에 실패했습니다: " + (e.message || String(e))
        );
      }
    );
  }

  /* 열어 둔 화면이 밤 갱신을 모르고 지나가지 않게 한다. (2026-10-04)
   *
   * 판을 확인하는 것은 처음 열 때 한 번뿐이었다. 탭을 열어 두거나 휴대폰에 설치한
   * 앱을 닫지 않고 다시 띄우면 전날 판이 그대로 남아, 토요일 글이 일요일까지
   * 타임라인에 안 보였다. 화면으로 돌아올 때 meta 를 한 장 읽어 지문이 달라졌으면
   * 새로고침을 권한다. 몰래 바꿔치지 않는 것은 새 버전 안내(pwa.js)와 같은 이유다 —
   * 읽던 카드가 사라지는 것이 하루 낡은 것보다 나쁘다.
   *
   * 돌아올 때마다 읽으면 탭을 오가는 것만으로 읽기가 쌓인다. 5분에 한 번으로 묶고,
   * 안내를 띄운 뒤에는 더 묻지 않는다.
   */
  var EDITION_CHECK_MS = 5 * 60 * 1000;

  function watchNewEdition(db, hash) {
    if (!hash || typeof document.addEventListener !== "function") return;
    var lastCheck = Date.now();
    var told = false;

    function check() {
      if (told || document.visibilityState !== "visible") return;
      if (Date.now() - lastCheck < EDITION_CHECK_MS) return;
      if (!firebase.auth().currentUser) return;
      lastCheck = Date.now();
      db.collection("meta").doc("archive").get().then(function (s) {
        var now = s.exists ? (s.data() || {}).content_hash : null;
        if (!told && now && now !== hash) {
          told = true;
          showEditionNotice();
        }
      }).catch(function () { /* 못 물으면 다음에 다시 묻는다 */ });
    }

    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
  }

  function showEditionNotice() {
    // 알림은 한 자리에 하나만(2026-11-11). '새 버전' 알림(pwa.js)과 같은 자리에 겹쳐
    // 떴다 — 둘 다 '새로고침' 하나로 풀리므로, 이미 떠 있으면 새로 띄우지 않는다.
    var shown = document.querySelector(".pwa-toast:not([hidden])");
    if (shown) return;
    var bar = document.createElement("div");
    bar.className = "pwa-toast";
    bar.setAttribute("data-kind", "edition");
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");
    var text = document.createElement("p");
    text.className = "pwa-toast__text";
    text.textContent = "새 내용이 올라왔어요.";
    var btn = document.createElement("button");
    btn.className = "pwa-toast__action";
    btn.type = "button";
    btn.textContent = "새로고침";
    btn.addEventListener("click", function () { window.location.reload(); });
    bar.appendChild(text);
    bar.appendChild(btn);
    document.body.appendChild(bar);
  }

  // 속성값(value="...")에도 그대로 쓰므로 따옴표까지 막는다
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function init() {
    if (!window.firebase || !firebase.initializeApp) {
      show(
        '<h2 class="gate-title">SDK 로드 실패</h2>' +
        '<p class="gate-desc">Firebase SDK를 불러오지 못했습니다. ' +
        "네트워크를 확인하고 새로고침해 주세요.</p>"
      );
      return;
    }
    firebase.initializeApp(CFG);

    // 로그인 상태 유지 (탭을 닫아도 유지)
    firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);

    firebase.auth().onAuthStateChanged(function (user) {
      if (user) onSignedIn(user);
      else {
        clearBundleCache();
        el.app.classList.add("hidden");
        el.gate.classList.remove("hidden");
        gateSignIn();
      }
    });
  }

  init();
})();
