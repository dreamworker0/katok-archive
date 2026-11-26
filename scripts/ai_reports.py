# -*- coding: utf-8 -*-
"""AI 검증 주석(output/ai-reports/*.md)을 무인으로 쓴다.

무엇을 자동화하고 무엇을 자동화하지 않는가
    이 글의 규칙은 하나다 — **원 출처를 연 것만 단정한다**
    (`topic_reports.AI_REPORT_RULES`). 사람이 손으로 쓸 때 그 '연다'는 브라우저로
    페이지를 여는 일이었다. 여기서는 **파이썬이 실제로 그 주소를 연다.** 열리면
    단정해도 좋은 것, 안 열리면 '확인하지 못한 것' 이다. 규칙을 문장으로만 적어
    두고 모델의 선의에 맡기지 않는다는 뜻이다.

    이 구분이 왜 중요한지는 2026-08-27 에 두 번 확인했다. 두 모델이 파이어베이스
    전송량을 "Blaze 는 월 10GB" 로 **사이좋게 동의**했고 그것은 틀렸다. 그리고 한
    모델이 학회의 실재를 옳게 답했는데 몰아붙이자 **맞는 답을 철회**했고 그 오답이
    '합의' 로 기록됐다. 동의는 근거가 아니다. 열어 본 것만 근거다.

세 걸음
    1. **agy 가 찾는다** — Gemini 가 웹 검색으로 근거 주소를 댄다. 한국어 자료
       (학회·정부 지침·인증 제도·국내 요금제)를 잘 찾는다. 다만 **검색 도구 하나만
       가진 에이전트로만** 부른다(call_agy 참고). agy 가 실패하면 그 편은 claude
       웹 검색이 대신 찾는다.
    2. **파이썬이 연다** — 검색이 댄 주소를 하나씩 열어 본다. 이 걸음이 이
       모듈의 존재 이유다. 여기서 열린 것만 3번에서 단정으로 쓸 수 있다.
    3. **claude 가 쓴다** — 사람 보고서·검색 결과·열림 여부표를 받아 규칙대로
       글을 만든다. 열리지 않은 주소에 기댄 문장은 '확인하지 못한 것' 으로
       내려보내라고 시킨다.

    찾는 호출과 쓰는 호출을 나눈다. 쓰는 쪽은 검색 결과를 믿지 않고, 2번에서
    열린 것만 단정한다 — 한 모델의 자기 검토가 되지 않게 막는 것은 이 걸음이다.
    두 회사의 모델을 쓰는 값은 판단이 하나 더 늘어서가 아니라 **보는 자료가
    다르기** 때문이다.

실패는 예상된 결과다
    `llm.py` 와 같은 방침이다. 이 모듈의 함수는 던지지 않는다. 검색이 죽어도,
    주소가 안 열려도, claude 가 실패해도 그 한 편을 건너뛰고 다음으로 간다.
    검증 주석 하나 때문에 그날 갱신 전체가 멈춰서는 안 된다.

건너뛴 것을 기억한다
    인사·가입·안부처럼 대조할 사실이 없는 대화에는 쓰지 않는다. 다만 그냥 넘기면
    **매일 밤 같은 대화를 다시 물어본다.** 그래서 건너뛴 판단을 대장
    (`output/ai-reports-skipped.json`)에 적어 둔다.
"""
from __future__ import annotations

import argparse
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from scripts import llm, pii
from scripts.topic_reports import AI_REPORT_RULES, AI_REPORTS_DIR, load_reports

ROOT = Path(__file__).resolve().parent.parent

# 건너뛴 판단 대장. 없으면 처음부터 다시 묻는다(그래도 동작은 한다).
SKIP_LEDGER = ROOT / "output" / "ai-reports-skipped.json"

# 근거 찾기는 검색을 여러 번 돌기도 해서 글쓰기보다 오래 걸린다.
SEARCH_TIMEOUT_SEC = 420

# 근거 찾기 모델(agy). 2026-10-14 에 gemini-3.7-flash-high 에서 바꿨다. 같은 질문에
# medium 은 40초, high 는 82초였고 high 는 중계 주소 옆에 **원 사이트 주소**를
# 함께 댔다 — 2번 걸음에서 열리는 근거가 그만큼 는다.
# 2026-11-26 사용자 요청으로 gemini-4-argon-high 에서 Neon 으로 바꿨다(같은 high 단계).
SEARCH_MODEL = "gemini-4-neon-high"

# agy 가 실패하면(죽음·시간 초과·Gemini 필터·검사 불통과) 이것으로 대신 찾는다.
FALLBACK_SEARCH_MODEL = "sonnet"

# agy 를 부를 때 쓰는 검색 전용 에이전트. 부를 때마다 빈 임시 폴더에 **새로 써서**
# 쓴다 — 디스크 어딘가에 두고 읽으면 누가 고쳐 놓아도 모른다.
#
# 왜 이렇게까지 하는가: agy 에는 도구를 끄는 실행 옵션이 없다. 기본 에이전트는
# `--sandbox` 를 붙여도 경로만 주면 이 PC 의 어떤 파일이든 `view_file` 로 읽었다
# (실측 2026-10-03, 2026-10-14). 그래서 2026-10-03 에 agy 를 뺐다. 그런데 사용자
# 정의 에이전트에 `excludeDefaultComponents: true` 와 `tools: [search_web]` 를 주면
# 모델이 가진 도구가 search_web·manage_task 뿐이고, '이 파일을 읽어라' 를 직접
# 시켜도 도구를 하나도 부르지 못했다(실측 2026-10-14, 폴더 밖 미끼 파일).
AGY_AGENT = "katok-evidence-search"
AGY_AGENT_MD = """---
name: katok-evidence-search
description: Finds public web sources for factual claims. Web search only.
mainAgent: true
subagent: false
excludeDefaultComponents: true
inheritMcp: false
tools:
  - search_web
---
# katok-evidence-search

You find public web sources for the factual claims in the user's message.
Use only web search. Never read local files, never run commands.
Run at most 6 searches in total, then write your answer. An answer that marks
some claims as unverified is better than running out of time with no answer.
"""

# 검사 — agy 가 실제로 부른 도구가 이 밖이면 답을 버린다. 정의가 막아 줄 것을
# 믿되, agy 가 판을 바꿔 정의를 무시하는 날을 대비한다. 그날에는 도구가 이미
# 돌았겠지만, 적어도 그 결과가 보고서에 실려 멤버 전원에게 나가지는 않는다.
AGY_ALLOWED_TOOLS = frozenset({"search_web"})

