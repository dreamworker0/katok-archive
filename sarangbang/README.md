# 우리의 사랑방 (3D 디오라마)

회원들이 캐릭터로 모여 이야기하는 화면이다. 주소는 `/sarangbang/`, 로그인한 회원만 볼 수 있다.

- **이 폴더와 `web/sarangbang/` 은 공개된다.** 이름·말풍선 글을 여기 적지 않는다.
- 사람과 이야기는 `output/sarangbang.json` (이 PC 에만 있다)에 둔다. 발행할 때
  `build_firestore_payload.sarangbang_payload` 가 지금 명단에 있는 사람만 골라
  `meta/sarangbang` 문서로 올린다. 글 공개를 끈 사람은 사랑방에서도 빠진다.
- 말풍선은 나눈 주제로 새로 쓴 글이다. 실제 발언을 옮기지 않는다.
- 사람 카드의 주제를 누르면 `/timeline?q=` 로 찾는다. 이름 그대로 찾아 잘 안 나오는 주제는
  자료 파일의 `search` 에 `{"주제": "찾을 말"}` 로 적는다. 빈 글자면 누를 수 없는 주제가 된다.
- 새로 들어온 사람은 저절로 생기지 않는다. `world.js` 의 `SPOTS` 에 자리를 만들고
  자료 파일에 그 자리 번호(`seat`)로 사람을 더한다.

코드를 고쳤으면 `npm ci` 뒤 `npm run build` 로 `web/sarangbang/app.js` 를 다시 묶는다.
`?still=1` 을 붙이면 멈춘 화면으로 열려 장면을 확인하기 좋다(`window.dio`).
