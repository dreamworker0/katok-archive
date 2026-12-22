# 카톡 아카이브 — AI 작업 지침

무엇을 만드는지는 [README.md](README.md), 밤 갱신은 [docs/AUTOMATION.md](docs/AUTOMATION.md),
배포·멤버 관리는 [docs/DEPLOY.md](docs/DEPLOY.md), 보고서 쓰는 법은
[docs/REPORT-RULES.md](docs/REPORT-RULES.md) 에 있다. 여기에는 **어기면 사고가 나는 것**만 적는다.

## 이 저장소는 공개다

- 실명·연락처·대화 내용을 코드, 검사 자료, 주석, 커밋 메시지에 적지 않는다. 검사 자료는 지어낸다.
- 커밋 전에 `python -m unittest tests.test_repo_is_publishable` 를 통과시킨다. 훅이 자동으로
  돌린다(새로 받은 곳에서는 `git config core.hooksPath .githooks` 를 한 번).
- 키와 비밀번호는 `%USERPROFILE%\.katok-archive` 에만 둔다. `config/pii_allow.json` 과
  `config/image_pii_allow.json` 은 사용자가 시킬 때만 고친다.

## 여러 세션이 같은 폴더를 쓴다

- 내가 만들지 않은 미커밋 수정은 건드리지 않고, 커밋에도 섞지 않는다.
- 배포는 저장소가 아니라 작업 폴더를 올린다. **배포했으면 커밋까지 끝낸다.**
  배포되는 자리에 커밋 안 된 것이 있으면 `scripts/deploy_guard.py` 가 멈춘다.

## 배포와 적재

- `firebase` 는 PATH 에 없다: `./node_modules/.bin/firebase`. 호스팅은 두 사이트에 함께 올라간다.
- 배포는 사용자에게 묻고 한다. 발행본 적재(`scripts/upload_firestore.js`)는 테스트를
  통과했으면 묻지 않고 해도 된다.
- 밤 23:40 갱신은 전체 테스트를 관문으로 쓴다. 깨진 테스트를 남기면 그날 발행이 멈춘다.
- `refresh_watcher.js` 와 거기 얹힌 것(`ask_worker` · `claim_alert` · `approval_mail` ·
  `missed_run`)을 고치면 예약 작업 '카톡아카이브-갱신감시' 를 다시 시작해야 반영된다.
  갱신이나 AI 답변이 도는 중에는 하지 않는다.
- 알림을 시험할 때는 먼저 `KATOK_NOTIFY_WEBHOOK=nope` 를 걸어 실제 채널로 나가지 않게 한다.

## 사용자가 정한 것 — 바꾸려면 먼저 묻는다

- AI 질문·검증에 **횟수 한도를 걸지 않는다** (`ASK_LIMITS` · `VERIFY_LIMITS` = false).
- 공유 링크 미리보기에는 **주제 제목만** 내보낸다. 요약·사진·파일 이름은 안 된다.
- 대화 원문은 발행하지 않는다. 본인 글만 본인에게 보인다.

## 화면을 고쳤으면

만든 경로만 보지 말고 관련된 모든 화면을 PC 폭과 휴대폰 폭(375px)에서 확인한다.
사용자에게 보이는 글은 모두 한국어로 쓴다.
