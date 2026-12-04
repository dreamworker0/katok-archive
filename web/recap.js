/* ============ 나의 2026 — 리캡 화면 (web/recap.js) ============
 *
 * 한 해 동안 이 방에 남긴 것을 카드 여러 장으로 넘겨 본다. 계산은
 * web/recap-calc.js(window.RecapData) 가 하고, 여기는 보여 주기와 누르기만 한다.
 *
 * 쉽게 — 이 화면을 만들 때 정한 것
 *  - 조작은 '누르기' 하나. 화면 오른쪽을 누르면 다음, 왼쪽을 누르면 이전.
 *    밀기·길게 누르기·끌기는 쓰지 않는다. 아래에 큰 '이전·다음' 단추도 둔다.
 *  - 맞혀 보기는 보기 2~3개, 틀려도 점수 없이 정답을 보여 주고 넘어간다.
 *    '그냥 볼게요' 로 언제든 건너뛴다. 문제 카드에서 화면을 눌러도 정답이 열린다
 *    — 어디를 눌러야 할지 몰라 멈춰 서는 일이 없게.
 *  - 글쓰기는 고르기로 대신할 수 있다(올해의 한 줄 보기 단추).
 *
 * 보이는 것은 본인 것뿐이다. 다른 사람의 이름은 숫자로만(함께한 사람 N명) 나온다.
 * 저장 이미지에는 내 대화명·숫자·한 줄만 넣는다 — 밖으로 나갈 수 있는 그림이다.
 *
 * 로컬 미리보기(site/, 세션 없음)에서는 대화명을 골라 그 사람 기준으로 볼 수 있다.
 * 원문(myMessages)이 없으니 주제 참여만으로 계산한 판이 나온다.
 */