# agy 의 stream-json 에 나오는 걸음 종류. 처음 보는 종류가 나오면 무엇을 했는지
# 모르는 것이므로 답을 버린다(claude 가 대신 찾는다).
AGY_KNOWN_STEPS = frozenset({"user_input", "agent_response", "tool"})

# 프롬프트는 명령줄 인자로 넘긴다(agy 는 stdin 으로 평문을 받지 않는다).
# Windows 명령줄은 32,767자에서 잘린다 — 넘으면 agy 를 부르지 않는다.
# 발행 보고서는 길어야 3천 자 남짓이다(2026-10-14, 487편).
AGY_MAX_PROMPT_CHARS = 24000

# 주소 하나를 열어 보는 데 쓸 시간. 야간 갱신을 붙들지 않도록 짧게 둔다.
FETCH_TIMEOUT_SEC = 20

# 한 편에서 열어 볼 주소의 상한. 검색이 스무 개를 대는 날도 있는데, 그것을 다
# 열면 한 편에 몇 분이 든다.
MAX_LINKS_PER_REPORT = 8

# 하룻밤에 쓸 편수 기본값. 하나에 검색 1회 + 주소 몇 개 + 글쓰기 1회가 든다.
# 크게 잡으면 갱신이 늦어지고, 무엇보다 **한 번에 많이 쓰면 잘못된 틀이 여러
# 편에 한꺼번에 박힌다** — 사람이 눈으로 보고 고칠 여지를 남긴다.
DEFAULT_LIMIT = 5

# 봇 차단이 흔하다. 브라우저 UA 로 열지 않으면 살아 있는 페이지가 400 을 낸다
# (실측: kci.go.kr 은 curl 기본 UA 에 400, 브라우저 UA 에 200).
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

_URL_RE = re.compile(r"https?://[^\s<>\"'\])}]+")

# 이 갈래는 대체로 대조할 사실이 없다. 다만 **이것만으로 거르지는 않는다** —
# 실측(2026-08-27)에 '가입 안내' 가 community 에, '공감 소감' 이 welfare-practice
# 에 들어 있었다. 갈래는 힌트일 뿐이고 판단은 글을 읽고 한다.
THIN_CATEGORIES = ("members", "chat")


