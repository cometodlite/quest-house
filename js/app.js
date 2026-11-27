import { BOOKS } from './books.js';
import { isChoice, isCorrect, answerText, parseBook, formatTime, CIRCLED } from './core.js';
import * as store from './store.js';
import { attachInk } from './ink.js';

const app = document.getElementById('app');
const PER_PAGE = 4;
let customBooks = [];
let notes = {};     // 오답노트: "bookId/unitId/qid" -> { bookId, unitId, qid, count }
let mastered = {};  // 한 번이라도 맞힌 문제
let settings = { finger: true };
let leave = null;   // 현재 화면 정리 함수
let token = 0;

/* ---------- 도우미 ---------- */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

const save = (key, value) => store.set(key, value).catch(() => toast('저장하지 못했어요. 저장 공간을 확인해 주세요.'));
const allBooks = () => [...BOOKS, ...customBooks];
const findBook = (id) => allBooks().find((b) => b.id === id);
const sheetKey = (bookId, unitId) => `sheet:${bookId}:${unitId}`;
const qKey = (bookId, unitId, qid) => `${bookId}/${unitId}/${qid}`;
const emptySheet = () => ({ answers: {}, ink: {}, flags: {}, elapsed: 0, page: 0, graded: false });
const go = (hash) => { location.hash = hash; };

function topbar(title, back, ...right) {
  return h('header', { class: 'topbar' },
    back ? h('a', { class: 'btn ghost', href: back, 'aria-label': '뒤로' }, '‹') : h('span', { class: 'logo' }, '🏠'),
    h('h1', {}, title),
    h('div', { class: 'actions' }, ...right));
}

/* ---------- 홈: 책장 ---------- */
function homeView() {
  const solved = Object.keys(mastered).length;
  const level = Math.floor(solved / 10) + 1;
  const rooms = ['오두막', '작은 집', '이층집', '서재가 있는 집', '저택', '성'];
  const noteCount = Object.keys(notes).length;

  app.replaceChildren(
    topbar('Quest House', null, h('a', { class: 'btn', href: '#/new' }, '+ 문제집')),
    h('div', { class: 'wrap' },
      h('section', { class: 'house' },
        h('div', {},
          h('p', { class: 'muted' }, `Lv.${level}`),
          h('h2', {}, rooms[Math.min(level, rooms.length) - 1]),
          h('p', { class: 'muted' }, `맞힌 문제 ${solved}개 · 다음 레벨까지 ${10 - (solved % 10)}개`),
          h('progress', { max: 10, value: solved % 10, 'aria-label': '다음 레벨 진행도' })),
        h('a', { class: 'notes-card', href: '#/notes' }, h('strong', {}, String(noteCount)), h('span', {}, '오답노트'))),
      h('h2', { class: 'section-title' }, '내 책장'),
      h('div', { class: 'shelf' }, allBooks().map((b) =>
        h('a', { class: 'cover', href: `#/book/${encodeURIComponent(b.id)}`, style: `--c:${b.color}` },
          h('span', { class: 'subject' }, b.subject),
          h('strong', {}, b.title),
          h('span', { class: 'count' }, `${b.units.reduce((n, u) => n + u.questions.length, 0)}문항`))))));
}

/* ---------- 문제집 목차 ---------- */
async function bookView(book, mine) {
  const sheets = await Promise.all(book.units.map((u) => store.get(sheetKey(book.id, u.id))));
  if (mine !== token) return;
  const custom = customBooks.includes(book);

  app.replaceChildren(
    topbar(book.title, '#/'),
    h('div', { class: 'wrap narrow' },
      h('div', { class: 'toc paper', style: `--c:${book.color}` },
        h('p', { class: 'subject' }, book.subject),
        h('h2', {}, '차 례'),
        h('ol', {}, book.units.map((u, i) => {
          const s = sheets[i];
          let status = `${u.questions.length}문항`;
          if (s?.graded) status = `${s.score}/${u.questions.length} 맞음`;
          else if (s) status = `푸는 중 ${Object.values(s.answers).filter((v) => v !== '').length}/${u.questions.length}`;
          return h('li', {}, h('a', { href: `#/solve/${encodeURIComponent(book.id)}/${encodeURIComponent(u.id)}` },
            h('span', {}, u.title), h('i', {}), h('em', { class: s?.graded ? 'done' : '' }, status)));
        }))),
      custom && h('button', {
        class: 'btn danger',
        onclick: async () => {
          if (!confirm(`'${book.title}' 문제집과 풀이 기록을 삭제할까요?`)) return;
          customBooks = customBooks.filter((b) => b !== book);
          await save('books', customBooks);
          await Promise.all(book.units.map((u) => store.del(sheetKey(book.id, u.id))));
          for (const [k, n] of Object.entries(notes)) if (n.bookId === book.id) delete notes[k];
          await save('notes', notes);
          go('#/');
        },
      }, '이 문제집 삭제')));
}

