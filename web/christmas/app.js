(() => {
  'use strict';

  const { SLOTS, ORNAMENTS, NAME_LIMIT, MESSAGE_LIMIT, cleanText, graphemes, nextSlot, readDraft, toggleOrnament, drawCard } = window.ChristmasPost;
  const byId = (id) => document.getElementById(id);
  const storageKey = 'winter-post-2026-draft';
  const slots = Array.from(document.querySelectorAll('.tree-slot'));
  const toast = byId('toast');
  const dialog = byId('ornament-dialog');
  const picker = byId('ornament-options');
  const removeButton = byId('remove-ornament');
  const canvas = byId('card');
  const saveButton = byId('save-card');
  const shareButton = byId('share-card');
  const soundButton = byId('sound');
  const inputs = { to: byId('letter-to'), from: byId('letter-from'), message: byId('letter-message') };
  let saved = null;
  try {
    saved = window.localStorage.getItem(storageKey);
  } catch {
    // The event remains usable when the browser blocks local storage.
  }
  const draft = readDraft(saved);
  let activeSlot = 0;
  let toastTimer;
  let cardFrame;

  function persist() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // The current page keeps its in-memory draft until it is closed.
    }
  }

  function announce(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('is-visible');
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 3500);
  }

  function refreshCard() {
    cancelAnimationFrame(cardFrame);
    cardFrame = requestAnimationFrame(() => drawCard(canvas, draft));
  }

  function drawTree() {
    slots.forEach((slot, index) => {
      const kind = draft.ornaments[index];
      if (kind) {
        slot.dataset.kind = kind;
        slot.dataset.mark = ORNAMENTS[kind].mark;
        slot.style.setProperty('--ornament', ORNAMENTS[kind].color);
      } else {
        delete slot.dataset.kind;
        delete slot.dataset.mark;
        slot.style.removeProperty('--ornament');
      }
      slot.setAttribute('aria-label', kind ? `${index + 1}번째 장식 ${ORNAMENTS[kind].label}, 바꾸기` : `${index + 1}번째 자리, 장식 달기`);
    });
    const count = draft.ornaments.filter(Boolean).length;
    const complete = count === SLOTS;
    byId('tree-status').firstElementChild.textContent = `${count} / ${SLOTS}`;
    byId('tree-progress').value = count;
    byId('crown').classList.toggle('is-lit', complete);
    byId('tree-hint').textContent = complete ? '트리 꼭대기의 별이 켜졌어요!' : '트리 위의 +를 눌러 장식을 달아요.';
    byId('start-label').textContent = complete ? '장식 바꾸기' : count ? '장식 더 달기' : '트리 꾸미기';
  }

  function openPicker(index) {
    activeSlot = index;
    const existingKind = draft.ornaments[index];
    picker.querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String(existingKind === button.dataset.kind));
    });
    removeButton.hidden = !existingKind;
    dialog.showModal();
  }

  function placeOrnament(kind) {
    const hadFullTree = nextSlot(draft.ornaments) === -1;
    draft.ornaments = toggleOrnament(draft.ornaments, activeSlot, kind);
    persist();
    drawTree();
    refreshCard();
    dialog.close();
    const slot = slots[activeSlot];
    slot.classList.toggle('just-placed', Boolean(kind));
    if (!hadFullTree && nextSlot(draft.ornaments) === -1) {
      announce('장식 일곱 개를 달았어요. 트리의 별이 반짝여요!');
    } else {
      announce(kind ? `${ORNAMENTS[kind].label} 장식을 달았어요.` : '장식 자리를 비웠어요.');
    }
  }

  Object.entries(ORNAMENTS).forEach(([kind, ornament]) => {
    const button = document.createElement('button');
    const mark = document.createElement('span');
    mark.textContent = ornament.mark;
    mark.setAttribute('aria-hidden', 'true');
    button.type = 'button';
    button.dataset.kind = kind;
    button.style.setProperty('--ornament', ornament.color);
    button.append(mark, document.createTextNode(ornament.label));
    button.addEventListener('click', () => placeOrnament(kind));
    picker.append(button);
  });
  slots.forEach((slot, index) => {
    slot.addEventListener('click', () => openPicker(index));
    slot.addEventListener('animationend', () => slot.classList.remove('just-placed'));
  });
  byId('start-tree').addEventListener('click', () => {
    const index = nextSlot(draft.ornaments);
    openPicker(index < 0 ? 0 : index);
  });
  removeButton.addEventListener('click', () => placeOrnament(null));
  dialog.addEventListener('click', (event) => {
    const rect = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
  });

  function updateDraft(key, field) {
    const limit = key === 'message' ? MESSAGE_LIMIT : NAME_LIMIT;
    const inputValue = field.value;
    draft[key] = cleanText(inputValue, limit);
    if (inputValue !== draft[key]) field.value = draft[key];
    if (key === 'message') byId('message-count').textContent = `${graphemes(draft.message).length} / ${MESSAGE_LIMIT}`;
    persist();
    refreshCard();
  }

  for (const [key, field] of Object.entries(inputs)) {
    field.value = draft[key];
    field.addEventListener('input', (event) => {
      if (!event.isComposing) updateDraft(key, field);
    });
    field.addEventListener('compositionend', () => updateDraft(key, field));
  }
  byId('message-count').textContent = `${graphemes(draft.message).length} / ${MESSAGE_LIMIT}`;
  document.querySelectorAll('input[name="theme"]').forEach((input) => {
    input.checked = input.value === draft.theme;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      draft.theme = input.value;
      persist();
      refreshCard();
    });
  });

  async function exportCard(share) {
    const button = share ? shareButton : saveButton;
    button.disabled = true;
    try {
      drawCard(canvas, draft);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG encoding failed');
      const filename = 'winter-post-christmas-2026.png';
      if (share) {
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: '겨울밤 우체국 크리스마스 엽서' });
          return;
        }
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      announce('엽서 이미지 다운로드를 시작했어요.');
    } catch (error) {
      if (error.name !== 'AbortError') announce(share ? '공유할 수 없어요. 이미지 저장으로 다시 시도해 주세요.' : '엽서를 저장할 수 없어요. 다시 시도해 주세요.');
    } finally {
      button.disabled = false;
    }
  }

  saveButton.addEventListener('click', () => exportCard(false));
  if (navigator.share && navigator.canShare?.({ files: [new File([''], 'card.png', { type: 'image/png' })] })) {
    shareButton.hidden = false;
    shareButton.addEventListener('click', () => exportCard(true));
  }

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (!motion.matches) {
    const flakes = document.createDocumentFragment();
    for (let index = 0; index < 32; index += 1) {
      const flake = document.createElement('i');
      flake.className = 'flake';
      flake.style.setProperty('--x', `${(index * 41.71) % 100}%`);
      flake.style.setProperty('--size', `${2 + index % 3}px`);
      flake.style.setProperty('--speed', `${12 + index % 12}s`);
      flake.style.setProperty('--delay', `-${(index * 3.7) % 21}s`);
      flake.style.setProperty('--drift', `${(index % 7 - 3) * 15}px`);
      flake.style.setProperty('--opacity', `${.22 + (index % 5) * .085}`);
      flakes.append(flake);
    }
    byId('snow').append(flakes);
  }

  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  const melody = [[67, 0], [72, 1], [76, 2], [74, 3.5], [72, 4.5], [69, 5.5], [67, 7], [64, 8], [67, 9], [71, 10], [74, 11.5], [72, 13.5]];
  let audio;
  let musicTimer;
  let playing = false;

  function playPhrase() {
    const start = audio.currentTime + .03;
    for (const [note, offset] of melody) {
      const oscillator = audio.createOscillator();
      const envelope = audio.createGain();
      const time = start + offset * .61;
      oscillator.type = 'sine';
      oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12);
      envelope.gain.setValueAtTime(.0001, time);
      envelope.gain.exponentialRampToValueAtTime(.055, time + .045);
      envelope.gain.exponentialRampToValueAtTime(.0001, time + 1.15);
      oscillator.connect(envelope).connect(audio.destination);
      oscillator.start(time);
      oscillator.stop(time + 1.2);
    }
  }

  function showSoundState() {
    soundButton.setAttribute('aria-pressed', String(playing));
    byId('sound-label').textContent = playing ? '캐럴 끄기' : '캐럴 켜기';
  }

  async function stopMusic() {
    if (!playing) return;
    playing = false;
    clearInterval(musicTimer);
    showSoundState();
    const previousAudio = audio;
    audio = null;
    await previousAudio.close().catch(() => {});
  }

  soundButton.hidden = !AudioEngine;
  soundButton.addEventListener('click', async () => {
    if (playing) {
      await stopMusic();
      return;
    }
    soundButton.disabled = true;
    try {
      audio = new AudioEngine();
      await audio.resume();
      playing = true;
      showSoundState();
      playPhrase();
      musicTimer = setInterval(playPhrase, 10400);
    } catch {
      if (audio) await audio.close().catch(() => {});
      audio = null;
      announce('이 브라우저에서 캐럴을 재생할 수 없어요.');
    } finally {
      soundButton.disabled = false;
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void stopMusic();
  });

  drawTree();
  drawCard(canvas, draft);
})();
