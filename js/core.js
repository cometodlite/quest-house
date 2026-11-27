// DOM에 의존하지 않는 순수 로직 (node 로 테스트 가능)
const norm = (v) => String(v ?? '').normalize('NFKC').replace(/[−–]/g, '-').replace(/[’‘]/g, "'")
  .replace(/\s+/g, ' ').trim().replace(/\.$/, '').toLowerCase();
const compact = (v) => norm(v).replace(/[\s,]/g, '');

export const isChoice = (q) => Array.isArray(q.choices);

export function isCorrect(q, given) {
  if (given === undefined || given === null || given === '') return false;
  if (isChoice(q)) return Number(given) === Number(q.answer);
  const g = compact(given);
  return String(q.answer).split('|').some((a) => {
    const t = compact(a);
    if (g === t) return true;
    const x = Number(g), y = Number(t);
    return g !== '' && t !== '' && Number.isFinite(x) && x === y;
  });
}

export const CIRCLED = ['①', '②', '③', '④', '⑤'];
export const answerText = (q) => (isChoice(q) ? CIRCLED[q.answer - 1] : String(q.answer).split('|')[0]);

/** 간단한 텍스트 형식 → 문제집. 형식 오류는 줄 번호와 함께 Error */
export function parseBook(text) {
  const book = { title: '', subject: '내 문제집', color: '#6b4f8a', units: [] };
  let unit = null, q = null, field = null;
  const fail = (n, msg) => { throw new Error(`${n}번째 줄: ${msg}`); };

  const closeQuestion = () => {
    if (!q) return;
    if (!q.q) fail(q.line, '문제 내용이 비어 있어요.');
    if (!q.answer) fail(q.line, '"정답:" 이 없어요.');
    if (q.choices.length) {
      if (q.choices.length < 2) fail(q.line, '보기는 2개 이상이어야 해요.');
      const a = '①②③④⑤'.indexOf(q.answer) + 1 || Number(q.answer);
      if (!Number.isInteger(a) || a < 1 || a > q.choices.length) fail(q.line, '객관식 정답은 보기 번호로 적어 주세요.');
      q.answer = a;
    } else delete q.choices;
    delete q.line;
    unit.questions.push(q);
    q = null;
  };

  String(text).split(/\r?\n/).forEach((raw, i) => {
    const n = i + 1, line = raw.trim();
    let m;
    if (!line) return;
    if ((m = line.match(/^(제목|과목)\s*:\s*(.*)$/)) && !q) {
      book[m[1] === '제목' ? 'title' : 'subject'] = m[2];
    } else if ((m = line.match(/^##\s*(.+)$/))) {
      closeQuestion();
      unit = { id: `u${book.units.length + 1}`, title: m[1], questions: [] };
      book.units.push(unit);
    } else if ((m = line.match(/^문제\s*:\s*(.*)$/))) {
      closeQuestion();
      if (!unit) { unit = { id: 'u1', title: '1단원', questions: [] }; book.units.push(unit); }
      q = { id: String(unit.questions.length + 1), q: m[1], choices: [], answer: '', line: n };
      field = 'q';
    } else if (!q) {
      fail(n, '"문제:" 로 시작해 주세요.');
    } else if ((m = line.match(/^(지문|정답|해설)\s*:\s*(.*)$/))) {
      field = { 지문: 'passage', 정답: 'answer', 해설: 'explain' }[m[1]];
      q[field] = m[2];
    } else if ((m = line.match(/^(?:([1-5])\)|([①②③④⑤]))\s*(.*)$/)) && (field === 'q' || field === 'passage' || field === 'choice')) {
      if (q.choices.length >= 5) fail(n, '보기는 최대 5개예요.');
      q.choices.push(m[3]);
      field = 'choice';
    } else if (field === 'q' || field === 'passage' || field === 'explain') {
      q[field] = q[field] ? `${q[field]}\n${line}` : line;
    } else fail(n, '이해할 수 없는 줄이에요.');
  });
  closeQuestion();
  if (!book.title) throw new Error('"제목:" 줄을 넣어 주세요.');
  book.units = book.units.filter((u) => u.questions.length);
  if (!book.units.length) throw new Error('문제가 하나도 없어요.');
  return book;
}

export const formatTime = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
