# Quest House

진짜 문제집처럼 풀 수 있는 웹 PWA. 빌드 과정 없는 순수 HTML/CSS/JS 입니다.

## 실행

    python3 -m http.server 4173

브라우저에서 http://localhost:4173 을 엽니다. 폰/태블릿에 설치하려면 HTTPS 주소에 올려야 합니다
(GitHub Pages, Netlify, Cloudflare Pages 등에 폴더 그대로 업로드).

## 기능

- 책장, 차례, 2단 시험지(좁은 화면은 1단)
- 연필·형광펜·지우개·되돌리기, 애플펜슬 감지 시 손가락은 스크롤
- OMR 답안지, 타이머/일시정지, 별표
- 빨간 동그라미·빗금 채점, 점수, 해설
- 오답노트와 다시 풀기
- 텍스트로 나만의 문제집 만들기
- 오프라인 동작, 기록은 이 기기(IndexedDB)에만 저장

## 파일

`sw.js` 의 FILES 목록은 파일을 추가할 때 함께 갱신하세요. 테스트: `node --test test/`
