  function removeOldNopHupDButton() {
    document.querySelectorAll('button, a, div').forEach(el => {
      const text = (el.textContent || '').trim();
      if (el.children.length <= 2 && text.includes('Nộp & Húp (Nhóm D)')) {
        el.style.display = 'none';
        el.remove();
      }
    });
  }

  // Chạy ngay khi tải trang và theo dõi nếu nút được tạo động bằng JS
  window.addEventListener('DOMContentLoaded', removeOldNopHupDButton);
  setTimeout(removeOldNopHupDButton, 500);
