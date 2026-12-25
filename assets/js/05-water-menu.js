  function pzToggleNopHupMenu() {
    const m = document.getElementById('pzNopHupMenu');
    if (m) m.classList.toggle('open');
  }
  function pzCloseNopHupMenu() {
    const m = document.getElementById('pzNopHupMenu');
    if (m) m.classList.remove('open');
  }

  // Đóng menu khi bấm ra ngoài
  document.addEventListener('click', function (e) {
    const wrap = document.getElementById('pzNopHupFabWrap');
    if (wrap && !wrap.contains(e.target)) pzCloseNopHupMenu();
  });

  // Đổi tên các nhãn "nhóm D" / "Nộp & Húp nhóm D" thành "Nhóm Nộp Húp"
  function pzRenameNopHupLabels() {
    document.querySelectorAll('button, p, span, h2, h3, div').forEach(el => {
      if (el.children.length === 0 && /nộp\s*húp\s*nhóm\s*d|nhóm\s*d\s*nộp\s*húp/i.test(el.textContent || '')) {
        el.textContent = (el.textContent || '').replace(/nộp\s*húp\s*nhóm\s*d|nhóm\s*d\s*nộp\s*húp/gi, 'Nhóm Nộp Húp');
      }
    });
  }

  // Xóa toàn bộ dữ liệu ứng dụng (LocalStorage + đặt lại state mặc định)
  function pzResetAllData() {
    if (typeof guardAdmin === 'function' && guardAdmin()) return;
    const step1 = confirm('⚠️ CẢNH BÁO: Bạn có chắc muốn XÓA TOÀN BỘ dữ liệu (phòng, VĐV, trận đấu, lịch sử Nộp & Húp, tồn kho, hóa đơn và dữ liệu phát sinh)?\n\nHành động này không thể hoàn tác nếu bạn chưa sao lưu!');
    if (!step1) return;
    const step2 = prompt('Nhập chữ "XOA" để xác nhận xóa toàn bộ dữ liệu:');
    if (String(step2 || '').trim().toUpperCase() !== 'XOA') {
      if (typeof toast === 'function') toast('Đã hủy thao tác xóa dữ liệu.', 'info');
      return;
    }

    try {
      localStorage.removeItem(typeof STORAGE_KEY !== 'undefined' ? STORAGE_KEY : 'peakzone_pro_xeve_v2');
      localStorage.removeItem('peakzone_global_athletes_v1');
      localStorage.removeItem('pz_lb_filters_v1');
    } catch (e) {}

    if (typeof getDefaultState === 'function' && typeof normalizeState === 'function') {
      state = normalizeState(getDefaultState());
      selectedRoomId = state.rooms[0]?.id || null;
      if (typeof addAuditLog === 'function') addAuditLog('Xóa dữ liệu phát sinh và khôi phục trạng thái trống mặc định');
      if (typeof saveState === 'function') saveState();
      if (typeof renderAll === 'function') renderAll();
    }
    if (typeof toast === 'function') toast('✅ Đã xóa dữ liệu phát sinh và đặt lại trạng thái trống mặc định!', 'success');
  }

  // Chèn card Sao lưu & Xóa toàn bộ dữ liệu vào tab Thiết lập (#tab-settings)
  function pzInjectDataSafetyCard() {
    const settingsTab = document.getElementById('tab-settings');
    if (!settingsTab || document.getElementById('pzDataSafetyCard')) return;

    const card = document.createElement('div');
    card.id = 'pzDataSafetyCard';
    card.className = 'pz-card p-5 space-y-3 max-w-2xl border-t-4 border-t-rose-500';
    card.innerHTML = `
      <div>
        <h3 class="font-display font-bold text-base text-white">💾 Sao lưu &amp; Xóa toàn bộ dữ liệu</h3>
        <p class="text-xs text-slate-400 mt-0.5">Hãy sao lưu file JSON trước khi xóa dữ liệu để có thể phục hồi lại bất cứ lúc nào.</p>
      </div>
      <div class="flex flex-wrap gap-2.5 pt-1">
        <button type="button" onclick="exportBackupJson()" class="pz-btn-lime px-4 py-2 rounded-lg text-xs">
          💾 Sao lưu toàn bộ dữ liệu (JSON)
        </button>
        <button type="button" onclick="document.getElementById('importJsonInput')?.click()" class="pz-btn-sub px-4 py-2 rounded-lg text-xs font-bold">
          📂 Phục hồi từ file JSON
        </button>
        <button type="button" onclick="pzResetAllData()" class="px-4 py-2 rounded-lg text-xs font-bold bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 transition">
          🗑️ Xóa toàn bộ dữ liệu
        </button>
      </div>
    `;
    settingsTab.appendChild(card);
  }

  window.addEventListener('DOMContentLoaded', function () {
    pzRenameNopHupLabels();
    pzInjectDataSafetyCard();
  });
