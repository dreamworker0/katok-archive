(() => {
  'use strict';

  const SLOTS = 7;
  const ORNAMENTS = {
    star: { label: '금빛 별', mark: '✦', color: '#edc785' },
    berry: { label: '빨간 방울', mark: '●', color: '#df7161' },
    snow: { label: '하얀 눈꽃', mark: '❄', color: '#f0f3ec' },
    bell: { label: '황금 종', mark: '♢', color: '#e9b970' },
  };
  const THEMES = ['paper', 'pine', 'cranberry'];
  const NAME_LIMIT = 18;
  const MESSAGE_LIMIT = 100;
  const segmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' });
  const graphemes = (value) => Array.from(segmenter.segment(value), ({ segment }) => segment);

  function cleanText(value, limit) {
    if (typeof value !== 'string') return '';
    return graphemes(value.slice(0, limit * 12).replace(/\r\n?/g, '\n')).slice(0, limit).join('');
  }

  function readDraft(raw) {
    let draft;
    try {
      draft = JSON.parse(raw);
    } catch {
      draft = null;
    }
    return {
      ornaments: Array.from({ length: SLOTS }, (_, index) => {
        const item = Array.isArray(draft?.ornaments) ? draft.ornaments[index] : null;
        return Object.hasOwn(ORNAMENTS, item) ? item : null;
      }),
      theme: THEMES.includes(draft?.theme) ? draft.theme : THEMES[0],
      to: cleanText(draft?.to, NAME_LIMIT).replace(/\n/g, ' '),
      from: cleanText(draft?.from, NAME_LIMIT).replace(/\n/g, ' '),
      message: cleanText(draft?.message, MESSAGE_LIMIT),
    };
  }

  function nextSlot(ornaments) {
    return ornaments.indexOf(null);
  }

  function toggleOrnament(ornaments, index, kind) {
    if (!Number.isInteger(index) || index < 0 || index >= SLOTS) return ornaments;
    if (kind !== null && !Object.hasOwn(ORNAMENTS, kind)) return ornaments;
    return ornaments.map((item, position) => position === index ? kind : item);
  }

  function wrapText(text, maxWidth, maxLines, measure) {
    const lines = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.trim().split(/\s+/u)) {
        const candidate = line ? `${line} ${word}` : word;
        if (measure(candidate) <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        for (const character of graphemes(word)) {
          if (line && measure(line + character) > maxWidth) {
            lines.push(line);
            line = '';
          }
          line += character;
        }
      }
      lines.push(line);
    }
    if (lines.length <= maxLines) return lines;
    const visible = lines.slice(0, maxLines);
    const tail = graphemes(visible[maxLines - 1].trimEnd());
    while (tail.length && measure(`${tail.join('')}…`) > maxWidth) tail.pop();
    visible[maxLines - 1] = `${tail.join('').trimEnd()}…`;
    return visible;
  }

  const api = { SLOTS, ORNAMENTS, NAME_LIMIT, MESSAGE_LIMIT, cleanText, graphemes, nextSlot, readDraft, toggleOrnament, wrapText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.ChristmasPost = api;
})();
