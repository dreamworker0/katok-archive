// 문지기 — 로그인한 회원인지 보고, 사람과 이야기를 받아 사랑방을 연다.
// 자료는 meta/sarangbang 문서 한 장이고 firestore.rules 가 회원에게만 내준다.
import { start } from './main.js';

const load = document.getElementById('load');
function stop(text, link) {
  load.textContent = text;
  if (link) { const a = document.createElement('a'); a.href = '/'; a.textContent = link; load.append(document.createElement('br'), a); }
}
let opened = false;
if (!window.firebase || !window.FIREBASE_CONFIG) stop('연결하지 못했습니다. 잠시 뒤 다시 열어 주세요.', '우리의 기록으로 가기');
else {
  firebase.initializeApp(window.FIREBASE_CONFIG);
  firebase.auth().onAuthStateChanged((user) => {
    if (opened) { if (!user) location.replace('/'); return; }   // 다른 탭에서 로그아웃했다
    if (!user) { stop('사랑방은 로그인한 회원만 들어올 수 있어요.', '로그인하러 가기'); return; }
    opened = true; load.textContent = '사랑방 불을 켜는 중입니다…';
    firebase.firestore().collection('meta').doc('sarangbang').get().then((d) => {
      if (!d.exists) { stop('사랑방을 아직 준비하고 있어요.', '우리의 기록으로 가기'); return; }
      // 문구가 먼저 그려지도록 한 박자 쉬고 연다 — 만드는 동안 화면이 잠깐 멈춘다.
      requestAnimationFrame(() => setTimeout(() => {
        try { start(d.data()); } catch (e) { console.error(e); stop('이 기기에서는 3D 화면을 열지 못했습니다.', '우리의 기록으로 가기'); }
      }, 30));
    }, (e) => {
      console.warn(e);
      stop(e.code === 'permission-denied' ? '회원 승인이 끝난 뒤에 들어올 수 있어요.' : '사랑방 이야기를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.', '우리의 기록으로 가기');
    });
  });
}