(function () {
  "use strict";

  var YEAR = 2026;
  var LINE_KEY = "recap-" + YEAR + "-line";
  var LINE_MAX = 20;
  var LINE_CHOICES = ["든든했다", "배움이었다", "즐거웠다", "새로운 시작이었다", "고마운 곳이었다"];

  window.ArchiveRecap = function (ctx) {
    var state = ctx.state, el = ctx.el, esc = ctx.esc;
    var R = window.RecapData;
    var keyHandler = null;

    function rs() {
      if (!state.recap) state.recap = { idx: 0, answers: {}, open: {}, month: -1 };
      return state.recap;
    }

    function myNames() {
      if (state.session) return ctx.myNicknames();
      var pick = rs().previewName;
      return pick ? [pick] : [];
    }

    function readLine() {
      try { return String(localStorage.getItem(LINE_KEY) || "").slice(0, LINE_MAX); } catch (e) { return ""; }
    }
    function writeLine(v) {
      try { localStorage.setItem(LINE_KEY, v); } catch (e) { /* 저장 못 해도 화면은 돈다 */ }
    }

    // ---------------------------------------------------------------- 카드 만들기

    function slotMeta(id) { return R.SLOTS.filter(function (s) { return s.id === id; })[0]; }
    function seasonMeta(id) { return R.SEASONS.filter(function (s) { return s.id === id; })[0]; }
    function nameText(d) { return d.names.length ? d.names[0] : "나"; }

    function storyRow(t, key) {
      var s = rs();
      var open = !!s.open[key + t.id];
      return '<div class="rc-story' + (open ? " open" : "") + '">' +
        '<button type="button" class="rc-story__head" data-rc="toggle" data-key="' + esc(key + t.id) + '">' +
        '<span class="rc-story__cat">' + esc(rs().data.catLabel[t.category] || t.category) + "</span>" +
        '<span class="rc-story__title">' + esc(t.title) + "</span>" +
        '<span class="rc-story__more" aria-hidden="true">' + (open ? "−" : "+") + "</span></button>" +
        (open
          ? '<div class="rc-story__body"><p>' + esc(t.summary || "") + "</p>" +
            '<button type="button" class="rc-link" data-rc="jump" data-id="' + esc(t.id) + '">' +
            "이 이야기 읽으러 가기 →</button></div>"
          : "") +
        "</div>";
    }

    function quizCard(id, q, ask, meta, reveal) {
      var s = rs();
      var picked = s.answers[id];
      var done = picked !== undefined;
      var opts = q.options.map(function (o) {
        var m = meta(o);
        var cls = "rc-opt";
        if (done && o === q.answer) cls += " right";
        else if (done && o === picked) cls += " picked";
        return '<button type="button" class="' + cls + '" data-rc="pick" data-quiz="' + id +
          '" data-val="' + esc(o) + '"' + (done ? " disabled" : "") + ">" +
          (m.icon ? '<span class="rc-opt__icon" aria-hidden="true">' + m.icon + "</span>" : "") +
          '<span class="rc-opt__label">' + esc(m.label) + "</span>" +
          (m.hint ? '<span class="rc-opt__hint">' + esc(m.hint) + "</span>" : "") +
          "</button>";
      }).join("");
      return {
        id: id, quiz: id, theme: "quiz",
        html: '<p class="rc-kicker">맞혀 보기</p><h2 class="rc-q">' + ask + "</h2>" +
          '<div class="rc-opts' + (done ? " rc-opts--done" : "") + (id === "cat" ? " rc-opts--long" : "") + '">' + opts + "</div>" +
          (done
            ? '<div class="rc-reveal">' +
              (picked === q.answer ? '<p class="rc-yes">맞았어요! 🎉</p>'
                : picked === null ? "" : '<p class="rc-yes">의외죠? 😊</p>') +
              reveal() + "</div>"
            : '<p class="rc-help">보기를 눌러 골라 보세요</p>' +
              '<button type="button" class="rc-skip" data-rc="skip" data-quiz="' + id + '">그냥 볼게요</button>'),
      };
    }

    function monthBars(d) {
      var s = rs();
      var max = Math.max.apply(null, d.months.concat([1]));
      var bars = d.months.map(function (v, i) {
        var h = Math.round((v / max) * 100);
        var on = i === d.topMonth;
        return '<button type="button" class="rc-bar' + (on ? " top" : "") + (s.month === i ? " sel" : "") +
          '" data-rc="month" data-m="' + i + '"' + (d.hasOwn && v ? "" : " disabled") +
          ' aria-label="' + (i + 1) + "월 " + v + (d.monthBasis === "messages" ? "건" : "개 주제") + '">' +
          '<span class="rc-bar__fill" style="height:' + Math.max(h, v ? 6 : 0) + '%"></span>' +
          '<span class="rc-bar__m">' + (i + 1) + "</span></button>";
      }).join("");
      var list = "";
      if (d.hasOwn && s.month >= 0) {
        var ym = YEAR + "-" + ("0" + (s.month + 1)).slice(-2);
        var all = d.items.filter(function (m) {
          return String(m.date).slice(0, 7) === ym && String(m.text || "").trim();
        });
        // 'ㅎㅎ' 같은 짧은 말보다 무슨 이야기였는지 알 만한 글을, 달의 처음·가운데·끝에서 하나씩
        var told = all.filter(function (m) { return String(m.text).trim().length >= 10; });
        if (told.length < 3) told = all;
        var mine = told.length <= 3 ? told
          : [told[0], told[Math.floor(told.length / 2)], told[told.length - 1]];
        list = '<div class="rc-month-list"><p class="rc-small"><b>' + (s.month + 1) + "월</b>에 쓴 글 가운데</p>" +
          (mine.length
            ? mine.map(function (m) {
                var tx = String(m.text).replace(/\s+/g, " ").trim();
                return "<p class=\"rc-quote\">“" + esc(tx.length > 60 ? tx.slice(0, 60) + "…" : tx) +
                  "”<span>" + esc(String(m.date).slice(5).replace("-", "/")) + "</span></p>";
              }).join("")
            : '<p class="rc-small">글 대신 사진·파일을 나누셨어요.</p>') + "</div>";
      }
      return '<p class="rc-small">달마다 ' + (d.monthBasis === "messages" ? "쓴 글" : "함께한 이야기") + "</p>" +
        '<div class="rc-bars" role="group" aria-label="달마다 ' +
        (d.monthBasis === "messages" ? "남긴 글" : "함께한 주제") + '">' + bars + "</div>" +
        (d.hasOwn ? '<p class="rc-help">막대를 누르면 그달에 쓴 글이 보여요</p>' : "") + list;
    }

    function buildCards(d) {
      var me = esc(nameText(d));
      var cards = [];
      var light = d.tier !== "full";

      cards.push({
        id: "cover", theme: "cover",
        html: '<div class="rc-ornament" aria-hidden="true">✦</div>' +
          '<p class="rc-kicker">우리의 기록 · ' + YEAR + "</p>" +
          '<h1 class="rc-title">' + (d.names.length ? me + "님의" : "우리의") +
          '<br><span class="rc-num">' + YEAR + "년</span></h1>" +
          '<p class="rc-lead">' +
          (d.tier === "none"
            ? "올해 이 방에서 오간 이야기를 모아 왔어요."
            : "한 해 동안 이 방에 남기신 것을 함께 돌아볼까요?") + "</p>" +
          '<p class="rc-help rc-help--big">화면을 누르면 다음으로 넘어가요 ▶</p>',
      });

      // ---- 이야기 카드들 (기록이 적은 사람은 앞쪽에)
      var bigCard = {
        id: "big", theme: "story",
        html: '<p class="rc-kicker">올해 이 방의 큰 이야기</p>' +
          '<h2 class="rc-h">' + YEAR + "년, 우리는 이런 이야기를 나눴어요</h2>" +
          '<p class="rc-help">제목을 누르면 요지가 펼쳐져요</p>' +
          '<div class="rc-stories">' + d.big.map(function (t) { return storyRow(t, "big"); }).join("") + "</div>",
      };
      var missedCard = d.missed.length ? {
        id: "missed", theme: "story",
        html: '<p class="rc-kicker">이런 이야기도 있었어요</p>' +
          '<h2 class="rc-h">함께하지 못했던<br>큰 이야기</h2>' +
          '<p class="rc-help">지금 읽어 봐도 늦지 않아요</p>' +
          '<div class="rc-stories">' + d.missed.map(function (t) { return storyRow(t, "missed"); }).join("") + "</div>",
      } : null;
      var joinedCard = d.joinedCount ? {
        id: "joined", theme: "warm",
        html: '<p class="rc-kicker">내가 함께한 이야기</p>' +
          '<h2 class="rc-h">올해 <b class="rc-num">' + d.joinedCount + "개</b>의 이야기에<br>함께하셨어요</h2>" +
          '<div class="rc-stories">' + d.joined.slice().sort(function (a, b) {
            return (b.count || 0) - (a.count || 0);
          }).slice(0, 4).map(function (t) { return storyRow(t, "joined"); }).join("") + "</div>",
      } : null;

      if (light) {
        if (joinedCard) cards.push(joinedCard);
        cards.push(bigCard);
        if (missedCard) cards.push(missedCard);
      } else {
        cards.push({
          id: "numbers", theme: "warm",
          html: '<p class="rc-kicker">한 해를 한 장에</p>' +
            '<div class="rc-big-num"><b>' + d.joinedCount + "</b><span>개의 이야기에 함께했어요</span></div>" +
            (d.msgs !== null ? '<div class="rc-big-num"><b>' + d.msgs + "</b><span>번 말을 건넸어요</span></div>" : "") +
            (d.mates ? '<div class="rc-big-num"><b>' + d.mates + "</b><span>명과 같은 자리에 있었어요</span></div>" : ""),
        });
      }

      // ---- 맞혀 보기
      if (d.slot) {
        cards.push(quizCard("slot", d.slot, "나는 언제<br>가장 많이 이야기했을까요?", slotMeta, function () {
          var m = slotMeta(d.slot.answer);
          return '<p class="rc-answer">' + m.icon + " <b>" + m.label + "</b>(" + m.hint + ")</p>" +
            '<p class="rc-small">쓴 글 ' + d.slot.total + "건 가운데 " + d.slot.share + "%가 이 시간이에요.</p>";
        }));
      }
      if (d.season) {
        var basis = d.monthBasis === "messages" ? "가장 많이 이야기한" : "가장 많은 이야기에 함께한";
        cards.push(quizCard("season", d.season, "내가 " + basis + "<br>계절은?", seasonMeta, function () {
          var m = seasonMeta(d.season.answer);
          return '<p class="rc-answer">' + m.icon + " <b>" + m.label + "</b></p>" + monthBars(d);
        }));
      } else if (d.topMonth >= 0 && (d.months[d.topMonth] || 0) >= 2) {
        cards.push({
          id: "months", theme: "quiz",
          html: '<p class="rc-kicker">달마다</p><h2 class="rc-h"><b class="rc-num">' + (d.topMonth + 1) +
            "월</b>에 가장 활발했어요</h2>" + monthBars(d),
        });
      }
      if (d.catQuiz) {
        cards.push(quizCard("cat", d.catQuiz, "내가 가장 많이 이야기한<br>분야는?", function (id) {
          return { label: d.catLabel[id] || id };
        }, function () {
          return '<div class="rc-chips">' + d.topCats.slice(0, 3).map(function (c, i) {
            return '<span class="rc-chip' + (i ? "" : " first") + '">' + esc(c.label) + " · " + c.n + "</span>";
          }).join("") + "</div>";
        }));
      } else if (!light && d.topCats.length) {
        cards.push({
          id: "cats", theme: "quiz",
          html: '<p class="rc-kicker">마음이 간 자리</p><h2 class="rc-h">자주 머문 분야</h2>' +
            '<div class="rc-chips">' + d.topCats.slice(0, 3).map(function (c, i) {
              return '<span class="rc-chip' + (i ? "" : " first") + '">' + esc(c.label) + " · " + c.n + "</span>";
            }).join("") + "</div>",
        });
      }

      // ---- 내 한마디로 시작된 이야기 / 가장 길게 함께한 이야기 (기록이 많은 사람)
      if (!light) {
        var star = d.opened[0] || d.longest;
        if (star) {
          cards.push({
            id: "star", theme: "warm",
            html: d.opened.length
              ? '<p class="rc-kicker">내 한마디에서 시작됐어요</p>' +
                '<h2 class="rc-h"><b class="rc-num">' + d.opened.length + "개</b>의 이야기가<br>" +
                me + "님의 말로 시작됐어요</h2>" +
                '<p class="rc-small">그중 가장 길게 이어진 이야기</p>' +
                '<div class="rc-stories">' + storyRow(star, "star") + "</div>"
              : '<p class="rc-kicker">가장 길게 함께한 이야기</p>' +
                '<h2 class="rc-h">이 이야기에 가장 오래<br>머무셨어요</h2>' +
                '<div class="rc-stories">' + storyRow(star, "star") + "</div>",
          });
        }
      }

      // ---- 나눈 것
      var sh = d.shares;
      if (sh.total) {
        var parts = [[sh.links, "🔗", "링크"], [sh.photos, "📷", "사진"], [sh.videos, "🎬", "동영상"], [sh.files, "📎", "파일"]]
          .filter(function (p) { return p[0]; })
          .map(function (p) {
            return '<div class="rc-share"><span aria-hidden="true">' + p[1] + "</span><b>" + p[0] +
              "</b><small>" + p[2] + "</small></div>";
          }).join("");
        cards.push({
          id: "shares", theme: "warm",
          html: '<p class="rc-kicker">건넨 것들</p><h2 class="rc-h">말로만 하지 않고<br>나눠 주셨어요</h2>' +
            '<div class="rc-shares">' + parts + "</div>",
        });
      }

      if (!light) cards.push(bigCard);

      // ---- 올해의 한 줄
      var s = rs();
      if (s.line === undefined) s.line = readLine();
      cards.push({
        id: "line", theme: "cover",
        html: '<p class="rc-kicker">올해의 한 줄</p>' +
          '<h2 class="rc-h">올해 이 방은 나에게<br><span class="rc-blank">' + (s.line ? esc(s.line) : "&nbsp;") + "</span></h2>" +
          '<div class="rc-picks">' + LINE_CHOICES.map(function (c) {
            return '<button type="button" class="rc-pick' + (s.line === c ? " on" : "") +
              '" data-rc="line" data-val="' + esc(c) + '">' + esc(c) + "</button>";
          }).join("") + "</div>" +
          '<label class="rc-input"><span>직접 쓰기 (안 써도 괜찮아요)</span>' +
          '<input type="text" id="rcLine" maxlength="' + LINE_MAX + '" value="' + esc(s.line || "") +
          '" placeholder="예: 든든한 언덕이었다" autocomplete="off"></label>',
      });

      // ---- 마무리
      cards.push({
        id: "end", theme: "end",
        html: '<p class="rc-kicker">' + YEAR + "년, 고마웠어요</p>" +
          '<canvas id="rcCard" class="rc-canvas" width="1080" height="1350" aria-label="나의 ' + YEAR + ' 카드"></canvas>' +
          '<div class="rc-end-btns">' +
          '<button type="button" class="rc-btn primary" data-rc="save">이미지로 저장</button>' +
          (navigator.share ? '<button type="button" class="rc-btn" data-rc="share">보내기</button>' : "") +
          '<button type="button" class="rc-btn" data-rc="again">처음부터 다시 보기</button>' +
          '<button type="button" class="rc-btn ghost" data-view="summary">아카이브로 돌아가기</button>' +
          "</div>" +
          '<p class="rc-small">저장 이미지에는 내 대화명·숫자·한 줄만 들어가요.</p>',
      });
      return cards;
    }

    // ---------------------------------------------------------------- 저장 카드 그리기

    /** 저장 카드 — 화면과 같은 겨울밤 바탕에 금빛. 단톡방에 올려도 연말 행사 그림으로
     *  읽히게 한다. 별 자리는 고정이다(그릴 때마다 바뀌면 다시 저장한 그림이 달라진다). */
    function drawCard(d) {
      var cv = document.getElementById("rcCard");
      if (!cv || !cv.getContext) return;
      var g = cv.getContext("2d"), W = cv.width, H = cv.height;
      var GOLD = "#F4C76B", CORAL = "#DF8B6D", INK = "#FFF8EE", SOFT = "#D4C4B2";

      var bg = g.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, "#1A1411");
      bg.addColorStop(0.55, "#241B17");
      bg.addColorStop(1, "#17201A");
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      [[W * 0.86, H * 0.1, 520, "rgba(244,199,107,.22)"], [W * 0.1, H * 0.92, 560, "rgba(223,139,109,.20)"],
       [W * 0.5, H * 0.26, 420, "rgba(244,199,107,.10)"]].forEach(function (c) {
        var r = g.createRadialGradient(c[0], c[1], 0, c[0], c[1], c[2]);
        r.addColorStop(0, c[3]);
        r.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = r;
        g.fillRect(0, 0, W, H);
      });
      [[120, 160, 4, 1], [930, 220, 5, 0], [820, 520, 3, 1], [180, 760, 4, 0], [960, 980, 4, 1],
       [90, 1180, 3, 0], [640, 110, 3, 0], [300, 420, 2, 1], [990, 700, 3, 0], [520, 1290, 3, 1]]
        .forEach(function (p) {
          g.fillStyle = p[3] ? "rgba(244,199,107,.9)" : "rgba(255,248,238,.85)";
          g.shadowColor = p[3] ? "rgba(244,199,107,.9)" : "rgba(255,248,238,.8)";
          g.shadowBlur = 14;
          g.beginPath(); g.arc(p[0], p[1], p[2], 0, Math.PI * 2); g.fill();
        });
      g.shadowBlur = 0;
      // 금빛 테두리
      g.strokeStyle = "rgba(244,199,107,.45)";
      g.lineWidth = 4;
      roundRect(g, 28, 28, W - 56, H - 56, 44);
      g.stroke();

      var font = function (w, px) { return w + " " + px + "px 'Noto Sans KR', sans-serif"; };
      var glow = function (x0, x1) {
        var lg = g.createLinearGradient(x0, 0, x1, 0);
        lg.addColorStop(0, GOLD);
        lg.addColorStop(1, CORAL);
        return lg;
      };
      g.textAlign = "center";
      g.fillStyle = GOLD;
      g.font = font(800, 38);
      g.fillText("우리의 기록 · " + YEAR, W / 2, 160);
      g.fillStyle = INK;
      g.font = font(900, 92);
      g.shadowColor = "rgba(244,199,107,.35)";
      g.shadowBlur = 30;
      g.fillText(nameText(d).slice(0, 12) + "님의", W / 2, 300);
      g.fillStyle = glow(W / 2 - 200, W / 2 + 200);
      g.fillText(YEAR + "년", W / 2, 410);
      g.shadowBlur = 0;

      var rows = [];
      if (d.joinedCount) rows.push([String(d.joinedCount), "개의 이야기에 함께했어요"]);
      if (d.msgs) rows.push([String(d.msgs), "번 말을 건넸어요"]);
      if (d.shares.total) rows.push([String(d.shares.total), "개를 나눴어요"]);
      if (d.topCats[0]) rows.push(["", d.topCats[0].label + "에 자주 머물렀어요"]);
      if (!rows.length) rows.push(["", "올해의 이야기를 함께 돌아봤어요"]);
      var y = 570;
      rows.slice(0, 4).forEach(function (r) {
        g.fillStyle = "rgba(255,248,238,.07)";
        roundRect(g, 140, y - 70, W - 280, 110, 28);
        g.fill();
        g.strokeStyle = "rgba(248,224,186,.22)";
        g.lineWidth = 2;
        g.stroke();
        if (r[0]) {
          g.font = font(900, 58);
          g.textAlign = "right";
          g.fillStyle = glow(200, 330);
          g.fillText(r[0], 330, y + 6);
          g.font = font(600, 38);
          g.textAlign = "left";
          g.fillStyle = SOFT;
          g.fillText(r[1], 350, y + 2);
        } else {
          g.font = font(600, 38);
          g.textAlign = "center";
          g.fillStyle = SOFT;
          g.fillText(r[1], W / 2, y + 2);
        }
        y += 140;
      });
      g.textAlign = "center";
      var line = rs().line;
      if (line) {
        g.fillStyle = SOFT;
        g.font = font(600, 36);
        g.fillText("올해 이 방은 나에게", W / 2, 1160);
        g.fillStyle = glow(W / 2 - 300, W / 2 + 300);
        g.font = font(900, 56);
        g.shadowColor = "rgba(244,199,107,.4)";
        g.shadowBlur = 24;
        g.fillText("“" + line + "”", W / 2, 1240);
        g.shadowBlur = 0;
      } else {
        g.fillStyle = GOLD;
        g.font = font(700, 38);
        g.fillText("함께여서 고마웠어요 ✦", W / 2, 1210);
      }
    }

    function roundRect(g, x, y, w, h, r) {
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }

    function cardBlob(cb) {
      var cv = document.getElementById("rcCard");
      if (cv && cv.toBlob) cv.toBlob(cb, "image/png");
      else cb(null);
    }

    // ---------------------------------------------------------------- 그리기·누르기

    function load(done) {
      var s = rs();
      if (!state.session) { s.items = null; done(); return; }
      if (state.mine && state.mine.items) { s.items = state.mine.items; done(); return; }
      if (s.loading) return;
      s.loading = true;
      el.view.innerHTML = '<div class="rc-wrap"><p class="hint">나의 ' + YEAR + "년을 모으는 중…</p></div>";
      state.session.requests.loadMine().then(
        function (items) { s.loading = false; s.items = items || []; done(); },
        // 원문을 못 받아도 주제 참여만으로 보여 준다 — 리캡 전체를 막을 일은 아니다
        function () { s.loading = false; s.items = null; done(); }
      );
    }

    function previewPicker() {
      var ps = (ctx.data().STATS.participants || []).filter(function (p) { return !/^\(.*\)$/.test(p.nickname); });
      var cur = rs().previewName || "";
      return '<div class="rc-preview"><label>미리보기 — 누구 기준으로 볼까요? ' +
        '<select id="rcPreview"><option value="">(고르지 않음 — 방의 이야기만)</option>' +
        ps.map(function (p) {
          return '<option value="' + esc(p.nickname) + '"' + (p.nickname === cur ? " selected" : "") + ">" +
            esc(p.nickname) + " (" + p.message_count + ")</option>";
        }).join("") + "</select></label></div>";
    }

    function renderRecap() {
      if (!R) { el.view.innerHTML = '<p class="hint">리캡을 불러오지 못했습니다.</p>'; return; }
      var s = rs();
      if (state.session && !ctx.myNicknames().length) {
        el.view.innerHTML = '<p class="hint">이 화면은 대화방 표시명이 연결된 계정에서만 볼 수 있습니다.<br>' +
          "관리자에게 이름 연결을 요청해 주세요.</p>";
        return;
      }
      if (s.items === undefined) { load(renderRecap); return; }
      var D = ctx.data();
      s.data = R.build({
        names: myNames(), threads: D.THREADS, media: D.MEDIA, categories: D.CATS,
        items: s.items, year: YEAR,
      });
      s.cards = buildCards(s.data);
      if (s.idx >= s.cards.length) s.idx = s.cards.length - 1;
      if (s.idx < 0) s.idx = 0;
      paint();
      bindKeys();
    }

    function paint() {
      var s = rs();
      var c = s.cards[s.idx];
      var segs = s.cards.map(function (_, i) {
        return '<span class="rc-seg' + (i < s.idx ? " done" : i === s.idx ? " now" : "") + '"></span>';
      }).join("");
      var last = s.idx === s.cards.length - 1;
      el.view.innerHTML =
        '<div class="rc-wrap' + (state.session ? "" : " has-preview") + '">' +
        (state.session ? "" : previewPicker()) +
        '<section class="rc-stage" id="rcStage" aria-roledescription="카드 넘기기" aria-label="나의 ' + YEAR + '">' +
        '<div class="rc-top"><div class="rc-segs" aria-hidden="true">' + segs + "</div>" +
        '<button type="button" class="rc-close" data-view="summary" aria-label="리캡 닫기">✕</button></div>' +
        '<div class="rc-card rc-t-' + c.theme + '" id="rcCardBody" aria-live="polite">' + c.html + "</div>" +
        '<div class="rc-nav">' +
        '<button type="button" class="rc-navbtn" data-rc="prev"' + (s.idx ? "" : " disabled") + ">◀ 이전</button>" +
        '<span class="rc-count">' + (s.idx + 1) + " / " + s.cards.length + "</span>" +
        '<button type="button" class="rc-navbtn primary" data-rc="next"' + (last ? " disabled" : "") + ">다음 ▶</button>" +
        "</div></section></div>";
      bindStage();
      // 정답을 열면 아래에 붙는 설명이 카드 밖으로 밀려날 수 있다 — 보이게 내린다
      var rev = document.querySelector(".rc-reveal");
      if (rev && s.revealJust) { rev.scrollIntoView({ block: "nearest" }); }
      s.revealJust = false;
      if (c.id === "end") {
        var go = function () { drawCard(s.data); };
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(go); else go();
      }
    }

    function go(step) {
      var s = rs();
      var c = s.cards[s.idx];
      // 문제를 아직 안 풀었는데 '다음' 을 누르면 정답부터 보여 준다 — 그냥 넘기면
      // 문제 카드가 아무 일 없이 지나가 버린다.
      if (step > 0 && c.quiz && s.answers[c.quiz] === undefined) {
        s.answers[c.quiz] = null;
        s.revealJust = true;
        rebuild();
        return;
      }
      var n = s.idx + step;
      if (n < 0 || n >= s.cards.length) return;
      s.idx = n;
      s.month = -1;
      paint();
    }

    /** 카드 안 상태(정답 공개·펼침)가 바뀌면 같은 자리에서 다시 그린다. */
    function rebuild() {
      var s = rs();
      s.cards = buildCards(s.data);
      paint();
    }

    function bindStage() {
      var stage = document.getElementById("rcStage");
      if (!stage) return;
      stage.addEventListener("click", function (e) {
        var s = rs();
        if (e.target.closest("[data-view]")) return;          // 닫기·돌아가기는 app.js 가 맡는다
        var a = e.target.closest("[data-rc]");
        if (a) {
          if (a.disabled) return;
          var act = a.getAttribute("data-rc");
          if (act === "next") go(1);
          else if (act === "prev") go(-1);
          else if (act === "pick" || act === "skip") {
            var q = a.getAttribute("data-quiz");
            if (s.answers[q] === undefined) {
              s.answers[q] = act === "pick" ? a.getAttribute("data-val") : null;
              s.revealJust = true;
              rebuild();
            }
          } else if (act === "toggle") {
            var k = a.getAttribute("data-key");
            s.open[k] = !s.open[k];
            rebuild();
          } else if (act === "jump") {
            ctx.jumpToTimeline(a.getAttribute("data-id"));
          } else if (act === "month") {
            var m = parseInt(a.getAttribute("data-m"), 10);
            s.month = s.month === m ? -1 : m;
            rebuild();
          } else if (act === "line") {
            s.line = a.getAttribute("data-val");
            writeLine(s.line);
            rebuild();
          } else if (act === "save") {
            cardBlob(function (blob) {
              if (!blob) return;
              var url = URL.createObjectURL(blob);
              var link = document.createElement("a");
              link.href = url;
              link.download = "나의" + YEAR + ".png";
              document.body.appendChild(link);
              link.click();
              link.remove();
              setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
            });
          } else if (act === "share") {
            cardBlob(function (blob) {
              if (!blob) return;
              var file = new File([blob], "나의" + YEAR + ".png", { type: "image/png" });
              var data = { files: [file], title: "나의 " + YEAR };
              if (navigator.canShare && !navigator.canShare(data)) data = { title: "나의 " + YEAR };
              navigator.share(data).catch(function () { /* 사용자가 닫았다 */ });
            });
          } else if (act === "again") {
            s.idx = 0; s.answers = {}; s.open = {}; s.month = -1;
            paint();
          }
          return;
        }
        // 글자 입력·링크 등 다른 조작 요소는 넘기지 않는다
        if (e.target.closest("input, select, textarea, a, label, button, .rc-nav, .rc-top")) return;
        // 빈 곳을 누르면 넘긴다 — 왼쪽 3분의 1은 이전, 나머지는 다음
        var r = stage.getBoundingClientRect();
        go(e.clientX - r.left < r.width / 3 ? -1 : 1);
      });
      var input = document.getElementById("rcLine");
      if (input) {
        input.addEventListener("input", function () {
          var s = rs();
          s.line = input.value.slice(0, LINE_MAX);
          writeLine(s.line);
          var blank = stage.querySelector(".rc-blank");
          if (blank) blank.innerHTML = s.line ? esc(s.line) : "&nbsp;";
          Array.prototype.forEach.call(stage.querySelectorAll(".rc-pick"), function (b) {
            b.classList.toggle("on", b.getAttribute("data-val") === s.line);
          });
        });
      }
      var pick = document.getElementById("rcPreview");
      if (pick) {
        pick.addEventListener("change", function () {
          var s = rs();
          s.previewName = pick.value;
          s.idx = 0; s.answers = {}; s.open = {}; s.month = -1;
          renderRecap();
        });
      }
    }

    function bindKeys() {
      if (keyHandler) return;
      keyHandler = function (e) {
        if (state.view !== "recap") return;
        if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
        if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
      };
      document.addEventListener("keydown", keyHandler);
    }

    function destroy() {
      if (keyHandler) { document.removeEventListener("keydown", keyHandler); keyHandler = null; }
      // 다시 들어오면 처음 카드부터. 받아 둔 원문과 한 줄은 그대로 둔다.
      if (state.recap) {
        state.recap.idx = 0; state.recap.answers = {}; state.recap.open = {}; state.recap.month = -1;
      }
    }

    return { renderRecap: renderRecap, destroy: destroy };
  };
})();