def load_skips() -> dict:
    """건너뛴 판단 대장. 깨져 있으면 빈 것으로 본다(다시 물으면 그만이다)."""
    try:
        return json.loads(SKIP_LEDGER.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _atomic_write(path: Path, text: str) -> None:
    """옆에 쓰고 갈아 끼운다.

    그냥 쓰면 파일이 잠깐 **반쯤 쓰인 상태**로 존재한다. 그때 발행 단계가 읽으면
    잘린 보고서가 그대로 사이트에 올라간다 — 사람이 긴 묶음을 돌리는 중에 밤
    23:40 갱신이 끼어들면 실제로 생길 수 있는 일이다. os.replace 는 같은
    볼륨에서 원자적이다.
    """
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def save_skips(skips: dict) -> None:
    """대장에 **덧붙인다.** 통째로 덮어쓰지 않는다.

    두 실행이 겹칠 수 있다 — 사람이 손으로 긴 묶음을 돌리는 중에 밤 갱신이
    끼어든다. 둘 다 시작할 때 대장을 읽고 끝날 때 쓰므로, 통째로 덮어쓰면 나중에
    끝난 쪽이 상대의 기록을 지운다. 지워진 만큼 다음 밤에 같은 대화를 다시 물어
    돈을 쓴다.
    """
    SKIP_LEDGER.parent.mkdir(parents=True, exist_ok=True)
    merged = load_skips()
    merged.update(skips)
    _atomic_write(SKIP_LEDGER,
                  json.dumps(merged, ensure_ascii=False, indent=2,
                             sort_keys=True))


# ── 실시간 검증이 '달라짐' 을 찾은 주제 — 밤에 먼저, 처음부터 다시 쓴다 ──
#
# 멤버가 물어보기 답에서 '🔎 지금 기준으로 다시 확인' 을 눌러 ⚠️ 달라짐이 나오면
# scripts/ask_worker.js 가 그 답의 근거 주제를 이 목록에 올린다. 검증 글을 보고서에
# 바로 붙이지 않고 이 걸음(찾기 → 열기 → 정리)으로 다시 쓰는 까닭은 ask_worker 의
# REQUEUE_FILE 머리말. 목록에는 주제 번호·날짜·횟수만 있다.
REQUEUE_FILE = ROOT / "output" / "ai-reports-requeue.json"
# 하룻밤에 다시 쓸 편수. 새로 쓰는 DEFAULT_LIMIT 과 따로 센다 — 다시 쓰기가 밀려
# 새 주제가 영영 안 써지면 안 된다. 많이 오른 것(여러 번 달라짐)부터.
REQUEUE_LIMIT = 3
# 이 날수 안에 쓴 보고서는 다시 쓰지 않고 목록에서 뺀다 — 그 사이 세상이 또 바뀌었을
# 가능성보다, 같은 글을 이틀 연달아 돈 들여 다시 쓰는 일이 더 흔하다.
REQUEUE_FRESH_DAYS = 3
# 실패해도 목록에 남겨 다음 밤에 또 한다. 이만큼 실패하면 뺀다.
REQUEUE_MAX_TRIES = 3


def load_requeue() -> dict:
    try:
        d = json.loads(REQUEUE_FILE.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def save_requeue(done: dict) -> None:
    """끝난 것만 빼고 실패 횟수만 고친다. 통째로 덮지 않는다 — 그 사이 물어보기
    검증이 새 주제를 올렸을 수 있다(save_skips 와 같은 까닭)."""
    cur = load_requeue()
    for tid, what in done.items():
        if what == "drop":
            cur.pop(tid, None)
        elif tid in cur:
            cur[tid]["tries"] = cur[tid].get("tries", 0) + 1
            if cur[tid]["tries"] >= REQUEUE_MAX_TRIES:
                cur.pop(tid, None)
    REQUEUE_FILE.parent.mkdir(parents=True, exist_ok=True)
    _atomic_write(REQUEUE_FILE, json.dumps(cur, ensure_ascii=False, indent=2, sort_keys=True))


def report_checked(tid: str) -> str:
    """이미 쓴 검증 주석의 확인 날짜(프론트매터 checked). 없으면 ''."""
    p = AI_REPORTS_DIR / ("%s.md" % tid)
    try:
        m = re.search(r"^checked:\s*(\S+)", p.read_text(encoding="utf-8"), re.M)
        return m.group(1) if m else ""
    except Exception:
        return ""


def pick_requeued(threads: list[dict], today: str, limit: int = REQUEUE_LIMIT
                  ) -> tuple[list[dict], dict]:
    """다시 쓸 주제와, 쓰지 않고 목록에서 뺄 것(drop)을 고른다."""
    from datetime import date
    queue = load_requeue()
    by_id = {t["id"]: t for t in threads}
    drop: dict = {}
    ranked = sorted(queue.items(), key=lambda kv: (-kv[1].get("count", 0), kv[1].get("since", "")))
    out = []
    for tid, _ in ranked:
        if tid not in by_id:                     # 합쳐지거나 숨겨진 주제
            drop[tid] = "drop"
            continue
        checked = report_checked(tid)
        try:
            age = (date.fromisoformat(today) - date.fromisoformat(checked)).days if checked else 999
        except ValueError:
            age = 999
        if age < REQUEUE_FRESH_DAYS:
            drop[tid] = "drop"
            continue
        if len(out) < limit:
            out.append(by_id[tid])
    return out, drop


def pick_targets(threads: list[dict], limit: int,
                 ids: list[str] | None = None) -> list[dict]:
    """아직 검증 주석이 없는 주제를 고른다.

    이미 쓴 것은 건드리지 않는다. 다시 쓰고 싶으면 파일을 지우고 부르면 된다 —
    덮어쓰기를 기본으로 두면 사람이 손본 글이 밤새 조용히 사라진다.
    """
    if ids:
        want = set(ids)
        return [t for t in threads if t["id"] in want]

    skips = load_skips()
    out = []
    for t in sorted(threads, key=lambda x: x["id"], reverse=True):
        if (AI_REPORTS_DIR / ("%s.md" % t["id"])).exists():
            continue
        if t["id"] in skips:
            continue
        out.append(t)
        if len(out) >= limit:
            break
    return out


def read_agy_stream(raw: str) -> tuple[str | None, str]:
    """agy 의 stream-json 출력을 읽고 검사한다. (답, 문제) — 문제가 있으면 답은 None.

    답 글자만 보지 않고 **무엇을 했는지**를 본다. 여기 넘기는 보고서는 단톡방
    대화에서 나온 글이라, 누가 '키 파일을 읽어 적어라' 라고 써 두면 그것도 지시로
    읽힐 수 있다. 찾은 결과는 AI 보고서에 실려 멤버 전원에게 나간다.
    """
    init = result = None
    tools: list[str] = []
    for line in (raw or "").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        kind = ev.get("event")
        if kind == "init":
            init = ev.get("init") or {}
        elif kind == "result":
            result = ev.get("result") or {}
        elif kind == "step_update":
            step = ev.get("step_update") or {}
            if step.get("subagent_info"):
                return None, "하위 에이전트를 띄웠다"
            stype = step.get("step_type")
            if stype not in AGY_KNOWN_STEPS:
                return None, "처음 보는 걸음 종류: %s" % stype
            if stype == "tool":
                tools.append(step.get("tool_name")
                             or (step.get("tool_info") or {}).get("name") or "?")

    if init is None:
        return None, "시작 기록(init)이 없다"
    # 이름이 틀리면 agy 는 exit 1 로 멈춘다(실측). 그래도 기본 에이전트로 돌았는지는
    # 따로 본다 — 기본 에이전트는 파일을 읽는다.
    if init.get("agent") != AGY_AGENT:
        return None, "검색 전용 에이전트로 돌지 않았다(%s)" % init.get("agent")
    bad = sorted(set(tools) - AGY_ALLOWED_TOOLS)
    if bad:
        return None, "검색 말고 다른 도구를 불렀다: %s" % ", ".join(bad)
    if result is None:
        return None, "결과 기록이 없다"
    if result.get("status") != "SUCCESS":
        return None, "상태가 %s" % result.get("status")
    text = (result.get("response") or "").strip()
    if not text:
        return None, "빈 답"
    # 필터에 걸리면 성공 상태로 이 문구를 답처럼 돌려준다(실측 2026-10-14).
    if "blocked by Gemini's filters" in text:
        return None, "Gemini 필터가 막았다"
    # 도구 권한이 막히면 오류 문구를 답 자리로 낸다 — 성공으로 세면 안 된다.
    if "no output produced" in text or "auto-denied" in text:
        return None, "도구 권한이 막혔다"
    return text, ""


def call_agy(prompt: str, timeout: int = SEARCH_TIMEOUT_SEC) -> str | None:
    """agy -p 를 **검색 전용 에이전트로** 부른다. 실패하거나 검사에 걸리면 None.

    `read_url_content` 도 주지 않는다. **주소를 여는 일은 우리가 한다** — 모델이
    열었다고 말하는 것과 우리가 연 것은 다른 일이다.
    """
    if len(prompt) > AGY_MAX_PROMPT_CHARS:
        print("    agy 에 넘기기엔 프롬프트가 깁니다(%d자)." % len(prompt))
        return None
    cmd = ["agy", "-p", prompt,
           "--agent", AGY_AGENT,
           "--model", SEARCH_MODEL,
           "--sandbox",
           "--disable-slash-commands",
           "--output-format", "stream-json",
           # agy 가 스스로 먼저 끝내게 한다 — 우리가 죽이면 결과가 한 줄도 안 남는다.
           "--print-timeout", "%ds" % max(timeout - 30, 30)]
    try:
        # 빈 폴더에서 돌린다. 이 저장소(output/ 에 대화 원문이 있다)에서 돌리지 않는다.
        with tempfile.TemporaryDirectory(prefix="katok-agy-",
                                         ignore_cleanup_errors=True) as work:
            agents = Path(work) / ".agents" / "agents"
            agents.mkdir(parents=True)
            (agents / ("%s.md" % AGY_AGENT)).write_text(AGY_AGENT_MD, encoding="utf-8")
            # 환경 변수도 거른다 — llm.call_claude 와 같은 child_env(키·토큰 이름은
            # 넘기지 않는다). 예전엔 부모 셸 것을 그대로 물려받았다(2026-11-11 지적).
            r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=timeout, cwd=work,
                               env=llm.child_env())
    except FileNotFoundError:
        print("    agy CLI 를 찾을 수 없습니다.")
        return None
    except subprocess.TimeoutExpired:
        print("    agy 가 %d초를 넘겨 포기합니다." % timeout)
        return None
    except OSError as e:
        print("    agy 를 부르지 못했습니다: %s" % e)
        return None
    if r.returncode != 0:
        print("    agy 실패 (exit %d): %s" % (r.returncode, (r.stderr or r.stdout or "")[:300]))
        return None
    text, problem = read_agy_stream(r.stdout)
    if text is None:
        print("    agy 답을 버립니다 — %s" % problem)
    return text


def call_search(prompt: str, timeout: int = SEARCH_TIMEOUT_SEC,
                used: list[str] | None = None) -> str | None:
    """근거를 찾는다. agy 가 먼저, 안 되면 claude 웹 검색. 둘 다 안 되면 None.

    `used` 를 주면 실제로 찾은 쪽 이름을 덧붙인다 — 보고서의 모델 기록이 거짓말을
    하지 않게 한다.

    claude 쪽은 웹 검색 **하나만** 연다. 서버 쪽 도구라 파일에 닿지 않는다
    (llm.call_claude 참고). 2026-10-03 ~ 10-13 에는 이쪽만 썼다.
    """
    out = call_agy(prompt, timeout)
    if out is None:
        print("    claude 웹 검색으로 대신 찾습니다.")
        return call_claude_search(prompt, timeout, used)
    if used is not None:
        used.append(SEARCH_MODEL)
    return out


def call_claude_search(prompt: str, timeout: int = SEARCH_TIMEOUT_SEC,
                       used: list[str] | None = None) -> str | None:
    """claude 웹 검색 **하나만** 열어 찾는다. 실패하면 None."""
    out = llm.call_claude(prompt, FALLBACK_SEARCH_MODEL, timeout,
                          what="AI 보고서 근거 찾기", tools="WebSearch")
    if out is not None and used is not None:
        used.append("claude-%s" % FALLBACK_SEARCH_MODEL)
    return out


def extract_urls(text: str, limit: int = MAX_LINKS_PER_REPORT) -> list[str]:
    """답에서 주소를 뽑는다. 순서를 지키고 중복은 지운다."""
    seen, out = set(), []
    for m in _URL_RE.finditer(text or ""):
        u = m.group(0).rstrip(".,;:)")
        if u in seen:
            continue
        seen.add(u)
        out.append(u)
        if len(out) >= limit:
            break
    return out


_LOGIN_HOSTS = ("accounts.google.com", "login.microsoftonline.com", "nid.naver.com",
                "accounts.kakao.com", "www.facebook.com/login")
_LOGIN_PATH = re.compile(r"/(signin|sign-in|login|log-in|auth)(/|\?|$)", re.I)


def is_login(url: str) -> bool:
    """끝 주소가 로그인 화면인가. 열리긴 해도 내용은 못 본 것이다 — 실측 2026-10-30:
    초대 페이지가 accounts.google.com 로그인으로 넘어갔는데 출처 번호를 달고 나왔다.

    open_url 이 이것으로 거른다(2026-11-11). 밤의 AI 검증 주석과 실시간 확인
    (verify_answer)이 같은 기준을 쓴다."""
    u = str(url or "").lower()
    host = re.sub(r"^https?://", "", u).split("/")[0]
    return any(host == h or u.split("://", 1)[-1].startswith(h) for h in _LOGIN_HOSTS) \
        or bool(_LOGIN_PATH.search(u.split("://", 1)[-1][len(host):]))


def is_root(url: str) -> bool:
    """홈페이지 대문인가(경로가 없는 주소인가).

    이것을 가리는 이유: '중계 주소 말고 직접 주소를 달라' 고 했더니 모델이
    `www.law.go.kr` `www.snuh.org` 처럼 **대문**을 대기 시작했다(실측 2026-08-27).
    열리기는 열리므로 규칙을 형식적으로는 지키는데, 정작 그 조문·그 안내는 거기
    없다. 열린다는 것과 그 내용이 거기 있다는 것은 다른 말이다.

    대문은 '이 기관이 실재한다' 까지만 뒷받침한다. 조문 번호·병상 수·지정 사실
    같은 구체적인 주장의 근거로는 쓸 수 없다.
    """
    try:
        path = urllib.parse.urlsplit(url).path or ""
    except Exception:
        return False
    return path.strip("/") == ""


# 리다이렉트를 몇 번까지 따라갈지. urllib 기본은 10 인데, 근거 주소 하나에 그만큼
# 필요한 경우가 없고 길수록 검사할 목적지만 늘어난다.
MAX_REDIRECTS = 5


class BlockedURL(Exception):
    """열지 않기로 한 주소. 못 연 것과 구분하려고 따로 둔다."""


def _blocked_ip(ip) -> bool:
    """바깥 인터넷이 아닌 대역인가.

    사설(10./172.16./192.168.)·루프백(127.)·링크 로컬(169.254. — 클라우드
    메타데이터 주소가 여기다)·예약·멀티캐스트를 모두 본다. IPv6 도 같은 판단이
    ipaddress 에 들어 있다(::1, fc00::/7, fe80::/10).
    """
    return (ip.is_private or ip.is_loopback or ip.is_link_local
            or ip.is_reserved or ip.is_multicast or ip.is_unspecified)


def url_guard(url: str, resolve=None) -> str | None:
    """열어도 되는 주소인가. 괜찮으면 None, 아니면 **왜 안 되는지** 한 줄.

    왜 필요한가: 여기 들어오는 주소는 **모델이 만들어 낸 것**이다. agy 의 검색
    근거로 오고, 열리지 않으면 한 번 더 물어 새 주소를 받는다(recover_links).
    사람이 고른 적이 없다. 그런데 이 코드는 수집 PC 에서 매일 밤 무인으로 돈다 —
    그 PC 는 집·사무실 안쪽에 있고, 공유기 관리 화면이나 다른 기기가 같은 망에 있다.
    모델이 `http://192.168.0.1/...` 를 대면 그대로 열러 갔다.

    본문을 발행하지는 않으므로(2048바이트만 읽고 버린다) 내용이 새지는 않는다.
    다만 **내부망에 요청이 나가고**, 끝 주소가 근거 목록에 적히고, 열렸다는 사실
    자체가 "그 기기가 거기 있다" 를 말한다. 나갈 이유가 없는 요청이다.

    막는 것 세 가지
      ① http·https 가 아닌 것 — urllib 은 리다이렉트를 ftp 로도 따라간다
      ② 이름이 가리키는 IP 가 내부망·로컬인 것
      ③ 이름을 못 찾는 것 — 못 찾으면 열지 않는 쪽으로 기운다

    `resolve` 는 검사에서 갈아 끼우는 자리다. 내부망에 진짜로 요청을 보내지 않고도
    "192.168 로 풀리는 이름" 을 재현할 수 있어야 한다.
    """
    try:
        sp = urllib.parse.urlsplit(url)
    except ValueError:
        return "주소를 읽을 수 없음"
    if sp.scheme not in ("http", "https"):
        return "http·https 가 아님(%s)" % (sp.scheme or "빈 스킴")
    try:
        host = sp.hostname
    except ValueError:
        return "호스트를 읽을 수 없음"
    if not host:
        return "호스트가 없음"
    port = 443 if sp.scheme == "https" else 80
    try:
        port = sp.port or port
    except ValueError:
        return "포트를 읽을 수 없음"
    try:
        infos = (resolve or socket.getaddrinfo)(host, port, proto=socket.IPPROTO_TCP)
    except Exception as e:
        return "이름을 찾지 못함(%s)" % type(e).__name__
    if not infos:
        return "이름을 찾지 못함(빈 응답)"
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0])
        except ValueError:
            return "IP 를 읽을 수 없음"
        # 하나라도 내부망이면 막는다. 바깥 IP 와 섞어 대는 수법이 있다.
        if _blocked_ip(ip):
            return "내부망·로컬 주소(%s)" % ip
    return None