/* ---------- 풀이 화면 ---------- */
// items: [{ key, bookId, unitId, q }]
async function solveView({ title, back, items, storageKey }, mine) {
  const sheet = storageKey ? await store.get(storageKey, emptySheet()) : emptySheet();
  if (mine !== token) return;

  let tool = 'hand';
  let paused = false;
  let inks = [];
  let undo = [];
  let saveTimer = null;
  let observer = null;
  const pageCount = Math.ceil(items.length / PER_PAGE);
  sheet.page = Math.min(sheet.page, pageCount - 1);

  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (storageKey) save(storageKey, sheet);
  };
  const touch = () => { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 400); };

  const timerEl = h('button', { class: 'btn ghost timer', title: '일시정지', onclick: () => setPaused(!paused) });
  const stage = h('div', { class: 'stage' });
  const omr = h('aside', { class: 'omr', hidden: true });
  const pager = h('div', { class: 'pager' });
  const toolbar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': '필기 도구' });
  const cover = h('div', { class: 'pause', hidden: true },
    h('p', {}, '잠시 멈춤'), h('button', { class: 'btn primary', onclick: () => setPaused(false) }, '계속 풀기'));

  const showTime = () => { timerEl.textContent = `${paused ? '▶' : '⏱'} ${formatTime(sheet.elapsed)}`; };
  function setPaused(v) {
    if (sheet.graded) return;
    paused = v;
    cover.hidden = !v;
    stage.classList.toggle('blurred', v);
    if (v) omr.hidden = true;
    showTime();
  }
  const tick = setInterval(() => {
    if (paused || sheet.graded || document.hidden) return;
    sheet.elapsed += 1;
    showTime();
    if (sheet.elapsed % 5 === 0) persist();
  }, 1000);

  function setAnswer(i, value) {
    if (sheet.graded) return;
    sheet.answers[items[i].key] = value;
    touch();
    syncAnswer(i);
  }
  function syncAnswer(i) {
    const value = sheet.answers[items[i].key] ?? '';
    for (const el of app.querySelectorAll(`[data-i="${i}"]`)) {
      if (el.tagName === 'INPUT') { if (el.value !== String(value)) el.value = value; }
      else {
        const on = Number(el.dataset.n) === Number(value);
        el.classList.toggle('picked', on);
        el.setAttribute('aria-pressed', on);
      }
    }
    renderPager();
  }

  function choiceButtons(i, labels, cls) {
    const { key, q } = items[i];
    return q.choices.map((text, n) => h('button', {
      class: `${cls}${Number(sheet.answers[key]) === n + 1 ? ' picked' : ''}${sheet.graded && q.answer === n + 1 ? ' right' : ''}`,
      'data-i': i, 'data-n': n + 1, 'aria-pressed': String(Number(sheet.answers[key]) === n + 1), disabled: sheet.graded,
      onclick: () => setAnswer(i, Number(sheet.answers[key]) === n + 1 ? '' : n + 1),
    }, h('span', { class: 'num' }, CIRCLED[n]), labels ? h('span', {}, text) : null));
  }

  const shortInput = (i) => h('input', {
    type: 'text', 'data-i': i, value: sheet.answers[items[i].key] ?? '', disabled: sheet.graded,
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': `${i + 1}번 답`,
    oninput: (e) => setAnswer(i, e.target.value),
  });

  function flagButton(i) {
    const { key } = items[i];
    return h('button', {
      class: `flag${sheet.flags[key] ? ' on' : ''}`, 'data-flag': i, title: '헷갈리는 문제 표시', 'aria-label': `${i + 1}번 별표`,
      onclick: () => {
        sheet.flags[key] = !sheet.flags[key];
        app.querySelectorAll(`[data-flag="${i}"]`).forEach((el) => el.classList.toggle('on', sheet.flags[key]));
        touch();
      },
    }, '★');
  }

  function questionBlock(i) {
    const { key, q } = items[i];
    const ok = sheet.graded && isCorrect(q, sheet.answers[key]);
    const box = h('article', { class: 'q' },
      h('div', { class: 'q-head' },
        h('span', { class: 'q-no' }, String(i + 1).padStart(2, '0'),
          sheet.graded && h('span', { class: `mark ${ok ? 'ok' : 'no'}`, 'aria-label': ok ? '정답' : '오답' })),
        h('p', {}, q.q),
        flagButton(i)),
      q.passage && h('div', { class: 'passage' }, q.passage),
      isChoice(q)
        ? h('div', { class: 'choices' }, choiceButtons(i, true, 'choice'))
        : h('label', { class: 'short' }, h('span', {}, '답'), shortInput(i)),
      sheet.graded && h('div', { class: 'explain' },
        h('b', {}, `정답 ${answerText(q)}`), q.explain ? h('p', {}, q.explain) : null));
    return box;
  }

  function renderPage() {
    observer?.disconnect();
    const start = sheet.page * PER_PAGE;
    const indexes = items.slice(start, start + PER_PAGE).map((_, n) => start + n);
    const blocks = indexes.map(questionBlock);
    const page = h('div', { class: 'page paper' },
      h('div', { class: 'page-head' }, h('b', {}, title), h('span', {}, '이름 ____________')),
      h('div', { class: 'grid' }, blocks),
      sheet.graded && sheet.page === 0 && h('div', { class: 'stamp' }, h('b', {}, String(sheet.score)), h('span', {}, `/ ${items.length}`)),
      h('div', { class: 'page-no' }, `- ${sheet.page + 1} -`));
    const holder = h('div', { class: 'holder' }, page);
    stage.replaceChildren(holder);

    inks = blocks.map((box, n) => {
      const { key } = items[indexes[n]];
      return attachInk(box, {
        getTool: () => tool,
        allowTouch: () => settings.finger,
        onPen: () => { if (settings.finger) { settings.finger = false; save('settings', settings); renderTools(); } },
        getStrokes: () => sheet.ink[key] || [],
        setStrokes: (next, prev) => {
          if (prev) undo.push({ key, strokes: prev });
          sheet.ink[key] = next;
          touch();
        },
        onTap: (x, y) => {
          const target = document.elementsFromPoint(x, y).find((el) => box.contains(el) && el.matches('button, input, label.short'));
          if (!target || target.disabled) return false;
          if (target.matches('button')) target.click();
          else (target.matches('input') ? target : target.querySelector('input')).focus();
          return true;
        },
      });
    });

    let last = '';
    const fit = () => {
      const avail = stage.clientWidth - 16;
      page.classList.toggle('single', avail < 640);
      const scale = Math.min(1.25, avail / page.offsetWidth);
      const size = [scale, page.offsetWidth, page.offsetHeight, ...blocks.map((b) => b.offsetHeight)].join();
      if (size === last || !avail) return;
      last = size;
      page.style.transform = `scale(${scale})`;
      holder.style.width = `${page.offsetWidth * scale}px`;
      holder.style.height = `${page.offsetHeight * scale}px`;
      inks.forEach((ink) => ink.resize(scale));
    };
    observer = new ResizeObserver(fit);
    observer.observe(stage);
    observer.observe(page);
    fit();
  }

  function turnTo(p) {
    if (p < 0 || p >= pageCount) return;
    sheet.page = p;
    undo = [];
    renderPage();
    renderPager();
    window.scrollTo(0, 0);
    touch();
  }

  const answered = () => items.filter((it) => (sheet.answers[it.key] ?? '') !== '').length;

  function renderPager() {
    pager.replaceChildren(
      h('button', { class: 'btn', disabled: sheet.page === 0, onclick: () => turnTo(sheet.page - 1) }, '‹ 이전'),
      h('span', {}, `${sheet.page + 1} / ${pageCount}쪽 · ${answered()}/${items.length} 풀이`),
      sheet.page < pageCount - 1
        ? h('button', { class: 'btn', onclick: () => turnTo(sheet.page + 1) }, '다음 ›')
        : sheet.graded
          ? h('button', { class: 'btn', onclick: retry }, '다시 풀기')
          : h('button', { class: 'btn primary', onclick: grade }, '채점하기'));
  }

  function setTool(t) {
    tool = t;
    renderTools();
  }
  function renderTools() {
    stage.dataset.tool = tool;
    stage.classList.toggle('finger', settings.finger);
    const btn = (id, label, text) => h('button', {
      class: tool === id ? 'on' : '', 'aria-pressed': String(tool === id), title: label, onclick: () => setTool(id),
    }, h('span', {}, text), h('small', {}, label));
    toolbar.replaceChildren(
      btn('hand', '선택', '👆'), btn('pen', '연필', '✏️'), btn('hl', '형광펜', '🖍️'), btn('erase', '지우개', '🧽'),
      h('button', {
        title: '되돌리기',
        onclick: () => {
          const last = undo.pop();
          if (!last) return toast('되돌릴 필기가 없어요.');
          sheet.ink[last.key] = last.strokes;
          inks.forEach((ink) => ink.redraw());
          touch();
        },
      }, h('span', {}, '↩️'), h('small', {}, '되돌리기')),
      h('button', {
        class: settings.finger ? 'on' : '', 'aria-pressed': String(settings.finger), title: '손가락으로 필기',
        onclick: () => { settings.finger = !settings.finger; save('settings', settings); renderTools(); },
      }, h('span', {}, '☝️'), h('small', {}, '손필기')));
  }

  function renderOmr() {
    omr.replaceChildren(
      h('div', { class: 'omr-head' }, h('b', {}, '답안지'),
        h('button', { class: 'btn ghost', 'aria-label': '답안지 닫기', onclick: () => { omr.hidden = true; } }, '✕')),
      h('ol', {}, items.map(({ key, q }, i) => h('li', {
        class: sheet.graded ? (isCorrect(q, sheet.answers[key]) ? 'ok' : 'no') : '',
      },
        h('button', { class: 'jump', onclick: () => { omr.hidden = true; turnTo(Math.floor(i / PER_PAGE)); } }, String(i + 1)),
        isChoice(q) ? h('div', { class: 'bubbles' }, choiceButtons(i, false, 'bubble')) : shortInput(i),
        flagButton(i)))),
      !sheet.graded && h('button', { class: 'btn primary block', onclick: grade }, '채점하기'));
  }

  async function grade() {
    const blank = items.length - answered();
    if (!confirm(blank ? `안 푼 문제가 ${blank}개 있어요. 채점할까요?` : '채점할까요?')) return;
    let score = 0;
    for (const { key, bookId, unitId, q } of items) {
      const id = qKey(bookId, unitId, q.id);
      if (isCorrect(q, sheet.answers[key])) {
        score += 1;
        mastered[id] = true;
        // 오답노트 복습에서 맞히면 노트에서 제거
        if (!storageKey) delete notes[id];
      } else {
        notes[id] = { bookId, unitId, qid: q.id, count: (notes[id]?.count || 0) + 1 };
      }
    }
    sheet.graded = true;
    sheet.score = score;
    setPaused(false);
    omr.hidden = true;
    persist();
    await Promise.all([save('notes', notes), save('mastered', mastered)]);
    if (mine !== token) return;
    turnTo(0);
    toast(score === items.length ? '💯 전부 맞았어요!' : `${items.length}문제 중 ${score}문제 맞았어요.`);
  }

  function retry() {
    if (!confirm('답과 필기를 모두 지우고 다시 풀까요?')) return;
    for (const k of Object.keys(sheet)) delete sheet[k];
    Object.assign(sheet, emptySheet());
    showTime();
    persist();
    turnTo(0);
  }

  const onKey = (e) => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'ArrowLeft') turnTo(sheet.page - 1);
    if (e.key === 'ArrowRight') turnTo(sheet.page + 1);
  };
  const onHide = () => { if (document.hidden) persist(); };
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onHide);
  leave = () => {
    clearInterval(tick);
    observer?.disconnect();
    persist();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
  };

  app.replaceChildren(
    topbar(title, back, timerEl, h('button', {
      class: 'btn', onclick: () => { if (omr.hidden) renderOmr(); omr.hidden = !omr.hidden; },
    }, '답안지')),
    stage, cover, omr,
    h('footer', { class: 'dock' }, toolbar, pager));
  showTime();
  renderTools();
  renderPage();
  renderPager();
}

