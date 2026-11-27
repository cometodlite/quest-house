import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCorrect, parseBook, formatTime, isChoice } from '../js/core.js';
import { BOOKS } from '../js/books.js';

test('채점', () => {
  assert.ok(isCorrect({ choices: ['a', 'b'], answer: 2 }, 2));
  assert.ok(!isCorrect({ choices: ['a', 'b'], answer: 2 }, ''));
  assert.ok(isCorrect({ answer: '5|x=5' }, ' X = 5 '));
  assert.ok(isCorrect({ answer: '-7' }, '−7'));
  assert.ok(isCorrect({ answer: '24' }, '24.0'));
  assert.ok(!isCorrect({ answer: '0' }, ''));
  assert.ok(!isCorrect({ answer: 'is studying' }, 'studying'));
});

test('텍스트 → 문제집', () => {
  const b = parseBook('제목: T\n## A\n문제: q1\n지문: p\n둘째 줄\n1) x\n2) y\n정답: ②\n해설: e\n문제: q2\n정답: 3|셋');
  assert.equal(b.units[0].questions[0].answer, 2);
  assert.equal(b.units[0].questions[0].passage, 'p\n둘째 줄');
  assert.ok(!isChoice(b.units[0].questions[1]));
  assert.throws(() => parseBook('제목: T\n문제: q\n1) a\n2) b\n정답: 3'), /보기 번호/);
  assert.throws(() => parseBook('제목: T\n문제: q'), /정답/);
  assert.throws(() => parseBook('문제: q\n정답: 1'), /제목/);
});

test('기본 문제집 데이터', () => {
  for (const book of BOOKS) for (const unit of book.units) {
    assert.equal(new Set(unit.questions.map((q) => q.id)).size, unit.questions.length);
    for (const q of unit.questions) {
      if (isChoice(q)) assert.ok(q.choices.length === 5 && q.answer >= 1 && q.answer <= 5, `${book.id} ${q.id}`);
      else assert.ok(isCorrect(q, q.answer.split('|')[0]));
    }
  }
  assert.equal(formatTime(3725), '1:02:05');
});