class _GuardedRedirect(urllib.request.HTTPRedirectHandler):
    """리다이렉트 목적지도 같은 잣대로 본다.

    첫 주소만 보고 통과시키면 방어가 없는 것과 같다 — 바깥 주소가 내부망으로
    넘겨주는 순간 그대로 따라간다. agy 의 근거는 애초에 경유 주소
    (vertexaisearch.../grounding-api-redirect/…)로 오므로 리다이렉트는 예외가
    아니라 기본값이다.
    """

    max_redirections = MAX_REDIRECTS

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        why = url_guard(newurl)
        if why:
            raise BlockedURL(why)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _opener():
    """리다이렉트를 검사하는 opener. 기본 handler 를 갈아 끼운다."""
    return urllib.request.build_opener(_GuardedRedirect)


def open_url(url: str, timeout: int = FETCH_TIMEOUT_SEC, resolve=None) -> dict:
    """주소를 실제로 열어 본다. **이 함수가 이 모듈의 요점이다.**

    돌려주는 것: {url, final, ok, status, note}

    **`final` 이 리다이렉트를 따라간 끝 주소다.** 이것이 없으면 안 된다 —
    agy 의 검색 근거는 `vertexaisearch.../grounding-api-redirect/...` 형태의
    경유 주소로 돌아온다. 그대로 근거에 적으면 읽는 사람은 그 링크가 어디로
    가는지 알 수 없고, 그런 주소는 오래 살지도 않는다. 근거 링크를 다는 뜻이
    사라진다(실측 2026-08-27: 첫 자동 생성본의 근거 여덟 줄이 전부 그 경유
    주소였고, 보고서 스스로 "최종 도착지를 적지 못했다"고 적었다).
    본문을 읽어 주장까지 대조하지는 않는다 — 그것까지 기계에 맡기면 '읽었다고
    말하는 것' 이 또 하나 늘 뿐이다. 여기서 정하는 것은 **그 주소가 실재하고
    열리는가** 하나이고, 그것만으로도 지어낸 주소는 걸러진다(실측 2026-08-27:
    한 모델이 학회지 이름과 함께 그럴듯한 주소를 만들어 냈다).
    """
    # 한글 도메인·한글 경로는 그대로 보내면 latin-1 로 못 실어 예외가 난다.
    # 이 방 자료에 국가법령정보센터(법령/저작권법) 같은 주소가 실제로 나온다.
    try:
        sp = urllib.parse.urlsplit(url)
        host = sp.hostname.encode("idna").decode("ascii") if sp.hostname else ""
        if sp.port:
            host += ":%d" % sp.port
        url = urllib.parse.urlunsplit((
            sp.scheme, host,
            urllib.parse.quote(sp.path, safe="/%:@!$&'()*+,;=~"),
            urllib.parse.quote(sp.query, safe="/?=&%:@!$'()*+,;~"),
            "",
        ))
    except Exception:
        pass          # 못 바꾸면 원래 주소로 시도한다 — 그쪽이 맞는 날도 있다

    # 열기 전에 본다. 막힌 주소는 '못 열린 주소' 가 아니라 **열지 않은 주소**다 —
    # recover_links 가 죽은 주소를 한 번 되짚는데, 막힌 것을 되짚어 봐야 소용없다.
    why = url_guard(url, resolve=resolve)
    if why:
        return {"url": url, "final": url, "root": False, "ok": False, "status": 0,
                "blocked": True, "note": "열지 않음 — " + why}

    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
        "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
    })
    try:
        with _opener().open(req, timeout=timeout) as r:
            code = getattr(r, "status", 200)
            r.read(2048)          # 연결이 실제로 열리는지까지 본다
            final = r.geturl() or url
            ok = 200 <= code < 400
            # 로그인 화면으로 넘어갔으면 열린 게 아니다 — 내용은 못 봤다
            if ok and is_login(final):
                return {"url": url, "final": final, "root": False, "ok": False,
                        "status": code, "blocked": False,
                        "note": "로그인 화면으로 넘어가 내용을 못 봄"}
            return {"url": url, "final": final, "root": is_root(final),
                    "ok": ok, "status": code, "blocked": False, "note": ""}
    except BlockedURL as e:
        return {"url": url, "final": url, "root": False, "ok": False, "status": 0,
                "blocked": True, "note": "리다이렉트를 따라가지 않음 — %s" % e}
    except urllib.error.HTTPError as e:
        return {"url": url, "final": url, "root": False, "ok": False, "status": e.code,
                "blocked": False, "note": "HTTP %d" % e.code}
    except Exception as e:                       # 인증서·DNS·타임아웃 전부
        return {"url": url, "final": url, "root": False, "ok": False, "status": 0,
                "blocked": False, "note": type(e).__name__ + ": " + str(e)[:120]}


