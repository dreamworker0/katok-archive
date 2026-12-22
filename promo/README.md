# 소개 영상 (멤버용, 약 63초)

멤버에게 「우리의 기록」을 소개하는 모션그래픽 영상을 **코드로** 만든다.
OpenAI 「Build and share apps in Codex」 영상의 문법(괄호로 감싼 낱말이 타자처럼 바뀜, 글자 카드와
앱 화면 시연의 교차, 몽타주에서 로고로)을 빌리고, 색·글꼴·그림은 웹앱(`web/`)의 것을 그대로 쓴다.

```
node promo/render.mjs                    # 전체 → out/우리의기록_소개영상.mp4 (music.wav 가 있으면 합본)
node promo/render.mjs --stills 13.5,33   # 그 초의 정지 화면 → out/stills/
node promo/render.mjs --from 20 --to 30  # 구간만 (확인용, 소리 없음)
python promo/music.py                    # 임시 음악·효과음 → out/music.wav
```

설치할 것은 없다 — Node 내장 WebSocket 으로 크롬을 직접 부리고 ffmpeg 로 묶는다.
크롬 경로가 다르면 `CHROME` 환경변수로 준다.

## 파일

| 파일 | 하는 일 |
|---|---|
| `timeline.js` | 박자표. 105 BPM, 장면별 마디, 효과음 위치. 화면과 음악이 **같이** 읽는다 |
| `index.html` | 1920×1080 무대와 장면 마크업·스타일 |
| `scenes.js` | `seek(t)` — t초의 화면을 처음부터 다시 그린다. CSS 애니메이션은 쓰지 않는다 |
| `render.mjs` | 프레임마다 seek → 캡처 → ffmpeg |
| `music.py` | numpy 로 합성한 임시 음악(마림바·전자피아노·패드·드럼)과 효과음 |

브라우저 미리보기: `.claude/launch.json` 의 `promo-preview` (스페이스 재생/정지, ←→ 한 마디).

## 고칠 때

- **문구**: `scenes.js` 의 `kin(...)` 호출과 `CAPS`. `["낱말", true, true]` 가 「괄호 + 강조색」이다.
- **숫자**(3,748개의 기록 · 51명, 분류별 건수): `renderMontage`, `GROUPS`. 2026-10-08 발행본 기준.
- **장면 길이**: `timeline.js` 의 마디. 장면 안의 시각도 `B(마디)` 로 적혀 있어 같이 움직인다.
  효과음 위치(`sfx`)는 손으로 맞춰야 한다.
- **음악 교체**: 음원 라이브러리 곡을 `out/music.wav` 로 두고 `render.mjs` 를 돌리면 된다.
  105 BPM 곡이면 컷이 박자에 맞는다.

## 지킬 것

화면 속 데이터는 **전부 지어낸 것**이다. 저장소가 공개라서 사람 이름은 넣지 않았고(관계망의 사람
노드도 이름 없음), 대화 예시도 실제 대화에서 가져오지 않았다. 실제 화면을 캡처해 넣고 싶어도
발행본에는 멤버 이름과 대화가 있으니 그대로 쓰지 말 것.
