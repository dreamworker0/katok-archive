const assert = require('node:assert/strict');
const test = require('node:test');
const { SLOTS, cleanText, nextSlot, readDraft, toggleOrnament, wrapText } = require('../web/christmas/state.js');

test('draft restoration validates every field and tolerates damaged storage', () => {
  const stored = JSON.stringify({ ornaments: ['star', 'invalid', 'berry'], theme: 'cranberry', to: '가'.repeat(30), message: '한 줄\n두 줄' });
  const draft = readDraft(stored);
  assert.equal(draft.ornaments.length, SLOTS);
  assert.deepEqual(draft.ornaments.slice(0, 3), ['star', null, 'berry']);
  assert.equal(draft.to.length, 18);
  assert.equal(draft.message, '한 줄\n두 줄');
  assert.equal(draft.theme, 'cranberry');
  assert.equal(readDraft('{').theme, 'paper');
  assert.equal(readDraft('null').ornaments.every((ornament) => ornament === null), true);
});

test('tree slots support placing, replacing, removing, and the complete state', () => {
  let ornaments = readDraft(null).ornaments;
  assert.equal(nextSlot(ornaments), 0);
  ornaments = toggleOrnament(ornaments, 0, 'star');
  ornaments = toggleOrnament(ornaments, 0, 'berry');
  assert.equal(ornaments[0], 'berry');
  assert.equal(nextSlot(ornaments), 1);
  assert.equal(toggleOrnament(ornaments, 0, null)[0], null);
  assert.equal(nextSlot(Array(SLOTS).fill('star')), -1);
});

test('card text respects width, line breaks and grapheme boundaries', () => {
  assert.equal(cleanText('🙂🙂x', 2), '🙂🙂');
  assert.deepEqual(wrapText('고마워요\n늘 행복해요', 4, 4, (line) => [...line].length), ['고마워요', '늘', '행복해요']);
  assert.deepEqual(wrapText('abcdefghijklmnop', 4, 2, (line) => line.length), ['abcd', 'efg…']);
});