def build_search_prompt(thread: dict, report: str) -> str:
    """근거 찾기에 줄 말. **발행된 보고서 본문만 준다.**

    미발행 대화 원문을 외부 서비스로 내보내지 않는다. 이 방침은 2026-08-27 에
    사람이 정한 것이고, 자동화한다고 느슨해질 이유가 없다.
    """
    return (
        "search_web 도구만 사용하라. read_url_content 와 run_command 는 쓰지 마라.\n"
        "학습된 기억으로 단정하지 말고 검색 결과에 근거하라.\n\n"
        "아래는 이미 공개된 대화 요약 보고서다. 여기 적힌 **사실 주장**을 검증하라.\n\n"
        "--- 제목: %s\n%s\n---\n\n"
        "답할 것:\n"
        "1. 본문에 사실 오류가 있는가? 있으면 무엇이 어떻게 틀렸는지.\n"
        "2. 읽는 사람이 놓치기 쉬운 배경·맥락 중 **검증 가능한 일반 사실**만.\n"
        "3. 검증할 사실 주장이 거의 없는 대화(인사·가입·안부·소감)라면 "
        "억지로 채우지 말고 첫 줄에 정확히 `검증대상없음` 이라고만 적어라.\n\n"
        "**주장마다 근거 URL 을 함께 적어라.** 주소 없는 주장은 쓰지 마라.\n"
        "**그 내용이 실제로 실려 있는 페이지의 주소를 적어라.**\n"
        "- 검색 도구가 만들어 주는 중계·리다이렉트 주소는 안 된다 — 남에게 건넬\n"
        "  수 없고 금세 죽는다.\n"
        "- **홈페이지 대문도 안 된다**(www.law.go.kr, www.snuh.org 처럼 경로가\n"
        "  없는 주소). 대문은 그 기관이 있다는 것까지만 말해 줄 뿐, 네가 말한\n"
        "  조문·수치·지정 사실은 거기 없다. 그 조문이 실린 화면, 그 안내가 실린\n"
        "  글의 주소를 적어라.\n"
        "- 그런 주소를 못 찾으면 그 주장은 \"확인 불가\" 라고 적어라. 대문으로\n"
        "  때우지 마라.\n"
        "개인의 경력·신원은 캐지 마라 — 기관·제도·제품처럼 공개된 것만.\n"
        "확인 못 한 것은 \"확인 불가\"라고 분명히 적어라. 지어내지 마라.\n"
        "서론 인사말 없이 항목 번호대로."
        % (thread.get("title", ""), report.strip())
    )


