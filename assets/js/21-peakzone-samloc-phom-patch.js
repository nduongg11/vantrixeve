/* ==========================================================================
   Vân Trì Pickleball - Sâm Lốc & Phỏm Unlock, Bonus 500 Xu & Owner Reclaim
   ========================================================================== */
(function (global) {
  'use strict';

  // 1. Mở khóa Sâm Lốc và Phỏm trong client
  global.VT_UNLOCKED_CARD_GAMES = {
    samloc: true,
    phom: true
  };

  // 2. Hàm gọi RPC cộng 500 xu khi thanh toán chơi lần đầu tại sân
  async function grantFirstPaymentBonus(supabaseClient, memberId) {
    if (!supabaseClient || !memberId) {
      throw new Error('Thiếu thông tin supabaseClient hoặc memberId');
    }
    const { data, error } = await supabaseClient.rpc('pz_grant_first_payment_bonus', {
      p_member_id: memberId
    });
    if (error) throw error;
    return data;
  }

  // 3. Hàm gọi RPC cho Chủ sân thu hồi số xu tùy chọn
  async function ownerReclaimCoins(supabaseClient, memberId, amount, note) {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new Error('Số xu thu hồi phải lớn hơn 0');
    }
    const { data, error } = await supabaseClient.rpc('pz_owner_reclaim_coins', {
      p_member_id: memberId,
      p_amount: Math.floor(parsedAmount),
      p_note: note || 'Chủ sân thu hồi xu'
    });
    if (error) throw error;
    return data;
  }

  global.VantriCardGamePatch = {
    unlockGames: function () {
      document.querySelectorAll('[data-game-slug="samloc"], [data-game-slug="phom"]').forEach(function (el) {
        el.classList.remove('is-locked', 'disabled');
        el.removeAttribute('disabled');
      });
    },
    grantFirstPaymentBonus: grantFirstPaymentBonus,
    ownerReclaimCoins: ownerReclaimCoins
  };
})(window);
