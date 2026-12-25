  function downloadCheckinImage() {
    const sel = document.getElementById('ciPlayer');
    const p = (typeof getPlayer === 'function' && sel ? getPlayer(sel.value) : null) || (state && state.players && state.players[0]);
    if (!p) {
      if (typeof toast === 'function') toast('Không tìm thấy thông tin người chơi!', 'error');
      return;
    }

    const c = document.createElement('canvas');
    c.width = 1080;
    c.height = 1080;
    const ctx = c.getContext('2d');

    // Nền & viền
    ctx.fillStyle = '#142238';
    ctx.fillRect(0, 0, 1080, 1080);
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 8;
    ctx.strokeRect(48, 48, 984, 984);

    // Nội dung ảnh
    ctx.fillStyle = '#2dd4bf';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText((state.settings && state.settings.venueName) || 'PeakZone Pro', 96, 150);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText(p.name || 'VĐV', 96, 360);

    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 44px sans-serif';
    const funTitle = typeof getFunTitleForPlayer === 'function' ? getFunTitleForPlayer(p) : 'Tay Vợt PeakZone';
    ctx.fillText(funTitle, 96, 440);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '38px sans-serif';
    ctx.fillText(`Trận: ${p.playedCount || 0}  •  Húp: +${p.won || 0}c  •  Nộp: -${p.lost || 0}c`, 96, 560);

    const note = (document.getElementById('ciNote')?.value || '').trim();
    if (note) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'italic 32px sans-serif';
      ctx.fillText(`"${note.slice(0, 48)}"`, 96, 650);
    }

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`PeakZone Pro • ${new Date().toLocaleDateString('vi-VN')}`, 96, 980);

    const fileName = `peakzone-checkin-${Date.now()}.png`;

    // Xuất ảnh thành Blob để lưu tốt trên điện thoại
    c.toBlob(async function (blob) {
      if (!blob) {
        if (typeof toast === 'function') toast('Không thể tạo ảnh check-in!', 'error');
        return;
      }

      const file = new File([blob], fileName, { type: 'image/png' });

      // Ưu tiên 1: Điện thoại (iOS/Android) — mở menu chọn "Lưu hình ảnh" vào Thư viện ảnh
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: 'Ảnh Check-in PeakZone Pro',
            text: document.getElementById('ciCaption')?.value || ''
          });
          if (typeof toast === 'function') toast('✅ Đã mở menu lưu / chia sẻ ảnh về điện thoại!', 'success');
          return;
        } catch (err) {
          // Nếu người dùng bấm Hủy thì không tải trùng
          if (err && err.name === 'AbortError') return;
        }
      }

      // Ưu tiên 2: Tải trực tiếp file PNG về máy (Chrome/Android/Desktop)
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      if (typeof toast === 'function') toast('⬇️ Đã tải ảnh về máy!', 'success');
    }, 'image/png', 1.0);
  }