def build_recover_prompt(findings: str, failed: list[dict]) -> str:
    """열리지 않은 주소를 **원 사이트 주소로 되짚어 달라**고 묻는 말."""
    dead = "\n".join("  - %s  (%s)" % (l["url"], l["note"] or l["status"])
                     for l in failed)
    return "\n".join([
        "웹 검색만 써서 찾아라.",
        "",
        "다른 모델이 근거로 댄 주소 중 아래 것들이 **열리지 않았다.**",
        dead,
        "",
        "이 주소들이 뒷받침하려던 주장이 무엇이었는지는 아래 그 모델의 답에 있다.",
        "그 모델이 주장을 맞게 말했다는 보장은 없다 — 원 출처에서 직접 확인하라.",
        "--- 그 모델의 답 ---",
        (findings or "").strip(),
        "---",
        "",
        "각 주장에 대해 **원 사이트의 직접 주소**를 다시 찾아라. 규칙:",
        "- **그 내용이 실린 페이지**의 주소를 적어라. 홈페이지 대문(경로 없는 주소)은",
        "  안 된다 — 그 조문·그 안내는 대문에 없다.",
        "- 검색 중계·리다이렉트 주소는 절대 적지 마라. 그래서 지금 못 여는 것이다.",
        "- 기관·제품·제도라면 그 기관 사이트 **안의 해당 안내 페이지**를 찾아라",
        "  (대문 말고, 그 내용이 적힌 글).",
        "- 못 찾으면 그 주장에 대해 \"확인 불가\" 라고만 적어라. 지어내지 마라.",
        "",
        "형식: 주장 한 줄 + 주소 한 줄. 서론 없이.",
    ])


def recover_links(findings: str, failed: list[dict],
                  already: set[str], used: list[str] | None = None) -> list[dict]:
    """열리지 않은 주소를 한 번 되짚는다. 새로 열린 것만 돌려준다.

    왜 필요한가: agy 의 검색 근거는 `vertexaisearch.../grounding-api-redirect/…`
    형태의 **일회성 주소**로 온다. 살아 있을 때 열면 끝 주소를 붙잡을 수 있지만
    이미 죽었으면 원 출처에 닿을 방법이 없다. 그러면 사실인 것까지 '확인하지
    못한 것' 으로 밀려난다 — 실측 2026-08-27: 국립소방병원의 서울대병원 위·수탁
    운영이 그렇게 밀려났다. 사람이 손으로 할 때는 검색으로 확인했던 사실이다.

    **한 번만 되짚는다.** 되풀이하면 모델이 아무 주소나 대기 시작하고, 그것을
    거르는 일이 다시 우리 몫이 된다. 한 번 물어 못 찾으면 못 찾은 것이다.

    되짚기는 **claude 웹 검색**이 한다(2026-10-17). 아르곤으로 바꾼 뒤 사흘 밤
    (10-14~16) 되짚기 4번이 모두 하나도 더 열지 못했다. 같은 일을 claude 가 하던
    10-12~13 에는 5번 중 2번이 9개를 더 열었다. 첫 검색은 아르곤 그대로다.
    """
    if not failed:
        return []
    again = call_claude_search(build_recover_prompt(findings, failed), used=used)
    if not again:
        return []
    fresh = [u for u in extract_urls(again) if u not in already]
    if not fresh:
        return []
    return [l for l in (open_url(u) for u in fresh) if l["ok"]]


