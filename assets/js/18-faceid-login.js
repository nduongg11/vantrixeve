/* Đăng nhập khách bằng Face ID / vân tay (WebAuthn).
   Chỉ mở khóa thông tin đã lưu TRÊN MÁY NÀY, máy chủ không xác thực khuôn mặt. */
(function () {
  const KEY = 'pz_faceid_guest_v1';
  const $ = id => document.getElementById(id);
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} };
  const rand = n => crypto.getRandomValues(new Uint8Array(n));
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const digits = s => String(s || '').replace(/\D/g, '');
  const say = (m, t) => { if (typeof toast === 'function') toast(m, t); };
  const fields = { court: 'loginCourtCode', room: 'loginRoomCode', name: 'loginGuestName', phone: 'loginGuestPhone' };
  const values = () => Object.fromEntries(Object.entries(fields).map(([k, id]) => [k, ($(id)?.value || '').trim()]));

  async function enroll(p) {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: rand(32), rp: { name: 'PeakZone' },
      user: { id: rand(16), name: p.phone, displayName: p.name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
      timeout: 60000
    } });
    return b64(cred.rawId);
  }

  async function login() {
    const p = read();
    if (!p) return;
    try {
      await navigator.credentials.get({ publicKey: {
        challenge: rand(32), userVerification: 'required', timeout: 60000,
        allowCredentials: [{ type: 'public-key', id: unb64(p.id) }]
      } });
    } catch (e) { say('Chưa xác thực được. Bạn có thể nhập tay.', 'error'); return; }
    if (typeof pzGuestLoginMode === 'function') pzGuestLoginMode('join');
    // Giữ mã sân/phòng khách vừa chọn (nếu có), còn lại lấy lần trước
    for (const [k, fid] of Object.entries(fields)) {
      const el = $(fid);
      if (el && (k === 'name' || k === 'phone' || !el.value.trim())) el.value = p[k] || '';
    }
    $('guestLoginForm').requestSubmit();
  }

  async function init() {
    const form = $('guestLoginForm');
    const PKC = window.PublicKeyCredential;
    if (!form || !PKC) return;
    if (!await PKC.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false)) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'w-full mb-3 py-3 rounded-lg bg-lime-400 text-slate-900 font-bold text-base';
    btn.onclick = login;
    const forget = document.createElement('button');
    forget.type = 'button';
    forget.className = 'w-full mb-3 text-xs text-slate-400 underline';
    forget.textContent = 'Xóa thông tin Face ID trên máy này';
    const opt = document.createElement('label');
    opt.className = 'flex items-center gap-2 text-sm text-slate-300';
    opt.innerHTML = '<input type="checkbox" id="pzFaceOpt" class="w-5 h-5"> Lần sau đăng nhập bằng Face ID / vân tay';
    form.before(btn, forget);
    $('guestLoginSubmitBtn').before(opt);

    function refresh() {
      const p = read();
      btn.classList.toggle('hidden', !p);
      forget.classList.toggle('hidden', !p);
      opt.classList.toggle('hidden', !!p);
      if (p) btn.textContent = '🔓 Vào bằng Face ID: ' + p.name;
      $('pzFaceOpt').checked = !p;
    }
    forget.onclick = () => { try { localStorage.removeItem(KEY); } catch (e) {} refresh(); };
    refresh();

    let busy = false, skip = false;
    document.addEventListener('submit', async e => {
      if (e.target !== form) return;
      const v = values(), p = read();
      if (p) { // cập nhật mã sân/phòng mới nhất của đúng người này
        if (digits(p.phone) === digits(v.phone)) write({ ...p, ...v });
        return;
      }
      if (skip || !$('pzFaceOpt').checked) { skip = false; return; }
      const d = digits(v.phone).length;
      if (!v.name || d < 9 || d > 11) return; // để form gốc báo lỗi
      e.preventDefault(); e.stopPropagation();
      if (busy) return;
      busy = true;
      try { write({ ...v, id: await enroll(v) }); }
      catch (err) { say('Chưa bật được Face ID, vẫn đăng nhập bình thường.', 'info'); }
      busy = false; skip = true;
      refresh();
      form.requestSubmit();
    }, true);
  }
  init();
})();
