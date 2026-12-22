/* 화면(index.html)과 음악(music.py)이 함께 읽는 박자표.
 * music.py 는 "window.TIMELINE =" 뒤의 JSON 을 그대로 읽으므로 이 파일은 순수 JSON 문법만 쓴다
 * (주석은 이 머리말에만, 끝 쉼표 금지).
 * 단위: 마디(bar). 105 BPM, 4/4 → 한 마디 2.2857초. */
window.TIMELINE = {
  "bpm": 105,
  "fps": 30,
  "width": 1920,
  "height": 1080,
  "endBar": 27.5,
  "scenes": [
    { "id": "hook",     "from": 0,  "to": 3 },
    { "id": "flow",     "from": 3,  "to": 5 },
    { "id": "logo",     "from": 5,  "to": 7 },
    { "id": "sort",     "from": 7,  "to": 9 },
    { "id": "features", "from": 9,  "to": 17 },
    { "id": "rawtext",  "from": 17, "to": 19 },
    { "id": "mine",     "from": 19, "to": 21 },
    { "id": "montage",  "from": 21, "to": 23 },
    { "id": "quote",    "from": 23, "to": 25 },
    { "id": "outro",    "from": 25, "to": 27.5 }
  ],
  "sfx": [
    { "bar": 0.0,   "type": "bubbles", "until": 3.0 },
    { "bar": 1.0,   "type": "typing",  "chars": 12, "cps": 14 },
    { "bar": 2.0,   "type": "typing",  "chars": 9,  "cps": 14 },
    { "bar": 3.0,   "type": "typing",  "chars": 8,  "cps": 12 },
    { "bar": 4.0,   "type": "typing",  "chars": 7,  "cps": 12 },
    { "bar": 4.0,   "type": "paper" },
    { "bar": 4.75,  "type": "riser",   "until": 5.0 },
    { "bar": 5.0,   "type": "hit" },
    { "bar": 7.0,   "type": "whoosh" },
    { "bar": 7.5,   "type": "paper" },
    { "bar": 9.0,   "type": "whoosh" },
    { "bar": 10.0,  "type": "click" },
    { "bar": 11.0,  "type": "whoosh" },
    { "bar": 12.0,  "type": "ding" },
    { "bar": 13.0,  "type": "whoosh" },
    { "bar": 15.0,  "type": "whoosh" },
    { "bar": 15.15, "type": "typing",  "chars": 6,  "cps": 10 },
    { "bar": 16.25, "type": "click" },
    { "bar": 17.0,  "type": "whoosh" },
    { "bar": 19.0,  "type": "whoosh" },
    { "bar": 19.75, "type": "click" },
    { "bar": 20.25, "type": "click" },
    { "bar": 20.5,  "type": "ding" },
    { "bar": 20.5,  "type": "riser",   "until": 21.0 },
    { "bar": 21.0,  "type": "hit" },
    { "bar": 23.0,  "type": "whoosh" },
    { "bar": 25.0,  "type": "chime" }
  ]
}