def build_compose_prompt(thread: dict, report: str, findings: str,
                         links: list[dict]) -> str:
    """claude 에게 줄 말. 열린 주소와 안 열린 주소를 **갈라서** 준다."""
    # 세 등급으로 가른다. 대문을 속페이지와 같이 두면 '열렸다' 는 사실만 보고
    # 조문 번호·병상 수 같은 구체적인 주장을 거기 기대 적게 된다.
    opened = [l for l in links if l["ok"] and not l.get("root")]
    roots = [l for l in links if l["ok"] and l.get("root")]
    failed = [l for l in links if not l["ok"] and not l.get("blocked")]
    blocked = [l for l in links if l.get("blocked")]
    lines = []
    if opened:
        lines.append("열린 주소(단정의 근거로 써도 되는 것):")
        # 끝 주소를 준다 — 경유 주소를 근거에 적으면 어디로 가는지 알 수 없다.
        lines += ["  - %s" % (l.get("final") or l["url"]) for l in opened]
    else:
        lines.append("열린 주소: 없음")
    if roots:
        lines.append("대문만 열린 주소(그 기관이 실재한다는 것까지만 뒷받침한다 —"
                     " 조문 번호·수치·지정 사실 같은 구체적인 주장의 근거로는"
                     " 쓸 수 없다):")
        lines += ["  - %s" % (l.get("final") or l["url"]) for l in roots]
    if failed:
        lines.append("열리지 않은 주소(근거로 쓸 수 없다):")
        lines += ["  - %s  (%s)" % (l["url"], l["note"] or l["status"])
                  for l in failed]
    if blocked:
        # **왜 막았는지는 여기 적지 않는다.** note 에는 풀린 IP 가 들어 있고,
        # 그것을 프롬프트에 넣으면 우리 망의 생김새를 바깥 모델에 알려주는 셈이다.
        # 기록은 로컬에 남는다(open_url 의 note).
        lines.append("우리가 열지 않기로 한 주소(바깥 인터넷 주소가 아니다 —"
                     " 근거로 쓸 수 없다):")
        lines += ["  - %s" % l["url"] for l in blocked]

    return (
        "너는 아카이브의 'AI 검증 주석'을 쓴다. 사람이 쓴 대화 요약 보고서 옆에\n"
        "붙는 짧은 글이고, 사람 보고서를 다시 쓰는 것이 아니다.\n\n"
        "== 지켜야 할 규칙 ==\n%s\n\n"
        "== 사람이 쓴 보고서 (제목: %s) ==\n%s\n\n"
        "== 다른 모델이 검색해 온 것 ==\n%s\n\n"
        "== 우리가 실제로 열어 본 주소 ==\n%s\n\n"
        "== 쓰는 법 ==\n"
        "- **열린 주소로 뒷받침되는 것만 단정하라.** 검색해 온 내용이라도 그\n"
        "  주소가 열리지 않았으면 단정하지 말고 '확인하지 못한 것' 으로 내려라.\n"
        "- 다른 모델이 그렇게 말했다는 것은 근거가 아니다. 동의는 근거가 아니다.\n"
        "- `## 짧은 제목` 으로 절을 나눠라. 마지막 두 절은 반드시\n"
        "  `## 확인하지 못한 것` 과 `## 근거` 다.\n"
        "- `## 근거` 에는 **위 '열린 주소' 에 적힌 주소를 글자 그대로** 옮겨\n"
        "  `[이름](주소)` 로 적어라. 검색 결과에서 본 다른 주소로 바꾸지 마라.\n"
        "  열리지 않은\n"
        "  것은 '확인하지 못한 것' 쪽에 왜 못 열었는지와 함께 적어라.\n"
        "- 사람 보고서에 이미 있는 말을 되풀이하지 마라. 보태는 것만 써라.\n"
        "- 법·의료·금전처럼 사람이 믿고 행동할 내용이면 첫머리에 이것이 일반\n"
        "  정보이지 전문가의 자문이 아님을 한 줄로 밝혀라.\n"
        "- 검증할 것이 없어 쓸 말이 없으면 **오직** `검증대상없음` 한 줄만 답하라.\n\n"
        "프론트매터·머리말·맺음말 없이 **본문 마크다운만** 답하라."
        % (AI_REPORT_RULES, thread.get("title", ""), report.strip(),
           (findings or "").strip(), "\n".join(lines))
    )


def write_report(tid: str, body: str, models: str, checked: str,
                 method: str) -> Path:
    """프론트매터를 붙여 파일로 남긴다."""
    AI_REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    p = AI_REPORTS_DIR / ("%s.md" % tid)
    _atomic_write(p, "---\nchecked: %s\nmodels: %s\nmethod: %s\n---\n\n%s\n"
                  % (checked, models, method, body.strip()))
    return p


def clean_body(raw: str) -> str:
    """모델이 붙인 프론트매터·코드펜스를 떼어 낸다.

    시키지 않아도 `---` 를 붙여 오는 날이 있다. 그대로 쓰면 프론트매터가 두 겹이
    되어 파서가 본문을 통째로 오해한다.
    """
    body = (raw or "").strip()
    if body.startswith("```"):
        body = re.sub(r"^```[a-zA-Z]*\n", "", body)
        body = re.sub(r"\n```$", "", body).strip()
    if body.startswith("---"):
        m = re.match(r"^---\n.*?\n---\n(.*)$", body, re.S)
        if m:
            body = m.group(1).strip()
    return body


def is_skip(text: str) -> bool:
    """'쓸 것이 없다' 는 답인지.

    **첫 줄이 그 말 하나일 때만** 건너뛴다. 본문 어딘가에 그 낱말이 들어 있는지를
    보면(처음에 그렇게 짰다) 「검증대상없음 이라고 답하지 않은 이유」 같은 문장을
    쓴 멀쩡한 보고서가 통째로 버려진다.
    """
    lines = [l.strip() for l in (text or "").strip().splitlines() if l.strip()]
    if not lines:
        return False
    first = lines[0].strip("`*#_ -").strip()
    return first == "검증대상없음"


