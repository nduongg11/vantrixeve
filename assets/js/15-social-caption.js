(function () {
  let lastIdx = -1;
  const KEY = 'pz_fb_caption_bank_v1';
  window.getFbCaptionBank = function () {
    const base = (typeof facebookCheckinCaptions !== 'undefined') ? facebookCheckinCaptions : [];
    let mine = [];
    try { mine = JSON.parse(localStorage.getItem(KEY) || '[]').filter(x => typeof x === 'string' && x.trim()); } catch (e) {}
    return base.concat(mine);
  };
  window.saveFbCaptionToBank = function () {
    const v = (document.getElementById('ciFbCaption')?.value || '').trim();
    if (!v) { toast('Chưa có caption để lưu!', 'error'); return; }
    if (window.getFbCaptionBank().includes(v)) { toast('Caption này đã có trong ngân hàng.', 'success'); return; }
    try {
      const mine = JSON.parse(localStorage.getItem(KEY) || '[]');
      mine.push(v); localStorage.setItem(KEY, JSON.stringify(mine.slice(-100)));
      toast('Đã lưu caption vào ngân hàng!', 'success');
    } catch (e) { toast('Không lưu được caption trên thiết bị này.', 'error'); }
  };
  window.rollFbCaption = function () {
    const list = window.getFbCaptionBank();
    const el = document.getElementById('ciFbCaption');
    if (!el || !list.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === lastIdx) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    lastIdx = i; el.value = list[i];
  };
  window.copyFbCaption = function () {
    const v = (document.getElementById('ciFbCaption')?.value || '').trim();
    if (!v) { toast('Chưa có caption Facebook — bấm Random lại!', 'error'); return; }
    navigator.clipboard.writeText(v).then(() => toast('Đã sao chép caption Facebook!', 'success'), () => window.prompt('Sao chép caption Facebook này:', v));
  };
  window.shareToFacebook = async function () {
    let cap = (document.getElementById('ciFbCaption')?.value || '').trim();
    if (!cap) { window.rollFbCaption(); cap = (document.getElementById('ciFbCaption')?.value || '').trim(); }
    try { await navigator.clipboard.writeText(cap); toast('Đã sao chép caption Facebook. Dán vào bài đăng nhé!', 'success'); }
    catch (err) { window.prompt('Sao chép caption Facebook này:', cap); }
    window.open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(location.href), '_blank', 'noopener,noreferrer');
  };
  const _open = window.openCheckinModal;
  window.openCheckinModal = function () { const r = _open.apply(this, arguments); window.rollFbCaption(); return r; };
})();
