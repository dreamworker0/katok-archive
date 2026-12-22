(() => {
  'use strict';

  const { ORNAMENTS, wrapText } = window.ChristmasPost;
  const palettes = {
    paper: { bg: '#f0e3bf', edge: '#d8c499', ink: '#2d4335', muted: '#615747', accent: '#9b5348', tree: '#456755', gold: '#8c652c' },
    pine: { bg: '#2b4838', edge: '#142a21', ink: '#f5e9cc', muted: '#ded3b6', accent: '#f0c18b', tree: '#a3ba94', gold: '#e9be78' },
    cranberry: { bg: '#753d3c', edge: '#4d292c', ink: '#fff0d1', muted: '#f3dbc2', accent: '#f2bc8c', tree: '#f0c9a0', gold: '#edbf78' },
  };
  const sans = '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
  const serif = '"Batang", "바탕", "AppleMyungjo", "Noto Serif CJK KR", Georgia, serif';
  const boughs = [[450, 308], [420, 348], [481, 354], [388, 381], [456, 389], [512, 406], [421, 420]];

  function star(ctx, x, y, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - radius);
    ctx.quadraticCurveTo(x + radius * .2, y - radius * .2, x + radius, y);
    ctx.quadraticCurveTo(x + radius * .2, y + radius * .2, x, y + radius);
    ctx.quadraticCurveTo(x - radius * .2, y + radius * .2, x - radius, y);
    ctx.quadraticCurveTo(x - radius * .2, y - radius * .2, x, y - radius);
    ctx.fill();
  }

  function tree(ctx, palette, ornaments) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = palette.tree;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(450, 288);
    ctx.bezierCurveTo(445, 332, 454, 381, 450, 457);
    for (let branch = 0; branch < 10; branch += 1) {
      const y = 311 + branch * 14;
      const width = 22 + branch * 9;
      for (const side of [-1, 1]) {
        ctx.moveTo(450, y - 14);
        ctx.quadraticCurveTo(450 + side * width * .43, y + 8, 450 + side * width, y + 6);
        ctx.quadraticCurveTo(450 + side * width * .84, y + 1, 450 + side * width * .78, y - 4);
      }
    }
    ctx.stroke();
    star(ctx, 450, 269, ornaments.every(Boolean) ? 22 : 14, palette.gold);
    for (const [x, y, r] of [[371, 320, 5], [542, 315, 7], [571, 382, 4], [332, 395, 6], [551, 446, 4], [363, 442, 4]]) {
      star(ctx, x, y, r, palette.gold);
    }
    boughs.forEach(([x, y], index) => {
      const kind = ornaments[index];
      if (!kind) return;
      const color = kind === 'berry' ? palette.accent : kind === 'snow' ? palette.ink : palette.gold;
      ctx.fillStyle = palette.bg;
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.font = '22px Georgia, serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(ORNAMENTS[kind].mark, x, y);
    });
  }

  function fitLines(ctx, text) {
    for (const size of [38, 34, 30, 26]) {
      ctx.font = `500 ${size}px ${sans}`;
      const lines = wrapText(text, 680, 8, (line) => ctx.measureText(line).width);
      if (!lines.at(-1)?.endsWith('…') || size === 26) return { lines, lineHeight: size * 1.34 };
    }
  }

  function draw(canvas, draft) {
    const ctx = canvas.getContext('2d');
    const palette = palettes[draft.theme];
    const { width, height } = canvas;
    const x = width / 2;
    const gradient = ctx.createRadialGradient(x, 340, 90, x, 440, 720);
    gradient.addColorStop(0, palette.bg);
    gradient.addColorStop(1, palette.edge);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = .09;
    ctx.fillStyle = palette.ink;
    for (let i = 0; i < 5500; i += 1) {
      const radius = (i % 3 + 1) * .38;
      ctx.fillRect(((i * 563 + i * i * 7) % 8819) / 8819 * width, ((i * 271 + i * i * 29) % 6823) / 6823 * height, radius, radius);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = palette.gold;
    ctx.lineWidth = 2;
    ctx.strokeRect(32, 32, width - 64, height - 64);
    ctx.globalAlpha = .57;
    ctx.lineWidth = 1;
    ctx.strokeRect(45, 45, width - 90, height - 90);
    ctx.globalAlpha = 1;
    for (const [cx, cy] of [[45, 45], [width - 45, 45], [45, height - 45], [width - 45, height - 45]]) {
      star(ctx, cx, cy, 10, palette.gold);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.gold;
    ctx.font = '600 21px ui-monospace, Consolas, monospace';
    ctx.fillText('W I N T E R   P O S T   ·   2 0 2 6', x, 102);
    ctx.fillStyle = palette.ink;
    ctx.font = 'italic 76px Georgia, serif';
    ctx.fillText('Merry Christmas', x, 179, 770);
    tree(ctx, palette, draft.ornaments);

    ctx.strokeStyle = palette.gold;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(188, 492);
    ctx.lineTo(427, 492);
    ctx.moveTo(473, 492);
    ctx.lineTo(712, 492);
    ctx.stroke();
    star(ctx, x, 492, 8, palette.gold);
    ctx.fillStyle = palette.accent;
    ctx.font = `700 30px ${serif}`;
    ctx.fillText(`To. ${draft.to.trim() || '올해 함께한 당신에게'}`, x, 548, 704);

    const message = draft.message.trim() || '덕분에 올해가 조금 더 따뜻했어요.\n메리 크리스마스!';
    const { lines, lineHeight } = fitLines(ctx, message);
    ctx.fillStyle = palette.ink;
    const messageTop = 728 - (lines.length - 1) * lineHeight / 2;
    lines.forEach((line, index) => ctx.fillText(line, x, messageTop + index * lineHeight));
    ctx.fillStyle = palette.muted;
    ctx.font = `700 27px ${serif}`;
    ctx.fillText(`From. ${draft.from.trim() || '겨울밤 우체국에서'}`, x, 938, 704);
    canvas.setAttribute('aria-label', `엽서 미리보기. 받는 사람 ${draft.to.trim() || '올해 함께한 당신에게'}. ${message} 보내는 사람 ${draft.from.trim() || '겨울밤 우체국에서'}.`);
  }

  window.ChristmasPost.drawCard = draw;
})();