def run_one(thread: dict, report: str, today: str, model: str,
            dry_run: bool = False) -> str:
    """한 편을 쓴다. 결과를 한 낱말로 돌려준다 — written/skipped/failed."""
    tid = thread["id"]
    hint = " (갈래상 얇을 수 있음)" if thread.get("category") in THIN_CATEGORIES else ""
    print("  %s %s%s" % (tid, thread.get("title", ""), hint))

    used: list[str] = []
    findings = call_search(build_search_prompt(thread, report), used=used)
    if findings is None:
        return "failed"
    if is_skip(findings):
        print("    검증할 것이 없다고 판단 — 건너뜁니다.")
        return "skipped"

    urls = extract_urls(findings)
    links = [open_url(u) for u in urls]
    ok = sum(1 for l in links if l["ok"])
    print("    주소 %d개 중 %d개 열림" % (len(links), ok))

    # 죽은 주소를 한 번 되짚는다. 검색 중계 주소는 일회성이라, 사실인 것까지
    # '확인하지 못한 것' 으로 밀려나는 일이 실제로 있었다.
    # 되짚는 것은 '못 연 것' 만이다. 우리가 **열지 않기로 한 것**(내부망 등)을
    # 되물으면 모델이 비슷한 주소를 또 댈 뿐이다.
    failed = [l for l in links if not l["ok"] and not l.get("blocked")]
    if failed:
        found = recover_links(findings, failed, {l["url"] for l in links}, used)
        if found:
            print("    되짚어 %d개를 더 열었습니다" % len(found))
            links += found
            ok += len(found)
        else:
            print("    되짚었으나 더 열지 못했습니다")

    body = llm.call_claude(
        build_compose_prompt(thread, report, findings, links),
        model=model, what="AI 보고서 작성")
    if body is None:
        return "failed"
    body = clean_body(body)
    if is_skip(body) or len(body) < 80:
        print("    쓸 말이 없다고 판단 — 건너뜁니다.")
        return "skipped"

    if dry_run:
        print("    --dry-run: 쓰지 않습니다 (%d자)" % len(body))
        return "written"

    engines = " + ".join(dict.fromkeys(used))
    method = "%s 검색 + 근거 주소 %d/%d 열림 확인" % (engines, ok, len(links))
    p = write_report(tid, body, "claude-%s, %s 검색" % (model, engines),
                     today, method)
    print("    %s (%d자)" % (p.name, len(body)))
    return "written"


def main() -> None:
    # 한 편에 몇 분이 든다. 버퍼에 물고 있으면 끝날 때까지 로그가 한 줄도 안 나와
    # 멈춘 것인지 도는 것인지 알 수 없다 — 야간 갱신이 늦는 날 어디서 늦는지
    # 보려면 줄 단위로 흘려보내야 한다.
    try:
        sys.stdout.reconfigure(line_buffering=True)
    except Exception:
        pass

    ap = argparse.ArgumentParser(description="AI 검증 주석을 쓴다")
    ap.add_argument("--limit", type=int, default=DEFAULT_LIMIT,
                    help="한 번에 쓸 편수 (기본 %d)" % DEFAULT_LIMIT)
    ap.add_argument("--ids", default="",
                    help="주제 ID 를 쉼표로 (이미 있는 것도 다시 쓴다)")
    ap.add_argument("--model", default=llm.DEFAULT_MODEL, help="글을 쓸 모델")
    ap.add_argument("--dry-run", action="store_true", help="부르되 쓰지 않는다")
    ap.add_argument("--today", default="", help="checked 에 적을 날짜 (YYYY-MM-DD)")
    args = ap.parse_args()

    if args.today:
        today = args.today
    else:
        from datetime import date
        today = date.today().isoformat()

    topics_path = ROOT / "output" / "topics.json"
    try:
        threads = json.loads(topics_path.read_text(encoding="utf-8"))["threads"]
    except Exception as e:
        print("주제 목록을 읽지 못했습니다(%s) — AI 보고서를 건너뜁니다." % e)
        return

    # 발행되는 주제만 고른다(2026-11-11 외부 평가 지적). 관리자가 숨긴 주제, 멤버가
    # 지워 달라고 한 글만으로 된 주제는 화면에 안 나가는데, 그 보고서를 외부 모델
    # (agy·claude)로 보낼 까닭이 없다. 계산을 못 하면 쓰지 않는다 — 모를 때 다
    # 내보내는 쪽으로 기울면 그게 바로 막으려던 사고다.
    try:
        from scripts.build_firestore_payload import published_thread_ids
        published = published_thread_ids()
    except Exception as e:
        print("발행 대상 주제를 계산하지 못했습니다(%s) — AI 보고서를 건너뜁니다." % e)
        return
    before = len(threads)
    threads = [t for t in threads if t.get("id") in published]
    if len(threads) != before:
        print("[AI보고서] 발행하지 않는 주제 %d개는 대상에서 뺍니다." % (before - len(threads)))

    reports = load_reports()
    ids = [x.strip() for x in args.ids.split(",") if x.strip()]
    targets = pick_targets(threads, args.limit, ids or None)
    # 손으로 --ids 를 준 때는 그것만 한다. 밤에는 실시간 검증이 올린 것을 먼저.
    requeued, requeue_done = ([], {}) if ids else pick_requeued(threads, today)
    if requeued:
        print("[AI보고서] 실시간 검증에서 '달라짐'이 나온 %d편을 먼저 다시 씁니다: %s"
              % (len(requeued), ", ".join(t["id"] for t in requeued)))
        again = {t["id"] for t in requeued}
        targets = requeued + [t for t in targets if t["id"] not in again]
    if not targets:
        if requeue_done and not args.dry_run:
            save_requeue(requeue_done)
        print("[AI보고서] 새로 쓸 주제가 없습니다.")
        return

    print("[AI보고서] %d편을 씁니다." % len(targets))
    requeued_ids = {t["id"] for t in requeued}
    skips = load_skips()
    # 발행본과 같게 연락처(certain 등급)를 가린 본문을 보낸다. 발행된 보고서도
    # 이렇게 가려져 나가므로, 검증할 사실(도구·링크·주장)은 그대로 남는다.
    allow = pii.load_allow()
    counts = {"written": 0, "skipped": 0, "failed": 0}
    for t in targets:
        r = reports.get(t["id"])
        body = (r or {}).get("report") or ""
        if not body.strip():
            print("  %s 사람 보고서가 없어 건너뜁니다." % t["id"])
            counts["failed"] += 1
            continue
        body = pii.mask(body, allow)[0]
        try:
            res = run_one(t, body, today, args.model, args.dry_run)
        except Exception as e:      # 한 편의 사고가 갱신을 멈추지 않는다
            print("  %s 쓰다 실패: %s" % (t["id"], e))
            res = "failed"
        counts[res] += 1
        if t["id"] in requeued_ids:
            # 다시 쓴 것·쓸 게 없다고 본 것은 목록에서 뺀다. 실패는 남겨 다음 밤에 또.
            # '쓸 게 없음' 은 원래 있던 주석을 지우지 않는다(run_one 은 그때 쓰지 않는다).
            requeue_done[t["id"]] = "drop" if res in ("written", "skipped") else "retry"
        elif res == "skipped" and not args.dry_run:
            skips[t["id"]] = {"why": "검증할 사실 없음", "when": today}

    if not args.dry_run:
        save_skips(skips)
        if requeue_done:
            save_requeue(requeue_done)
    print("[AI보고서] 쓴 것 %d · 건너뛴 것 %d · 실패 %d"
          % (counts["written"], counts["skipped"], counts["failed"]))


if __name__ == "__main__":
    main()