/* ---------- 오답노트 ---------- */
function noteItems() {
  return Object.values(notes).flatMap((n) => {
    const book = findBook(n.bookId);
    const unit = book?.units.find((u) => u.id === n.unitId);
    const q = unit?.questions.find((x) => x.id === n.qid);
    return q ? [{ key: qKey(n.bookId, n.unitId, n.qid), bookId: n.bookId, unitId: n.unitId, q, book, unit, count: n.count }] : [];
  });
}

function notesView() {
  const items = noteItems();
  app.replaceChildren(
    topbar('오답노트', '#/'),
    h('div', { class: 'wrap narrow' },
      items.length === 0
        ? h('p', { class: 'empty' }, '틀린 문제가 없어요. 채점하면 틀린 문제가 여기에 모여요.')
        : [
          h('a', { class: 'btn primary block', href: '#/review' }, `${items.length}문제 다시 풀기`),
          h('ul', { class: 'note-list' }, items.map((it) => h('li', {},
            h('small', {}, `${it.book.title} · ${it.unit.title} · ${it.count}번 틀림`),
            h('p', {}, it.q.q)))),
        ]));
}

/* ---------- 문제집 만들기 ---------- */
const TEMPLATE = `제목: 나의 첫 문제집
과목: 상식

## 1단원
문제: 대한민국의 수도는?
1) 부산
2) 서울
3) 대구
4) 인천
정답: 2
해설: 서울특별시입니다.

문제: 1시간은 몇 분일까?
정답: 60|60분
`;

