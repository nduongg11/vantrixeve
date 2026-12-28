/* Vân Trì hotfix: restore per-court match-mode selectors in Room Detail.
   Keeps existing room state and delegates changes to the app's original setCourtMatchType(). */
(function () {
  'use strict';
  if (window.__PZ_COURT_MODE_RESTORE_V1__) return;
  window.__PZ_COURT_MODE_RESTORE_V1__ = true;

  const OPTIONS = [
    ['OD', 'Đôi tự do (Open Doubles)'],
    ['MD', 'Đôi nam'],
    ['WD', 'Đôi nữ'],
    ['XD', 'Đôi nam nữ'],
    ['S', 'Đơn tự do (Singles)'],
    ['MS', 'Đơn nam'],
    ['WS', 'Đơn nữ']
  ];

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);

  function currentRoom() {
    try {
      if (typeof getRoom === 'function' && typeof selectedRoomId !== 'undefined') {
        return getRoom(selectedRoomId);
      }
    } catch (error) {
      console.warn('[Court mode restore] Cannot read selected room:', error);
    }
    return null;
  }

  function courtNames(room) {
    if (typeof courtsOfRoom === 'function') {
      const list = courtsOfRoom(room);
      if (Array.isArray(list) && list.length) return list;
    }
    if (Array.isArray(room?.courts) && room.courts.length) return room.courts;
    return String(room?.courtName || 'Sân 1').split(',').map(x => x.trim()).filter(Boolean);
  }

  function selectedMode(room, court) {
    try {
      if (typeof courtMatchType === 'function') return courtMatchType(room, court);
    } catch (_) {}
    return room?.courtMatchTypes?.[court] || room?.defaultMatchType || 'OD';
  }

  function buildSelectors() {
    const box = document.getElementById('rdCourtMatchTypes');
    if (!box) return;
    const room = currentRoom();
    if (!room) return;

    const courts = courtNames(room);
    if (!courts.length) return;

    box.replaceChildren();
    courts.forEach(court => {
      const label = document.createElement('label');
      label.className = 'block rounded-xl border border-[#40516a] bg-[#1b2a3d] p-3';

      const title = document.createElement('span');
      title.className = 'block text-xs font-bold text-white mb-1.5';
      title.textContent = court;

      const select = document.createElement('select');
      select.className = 'w-full px-3 py-2 rounded-lg bg-[#263449] border border-[#64748b] text-white text-xs font-semibold';
      select.setAttribute('aria-label', `Nội dung thi đấu ${court}`);
      const selected = selectedMode(room, court);
      OPTIONS.forEach(([value, text]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        option.selected = value === selected;
        select.appendChild(option);
      });
      select.addEventListener('change', async () => {
        select.disabled = true;
        try {
          if (typeof setCourtMatchType === 'function') {
            await setCourtMatchType(room.id, court, select.value);
          } else {
            room.courtMatchTypes = room.courtMatchTypes || {};
            room.courtMatchTypes[court] = select.value;
            if (typeof saveState === 'function') saveState();
            if (typeof renderAll === 'function') renderAll();
          }
        } catch (error) {
          console.error('[Court mode restore] Save failed:', error);
          alert('Không lưu được chế độ đánh. Vui lòng thử lại.');
        } finally {
          select.disabled = false;
        }
      });

      label.append(title, select);
      box.appendChild(label);
    });

    // Recover from accidental hidden/display styling on the settings card itself.
    const card = box.closest('.pz-card');
    if (card) {
      card.classList.remove('hidden');
      card.hidden = false;
      card.style.removeProperty('display');
    }
    box.classList.remove('hidden');
    box.hidden = false;
  }

  function wrapGlobal(name) {
    const original = window[name];
    if (typeof original !== 'function' || original.__pzCourtModeWrapped) return;
    const wrapped = function () {
      const result = original.apply(this, arguments);
      // renderRoomDetail is synchronous; this second pass repairs any later DOM replacement.
      buildSelectors();
      window.setTimeout(buildSelectors, 0);
      return result;
    };
    wrapped.__pzCourtModeWrapped = true;
    window[name] = wrapped;
  }

  wrapGlobal('renderRoomDetail');
  wrapGlobal('switchTab');
  document.addEventListener('click', event => {
    const target = event.target?.closest?.('#nav-roomDetail, [onclick*="switchTab(' + "'roomDetail'" + ')"]');
    if (target) window.setTimeout(buildSelectors, 60);
  }, true);
  document.addEventListener('DOMContentLoaded', () => window.setTimeout(buildSelectors, 300));
  window.addEventListener('load', () => window.setTimeout(buildSelectors, 500));
})();