function newView() {
  const area = h('textarea', { rows: 18, spellcheck: 'false', 'aria-label': '문제집 내용' }, TEMPLATE);
  const error = h('p', { class: 'error', role: 'alert' });
  const file = h('input', {
    type: 'file', accept: '.txt,.md,text/plain', 'aria-label': '텍스트 파일 불러오기',
    onchange: async (e) => { const f = e.target.files[0]; if (f) area.value = await f.text(); },
  });
  app.replaceChildren(
    topbar('문제집 만들기', '#/'),
    h('div', { class: 'wrap narrow' },
      h('p', { class: 'muted' }, '아래 형식대로 쓰면 문제집이 됩니다. 보기가 없으면 주관식이고, 정답이 여러 개면 | 로 구분해요. "지문:" 과 "해설:" 은 생략할 수 있어요.'),
      file, area, error,
      h('button', {
        class: 'btn primary block',
        onclick: async () => {
          try {
            const book = { ...parseBook(area.value), id: `my-${Date.now().toString(36)}` };
            await store.set('books', [...customBooks, book]);
            customBooks.push(book);
            go('#/');
            toast('책장에 꽂았어요.');
          } catch (e) { error.textContent = e.message; }
        },
      }, '책장에 꽂기')));
}

/* ---------- 라우터 ---------- */
function route() {
  leave?.();
  leave = null;
  const mine = ++token;
  const [name, a, b] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  window.scrollTo(0, 0);

  if (name === 'book' && findBook(a)) return bookView(findBook(a), mine);
  if (name === 'solve') {
    const book = findBook(a);
    const unit = book?.units.find((u) => u.id === b);
    if (unit) {
      return solveView({
        title: `${book.title} — ${unit.title}`,
        back: `#/book/${encodeURIComponent(book.id)}`,
        items: unit.questions.map((q) => ({ key: q.id, bookId: book.id, unitId: unit.id, q })),
        storageKey: sheetKey(book.id, unit.id),
      }, mine);
    }
  }
  if (name === 'notes') return notesView();
  if (name === 'review') {
    const items = noteItems();
    if (items.length) return solveView({ title: '오답 다시 풀기', back: '#/notes', items, storageKey: null }, mine);
    return notesView();
  }
  if (name === 'new') return newView();
  return homeView();
}

async function init() {
  [customBooks, notes, mastered, settings] = await Promise.all([
    store.get('books', []), store.get('notes', {}), store.get('mastered', {}), store.get('settings', { finger: true }),
  ]);
  window.addEventListener('hashchange', route);
  route();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}

init().catch(() => {
  app.textContent = '저장소를 열 수 없어요. 사생활 보호 모드를 끄고 다시 열어 주세요.';
});
