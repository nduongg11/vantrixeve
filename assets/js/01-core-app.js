        const STORAGE_KEY = 'peakzone_pro_xeve_v2';
        const SUPABASE_URL = 'https://wufzdljxbwgcmslzimre.supabase.co';
        const SUPABASE_KEY = 'sb_publishable_vqoTWZyZaBpR2v0XPRBhuQ_oivAKmQv';
        const sbClient = (window.supabase && SUPABASE_URL.startsWith('http'))
            ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
            : null;
        let pushTimer = null;

        let state = {};
        let session = { role: null, roomId: null, email: '', phone: '' };
        let currentTab = 'dashboard';
        let selectedRoomId = null;
        let ciCaptionIdx = 0;

        const PICKLEBALL_CAPTIONS = [
            'Dink nhẹ nhàng, cười rộn ràng cả cụm sân! 🏓',
            'Hôm nay không chốt đơn, chỉ chốt lượt nước giao lưu! 🥤',
            'Tới Kitchen là phải tỉnh, đánh hỏng là phải mời nước! 🔥',
            'Chạy muốn rớt phổi nhưng vui muốn xỉu! ✨',
            'Cú bỏ nhỏ đi vào lòng đất, tình anh em đi vào lòng người! 🤝',
            'Đánh pick để khỏe, nộp nước để anh em vui! 💸'
        ];

        const MATCH_TYPES = {
            OPEN: { label: 'Đôi tự do (Open Doubles)', cls: 'bg-slate-700/60 text-slate-200 border border-slate-600/50' },
            OD: { label: 'Đôi tự do (Open Doubles)', cls: 'bg-slate-700/60 text-slate-200 border border-slate-600/50' },
            S: { label: 'Đơn tự do (Singles)', cls: 'bg-amber-500/15 text-amber-300 border border-amber-500/35' },
            MS: { label: 'Đơn nam', cls: 'bg-sky-500/15 text-sky-300 border border-sky-500/35' },
            WS: { label: 'Đơn nữ', cls: 'bg-pink-500/15 text-pink-300 border border-pink-500/35' },
            MD: { label: 'Đôi nam', cls: 'bg-sky-500/15 text-sky-300 border border-sky-500/35' },
            WD: { label: 'Đôi nữ', cls: 'bg-pink-500/15 text-pink-300 border border-pink-500/35' },
            XD: { label: 'Đôi nam nữ', cls: 'bg-violet-500/15 text-violet-300 border border-violet-500/35' }
        };
        function normMatchType(t) { return MATCH_TYPES[t] ? t : 'OPEN'; }
        function isSinglesType(t) { return ['S','MS','WS'].includes(normMatchType(t)); }
        function isDoublesType(t) { return !isSinglesType(t); }
        function matchTypeOptions(selected) {
            const v = normMatchType(selected);
            return [['MD','Đôi nam'],['WD','Đôi nữ'],['XD','Đôi nam nữ'],['OD','Đôi tự do (Open Doubles)'],['MS','Đơn nam'],['WS','Đơn nữ'],['S','Đơn tự do (Singles)']]
                .map(([k,label]) => `<option value="${k}" ${v===k?'selected':''}>${label}</option>`).join('');
        }
        function validateMatchPlayers(type, teamA, teamB) {
            const t = normMatchType(type), ids = [...(teamA||[]), ...(teamB||[])];
            const expected = isSinglesType(t) ? 2 : 4;
            if (ids.length !== expected || new Set(ids).size !== expected) return `Nội dung ${MATCH_TYPES[t].label} cần đúng ${expected} người khác nhau (${isSinglesType(t)?'mỗi đội 1 người':'mỗi đội 2 người'}).`;
            const ps = ids.map(getPlayer);
            if (ps.some(p => !p)) return 'Không tìm thấy đầy đủ hồ sơ người chơi. Vui lòng chọn lại.';
            const genders = ps.map(p => String(p.gender||'').toUpperCase());
            const teamGenderOk = (team) => {
                const g = team.map(id => String(getPlayer(id)?.gender||'').toUpperCase());
                if (t === 'MD') return g.length===2 && g.every(x=>x==='M');
                if (t === 'WD') return g.length===2 && g.every(x=>x==='F');
                if (t === 'XD') return g.length===2 && g.filter(x=>x==='M').length===1 && g.filter(x=>x==='F').length===1;
                if (t === 'MS') return g.length===1 && g[0]==='M';
                if (t === 'WS') return g.length===1 && g[0]==='F';
                return true;
            };
            if (['MD','WD','XD','MS','WS'].includes(t) && genders.some(x=>!['M','F'].includes(x))) return 'Hồ sơ người chơi chưa có giới tính hợp lệ. Chủ sân cần cập nhật giới tính trước khi bắt đầu trận.';
            if (!teamGenderOk(teamA||[]) || !teamGenderOk(teamB||[])) {
                const explain = ({MD:'Mỗi đội đôi nam phải gồm 2 nam.',WD:'Mỗi đội đôi nữ phải gồm 2 nữ.',XD:'Mỗi đội đôi nam nữ phải gồm đúng 1 nam và 1 nữ.',MS:'Trận đơn nam cần người chơi là nam.',WS:'Trận đơn nữ cần người chơi là nữ.'})[t];
                return explain || 'Giới tính người chơi không phù hợp với nội dung thi đấu.';
            }
            return '';
        }
        function courtMatchType(room, court) {
            const map = room && room.courtMatchTypes && typeof room.courtMatchTypes==='object' ? room.courtMatchTypes : {};
            return normMatchType(map[court] || room?.defaultMatchType || 'OD');
        }
        async function setCourtMatchType(roomId, court, type) {
            if (!roomId || !court) return;
            if (isGuest()) { if (session.roomId !== roomId) { toast('Bạn chỉ được đổi nội dung sân trong phòng của mình.','error'); return; } await refreshBeforeGuestWrite(); }
            else if (guardAdmin()) return;
            const room = getRoom(roomId); if (!room || !courtsOfRoom(room).includes(court)) return;
            const next = normMatchType(type);
            room.courtMatchTypes = room.courtMatchTypes || {};
            room.courtMatchTypes[court] = next;
            room.courtMatchTypes = {...room.courtMatchTypes};
            addAuditLog(`Đổi nội dung ${court} phòng ${room.code} → ${MATCH_TYPES[next].label}`);
            saveState(); renderAll();
            toast(`Đã cập nhật ${court}: ${MATCH_TYPES[next].label}. Các sân khác không thay đổi.`, 'success');
        }

        function matchTypeBadge(t) {
            const mt = MATCH_TYPES[normMatchType(t)];
            return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${mt.cls}">${mt.label}</span>`;
        }
        function detectMatchTypeFromPlayers(players) {
            const arr = (players || []).filter(Boolean);
            if (arr.length !== 4) return 'OPEN';
            const m = arr.filter(p => p.gender === 'M').length;
            const f = arr.filter(p => p.gender === 'F').length;
            if (m === 4) return 'MD';
            if (f === 4) return 'WD';
            if (m === 2 && f === 2) return 'XD';
            return 'OPEN';
        }
        function updateRoomDefaultBet(raw) {
            if (guardAdmin()) return;
            const r = getRoom(selectedRoomId); if (!r) return;
            const q = Number(raw);
            if (!Number.isInteger(q) || q < 0 || q > 99 || (isDoublesType(r.defaultMatchType) && q % 2 !== 0)) { toast(isDoublesType(r.defaultMatchType) ? 'Với trận đôi, mức chai mặc định phải là số chẵn để chia đều.' : 'Mức chai mặc định phải từ 0 đến 99.', 'error'); renderRoomDetail(); return; }
            r.defaultBet = q;
            saveState();
            toast('Đã lưu mức chai mặc định cho các trận mới.', 'success');
        }
        function updateRoomDefaultMatchType(val) {
            if (guardAdmin()) return;
            const r = getRoom(selectedRoomId); if (!r) return;
            const nextType = normMatchType(val);
            if (isDoublesType(nextType) && num(r.defaultBet) % 2 !== 0) { toast('Mức chai mặc định hiện là số lẻ. Hãy chỉnh về số chẵn trước khi chuyển sang trận đôi.', 'error'); renderRoomDetail(); return; }
            r.defaultMatchType = nextType;
            addAuditLog(`Đổi chế độ trận tiếp theo phòng ${r.code} → ${MATCH_TYPES[r.defaultMatchType].label}`);
            saveState();
            renderRoomDetail();
            toast(`Trận xếp mới sẽ gắn chế độ: ${MATCH_TYPES[r.defaultMatchType].label}`, 'success');
        }

        function getDefaultState() {
            return {
                settings: { venueName: 'Cụm Sân Pickleball PeakZone', courtCode: 'PZ-HN01', adminEmail: 'ngndng.11@gmail.com', adminPin: '', waterPrice: 15000, bankCode: 'MB', bankAcc: '0987654321', bankOwner: 'NGUYEN THUY DUONG' },
                rooms: [],
                players: [],
                matches: [],
                logs: [],
                courts: [],
                waterProducts: [],
                auditLogs: []
            };
        }

        // =====================================================================
        //  TIỆN ÍCH AN TOÀN + TÍNH TIỀN NƯỚC (v3)
        //  Quy ước: người THUA nộp tiền nước (vào hóa đơn) — người THẮNG nhận chai (Đã phát)
        // =====================================================================
        let remoteReady = false, dirty = false, hadLocalState = false, saveVer = 0;
        let pendingRemotePull = false, lastRemoteStamp = '', dirtySince = 0, stuckWarned = false;
        let remoteRevision = 0, lastSyncedState = null;
        const LOW_STOCK = 5;
        const PZ_VERSION = '2.0-phase2';
        window.addEventListener('error', (ev) => {
            console.error('[PeakZone Error]', ev.message, ev.filename, ev.lineno);
        });
        window.addEventListener('unhandledrejection', (ev) => {
            console.error('[PeakZone Promise Error]', ev.reason);
        });
        function setGlobalLoading(show, text = 'Đang đồng bộ dữ liệu...') {
            let el = document.getElementById('pzLoadingBar');
            if (!el) return;
            const txt = document.getElementById('pzLoadingText');
            if (txt) txt.textContent = text;
            el.classList.toggle('hidden', !show);
        }
        function pzSafeCall(fn, label = 'thao tác') {
            try { return fn(); } catch (err) {
                console.error(`[PeakZone] Lỗi khi ${label}:`, err);
                toast(`Có lỗi khi ${label}. Vui lòng thử lại.`, 'error');
                return undefined;
            }
        }
        function getRoomDefaultQty(r) {
            if (!r) return 2;
            const v = r.defaultItemQty !== undefined ? r.defaultItemQty : r.defaultBet;
            return Math.max(0, isNaN(Number(v)) ? 2 : Math.floor(Number(v)));
        }

        const sleep = ms => new Promise(r => setTimeout(r, ms));
        const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
        const cid = v => String(v ?? '').replace(/[^\w-]/g, '') || 'x';
        const uid = pre => pre + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const noAccent = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
        const digitsOf = s => String(s || '').replace(/\D/g, '');

        // =====================================================================
        //  BẢNG XẾP HẠNG TUẦN / THÁNG (v5 — tự động, tự đối soát)
        // =====================================================================
        const RANK_KEEP_DAYS = 120, RANK_VER = 3, RANK_KEEP_WEEKS = 156;
        const pad2 = n => String(n).padStart(2, '0');
        const dayKeyOf = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
        // Billing date is always Vietnam local time, regardless of the device timezone.
        const vnDayKeyOf = ts => {
            const d = new Date(Number(ts)); if (!Number.isFinite(d.getTime())) return '';
            const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
            const part = type => parts.find(x => x.type === type)?.value || '';
            return `${part('year')}-${part('month')}-${part('day')}`;
        };
        const nameKey = n => 'n:' + noAccent(n).toLowerCase().trim().replace(/\s+/g, ' ').slice(0, 50);
        const playerKey = p => digitsOf(p.phone) || nameKey(p.name);
        const rankRef = p => ({ k: playerKey(p), n: String(p.name || '').slice(0, 60) });
        const RANK_FIELDS = ['gw', 'gl', 'bw', 'bl'];
        function dayFromId(id) {
            const m = /^l_([0-9a-z]{8})/i.exec(String(id || '')); if (!m) return '';
            const ts = parseInt(m[1], 36);
            return ts > 1.6e12 && ts < Date.now() + 864e5 ? dayKeyOf(ts) : '';
        }
        function dayAdd(day, n) { const [y, m, d] = day.split('-').map(Number); return dayKeyOf(new Date(y, m - 1, d + n, 12)); }
        function weekStartOf(day) { const [y, m, d] = day.split('-').map(Number), dt = new Date(y, m - 1, d, 12); return dayAdd(day, -((dt.getDay() + 6) % 7)); }

        function rankApply(day, wins, loses, qty, isGame, sign, store) {
            store = store || state;
            store.rankDaily = store.rankDaily || {};
            const d = store.rankDaily[day] = store.rankDaily[day] || {};
            const add = (r, win) => {
                const e = d[r.k] = d[r.k] || { n: r.n, gw: 0, gl: 0, bw: 0, bl: 0 };
                if (sign > 0) e.n = r.n;
                if (isGame) { const f = win ? 'gw' : 'gl'; e[f] = Math.max(0, e[f] + sign); }
                const b = win ? 'bw' : 'bl'; e[b] = Math.max(0, e[b] + sign * qty);
                if (!e.gw && !e.gl && !e.bw && !e.bl) delete d[r.k];
            };
            wins.forEach(r => add(r, true)); loses.forEach(r => add(r, false));
            if (!Object.keys(d).length) delete store.rankDaily[day];
            rankCompact(store);
        }
        function rankCompact(store) {
            store.rankMonthly = store.rankMonthly || {};
            const cutoff = dayKeyOf(Date.now() - RANK_KEEP_DAYS * 86400000);
            Object.keys(store.rankDaily || {}).forEach(day => {
                if (day >= cutoff) return;
                const mk = day.slice(0, 7), m = store.rankMonthly[mk] = store.rankMonthly[mk] || {};
                Object.entries(store.rankDaily[day]).forEach(([k, e]) => {
                    const t = m[k] = m[k] || { n: e.n, gw: 0, gl: 0, bw: 0, bl: 0 };
                    t.n = e.n; RANK_FIELDS.forEach(f => t[f] += e[f]);
                });
                delete store.rankDaily[day];
            });
        }
        function rankSanitize(obj) {
            const out = {};
            if (!obj || typeof obj !== 'object') return out;
            Object.entries(obj).forEach(([bucket, m]) => {
                if (!/^\d{4}-\d{2}(-\d{2})?$/.test(bucket) || !m || typeof m !== 'object') return;
                const mm = {};
                Object.entries(m).forEach(([k, e]) => {
                    if (!e || typeof e !== 'object') return;
                    const r = { n: String(e.n ?? '').slice(0, 60) };
                    RANK_FIELDS.forEach(f => r[f] = Math.max(0, Math.floor(num(e[f]))));
                    mm[String(k).slice(0, 60)] = r;
                });
                if (Object.keys(mm).length) out[bucket] = mm;
            });
            return out;
        }
        function rankSanitizeLedger(obj) {
            const out = {};
            if (obj && typeof obj === 'object') Object.keys(obj).forEach(k => { if (obj[k]) out[String(k).slice(0, 40)] = 1; });
            return out;
        }

        function rankSync(st) {
            if (!st || !Array.isArray(st.logs) || !Array.isArray(st.players)) return;
            st.rankDaily = st.rankDaily || {}; st.rankLedger = st.rankLedger || {};
            const today = dayKeyOf(Date.now()), byId = {}; st.players.forEach(p => byId[p.id] = p);
            const ref = (id, name) => byId[id] ? rankRef(byId[id]) : { k: nameKey(name), n: String(name || '?').slice(0, 60) };
            const seen = {};
            st.logs.forEach(l => {
                seen[l.id] = 1;
                const has = !!st.rankLedger[l.id];
                if (!l.winIds || !l.winIds.length) return;
                const isGame = l.kind === 'match';
                if (!l.undone && !has) {
                    if (!l.rk) l.rk = { w: l.winIds.map((id, i) => ref(id, (l.winNames || [])[i])), l: (l.loseIds || []).map((id, i) => ref(id, (l.loseNames || [])[i])) };
                    if (!l.day) l.day = dayFromId(l.id) || today;
                    rankApply(l.day, l.rk.w, l.rk.l, l.qty, isGame, 1, st);
                    st.rankLedger[l.id] = 1;
                } else if (l.undone && has) {
                    if (l.rk && l.day) rankApply(l.day, l.rk.w, l.rk.l, l.qty, isGame, -1, st);
                    delete st.rankLedger[l.id];
                }
            });
            Object.keys(st.rankLedger).forEach(id => { if (!seen[id]) delete st.rankLedger[id]; });
            rankArchiveWeeks(st);
            rankCompact(st);
        }
        function rankArchiveWeeks(st) {
            st.rankWeekly = st.rankWeekly || {};
            const cutoff = dayKeyOf(Date.now() - RANK_KEEP_DAYS * 86400000), thisWeek = weekStartOf(dayKeyOf(Date.now()));
            const weeks = new Set(Object.keys(st.rankDaily || {}).map(weekStartOf));
            weeks.forEach(w => {
                if (w >= thisWeek || w < cutoff) return;
                const b = {};
                for (let i = 0; i < 7; i++) Object.entries((st.rankDaily || {})[dayAdd(w, i)] || {}).forEach(([k, e]) => {
                    const t = b[k] = b[k] || { n: e.n, gw: 0, gl: 0, bw: 0, bl: 0 }; t.n = e.n; RANK_FIELDS.forEach(f => t[f] += e[f]);
                });
                if (Object.keys(b).length) st.rankWeekly[w] = b; else delete st.rankWeekly[w];
            });
            const keys = Object.keys(st.rankWeekly).sort();
            while (keys.length > RANK_KEEP_WEEKS) delete st.rankWeekly[keys.shift()];
        }

        function normMatch(m) {
            m.id = cid(m.id); m.roomId = cid(m.roomId);
            m.teamA = (Array.isArray(m.teamA) ? m.teamA : []).map(cid); m.teamB = (Array.isArray(m.teamB) ? m.teamB : []).map(cid);
            m.betQty = Math.max(0, Math.floor(num(m.betQty))); m.betEnabled = m.betEnabled !== false && m.betQty > 0;
            m.courtName = String(m.courtName ?? '').slice(0, 40); m.startedAt = num(m.startedAt, Date.now());
            m.matchType = normMatchType(m.matchType);
            if (m.score && typeof m.score === 'object') {
                const c = v => Math.min(99, Math.max(0, Math.floor(num(v))));
                m.score = { a: c(m.score.a), b: c(m.score.b), by: String(m.score.by ?? '').slice(0, 20), at: num(m.score.at) };
            } else delete m.score;
        }
        function normalizeState(raw) {
            const d = getDefaultState();
            const st = raw && raw.settings ? raw : d;
            st.settings = Object.assign({}, d.settings, st.settings);
            st.settings.waterPrice = num(st.settings.waterPrice, 15000);
            st.settings.publicRankEnabled = !!st.settings.publicRankEnabled;
            st.settings.guestRankScope = st.settings.guestRankScope === 'room' ? 'room' : 'all';
            if (!Array.isArray(st.settings.facilities) || !st.settings.facilities.length) {
                st.settings.facilities = [{ id: 'fac_main', code: String(st.settings.courtCode || 'PZ-HN01').slice(0, 20), name: String(st.settings.venueName || 'Cơ sở chính').slice(0, 80) }];
            } else {
                st.settings.facilities = st.settings.facilities.map(f => ({ id: cid(f && f.id || 'fac_main'), code: String(f && f.code || 'CS').slice(0, 20), name: String(f && f.name || 'Cơ sở').slice(0, 80) }));
            }
            if (!Array.isArray(st.rankPresets)) st.rankPresets = [];
            st.rankPresets = st.rankPresets.slice(0, 30).map(pr => ({
                id: cid(pr && pr.id || uid('rp')),
                name: String(pr && pr.name || 'Bộ lọc').slice(0, 40),
                tab: ['perf', 'nh', 'overview'].includes(pr && pr.tab) ? pr.tab : 'perf',
                timePreset: ['today', 'yesterday', '7d', '30d', 'thisWeek', 'thisMonth', 'lastMonth', 'custom', 'all'].includes(pr && pr.timePreset) ? pr.timePreset : 'thisWeek',
                dateFrom: String(pr && pr.dateFrom || '').slice(0, 10),
                dateTo: String(pr && pr.dateTo || '').slice(0, 10),
                facilityId: String(pr && pr.facilityId || ''),
                roomId: String(pr && pr.roomId || ''),
                sessionId: String(pr && pr.sessionId || ''),
                group: String(pr && pr.group || '').slice(0, 40),
                playerKey: String(pr && pr.playerKey || '').slice(0, 60),
                perfSort: ['gw', 'wr', 'gm', 'streak', 'diff'].includes(pr && pr.perfSort) ? pr.perfSort : 'gw',
                minMatches: Math.max(1, Math.min(50, Math.floor(num(pr && pr.minMatches, 3)))),
                nhSort: ['hupQty', 'nopQty', 'netHigh', 'netLow', 'hupTurns', 'nopTurns'].includes(pr && pr.nhSort) ? pr.nhSort : 'hupQty',
                createdAt: num(pr && pr.createdAt)
            }));
            ['rooms', 'players', 'matches', 'logs', 'courts', 'waterProducts', 'auditLogs', 'shifts'].forEach(k => { if (!Array.isArray(st[k])) st[k] = []; });

            st.rooms.forEach(r => {
                r.id = cid(r.id); r.ticketPrice = num(r.ticketPrice); r.maxSlots = num(r.maxSlots, 16); r.defaultBet = num(r.defaultBet, 2);
                r.code = String(r.code ?? '').slice(0, 20); r.name = String(r.name ?? '').slice(0, 80);
                r.facilityId = r.facilityId ? cid(r.facilityId) : st.settings.facilities[0].id;
                r.sessionLabel = String(r.sessionLabel ?? '').slice(0, 60);
                r.defaultMatchType = normMatchType(r.defaultMatchType);
            });
            const roomPrice = {}; st.rooms.forEach(r => roomPrice[r.id] = r.ticketPrice);

            st.players.forEach(p => {
                p.id = cid(p.id); p.roomId = cid(p.roomId);
                p.name = String(p.name ?? '').slice(0, 60); p.phone = String(p.phone ?? '').slice(0, 20); p.level = String(p.level ?? 'Trung Bình').slice(0, 30);
                ['won', 'lost', 'redeemed', 'playedCount'].forEach(k => p[k] = Math.max(0, Math.floor(num(p[k]))));
                p.approved = p.approved !== false;
                p.lastFinishedAt = num(p.lastFinishedAt);
                p.group = String(p.group ?? '').slice(0, 40);
                if (!Array.isArray(p.redeemHistory)) p.redeemHistory = [];
                if (p.lostPaid === undefined) {
                    const paid = !!p.paid;
                    p.ticketPaid = paid; p.ticketPaidAmt = paid ? (roomPrice[p.roomId] || 0) : 0;
                    p.lostPaid = paid ? p.lost : 0; p.waterPaidAmt = paid ? p.lost * st.settings.waterPrice : 0;
                }
                delete p.paid;
                p.ticketPaid = !!p.ticketPaid; p.ticketPaidAmt = num(p.ticketPaidAmt); p.waterPaidAmt = num(p.waterPaidAmt);
                p.ticketChargeStartedAt = num(p.ticketChargeStartedAt);
                // Legacy client-generated timestamps had no server proof. Only trust a marker
                // explicitly refreshed from pz_lobby_members.ticket_started_at.
                p.ticketStartVerified = p.ticketStartVerified === true && p.ticketChargeProof === 'supabase_ticket_started_at';
                if (!p.ticketStartVerified) { p.ticketChargeStartedAt = 0; delete p.ticketChargeProof; }
                p.ticketPaidAt = num(p.ticketPaidAt);
                p.ticketPaidDate = String(p.ticketPaidDate || '').slice(0, 10);
                // Preserve the date of a legacy payment when its explicit start timestamp exists.
                if (p.ticketPaid && !p.ticketPaidDate && p.ticketPaidAt > 0) p.ticketPaidDate = vnDayKeyOf(p.ticketPaidAt);
                else if (p.ticketPaid && !p.ticketPaidDate && p.ticketStartVerified && p.ticketChargeStartedAt > 0) p.ticketPaidDate = vnDayKeyOf(p.ticketChargeStartedAt);
                p.onlinePaidAmt = Math.max(0, num(p.onlinePaidAmt));
                p.paymentRef = String(p.paymentRef || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
                p.paymentLastAt = num(p.paymentLastAt);
                p.lostPaid = Math.min(p.lost, Math.max(0, Math.floor(num(p.lostPaid))));
                if (p.redeemed > p.won) p.redeemed = p.won;
                const r0 = p.rep && typeof p.rep === 'object' ? p.rep : {};
                p.rep = { total: num(r0.total), paid: num(r0.paid), lost: Math.max(0, Math.floor(num(r0.lost))) };
            });
            st.matches.forEach(normMatch);
            st.logs.forEach(l => {
                l.id = cid(l.id); l.roomId = cid(l.roomId); if (l.loseRoomId) l.loseRoomId = cid(l.loseRoomId);
                l.qty = Math.max(0, Math.floor(num(l.qty)));
                l.winIds = (Array.isArray(l.winIds) ? l.winIds : []).map(cid); l.loseIds = (Array.isArray(l.loseIds) ? l.loseIds : []).map(cid);
                l.winNames = (Array.isArray(l.winNames) ? l.winNames : []).map(x => String(x).slice(0, 60));
                l.loseNames = (Array.isArray(l.loseNames) ? l.loseNames : []).map(x => String(x).slice(0, 60));
                l.undone = !!l.undone;
                l.score = l.score && typeof l.score === 'object' ? { a: Math.min(99, Math.max(0, Math.floor(num(l.score.a)))), b: Math.min(99, Math.max(0, Math.floor(num(l.score.b)))) } : null;
                if (l.match && typeof l.match === 'object') normMatch(l.match); else delete l.match;
                if (l.matchType) l.matchType = normMatchType(l.matchType);
                else if (l.kind === 'match') l.matchType = normMatchType(l.match && l.match.matchType);
                if (l.ts !== undefined && l.ts !== null && l.ts !== '') l.ts = num(l.ts, 0);
                if (l.matchId) l.matchId = cid(l.matchId);
                if (l.winTeam && l.winTeam !== 'A' && l.winTeam !== 'B') delete l.winTeam;
                if (l.facilityId) l.facilityId = cid(l.facilityId);
                if (l.sessionId) l.sessionId = String(l.sessionId).slice(0, 60);
                l.cancelled = !!l.cancelled || l.status === 'cancelled';
                l.status = l.cancelled ? 'cancelled' : (l.undone ? 'undone' : 'completed');
            });
            st.courts.forEach(c => { c.id = cid(c.id); c.name = String(c.name ?? '').slice(0, 40); });
            st.waterProducts.forEach(w => {
                w.id = cid(w.id); w.name = String(w.name ?? '').slice(0, 60);
                ['opening', 'inQty', 'outQty', 'adjQty'].forEach(k => w[k] = num(w[k]));
            });
            st.logs.forEach(l => {
                l.day = typeof l.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.day) ? l.day : '';
                if (l.rk && Array.isArray(l.rk.w) && Array.isArray(l.rk.l)) {
                    const f = x => ({ k: String(x && x.k || '').slice(0, 60), n: String(x && x.n || '').slice(0, 60) });
                    l.rk = { w: l.rk.w.map(f), l: l.rk.l.map(f) };
                } else delete l.rk;
            });
            const hadDaily = !!(raw && raw.rankDaily && typeof raw.rankDaily === 'object');
            const rver = hadDaily ? num(raw.rankVer) : 0;
            const ledger0 = rankSanitizeLedger(st.rankLedger);
            st.rankWeekly = rankSanitize(st.rankWeekly);
            if (rver >= 2) {
                st.rankDaily = rankSanitize(st.rankDaily); st.rankMonthly = rankSanitize(st.rankMonthly); st.rankLedger = ledger0;
                if (rver < RANK_VER) st.logs.forEach(l => { if (!l.undone && l.rk) st.rankLedger[l.id] = 1; });
                st.rankVer = RANK_VER;
                rankSync(st);
            } else {
                st.rankDaily = {}; st.rankMonthly = {}; st.rankLedger = {}; st.rankWeekly = {}; st.rankVer = RANK_VER;
                rankSync(st);
                const today = dayKeyOf(Date.now());
                const logW = {}, logL = {};
                st.logs.forEach(l => { if (l.undone) return; l.winIds.forEach(id => logW[id] = (logW[id] || 0) + l.qty); l.loseIds.forEach(id => logL[id] = (logL[id] || 0) + l.qty); });
                const betSeen = {};
                st.logs.forEach(l => { if (l.kind === 'match' && l.qty > 0) { const m = betSeen[l.roomId] = betSeen[l.roomId] || {}; m[l.qty] = (m[l.qty] || 0) + 1; } });
                const modeBet = rid => { const m = betSeen[rid]; return m ? +Object.entries(m).sort((a, b) => b[1] - a[1])[0][0] : 0; };
                st.players.forEach(p => {
                    const dw = p.won - (logW[p.id] || 0), dl = p.lost - (logL[p.id] || 0);
                    const bet = modeBet(p.roomId) || Math.max(0, num((st.rooms.find(r => r.id === p.roomId) || {}).defaultBet));
                    const base = (n, win) => {
                        if (n <= 0) return;
                        const g = bet > 0 ? Math.min(500, Math.floor(n / bet)) : 0;
                        for (let i = 0; i < g; i++) rankApply(today, win ? [rankRef(p)] : [], win ? [] : [rankRef(p)], bet, true, 1, st);
                        if (g) st.rankEst = true;
                        if (n - g * bet > 0) rankApply(today, win ? [rankRef(p)] : [], win ? [] : [rankRef(p)], n - g * bet, false, 1, st);
                    };
                    base(dw, true); base(dl, false);
                });
            }
            st.shifts.forEach(sh => {
                sh.id = cid(sh.id); sh.time = String(sh.time ?? '').slice(0, 40);
                ['revenue', 'collected', 'due', 'bottlesLost', 'bottlesOwed', 'players', 'archived'].forEach(k => sh[k] = num(sh[k]));
                if (!num(sh.ts)) {
                    const t = sh.time, m1 = t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\D+(\d{1,2})\/(\d{1,2})\/(\d{4})/), m2 = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\D+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
                    sh.ts = m1 ? new Date(+m1[6], +m1[5] - 1, +m1[4], +m1[1], +m1[2], +(m1[3] || 0)).getTime()
                        : m2 ? new Date(+m2[3], +m2[2] - 1, +m2[1], +m2[4], +m2[5], +(m2[6] || 0)).getTime() : 0;
                }
                sh.ts = num(sh.ts);
                sh.byRoom = (Array.isArray(sh.byRoom) ? sh.byRoom : []).map(x => ({ id: cid(x && x.id), code: String(x && x.code || '').slice(0, 20), revenue: num(x && x.revenue), collected: num(x && x.collected) }));
            });
            const c0 = st.shiftCarry && typeof st.shiftCarry === 'object' ? st.shiftCarry : {};
            st.shiftCarry = { revenue: num(c0.revenue), collected: num(c0.collected), lost: num(c0.lost), byRoom: {} };
            Object.entries(c0.byRoom || {}).forEach(([k, v]) => { st.shiftCarry.byRoom[cid(k)] = { code: String(v && v.code || '').slice(0, 20), revenue: num(v && v.revenue), collected: num(v && v.collected) }; });
            st.rooms.forEach(r => { r.courtMatchTypes = r.courtMatchTypes && typeof r.courtMatchTypes === 'object' ? r.courtMatchTypes : {}; });
            st.matches.forEach(m => { m.matchType = normMatchType(m.matchType); });
            st.rooms.forEach(r => { r.kicked = r.kicked && typeof r.kicked === 'object' && !Array.isArray(r.kicked) ? r.kicked : {}; });
            { const kb = new Map(st.rooms.map(r => [r.id, r.kicked]));
              st.players = st.players.filter(p => { const k = kb.get(p.roomId), d = String(p.phone || '').replace(/\D/g, ''); return !(k && d && k[d]); }); }
            rankCompact(st);
            if (st.logs.length > 2000) st.logs.length = 2000;
            if (st.auditLogs.length > 200) st.auditLogs.length = 200;
            return st;
        }

        function loadState() {
            let parsed = null;
            try { const raw = localStorage.getItem(STORAGE_KEY); hadLocalState = !!raw; parsed = raw ? JSON.parse(raw) : null; } catch (e) { parsed = null; }
            state = normalizeState(parsed);
            selectedRoomId = state.rooms[0]?.id || null;
        }
        function persistLocal() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {} }
        function courtKey() { return String(state.settings.courtCode || 'PZ-HN01').toUpperCase(); }

        function saveState() {
            rankSync(state);
            persistLocal();
            if (!dirty) { dirtySince = Date.now(); stuckWarned = false; }
            dirty = true; saveVer++;
            clearTimeout(pushTimer);
            if (!sbClient) { dirty = false; return; }
            pushTimer = setTimeout(pushNow, 350);
        }

        function pzJsonEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
        // Hợp nhất 3 phía: dữ liệu nền đã đồng bộ, thay đổi trên máy này và dữ liệu mới trên máy chủ.
        // Các danh sách có id được hợp nhất theo id; trường cùng bị sửa ở hai nơi ưu tiên thay đổi trên máy đang thao tác.
        function pzMerge3(base, local, remote) {
            if (pzJsonEqual(local, base)) return structuredClone(remote);
            if (pzJsonEqual(remote, base)) return structuredClone(local);
            if (pzJsonEqual(local, remote)) return structuredClone(local);
            if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
                const keyed = [...base, ...local, ...remote].every(x => x && typeof x === 'object' && !Array.isArray(x) && x.id != null);
                if (!keyed) return structuredClone(local);
                const bm = new Map(base.map(x => [String(x.id), x]));
                const lm = new Map(local.map(x => [String(x.id), x]));
                const rm = new Map(remote.map(x => [String(x.id), x]));
                const order = [...new Set([...remote.map(x => String(x.id)), ...local.map(x => String(x.id))])];
                const out = [];
                for (const id of order) {
                    const b = bm.get(id), l = lm.get(id), r = rm.get(id);
                    if (!b) { if (l && r) out.push(pzMerge3({}, l, r)); else if (l || r) out.push(structuredClone(l || r)); continue; }
                    if (!l && !r) continue;
                    if (!l) { if (pzJsonEqual(r, b)) continue; out.push(structuredClone(r)); continue; }
                    if (!r) { if (pzJsonEqual(l, b)) continue; out.push(structuredClone(l)); continue; }
                    out.push(pzMerge3(b, l, r));
                }
                return out;
            }
            if (base && local && remote && typeof base === 'object' && typeof local === 'object' && typeof remote === 'object' && !Array.isArray(base) && !Array.isArray(local) && !Array.isArray(remote)) {
                const out = {};
                for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
                    const b = base[k], l = local[k], r = remote[k];
                    if (!(k in local) && !(k in remote)) continue;
                    if (!(k in local)) { if (pzJsonEqual(r, b)) continue; out[k] = structuredClone(r); continue; }
                    if (!(k in remote)) { if (pzJsonEqual(l, b)) continue; out[k] = structuredClone(l); continue; }
                    out[k] = pzMerge3(b, l, r);
                }
                return out;
            }
            return structuredClone(local);
        }

        async function pushNow() {
            if (!sbClient) return;
            if (!remoteReady) {
                await pullFromSupabase();
                if (!remoteReady) { setSyncBadge(false); pushTimer = setTimeout(pushNow, 8000); return; }
                if (!dirty) return;
            }
            const ver = saveVer;
            try {
                let attempts = 0;
                while (dirty && attempts < 3) {
                    attempts++;
                    const localSnapshot = structuredClone(state);
                    const { data: result, error } = await sbClient.rpc('peakzone_sync_state', {
                        p_court_code: courtKey(), p_data: localSnapshot, p_expected_revision: remoteRevision
                    });
                    if (error) throw error;
                    const outcome = Array.isArray(result) ? result[0] : result;
                    if (outcome && outcome.ok) {
                        remoteRevision = Number(outcome.revision || remoteRevision + 1);
                        lastRemoteStamp = outcome.updated_at || new Date().toISOString();
                        lastSyncedState = structuredClone(localSnapshot);
                        if (ver === saveVer) dirty = false;
                        if (typeof flushGuestOutbox === 'function') flushGuestOutbox();
                        setSyncBadge(true);
                        if (!dirty && pendingRemotePull) { pendingRemotePull = false; pullFromSupabase(courtKey()); }
                        break;
                    }
                    if (outcome && outcome.conflict && outcome.data) {
                        const base = lastSyncedState || {};
                        const remoteData = normalizeState(outcome.data);
                        const merged = pzMerge3(base, localSnapshot, remoteData);
                        remoteRevision = Number(outcome.revision || remoteRevision);
                        lastSyncedState = structuredClone(remoteData);
                        state = normalizeState(merged);
                        persistLocal();
                        // Giữ dirty để gửi bản hợp nhất với revision mới ở vòng kế tiếp.
                        continue;
                    }
                    throw new Error((outcome && outcome.message) || 'Không thể đồng bộ dữ liệu.');
                }
                if (dirty) { setSyncBadge(false); pushTimer = setTimeout(pushNow, 1500); }
            } catch (e) {
                console.error('[PeakZone Sync]', e);
                setSyncBadge(false); pushTimer = setTimeout(pushNow, 8000);
            }
        }

        function setSyncBadge(live) {
            const el = document.getElementById('syncBadge');
            if (!el) return;
            el.textContent = live ? '🟢 Live' : '⚪ Local';
            el.className = live
                ? 'px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold'
                : 'px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-semibold';
        }

        async function pullFromSupabase(key) {
            if (!sbClient) return 'local';
            if (dirty && remoteReady) return 'ok';
            try {
                const { data, error } = await sbClient.from('peakzone_state').select('data,updated_at,revision').eq('court_code', String(key || courtKey()).toUpperCase()).maybeSingle();
                if (error) { setSyncBadge(false); return 'error'; }
                if (data && data.data && data.data.settings) {
                    lastRemoteStamp = data.updated_at || lastRemoteStamp;
                    remoteRevision = Number(data.revision || 0);
                    if (dirty && !remoteReady) { clearTimeout(pushTimer); toast('Đã tải dữ liệu từ máy chủ; thay đổi offline chưa đồng bộ đã bị bỏ.', 'error'); }
                    const _prevReq = (typeof snapGuestReqs === 'function') ? snapGuestReqs() : null;
                    state = normalizeState(data.data); persistLocal(); lastSyncedState = structuredClone(state); dirty = false; remoteReady = true; setSyncBadge(true);
                    renderAll(); renderQuickRoomChips();
                    if (_prevReq && typeof notifyGuestRequestChanges === 'function') notifyGuestRequestChanges(_prevReq);
                    return 'ok';
                }
                if (key) return 'missing';
                remoteReady = true; setSyncBadge(true); saveState();
                return 'created';
            } catch (e) { setSyncBadge(false); return 'error'; }
        }
        const pullWithTimeout = key => Promise.race([pullFromSupabase(key), sleep(5000).then(() => 'error')]);
        async function refreshBeforeGuestWrite() { if (sbClient) await Promise.race([pullFromSupabase(), sleep(3000)]); }

        setInterval(() => { if (!isGuest()) processGuestFinishRequests(); }, 2500);
        function listenRealtime() {
            if (!sbClient) return;
            try {
                sbClient.channel('peakzone-live')
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'peakzone_state' }, payload => {
                        const row = payload.new;
                        if (!row || !row.data || !row.data.settings) return;
                        if (String(row.court_code || '').toUpperCase() !== courtKey()) return;
                        if (dirty) { pendingRemotePull = true; return; }
                        lastRemoteStamp = row.updated_at || lastRemoteStamp;
                        remoteRevision = Number(row.revision || remoteRevision);
                        lastSyncedState = structuredClone(normalizeState(row.data));
                        const prevIds = new Set((state.players || []).map(p => p.id));
                        const _prevReq = (typeof snapGuestReqs === 'function') ? snapGuestReqs() : null;
                        state = normalizeState(row.data); persistLocal(); lastSyncedState = structuredClone(state); setSyncBadge(true);
                        if (_prevReq && typeof notifyGuestRequestChanges === 'function') setTimeout(() => notifyGuestRequestChanges(_prevReq), 0);
                        if (!isGuest() && session.role) {
                            state.players.filter(p => !prevIds.has(p.id) && p.approved === false).forEach(p => {
                                const r = getRoom(p.roomId);
                                playBeep();
                                toast(`🔔 Khách ${p.name} vừa đăng ký vào phòng ${r ? r.code : ''} (Chờ duyệt)!`, 'success');
                            });
                        }
                        renderAll(); renderQuickRoomChips();
                        if (!isGuest()) setTimeout(processGuestFinishRequests, 0);
                    })
                    .subscribe();
            } catch (e) {}
        }

        async function hashPin(pin) {
            const text = 'peakzone:' + pin;
            try {
                if (window.crypto && crypto.subtle) {
                    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
                    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
                }
            } catch (e) {}
            let h = 5381; for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
            return 'f' + h.toString(16);
        }
        function guardAdmin(e) {
            if (e && e.preventDefault) e.preventDefault();
            if (isGuest() || isSpectator() || !session.role) { toast('Chỉ chủ sân mới thực hiện được thao tác này.', 'error'); return true; }
            return false;
        }

        const stockOf = w => w.opening + w.inQty - w.outQty + w.adjQty;
        function hasConfirmedTicketStartToday(p) {
            const startedAt = num(p?.ticketChargeStartedAt);
            return p?.ticketStartVerified === true && p?.ticketChargeProof === 'supabase_ticket_started_at' && startedAt > 0 && vnDayKeyOf(startedAt) === vnDayKeyOf(Date.now());
        }
        function ticketChargeIdentity(p) {
            const phone = digitsOf(p?.phone);
            if (phone) return 'phone:' + phone;
            if (p?.lobbyMemberId) return 'lobby:' + String(p.lobbyMemberId);
            return 'id:' + String(p?.id || '');
        }
        function isDailyTicketChargeOwner(p) {
            if (!hasConfirmedTicketStartToday(p)) return false;
            const roomId = String(p.roomId || ''), identity = ticketChargeIdentity(p);
            const peers = (state.players || []).filter(other => other
                && ticketChargeIdentity(other) === identity && hasConfirmedTicketStartToday(other));
            peers.sort((a, b) => num(a.ticketChargeStartedAt) - num(b.ticketChargeStartedAt)
                || String(a.id || '').localeCompare(String(b.id || '')));
            return peers.length > 0 && peers[0] === p;
        }
        function billOf(p) {
            const price = state.settings.waterPrice;
            const roomTicket = getRoom(p.roomId)?.ticketPrice || 0;
            const dayKey = vnDayKeyOf(Date.now());
            // Only a timestamp written by the explicit BẮT ĐẦU XÉ VÉ RPC can activate the ticket fee.
            // Check-in, manual owner add, lounge presence and sync timestamps do not count.
            const ticketEligible = isDailyTicketChargeOwner(p);
            const ticket = ticketEligible ? roomTicket : 0;
            const ticketPaidToday = ticketEligible && String(p.ticketPaidDate || '') === dayKey;
            const debtQty = Math.max(0, p.lost - p.lostPaid);
            const ticketPaidMoney = ticketPaidToday ? (p.ticketPaidAmt || ticket) : 0;
            const ticketDue = ticketEligible && !ticketPaidToday ? ticket : 0;
            const waterDue = debtQty * price;
            const onlinePaid = Math.max(0, num(p.onlinePaidAmt));
            const paid = ticketPaidMoney + p.waterPaidAmt + onlinePaid;
            // Tiền online đã được webhook xác nhận được trừ trực tiếp vào công nợ còn lại.
            const due = Math.max(0, ticketDue + waterDue - onlinePaid);
            return { ticket, ticketDue, ticketEligible, ticketPaidToday, dayKey, debtQty, waterDue, onlinePaid, paid, due, total: paid + due };
        }
        const owedBottles = p => Math.max(0, p.won - p.redeemed);

        function shiftDelta(p) { const b = billOf(p), r = p.rep || { total: 0, paid: 0, lost: 0 }; return { b, revenue: b.total - r.total, collected: b.paid - r.paid, lost: p.lost - r.lost }; }
        function shiftNow() {
            const carry = state.shiftCarry || { revenue: 0, collected: 0, lost: 0, byRoom: {} };
            const out = { revenue: carry.revenue, collected: carry.collected, lost: carry.lost, due: 0, owed: 0, players: 0, byRoom: {} };
            Object.entries(carry.byRoom || {}).forEach(([id, v]) => out.byRoom[id] = { code: v.code, revenue: v.revenue, collected: v.collected, players: 0, due: 0 });
            state.players.filter(p => p.approved !== false).forEach(p => {
                const d = shiftDelta(p), r = getRoom(p.roomId);
                const slot = out.byRoom[p.roomId] = out.byRoom[p.roomId] || { code: r ? r.code : '', revenue: 0, collected: 0, players: 0, due: 0 };
                out.revenue += d.revenue; out.collected += d.collected; out.lost += d.lost; out.due += d.b.due; out.owed += owedBottles(p); out.players++;
                slot.revenue += d.revenue; slot.collected += d.collected; slot.due += d.b.due; slot.players++; if (r) slot.code = r.code;
            });
            return out;
        }
        function carryOutPlayer(p) {
            if (p.approved === false) return;
            const d = shiftDelta(p), c = state.shiftCarry = state.shiftCarry || { revenue: 0, collected: 0, lost: 0, byRoom: {} };
            c.revenue += d.revenue; c.collected += d.collected; c.lost += d.lost;
            const slot = c.byRoom[p.roomId] = c.byRoom[p.roomId] || { code: getRoom(p.roomId)?.code || '', revenue: 0, collected: 0 };
            slot.revenue += d.revenue; slot.collected += d.collected;
        }
        function busyPlayerIds() { return new Set(state.matches.flatMap(m => [...m.teamA, ...m.teamB])); }
        function courtsOfRoom(r) { return Array.isArray(r?.courts) && r.courts.length ? r.courts : String(r?.courtName || 'Sân 1').split(',').map(s => s.trim()).filter(Boolean); }
        function freeCourtFor(r) { const busy = new Set(state.matches.map(m => m.courtName)); return courtsOfRoom(r).find(c => !busy.has(c)) || null; }
        function pushLog(l) { state.logs.unshift(l); if (state.logs.length > 2000) state.logs.length = 2000; }

        const getRoom = id => (state.rooms || []).find(r => r.id === id);
        const getPlayer = id => (state.players || []).find(p => p.id === id);
        const isGuest = () => session.role === 'guest';
        const fmtMoney = n => (Number(n) || 0).toLocaleString('vi-VN') + 'đ';
        const nowTime = () => new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        const fmtElapsed = start => {
            const s = Math.max(0, Math.floor((Date.now() - Number(start)) / 1000));
            return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
        };

        function toast(msg, type = 'info') {
            const box = document.getElementById('toastContainer');
            if (!box) return;
            const el = document.createElement('div');
            const cls = type === 'success' ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
                : type === 'error' ? 'border-rose-500/40 bg-rose-950/90 text-rose-200'
                : 'border-cyan-500/40 bg-slate-900/95 text-slate-100';
            el.className = `pointer-events-auto px-3.5 py-2.5 rounded-xl border text-xs font-semibold shadow-xl ${cls}`;
            el.textContent = msg;
            box.appendChild(el);
            setTimeout(() => el.remove(), 3200);
        }

        function playBeep() {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = ctx.createOscillator();
                const g = ctx.createGain();
                osc.connect(g); g.connect(ctx.destination);
                osc.frequency.value = 880; g.gain.value = 0.05;
                osc.start(); setTimeout(() => { osc.stop(); ctx.close(); }, 120);
            } catch (e) {}
        }

        function toggleSidebar(show) {
            const sb = document.getElementById('sidebar');
            const bd = document.getElementById('sidebarBackdrop');
            if (!sb || !bd) return;
            sb.classList.toggle('-translate-x-full', !show);
            bd.classList.toggle('hidden', !show);
        }

        function closeModal(id) { document.getElementById(id)?.classList.add('hidden'); }

        function renderQuickRoomChips() {
            const box = document.getElementById('quickRoomChips');
            if (!box) return;
            const cc = state.settings.courtCode;
            box.innerHTML = (state.rooms || []).map(r => `
                <button type="button" data-court="${esc(cc)}" data-room="${esc(r.code)}" onclick="document.getElementById('loginCourtCode').value=this.dataset.court;document.getElementById('loginRoomCode').value=this.dataset.room;" class="px-2.5 py-1 rounded-lg bg-[#142238] border border-[#40516a] text-[11px] font-mono text-slate-200">
                    ${esc(cc)} / <b class="text-[#2dd4bf]">${esc(r.code)}</b>
                </button>`).join('');
        }

        async function handleAdminLogin(e) {
            e.preventDefault();
            const email = document.getElementById('loginAdminEmail').value.trim();
            const pin = document.getElementById('loginAdminPin').value.trim();
            await pullWithTimeout();
            if (sbClient && !remoteReady && !hadLocalState) { toast('Chưa kết nối được máy chủ — thử lại khi có mạng.', 'error'); return; }
            if (email.toLowerCase() !== String(state.settings.adminEmail || '').toLowerCase()) { toast('Email này không phải chủ sân!', 'error'); return; }
            const hasPin = !!(state.settings.adminPinHash || state.settings.adminPin);
            if (state.settings.adminPinHash) {
                if ((await hashPin(pin)) !== state.settings.adminPinHash) { toast('Sai mã PIN!', 'error'); return; }
            } else if (state.settings.adminPin) {
                if (pin !== state.settings.adminPin) { toast('Sai mã PIN!', 'error'); return; }
                state.settings.adminPinHash = await hashPin(pin); delete state.settings.adminPin; saveState();
            }
            let pushSessionReady = false;
            let pushSessionError = '';
            try {
                if (typeof window.pzCreatePushSession !== 'function') {
                    throw new Error('Không tải được module 17-push-notifications.js.');
                }
                await window.pzCreatePushSession(email, pin);
                pushSessionReady = true;
            } catch (pushAuthError) {
                pushSessionError = String(pushAuthError && pushAuthError.message || pushAuthError || 'Lỗi không xác định');
                console.warn('[PeakZone Push] Không tạo được phiên gửi thông báo:', pushAuthError);
                try { sessionStorage.removeItem('pz_push_owner_session'); } catch (er) {}
            }
            try { localStorage.setItem('pz_admin_email', email); } catch (er) {}
            session = { role: 'admin', roomId: null, email, phone: '' };
            window.session = session;
            enterApp();
            if (!pushSessionReady) setTimeout(() => toast('Đăng nhập thành công nhưng chưa tạo được phiên gửi Push: ' + (pushSessionError || 'Không rõ nguyên nhân'), 'error'), 500);
            setTimeout(() => { if (typeof announcePendingGuestRequests === 'function') announcePendingGuestRequests(); }, 700);
            if (!hasPin) setTimeout(() => toast('⚠️ Chưa cài mã PIN! Vào Thiết lập để đặt PIN bảo vệ quyền chủ sân.', 'error'), 400);
        }

        async function handleGuestLoginLegacy(e) {
            e.preventDefault();
            const cc = document.getElementById('loginCourtCode').value.trim().toUpperCase();
            const rc = document.getElementById('loginRoomCode').value.trim().toUpperCase();
            const phone = document.getElementById('loginGuestPhone').value.trim();
            const st = await pullWithTimeout(cc);
            if (st === 'missing') { toast('Mã sân không tồn tại!', 'error'); return; }
            if (st === 'error' && !hadLocalState) { toast('Không kết nối được máy chủ, thử lại!', 'error'); return; }
            const room = state.rooms.find(r => String(r.code).toUpperCase() === rc);
            if (cc !== String(state.settings.courtCode).toUpperCase() || !room) { toast('Mã sân hoặc mã phòng không đúng!', 'error'); return; }
            restoreGuestOnLogin(phone, room);
            if (typeof saveState === 'function') saveState();
            session = { role: 'guest', roomId: room.id, email: '', phone };
            window.session = session;
            selectedRoomId = room.id;
            enterApp();
        }

        function enterApp() {
            document.getElementById('loginGate').classList.add('hidden');
            document.getElementById('mainApp').classList.remove('hidden');
            applyRoleUI();
            renderPeakZoneMobileDock();
            switchTab(isGuest() ? 'rooms' : 'dashboard');
        }

        // Gỡ mọi dấu vết giao diện của khách (thẻ trang chủ, menu bị ẩn, phần tử bị display:none)
        function resetGuestUI() {
            document.body.classList.remove('pz-guest-mode');
            document.getElementById('guestHomeCard')?.remove();
            ['nav-dashboard', 'nav-courts', 'nav-athletes', 'nav-inventory', 'nav-rooms', 'nav-roomDetail',
             'nav-rank', 'nav-water', 'nav-billing', 'nav-settlement', 'nav-bizGroup', 'navBizGroup',
             'navSystemGroup'].forEach(id => document.getElementById(id)?.classList.remove('hidden'));
            document.querySelectorAll('[data-pz-guest-hidden]').forEach(el => {
                el.style.display = '';
                el.removeAttribute('data-pz-guest-hidden');
            });
        }

        function logout(skipGuestClear) {
            if (session?.role === 'guest' && !skipGuestClear) clearPersistentGuestSession();
            session = { role: null, roomId: null, email: '', phone: '' };
            window.session = session;
            selectedRoomId = null;
            resetGuestUI();
            document.getElementById('mainApp').classList.add('hidden');
            document.getElementById('loginGate').classList.remove('hidden');
            renderQuickRoomChips();
        }

        function isSpectator() { return session.role === 'spectator'; }
        const GUEST_BLOCKED_TABS = new Set([
            'dashboard', 'courts', 'athletes', 'inventory',
            'bookings', 'crm', 'finance', 'courtPerf',
            'audit', 'staff', 'reports', 'settings'
        ]);

        const GUEST_VAULT_KEY = 'peakzone_guest_vault_v1';
        const GUEST_LAST_SESSION_KEY = 'pz_guest_last_session_v1';
        const PZ_GUEST_PERSIST_KEY = 'pz_guest_session_persistent_v2';

        function savePersistentGuestSession(value) {
            try { localStorage.setItem(PZ_GUEST_PERSIST_KEY, JSON.stringify(value)); return true; }
            catch (err) { console.warn('[PeakZone] Cannot persist guest session:', err); return false; }
        }
        function clearPersistentGuestSession() {
            try { localStorage.removeItem(PZ_GUEST_PERSIST_KEY); sessionStorage.removeItem('pz_guest_session'); } catch (err) {}
        }
        async function restorePersistentGuestSession() {
            if (session?.role === 'admin' || session?.role === 'spectator') return false;
            let saved;
            try { saved = JSON.parse(localStorage.getItem(PZ_GUEST_PERSIST_KEY) || 'null'); } catch (err) { saved = null; }
            if (!saved || !saved.sessionId || !saved.courtCode || !saved.roomCode || !saved.phone) return false;
            if (!sbClient) return false;

            // Verify the bearer session first; only then may it read its bound room snapshot.
            const { data: active, error: activeErr } = await sbClient.rpc('is_guest_session_active', {
                p_session_id: saved.sessionId
            });
            if (activeErr) {
                console.warn('[PeakZone] Guest session status could not be verified:', activeErr);
                return null; // network failure: retain saved session and retry later
            }
            if (active !== true) {
                clearPersistentGuestSession();
                if (typeof toast === 'function') toast('Phiên khách không còn hiệu lực hoặc đã bị chủ sân thu hồi. Vui lòng đăng nhập lại.', 'error');
                return false;
            }

            const { data: snap, error: snapErr } = await sbClient.rpc('get_guest_room_snapshot', {
                p_court_code: saved.courtCode,
                p_room_code: saved.roomCode,
                p_session_id: saved.sessionId
            });
            const snapObj = Array.isArray(snap) ? snap[0] : snap;
            if (snapErr) { console.warn('[PeakZone] Guest room check failed (network?):', snapErr); return null; }
            if (!snapObj || snapObj.status !== 'ok') {
                clearPersistentGuestSession();
                console.warn('[PeakZone] Cannot restore guest room:', snapObj?.message);
                return false;
            }

            const cfg = snapObj?.config || snapObj?.guest_config || saved.guestConfig || {};
            const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === saved.roomCode || r.id === saved.roomId);
            const ownRoom = saved.ownRoomId ? (state.rooms || []).find(r => r.id === saved.ownRoomId) : null;
            const roomId = saved.ownRoomId || snapObj?.room?.id || snapObj?.room_id || room?.id || saved.roomId || saved.roomCode;
            window.session = {
                role: 'guest', name: saved.name || 'Khách', roomId, roomCode: saved.ownRoomCode || saved.roomCode, courtCode: saved.courtCode,
                phone: saved.phone, userId: saved.userId, sessionId: saved.sessionId, guestConfig: cfg
            };
            session = window.session;
            if (typeof selectedRoomId !== 'undefined') selectedRoomId = roomId;
            try { window.PZLobbyOnGuestLogin?.(window.session); } catch (lobbyRestoreError) { console.warn('[PeakZone] lobby re-login restore', lobbyRestoreError); }
            try { sessionStorage.setItem('pz_guest_session', JSON.stringify(window.session)); } catch (err) {}
            if (typeof enterApp === 'function') enterApp();
            setTimeout(() => applyGuestPermissions(cfg), 50);
            return true;
        }

        async function checkCurrentGuestSession() {
            if (session?.role !== 'guest' || !session.sessionId || !sbClient) return;
            const { data: active, error } = await sbClient.rpc('is_guest_session_active', { p_session_id: session.sessionId });
            if (error) { console.warn('[PeakZone] Guest session status check failed:', error); return; }
            if (active === false) {
                clearPersistentGuestSession();
                if (typeof toast === 'function') toast('Phiên khách đã bị chủ sân thu hồi. Vui lòng đăng nhập lại.', 'error');
                logout(true);
            }
        }

        function _pzDigitsOf(v) {
            return String(v || '').replace(/\D+/g, '');
        }
        function _pzNum(v) {
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
        }
        function _pzCourtKey() {
            return String((state && state.settings && state.settings.courtCode) || '').trim().toUpperCase();
        }
        function loadGuestVault() {
            try {
                const raw = localStorage.getItem(GUEST_VAULT_KEY);
                const parsed = raw ? JSON.parse(raw) : {};
                return parsed && typeof parsed === 'object' ? parsed : {};
            } catch (e) { return {}; }
        }
        function saveGuestVault(vault) {
            try { localStorage.setItem(GUEST_VAULT_KEY, JSON.stringify(vault)); } catch (e) {}
        }
        function syncGuestVaultFromPlayer(p, courtCode, roomCode) {
            const key = _pzDigitsOf(p?.phone);
            if (!key) return null;
            const vault = loadGuestVault();
            const prev = vault[key] || {
                phone: key,
                name: p.name || ('Khách ' + key.slice(-4)),
                level: p.level || 'Trung Bình',
                group: p.group || '',
                gender: p.gender || 'U',
                dupr: p.dupr,
                duprSingles: p.duprSingles,
                duprDoubles: p.duprDoubles,
                won: 0,
                lost: 0,
                redeemed: 0,
                playedCount: 0,
                loginCount: 0,
                visits: []
            };
            const next = {
                ...prev,
                phone: key,
                name: p.name || prev.name,
                level: p.level || prev.level,
                group: p.group ?? prev.group,
                gender: p.gender || prev.gender,
                dupr: p.dupr ?? prev.dupr,
                duprSingles: p.duprSingles ?? prev.duprSingles,
                duprDoubles: p.duprDoubles ?? prev.duprDoubles,
                won: Math.max(_pzNum(prev.won), _pzNum(p.won)),
                lost: Math.max(_pzNum(prev.lost), _pzNum(p.lost)),
                redeemed: Math.max(_pzNum(prev.redeemed), _pzNum(p.redeemed)),
                playedCount: Math.max(_pzNum(prev.playedCount), _pzNum(p.playedCount)),
                lastCourtCode: String(courtCode || _pzCourtKey()).toUpperCase(),
                lastRoomCode: String(roomCode || '').toUpperCase(),
                lastRoomId: p.roomId || prev.lastRoomId || '',
                lastLoginAt: Date.now()
            };
            vault[key] = next;
            saveGuestVault(vault);
            return next;
        }
        function restoreGuestOnLogin(phone, room, guestName) {
            const key = _pzDigitsOf(phone);
            if (!key || !room) return null;
            const vault = loadGuestVault();
            const saved = vault[key];
            // Reuse the existing venue/room player row for the same normalized phone.
            // A browser logout is not a new athlete registration and must not create a
            // second player ID for the same person in the same room.
            let existing = (state.players || []).find(p => String(p.roomId) === String(room.id) && _pzDigitsOf(p.phone) === key);
            const anyRecord = (state.players || []).find(p => _pzDigitsOf(p.phone) === key);
            if (!existing && (saved || anyRecord)) {
                const src = saved || anyRecord;
                existing = {
                    id: (typeof uid === 'function' ? uid('p') : ('p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))),
                    roomId: room.id,
                    name: src.name || ('Khách ' + key.slice(-4)),
                    phone: key,
                    level: src.level || 'Trung Bình',
                    group: src.group || '',
                    gender: src.gender || 'U',
                    won: _pzNum(src.won),
                    lost: _pzNum(src.lost),
                    redeemed: _pzNum(src.redeemed),
                    playedCount: _pzNum(src.playedCount),
                    approved: true,
                    ticketPaid: false,
                    ticketPaidAmt: 0,
                    lostPaid: 0,
                    waterPaidAmt: 0,
                    redeemHistory: [],
                    lastFinishedAt: 0
                };
                if (src.dupr !== undefined) existing.dupr = src.dupr;
                if (src.duprSingles !== undefined) existing.duprSingles = src.duprSingles;
                if (src.duprDoubles !== undefined) existing.duprDoubles = src.duprDoubles;
                state.players.push(existing);
            }
            const enteredName = String(guestName || '').trim();
            if (existing) {
                if (enteredName) existing.name = enteredName;
                // A successful fresh guest login is a new visit to the same room.
                // Reactivate the existing athlete row instead of leaving it hidden
                // behind its previous `left` flag or creating a duplicate athlete.
                if (existing.left === true) {
                    existing.left = false;
                    existing.approved = true;
                    existing.lastLoginAt = Date.now();
                    if (Object.prototype.hasOwnProperty.call(existing, 'leftAt')) existing.leftAt = null;
                }
            }
            const record = {
                ...(saved || {}),
                phone: key,
                name: enteredName || existing?.name || saved?.name || ('Khách ' + key.slice(-4)),
                lastCourtCode: _pzCourtKey(),
                lastRoomCode: String(room.code || '').toUpperCase(),
                lastRoomId: room.id,
                lastLoginAt: Date.now(),
                loginCount: _pzNum(saved?.loginCount) + 1,
                visits: [
                    ...(Array.isArray(saved?.visits) ? saved.visits.slice(-19) : []),
                    { courtCode: _pzCourtKey(), roomCode: room.code, at: Date.now() }
                ]
            };
            vault[key] = record;
            saveGuestVault(vault);
            if (existing && typeof syncGlobalAthleteProfile === 'function') syncGlobalAthleteProfile(existing);
            try {
                localStorage.setItem(GUEST_LAST_SESSION_KEY, JSON.stringify({
                    courtCode: _pzCourtKey(),
                    roomCode: room.code,
                    phone: key
                }));
            } catch (e) {}
            return record;
        }

        function applyRoleUI() {
            const guest = isGuest(), spec = isSpectator(), ro = guest || spec;
            document.body.classList.toggle('pz-guest-mode', guest);
            document.getElementById('headerVenueName').textContent = state.settings.venueName;
            document.getElementById('headerCourtCode').textContent = state.settings.courtCode;
            document.getElementById('roleBadge').textContent = spec ? '👀 Khán giả (Công khai)' : (guest ? '🏓 Khách xé vé' : '👑 Chủ sân');
            document.getElementById('headerUserInfo').textContent = spec ? 'Chỉ xem Bảng xếp hạng' : (guest ? (String(session.name || '').trim() || session.phone || 'Khách') : (session.email || state.settings.adminEmail));
            document.getElementById('btnHeaderCreateRoom').classList.toggle('hidden', ro);
            document.getElementById('navBizGroup')?.classList.toggle('hidden', ro);
            document.getElementById('navSystemGroup')?.classList.toggle('hidden', ro);
            document.getElementById('adminBillingPanel').classList.toggle('hidden', ro);
            document.getElementById('guestBillingPanel').classList.toggle('hidden', !guest);
            ['nav-dashboard', 'nav-courts', 'nav-athletes', 'nav-inventory', 'nav-bookings', 'nav-crm', 'nav-finance', 'nav-courtPerf', 'nav-tournaments', 'nav-reports', 'nav-audit', 'nav-staff', 'nav-settings']
                .forEach(id => document.getElementById(id)?.classList.toggle('hidden', ro));
            ['nav-rooms', 'nav-roomDetail', 'nav-water', 'nav-billing'].forEach(id => document.getElementById(id)?.classList.toggle('hidden', spec));
            const chkBtn = document.querySelector('button[onclick="openCheckinModal()"]');
            if (chkBtn) chkBtn.classList.toggle('hidden', spec);
        }

        function switchTab(tab) {
            const pzReqTab = tab; // original argument (hooks/wrappers always saw this, not the remapped one)
            if (isSpectator() && tab !== 'rank') tab = 'rank';
            if (isGuest() && GUEST_BLOCKED_TABS.has(tab)) {
                toast('Tài khoản khách không có quyền xem doanh thu hoặc quản trị sân.', 'error');
                tab = 'rooms';
            }
            currentTab = tab;
            document.querySelectorAll('#pzMobileDock button').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
            ['dashboard', 'rooms', 'roomDetail', 'courts', 'athletes', 'rank', 'water', 'inventory', 'billing', 'audit', 'staff', 'reports', 'settings', 'tournaments'].forEach(t => {
                document.getElementById('tab-' + t)?.classList.toggle('hidden', t !== tab);
                document.getElementById('nav-' + t)?.classList.toggle('active', t === tab);
            });
            toggleSidebar(false);
            if (isSpectator() && tab !== 'rank') tab = 'rank';
            if (tab === 'settings') {
                document.getElementById('setVenueName').value = state.settings.venueName;
                document.getElementById('setCourtCode').value = state.settings.courtCode;
                document.getElementById('setWaterPrice').value = state.settings.waterPrice;
                document.getElementById('setBankCode').value = state.settings.bankCode;
                document.getElementById('setBankAcc').value = state.settings.bankAcc;
                document.getElementById('setBankOwner').value = state.settings.bankOwner;
                document.getElementById('setAdminEmail').value = state.settings.adminEmail || '';
                document.getElementById('setAdminPin').value = '';
                const pubChk = document.getElementById('setPublicRankEnabled');
                if (pubChk) pubChk.checked = !!state.settings.publicRankEnabled;
                const gScope = document.getElementById('setGuestRankScope');
                if (gScope) gScope.value = state.settings.guestRankScope || 'all';
                updatePublicRankLinkDisplay();
                renderFacilitiesSettings();
            }
            renderAll();
            ['bookings', 'crm', 'finance', 'courtPerf'].forEach(t => {
                document.getElementById('tab-' + t)?.classList.toggle('hidden', t !== pzReqTab);
                document.getElementById('nav-' + t)?.classList.toggle('active', t === pzReqTab);
            });
            if (pzReqTab === 'bookings') renderBookingsTab();
            if (pzReqTab === 'crm') renderCrmTab();
            if (pzReqTab === 'finance') renderFinanceTab();
            if (pzReqTab === 'courtPerf') renderCourtPerfTab();
            pzRunHooks('switchTab', this, [pzReqTab]);
        }

        function addAuditLog(action) {
            state.auditLogs.unshift({ id: uid('al'), time: new Date().toLocaleString('vi-VN'), actor: isGuest() ? session.phone : 'Chủ sân', action });
            if (state.auditLogs.length > 200) state.auditLogs.length = 200;
        }

        function renderAllCore() {
            if (isGuest() && session.roomId && session.phone) {
                const kr = getRoom(session.roomId);
                if (kr && kr.kicked && kr.kicked[digitsOf(session.phone)]) {
                    try { clearPersistentGuestSession(); } catch (e) {}
                    toast('Bạn đã bị chủ sân mời ra khỏi phòng.', 'error'); logout(true); return;
                }
            }
            const pendingTotal = state.players.filter(p => p.approved === false).length;
            document.getElementById('badge-rooms').textContent = state.rooms.length;
            document.getElementById('badge-active-matches').textContent = state.matches.length;
            document.getElementById('badge-logs').textContent = state.logs.length;
            const pb = document.getElementById('badge-pending');
            if (pb) { pb.textContent = pendingTotal; pb.classList.toggle('hidden', pendingTotal === 0); }

            document.getElementById('kpiRooms').textContent = state.rooms.length;
            document.getElementById('kpiPlayers').textContent = state.players.length;
            document.getElementById('kpiActiveMatches').textContent = state.matches.length;
            document.getElementById('kpiLogs').textContent = state.logs.length;

            renderDashboard();
            renderRoomsGrid();
            renderRoomDetail();
            renderCourts();
            renderAthletes();
            renderRank();
            renderWaterTab();
            renderInventory();
            if (isGuest()) renderGuestBilling(); else renderBillingTab();
            renderAudit();
            renderReports();
            renderTvModal();
        }

        function renderDashboard() {
            let paid = 0, unpaid = 0;
            state.players.filter(p => p.approved !== false).forEach(p => { const b = billOf(p); paid += b.paid; unpaid += b.due; });
            const out = state.waterProducts.reduce((s, w) => s + w.outQty, 0);
            const stock = state.waterProducts.reduce((s, w) => s + stockOf(w), 0);
            const busyCourts = state.courts.filter(c => state.matches.some(m => m.courtName === c.name)).length;
            document.getElementById('dashCourts').textContent = `${state.courts.length} / ${busyCourts}`;
            document.getElementById('dashRevenue').textContent = fmtMoney(paid);
            document.getElementById('dashWater').textContent = `${out} / ${stock}`;
            document.getElementById('dashDebt').textContent = fmtMoney(unpaid);
            const pending = state.players.filter(p => p.approved === false).length;
            const owed = state.players.reduce((s, p) => s + owedBottles(p), 0);
            const low = state.waterProducts.filter(w => stockOf(w) <= LOW_STOCK);
            let alerts = '';
            if (pending) alerts += `<div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">⏳ Có <b>${pending}</b> khách chờ duyệt vào sân.</div>`;
            const _gr = (state.guestRequests || []).filter(r => r.status === 'new').length;
            if (_gr) alerts += `<div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 cursor-pointer" onclick="switchTab('bookings')">📅 Có <b>${_gr}</b> yêu cầu đặt sân / vào phòng từ khách đang chờ xử lý.</div>`;
            if (owed) alerts += `<div class="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-200">🥤 Còn <b>${owed}</b> chai thắng được chưa phát cho người thắng.</div>`;
            if (low.length) alerts += `<div class="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">📦 Sắp hết hàng: ${low.map(w => `<b>${esc(w.name)}</b> (${stockOf(w)})`).join(', ')}</div>`;
            document.getElementById('dashAlerts').innerHTML = alerts;
            // Dashboard: tỷ lệ THỜI LƯỢNG ĐẶT SÂN hôm nay, tính từ booking thực tế.
            // Không dùng phần trăm mẫu và không gọi đây là thời gian sử dụng thực tế.
            const dashToday = dayKeyOf(Date.now());
            const dashWindows = [
                { label: '06:00–09:00', start: 360, end: 540 },
                { label: '17:00–19:30', start: 1020, end: 1170 },
                { label: '19:30–22:00', start: 1170, end: 1320 }
            ];
            const dashCourtCount = Math.max(1, (state.courts || []).length);
            const dashBookingRows = (state.bookings || []).filter(b => b && b.status !== 'cancelled' && String(b.date || '') === dashToday);
            document.getElementById('dashHourlyChart').innerHTML = dashWindows.map(w => {
                let bookedMinutes = 0;
                dashBookingRows.forEach(b => {
                    const [sh, sm] = String(b.start || '').split(':').map(Number);
                    const [eh, em] = String(b.end || '').split(':').map(Number);
                    if (![sh, sm, eh, em].every(Number.isFinite)) return;
                    const start = sh * 60 + sm, end = eh * 60 + em;
                    bookedMinutes += Math.max(0, Math.min(end, w.end) - Math.max(start, w.start));
                });
                const totalMinutes = dashCourtCount * (w.end - w.start);
                const pct = Math.max(0, Math.min(100, Math.round(bookedMinutes / totalMinutes * 100)));
                return `<div class="flex justify-between"><span>${w.label}</span><b class="text-[#2dd4bf]">${pct}% đặt sân</b></div>`;
            }).join('') + '<p class="text-[10px] text-slate-500 mt-1">Tính theo lịch đặt sân hôm nay; không đại diện thời gian sử dụng thực tế/check-in.</p>';
            document.getElementById('dashSummaryBars').innerHTML = `<p>Đã thu: <b class="text-emerald-400">${fmtMoney(paid)}</b> • Chưa thu: <b class="text-amber-300">${fmtMoney(unpaid)}</b></p>`;
        }

        function renderRoomsGrid() {
            const grid = document.getElementById('roomsGrid');
            const list = isGuest() && session.roomId ? state.rooms.filter(r => r.id === session.roomId) : state.rooms;
            grid.innerHTML = list.map(r => {
                const count = state.players.filter(p => p.roomId === r.id && p.approved !== false).length;
                const pend = state.players.filter(p => p.roomId === r.id && p.approved === false).length;
                const courtNames = (Array.isArray(r.courts) && r.courts.length ? r.courts : [r.courtName]).join(', ');
                const roomTimeLabel = Array.isArray(r.timeSlots) && r.timeSlots.length ? r.timeSlots.join(' • ') : r.timeRange;
                return `<div class="pz-card p-4 space-y-3 border-t-4 ${r.locked ? 'border-t-rose-500' : 'border-t-[#2dd4bf]'}">
                    <div class="flex justify-between items-center gap-2"><div class="flex items-center gap-1.5"><span class="px-2 py-0.5 rounded bg-[#2dd4bf]/15 text-[#2dd4bf] font-mono text-xs font-bold">${esc(r.code)}</span>${matchTypeBadge(courtMatchType(r, courtsOfRoom(r)[0]))}</div>${pend ? `<span class="text-xs text-amber-300 font-bold">⏳ ${pend} chờ</span>` : ''}</div>
                    <h3 class="font-display font-bold text-white">${esc(r.name)}</h3>
                    <p class="text-xs text-slate-400"><span class="text-[#22d3ee] font-semibold">Trình ${esc(r.level)}</span> • ${esc(roomTimeLabel)} • ${count}/${r.maxSlots} slot</p>
                    <p class="text-[11px] text-slate-300">🎾 Sân: <b>${esc(courtNames)}</b></p>
                    <div class="flex gap-1.5 pt-2 border-t border-[#40516a]">
                        <button onclick="selectedRoomId='${r.id}';switchTab('roomDetail')" class="flex-1 pz-btn-lime py-1.5 rounded-lg text-xs">Vào điều phối</button>
                        <button onclick="openAddPlayerModal('${r.id}')" class="pz-btn-sub px-2.5 py-1.5 rounded-lg text-xs font-bold">+ Đăng ký</button>
                        ${(isGuest() || isSpectator() || !session.role) ? '' : `<button onclick="editRoomTimeSlots('${r.id}')" title="Cấu hình khung giờ điểm danh" class="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-cyan-500/15 text-cyan-200">🕒 Giờ</button><button onclick="deleteRoom('${r.id}')" title="Xóa phòng" class="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-rose-500/20 text-rose-300">🗑️</button>`}
                    </div>
                </div>`;
            }).join('');
        }

        function renderRoomDetail() {
            const sel = document.getElementById('rdRoomSelect');
            const rooms = isGuest() && session.roomId ? state.rooms.filter(r => r.id === session.roomId) : state.rooms;
            sel.innerHTML = rooms.map(r => `<option value="${r.id}">${esc(r.code)} • ${esc(r.name)}</option>`).join('');
            if (!rooms.some(r => r.id === selectedRoomId)) selectedRoomId = rooms[0]?.id || null;
            if (selectedRoomId) sel.value = selectedRoomId;
            const r = getRoom(selectedRoomId);
            if (!r) return;
            const courtTypeBox = document.getElementById('rdCourtMatchTypes');
            if (courtTypeBox) {
                courtTypeBox.innerHTML = courtsOfRoom(r).map(c => `<label class="block rounded-xl border border-[#40516a] bg-[#1b2a3d] p-3"><span class="block text-xs font-bold text-white mb-1.5">${esc(c)}</span><select aria-label="Nội dung thi đấu ${esc(c)}" onchange="setCourtMatchType('${esc(r.id)}','${esc(c)}',this.value)" class="w-full px-3 py-2 rounded-lg bg-[#263449] border border-[#64748b] text-white text-xs font-semibold">${matchTypeOptions(courtMatchType(r,c))}</select></label>`).join('');
            }
            document.getElementById('rdCodeBadge').textContent = r.code;
            const dmtEl = document.getElementById('scDefaultMatchType');
            if (dmtEl) dmtEl.value = normMatchType(r.defaultMatchType);
            const defaultBetEl = document.getElementById('rdDefaultBet');
            if (defaultBetEl) { defaultBetEl.value = num(r.defaultBet, 2); defaultBetEl.disabled = isGuest(); }
            const autoBtn = document.getElementById('btnAutoDispatch');
            autoBtn.textContent = r.autoDispatch ? '🤖 Tự động: BẬT' : '🤖 Tự động: TẮT';
            autoBtn.classList.toggle('hidden', isGuest());

            const pending = state.players.filter(p => p.roomId === r.id && p.approved === false);
            document.getElementById('rdPendingBox').classList.toggle('hidden', pending.length === 0);
            document.getElementById('rdPendingCount').textContent = pending.length;
            document.getElementById('rdPendingList').innerHTML = pending.map(p => `
                <div class="p-3 rounded-xl bg-[#142238] border border-amber-500/30 flex justify-between items-center">
                    <div><p class="font-semibold text-sm text-white">${esc(p.name)}</p><p class="text-[11px] text-amber-300">${esc(p.level)}</p></div>
                    ${isGuest() ? '<span class="text-[10px] text-amber-300">Chờ duyệt</span>' : `<div class="flex gap-1"><button onclick="approvePlayer('${p.id}')" class="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-xs font-bold">✓</button><button onclick="rejectPlayer('${p.id}')" class="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-xs font-bold">✕</button></div>`}
                </div>`).join('');

            const approved = state.players.filter(p => p.roomId === r.id && p.approved !== false);
            document.getElementById('rdSlotsCount').textContent = `${approved.length}/${r.maxSlots}`;
            document.getElementById('rdPlayersList').innerHTML = approved.map(p => `
                <div class="p-3 rounded-xl bg-[#142238] border border-[#40516a] flex justify-between items-center">
                    <div><p class="font-semibold text-sm text-white">${esc(p.name)}</p><p class="text-[11px] text-slate-400">${esc(p.level)} • ${p.playedCount || 0} trận • +${p.won}/-${p.lost}</p></div>
                    <div class="flex gap-1 shrink-0"><button onclick="openCheckinModal('${p.id}')" class="px-2 py-1 rounded bg-[#1877F2]/20 text-[#60a5fa] text-xs font-bold">📸</button>${isGuest() ? '' : `<button onclick="kickPlayer('${esc(p.id)}')" title="Kick khách khỏi phòng" class="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-xs font-bold">🚫 Kick</button>`}</div>
                </div>`).join('');

            const matches = state.matches.filter(m => m.roomId === r.id);
            const keptScores = {}; document.querySelectorAll('#rdMatchesList input[id^="sc_"]').forEach(i => { keptScores[i.id] = i.value; });
            document.getElementById('rdMatchesList').innerHTML = matches.length === 0 ? '<div class="pz-card p-5 text-xs text-slate-400 col-span-2">Chưa có trận đang đánh.</div>' : matches.map(m => `
                <div class="pz-card p-4 border-t-4 border-t-emerald-400 space-y-2">
                    <div class="flex justify-between items-center gap-2"><div class="flex items-center gap-1.5 min-w-0"><span class="font-bold text-white truncate">${esc(m.courtName)}</span>${matchTypeBadge(m.matchType)}</div><span class="live-timer font-mono text-xs text-emerald-300 shrink-0" data-start="${m.startedAt}">${fmtElapsed(m.startedAt)}</span></div>
                    <p class="text-xs text-white text-center font-bold">${m.teamA.map(id => esc(getPlayer(id)?.name || '?')).join(' & ')} VS ${m.teamB.map(id => esc(getPlayer(id)?.name || '?')).join(' & ')}</p>
                    ${matchBetControl(m, isGuest())}
                    ${m.reportedDone && !isGuest() ? '<p class="text-[11px] text-center text-[#22d3ee] font-bold">🔔 Khách báo đã xong trận</p>' : ''}
                    ${isGuest() ? scoreBlock(m) : scoreBlock(m) + ownerMatchControls(m)}
                </div>`).join('');

            document.getElementById('rdLogsList').innerHTML = state.logs.filter(b => b.roomId === r.id || b.loseRoomId === r.id).slice(0, 60).map(renderLogLine).join('') || '<p class="text-xs text-slate-400">Chưa có log.</p>';
            Object.keys(keptScores).forEach(k => { const el = document.getElementById(k); if (el && !el.value) el.value = keptScores[k]; });
        }

        function ownerMatchControls(m) {
            const actions = m.score && !m.guestLosingTeamConfirmedAt
                ? '<p class="text-[11px] text-amber-300 text-center">⏳ Chỉ ghi nhận kết quả sau khi đội thua xác nhận đúng tỉ số.</p>'
                : `<div class="grid grid-cols-2 gap-2"><button onclick="finishMatch('${m.id}','A')" class="py-1.5 rounded bg-[#2dd4bf]/20 text-[#2dd4bf] text-xs font-bold">Đội A thắng</button><button onclick="finishMatch('${m.id}','B')" class="py-1.5 rounded bg-[#22d3ee]/20 text-[#22d3ee] text-xs font-bold">Đội B thắng</button></div>`;
            return actions + `<button onclick="cancelMatch('${m.id}')" class="w-full py-1 rounded bg-rose-500/10 text-rose-300 text-[11px] font-bold">✕ Hủy trận (không tính vật phẩm giao lưu)</button>`;
        }

        function parseRoomTimeSlotInput(raw) {
            const lines = String(raw || '').split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
            const out = [];
            for (const line of lines) {
                const normalized = line.replace(/[–—]/g, '-').replace(/\s*-\s*/g, ' - ').trim();
                if (!/^([01]\d|2[0-3]):[0-5]\d - ([01]\d|2[0-3]):[0-5]\d$/.test(normalized)) return { error: `Khung giờ "${line}" chưa đúng. Dùng định dạng HH:MM - HH:MM.` };
                if (out.includes(normalized)) return { error: `Khung giờ "${normalized}" bị trùng.` };
                out.push(normalized);
            }
            if (out.length > 24) return { error: 'Một phòng chỉ cấu hình tối đa 24 khung giờ.' };
            return { slots: out };
        }

        function editRoomTimeSlots(roomId) {
            if (guardAdmin()) return;
            const room = getRoom(roomId);
            if (!room) { toast('Không tìm thấy phòng.', 'error'); return; }
            let modal = document.getElementById('pzOwnerTimeSlotsModal');
            if (!modal) {
                modal = document.createElement('div'); modal.id = 'pzOwnerTimeSlotsModal';
                modal.className = 'fixed inset-0 z-[10070] flex items-center justify-center p-4';
                modal.style.background = 'rgba(2,6,23,.88)';
                document.body.appendChild(modal);
            }
            const current = Array.isArray(room.timeSlots) ? room.timeSlots.join('\n') : '';
            modal.innerHTML = `<div class="pz-card w-full max-w-md p-5 space-y-3"><div class="flex items-center justify-between"><h3 class="font-display font-bold text-white">🕒 Khung giờ • ${String(room.code || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</h3><button type="button" id="pzOwnerTimeSlotsClose" class="text-slate-400 text-xl">&times;</button></div><p class="text-xs text-slate-300">Thiết lập nhiều khung giờ trong cùng một phòng. Mỗi dòng là một khung giờ. Để trống để quay lại cách tự chia theo khoảng thời gian chung.</p><textarea id="pzOwnerTimeSlotsInput" rows="6" class="w-full rounded-lg bg-[#142238] border border-[#40516a] text-white text-sm p-3" placeholder="18:00 - 20:00\n20:00 - 22:00"></textarea><div class="flex gap-2"><button type="button" id="pzOwnerTimeSlotsCancel" class="flex-1 pz-btn-sub py-2 rounded-lg text-sm">Hủy</button><button type="button" id="pzOwnerTimeSlotsSave" class="flex-1 pz-btn-lime py-2 rounded-lg text-sm font-bold">Lưu khung giờ</button></div></div>`;
            modal.querySelector('#pzOwnerTimeSlotsInput').value = current;
            const close = () => { modal.remove(); };
            modal.querySelector('#pzOwnerTimeSlotsClose').addEventListener('click', close);
            modal.querySelector('#pzOwnerTimeSlotsCancel').addEventListener('click', close);
            modal.querySelector('#pzOwnerTimeSlotsSave').addEventListener('click', () => {
                const parsed = parseRoomTimeSlotInput(modal.querySelector('#pzOwnerTimeSlotsInput').value);
                if (parsed.error) { toast(parsed.error, 'error'); return; }
                room.timeSlots = parsed.slots;
                addAuditLog(`Cập nhật khung giờ phòng ${room.code}`);
                saveState(); close(); renderAll(); renderQuickRoomChips();
                toast(parsed.slots.length ? 'Đã lưu danh sách khung giờ của phòng.' : 'Đã chuyển về tự chia khung giờ.', 'success');
            });
        }

        function openCreateRoomModal() {
            if (guardAdmin()) return;
            const sel = document.getElementById('crFacility');
            if (sel) sel.innerHTML = (state.settings.facilities || []).map(f => `<option value="${esc(f.id)}">${esc(f.code)} • ${esc(f.name)}</option>`).join('');
            const sl = document.getElementById('crSessionLabel'); if (sl) sl.value = '';
            const ts = document.getElementById('crTimeSlots'); if (ts) ts.value = '';
            document.getElementById('createRoomModal').classList.remove('hidden');
        }
        function handleCreateRoom(e) {
            if (guardAdmin(e)) return;
            const rawCourts = document.getElementById('crCourt').value.trim();
            const courtList = rawCourts.split(',').map(s => s.trim()).filter(Boolean);
            const parsedTimeSlots = parseRoomTimeSlotInput(document.getElementById('crTimeSlots')?.value || '');
            if (parsedTimeSlots.error) { toast(parsedTimeSlots.error, 'error'); return; }
            const room = {
                id: 'r_' + Date.now(),
                code: document.getElementById('crCode').value.trim().toUpperCase(),
                name: document.getElementById('crName').value.trim(),
                courtName: courtList.join(', ') || 'Sân 1',
                courts: courtList.length ? courtList : ['Sân 1'],
                timeRange: document.getElementById('crTime').value.trim(),
                timeSlots: parsedTimeSlots.slots,
                slotMinutes: Math.max(30, Math.min(240, parseInt(document.getElementById('crSlotMinutes')?.value, 10) || 120)),
                level: document.getElementById('crLevel').value,
                maxSlots: parseInt(document.getElementById('crMax').value, 10) || 12,
                ticketPrice: parseInt(document.getElementById('crPrice').value, 10) || 60000,
                defaultBet: Math.max(0, isNaN(parseInt(document.getElementById('crBet').value, 10)) ? 2 : parseInt(document.getElementById('crBet').value, 10)),
                defaultMatchType: 'OD', courtMatchTypes: Object.fromEntries(courtList.map(c => [c, 'OD'])),
                facilityId: document.getElementById('crFacility')?.value || (state.settings.facilities?.[0]?.id || 'fac_main'),
                sessionLabel: (document.getElementById('crSessionLabel')?.value || '').trim().slice(0, 60),
                locked: false, autoDispatch: false
            };
            if (state.rooms.some(x => String(x.code).toUpperCase() === room.code)) { toast('Mã phòng đã tồn tại!', 'error'); return; }
            state.rooms.push(room); selectedRoomId = room.id; addAuditLog('Tạo phòng ' + room.code); saveState(); closeModal('createRoomModal'); renderAll(); renderQuickRoomChips();
        }

        function applyPlayerDuprDefaultByGender() {
            const rating = ''; // Leave new ratings unset; the shared engine initializes each format at 2.000 on its first valid result.
            ['apDuprSingles', 'apDuprDoubles'].forEach(id => {
                const input = document.getElementById(id);
                if (input && input.dataset.pzAutoDefault !== '0') input.value = rating;
            });
        }
        ['apDuprSingles', 'apDuprDoubles'].forEach(id => {
            const input = document.getElementById(id);
            if (input) input.addEventListener('input', () => { input.dataset.pzAutoDefault = '0'; });
        });
        function openAddPlayerModal(roomId) {
            document.getElementById('apRoomId').value = roomId || selectedRoomId;
            ['apDuprSingles', 'apDuprDoubles'].forEach(id => {
                const input = document.getElementById(id);
                if (input) input.dataset.pzAutoDefault = '1';
            });
            applyPlayerDuprDefaultByGender();
            document.getElementById('addPlayerModal').classList.remove('hidden');
        }
        async function handleAddPlayer(e) {
            e.preventDefault();
            const guest = isGuest();
            if (guest) await refreshBeforeGuestWrite();
            const roomId = document.getElementById('apRoomId').value;
            const room = getRoom(roomId);
            if (!room) { toast('Phòng không tồn tại!', 'error'); return; }
            const name = document.getElementById('apName').value.trim().slice(0, 60);
            const phone = document.getElementById('apPhone').value.replace(/[^\d+]/g, '').slice(0, 15);
            if (!name) { toast('Nhập tên người chơi!', 'error'); return; }
            if (guest && room.locked) { toast('Phòng đã khóa, không nhận thêm khách!', 'error'); return; }
            if (guest && !phone) { toast('Vui lòng nhập số điện thoại!', 'error'); return; }
            if (guest && room.kicked && room.kicked[digitsOf(phone)]) { toast('Bạn đã bị chủ sân mời ra khỏi phòng này.', 'error'); return; }
            const inRoom = state.players.filter(p => p.roomId === roomId);
            if (inRoom.length >= room.maxSlots) { toast('Phòng đã đủ slot!', 'error'); return; }
            if (phone && inRoom.some(p => digitsOf(p.phone) === digitsOf(phone))) { toast('SĐT này đã đăng ký trong phòng!', 'error'); return; }
            const autoApprove = true;
            const parseDuprInput = (id) => {
                const v = parseFloat(document.getElementById(id)?.value);
                return Number.isFinite(v) && v >= 2.0 && v <= 8.0 ? Math.round(v * 1000) / 1000 : undefined;
            };
            const dSingles = parseDuprInput('apDuprSingles');
            const dDoubles = parseDuprInput('apDuprDoubles');
            const cleanDupr = dDoubles !== undefined ? dDoubles : dSingles;
            const genderVal = document.getElementById('apGender')?.value || 'U';
            const newP = {
                id: uid('p'), roomId, name, phone,
                level: document.getElementById('apLevel').value,
                group: (document.getElementById('apGroup')?.value || '').trim().slice(0, 40),
                gender: genderVal,
                won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: autoApprove,
                ticketPaid: false, ticketPaidAmt: 0, lostPaid: 0, waterPaidAmt: 0, redeemHistory: [], lastFinishedAt: 0,
                attendanceDate: vnDayKeyOf(Date.now()), attendanceSource: 'owner_manual'
            };
            if (dSingles !== undefined) newP.duprSingles = dSingles;
            if (dDoubles !== undefined) newP.duprDoubles = dDoubles;
            if (cleanDupr !== undefined) newP.dupr = cleanDupr;
            if (!guest && room.kicked && phone) delete room.kicked[digitsOf(phone)];
            state.players.push(newP);
            syncGlobalAthleteProfile(newP);
            addAuditLog((guest ? 'Khách tự vào phòng: ' : 'Thêm khách vào phòng: ') + name);
            saveState(); closeModal('addPlayerModal'); document.getElementById('apName').value = ''; document.getElementById('apPhone').value = ''; if (document.getElementById('apGroup')) document.getElementById('apGroup').value = '';
            playBeep(); toast(guest ? 'Đã vào phòng!' : 'Đã thêm khách!', 'success'); renderAll();
        }

        function approvePlayer(id) {
            if (guardAdmin()) return;
            const p = getPlayer(id); if (!p) return;
            const r = getRoom(p.roomId);
            if (r && state.players.filter(x => x.roomId === r.id && x.approved !== false).length >= r.maxSlots) { toast('Phòng đã đủ slot, hãy tăng số slot trước khi duyệt!', 'error'); return; }
            p.approved = true; addAuditLog('Duyệt khách ' + p.name); saveState(); renderAll();
        }
        function rejectPlayer(id) {
            if (guardAdmin()) return;
            const p = getPlayer(id); if (!p) return;
            if (busyPlayerIds().has(id)) { toast(`${p.name} đang trong trận, hãy kết thúc hoặc hủy trận trước!`, 'error'); return; }
            const b = billOf(p);
            if ((p.won || p.lost || p.playedCount || b.paid > 0) && !confirm(`${p.name} đã có lịch sử (thắng ${p.won} / thua ${p.lost}, đã thu ${fmtMoney(b.paid)}).\nXóa sẽ mất toàn bộ số liệu này. Vẫn xóa?`)) return;
            carryOutPlayer(p);
            state.players = state.players.filter(x => x.id !== id);
            addAuditLog('Xóa/từ chối khách ' + p.name); saveState(); renderAll();
        }

        // Chủ sân kick khách khỏi phòng. Nếu khách vào nhầm, có thể xóa luôn giao dịch thu tiền của khách đó.
        function kickPlayer(id) {
            if (guardAdmin()) return;
            const p = getPlayer(id); if (!p) return;
            if (busyPlayerIds().has(id)) { toast(`${p.name} đang trong trận, hãy kết thúc hoặc hủy trận trước khi kick!`, 'error'); return; }
            const r = getRoom(p.roomId);
            const b = billOf(p);
            const pays = (state.paymentHistory || []).filter(x => x.roomId === p.roomId && x.customerName === p.name);
            const paySum = pays.reduce((a, x) => a + num(x.amount), 0);
            const hist = (p.won || p.lost || p.playedCount || b.paid > 0)
                ? `\n• Khách đã có lịch sử: thắng ${p.won} / thua ${p.lost}, đã thu ${fmtMoney(b.paid)}.` : '';
            if (!confirm(`Kick "${p.name}" khỏi phòng ${r ? r.code : ''}?${hist}\n• Khách sẽ không tự vào lại phòng này được nữa bằng SĐT cũ (chủ sân vẫn thêm lại thủ công được).`)) return;
            let wipe = false;
            if (pays.length) wipe = confirm(`Khách này có ${pays.length} giao dịch thu tiền (tổng ${fmtMoney(paySum)}) trong sổ thanh toán.\n\nOK = Khách vào NHẦM → xóa luôn các giao dịch này và không tính vào doanh thu ca.\nHủy = Giữ giao dịch (doanh thu vẫn được ghi nhận).`);
            else if (!hist) wipe = true;
            if (wipe) {
                const ids = new Set(pays.map(x => x.id));
                state.paymentHistory = (state.paymentHistory || []).filter(x => !ids.has(x.id));
            } else carryOutPlayer(p);
            const d = digitsOf(p.phone);
            if (r && d) { r.kicked = { ...(r.kicked || {}), [d]: Date.now() }; }
            state.players = state.players.filter(x => x.id !== id);
            addAuditLog(`Kick khách ${p.name} khỏi phòng ${r ? r.code : ''}` + (wipe && pays.length ? ` (xóa ${pays.length} giao dịch ${fmtMoney(paySum)})` : ''));
            saveState(); renderAll();
            try { if (typeof renderFinanceTab === 'function') renderFinanceTab(); } catch (e) {}
            toast(`Đã kick ${p.name} khỏi phòng.`, 'success');
        }
        // Xóa một dòng trong sổ thanh toán (vd: ghi nhầm giao dịch).
        function deletePaymentRecord(id) {
            if (guardAdmin()) return;
            const rec = (state.paymentHistory || []).find(x => x.id === id); if (!rec) return;
            if (!confirm(`Xóa giao dịch "${rec.customerName}" ${fmtMoney(rec.amount)} (${rec.date} ${rec.time})?\nChỉ xóa dòng trong sổ thanh toán, không đổi trạng thái đã thu/nợ của khách. Không thể hoàn tác.`)) return;
            state.paymentHistory = state.paymentHistory.filter(x => x.id !== id);
            addAuditLog(`Xóa giao dịch ${rec.customerName} ${fmtMoney(rec.amount)}`);
            saveState(); renderFinanceTab(); toast('Đã xóa giao dịch.', 'success');
        }

        function deleteRoom(id) {
            if (guardAdmin()) return;
            const r = getRoom(id); if (!r) return;
            if (state.matches.some(m => m.roomId === id)) { toast('Phòng đang có trận chưa kết thúc. Hãy kết thúc/hủy trận trước khi xóa.', 'error'); return; }
            const ps = state.players.filter(p => p.roomId === id);
            const msg = `Xóa phòng "${r.name}" (${r.code})?\n` + (ps.length ? `• ${ps.length} khách trong phòng sẽ bị gỡ khỏi phòng (doanh thu của họ vẫn được giữ lại cho ca hiện tại).\n` : '') + `• Lịch sử trận/bảng xếp hạng được giữ nguyên.\nKhông thể hoàn tác.`;
            if (!confirm(msg)) return;
            ps.forEach(p => carryOutPlayer(p));
            state.players = state.players.filter(p => p.roomId !== id);
            state.rooms = state.rooms.filter(x => x.id !== id);
            const wasSel = selectedRoomId === id;
            if (wasSel) selectedRoomId = state.rooms[0]?.id || null;
            try { addAuditLog(`Xóa phòng ${r.code} - ${r.name}`); } catch (e) {}
            saveState(); renderAll(); try { renderQuickRoomChips(); } catch (e) {}
            if (wasSel) { try { switchTab('rooms'); } catch (e) {} }
            toast('Đã xóa phòng ' + r.code, 'success');
        }
        function toggleAutoDispatch() { if (guardAdmin()) return; const r = getRoom(selectedRoomId); if (!r) return; r.autoDispatch = !r.autoDispatch; saveState(); renderRoomDetail(); }
        async function guestPairMatch() {
            if (!isGuest() || !session.roomId) return;
            await refreshBeforeGuestWrite();
            autoPairMatch(session.roomId);
        }
        function autoPairMatch(roomIdArg, silent) {
            // Khách được điều phối (ghép trận) trong phòng của chính mình.
            if (isGuest()) { if (!session.roomId || roomIdArg !== session.roomId) { toast('Bạn chỉ điều phối được trận trong phòng của mình.', 'error'); return; } }
            else if (guardAdmin()) return;
            const r = getRoom(typeof roomIdArg === 'string' ? roomIdArg : selectedRoomId); if (!r) return;
            const say = (m, t) => { if (!silent) toast(m, t); };
            // Chỉ ghép người đang thực sự trong hàng chờ (đã sẵn sàng),
            // đồng thời giữ bộ lọc người đang thi đấu và thứ tự ưu tiên hiện tại.
            const pool = getSmartQueue(r);
            const court = freeCourtFor(r);
            if (!court) { say('Các sân của phòng này đang kín!', 'error'); return; }
            const roomMt = courtMatchType(r, court);
            const required = isSinglesType(roomMt) ? 2 : 4;
            const byGender = g => pool.filter(p => String(p.gender || '').toUpperCase() === g);
            let pk = pool;
            if (roomMt === 'MS') pk = byGender('M');
            else if (roomMt === 'WS') pk = byGender('F');
            else if (roomMt === 'MD') pk = byGender('M');
            else if (roomMt === 'WD') pk = byGender('F');
            else if (roomMt === 'XD') pk = [...byGender('M').slice(0,2), ...byGender('F').slice(0,2)];
            if (pk.length < required) { say(`Nội dung ${MATCH_TYPES[roomMt].label} cần ${required} người phù hợp giới tính đang rảnh.`, 'error'); return; }
            const bet = Math.max(0, num(r.defaultBet));
            if (isSinglesType(roomMt)) {
                pk = pk.slice(0,2).sort((a, b) => effectiveDupr(b, 'singles') - effectiveDupr(a, 'singles'));
                const invalid = validateMatchPlayers(roomMt, [pk[0].id], [pk[1].id]); if (invalid) { say(invalid,'error'); return; }
                pk.forEach(p => p.playedCount = (p.playedCount || 0) + 1);
                state.matches.push({ id: uid('m'), roomId: r.id, courtName: court, matchType: roomMt, teamA: [pk[0].id], teamB: [pk[1].id], startedAt: Date.now(), betEnabled: bet > 0, betQty: bet });
            } else {
                pk = pk.slice(0,4).sort((a, b) => (b.won - b.lost) - (a.won - a.lost));
                let A, B;
                if (roomMt === 'XD') { const men=pk.filter(p=>p.gender==='M'), women=pk.filter(p=>p.gender==='F'); A=[men[0],women[0]]; B=[men[1],women[1]]; }
                else { A=[pk[0],pk[3]]; B=[pk[1],pk[2]]; }
                const invalid = validateMatchPlayers(roomMt, A.map(p=>p.id), B.map(p=>p.id)); if (invalid) { say(invalid,'error'); return; }
                pk.forEach(p => p.playedCount = (p.playedCount || 0) + 1);
                state.matches.push({ id: uid('m'), roomId: r.id, courtName: court, matchType: roomMt, teamA: A.map(p => p.id), teamB: B.map(p => p.id), startedAt: Date.now(), betEnabled: bet > 0, betQty: bet });
            }
            saveState(); playBeep(); renderAll();
            say(`Đã ghép ${required} người vào ${court} (${MATCH_TYPES[roomMt].label})!`, 'success');
        }

        function syncManualMatchCourtType() {
            const r = getRoom(selectedRoomId), court = document.getElementById('mmCourt')?.value.trim();
            const mt = courtMatchType(r, court);
            const sel = document.getElementById('mmMatchType'); if (sel) sel.value = mt;
            updateManualMatchSlots();
        }
        function updateManualMatchSlots() {
            const singles = isSinglesType(document.getElementById('mmMatchType')?.value);
            ['mmA2', 'mmB2'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                el.classList.toggle('hidden', singles);
                el.disabled = singles;
            });
            const title = document.querySelector('#manualMatchModal h3');
            if (title) title.textContent = singles ? '👥 Chọn tay trận đơn (1 VS 1)' : '👥 Chọn tay Đội A / Đội B';
        }

        async function openManualMatchModal() {
            if (isGuest()) { if (!session.roomId) return; selectedRoomId = session.roomId; await refreshBeforeGuestWrite(); }
            else if (guardAdmin()) return;
            const busyIds = busyPlayerIds();
            const list = state.players.filter(p => p.roomId === selectedRoomId && p.approved !== false && !busyIds.has(p.id));
            const r = getRoom(selectedRoomId);
            const mtEl = document.getElementById('mmMatchType');
            if (mtEl) { const court0 = freeCourtFor(r) || courtsOfRoom(r)[0]; mtEl.value = courtMatchType(r,court0); }
            const required = isSinglesType(mtEl?.value) ? 2 : 4;
            if (list.length < required) { toast(`Cần ít nhất ${required} người đang rảnh cho trận ${required === 2 ? 'đơn' : 'đôi'}!`, 'error'); return; }
            const opts = list.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
            ['mmA1', 'mmA2', 'mmB1', 'mmB2'].forEach((id, i) => {
                const el = document.getElementById(id);
                el.innerHTML = opts;
                el.selectedIndex = Math.min(i, list.length - 1);
            });
            updateManualMatchSlots();
            document.getElementById('mmCourt').value = freeCourtFor(r) || courtsOfRoom(r)[0] || 'Sân 1';
            syncManualMatchCourtType();
            document.getElementById('mmQty').value = r ? num(r.defaultBet, 2) : 2;
            document.getElementById('manualMatchModal').classList.remove('hidden');
        }

        async function handleManualMatch(e) {
            if (isGuest()) {
                if (e && e.preventDefault) e.preventDefault();
                if (!session.roomId) return;
                selectedRoomId = session.roomId;
                await refreshBeforeGuestWrite();
                // Chỉ cho chọn người rảnh trong phòng của mình; kiểm tra lại sau khi đồng bộ.
                const chosen = ['mmA1', 'mmA2', 'mmB1', 'mmB2'].map(i => document.getElementById(i)?.value).filter(Boolean);
                const busyNow = busyPlayerIds();
                if (chosen.some(id => busyNow.has(id) || getPlayer(id)?.roomId !== session.roomId)) { toast('Có người vừa vào trận khác. Hãy mở lại và chọn lại.', 'error'); closeModal('manualMatchModal'); renderAll(); return; }
            } else if (guardAdmin(e)) return;
            const court = document.getElementById('mmCourt').value.trim() || 'Sân 1';
            const selectedRoom = getRoom(selectedRoomId);
            if (!selectedRoom || !courtsOfRoom(selectedRoom).includes(court)) { toast('Vui lòng chọn đúng một sân đã được cấu hình trong phòng.', 'error'); return; }
            const mt = courtMatchType(selectedRoom, court);
            const ids = isSinglesType(mt)
                ? [document.getElementById('mmA1').value, document.getElementById('mmB1').value]
                : ['mmA1', 'mmA2', 'mmB1', 'mmB2'].map(i => document.getElementById(i).value);
            if (ids.some(id => !id) || new Set(ids).size !== ids.length) { toast(`Chọn ${ids.length} người khác nhau!`, 'error'); return; }
            if (state.matches.some(m => m.courtName === court) && !confirm(`${court} đang có trận. Vẫn bắt đầu thêm trận ở sân này?`)) return;
            const q = Math.max(0, parseInt(document.getElementById('mmQty').value, 10) || 0);
            if (isDoublesType(mt) && q % 2 !== 0) { toast('Với trận đôi, mức chai của đội phải là số chẵn để chia đều.', 'error'); return; }
            const teamA = isSinglesType(mt) ? [ids[0]] : [ids[0], ids[1]];
            const teamB = isSinglesType(mt) ? [ids[1]] : [ids[2], ids[3]];
            const invalid = validateMatchPlayers(mt, teamA, teamB); if (invalid) { toast(invalid,'error'); return; }
            ids.forEach(id => { const p = getPlayer(id); if (p) p.playedCount = (p.playedCount || 0) + 1; });
            state.matches.push({ id: uid('m'), roomId: selectedRoomId, courtName: court, matchType: mt,
                teamA, teamB,
                startedAt: Date.now(), betEnabled: q > 0, betQty: q });
            saveState(); closeModal('manualMatchModal'); renderAll();
        }

        function matchBetControl(m, guestView) {
            const value = Math.max(0, Math.floor(num(m.betQty, getRoom(m.roomId)?.defaultBet ?? 2)));
            if (isSpectator()) return `<div class="text-[10px] text-slate-400">🥤 Mức chai của đội: <b class="text-lime-300">${value}</b></div>`;
            const locked = !!m.guestFinishRequestedAt;
            return `<div class="flex items-center justify-between gap-2 rounded-lg bg-[#142238] border border-[#40516a] px-2.5 py-2">
                <label class="text-[10px] text-slate-400 flex-1">🥤 Số chai giao lưu trận này (đôi tự chia đều)</label>
                <input type="number" min="0" max="99" step="1" value="${value}" ${locked ? 'disabled' : ''} aria-label="Số chai của trận" onchange="updateMatchBet('${esc(m.id)}',this.value)" class="w-16 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-lime-300 text-center text-xs font-bold">
            </div>`;
        }
        async function updateMatchBet(id, raw) {
            const guest = isGuest();
            if (guest) await refreshBeforeGuestWrite();
            else if (guardAdmin()) return;
            const m = state.matches.find(x => x.id === id);
            if (!m || (guest && m.roomId !== session.roomId)) { toast('Không tìm thấy trận trong phòng của bạn.', 'error'); renderAll(); return; }
            if (guest && m.guestFinishRequestedAt) { toast('Mức chai đã được khóa sau khi gửi yêu cầu XÉ VÉ.', 'error'); renderAll(); return; }
            const q = Number(raw);
            if (!Number.isInteger(q) || q < 0 || q > 99 || (isDoublesType(m.matchType) && q % 2 !== 0)) { toast(isDoublesType(m.matchType) ? 'Với trận đôi, mức chai của đội phải là số chẵn để chia đều.' : 'Số chai phải là số nguyên từ 0 đến 99.', 'error'); renderAll(); return; }
            m.betQty = q; m.betEnabled = q > 0;
            saveState(); renderAll();
            toast('Đã cập nhật mức chai cho trận này.', 'success');
        }
        function finishMatch(id, w, fromGuestConfirm) {
            if (!fromGuestConfirm && guardAdmin()) return;
            const m = state.matches.find(x => x.id === id); if (!m) return;
            if ((state.logs || []).some(l => l.kind === 'match' && l.matchId === m.id && l.status !== 'cancelled')) {
                // Đã ghi nhận trước đó (thiết bị khác): chỉ dọn trận, không tính lại.
                state.matches = state.matches.filter(x => x.id !== id); saveState(); renderAll(); return;
            }
            let finalScore = m.score ? { a: m.score.a, b: m.score.b } : null;
            if (m.score) {
                // Tỉ số khách đã gửi: chỉ ghi nhận sau khi ĐỘI THUA xác nhận, và đội thắng luôn theo tỉ số.
                if (Number(m.score.a) === Number(m.score.b)) { toast('Tỉ số không hợp lệ.', 'error'); return; }
                if (!m.guestLosingTeamConfirmedAt) { toast('Chưa ghi nhận: đang chờ ĐỘI THUA xác nhận tỉ số.', 'error'); return; }
                w = Number(m.score.a) > Number(m.score.b) ? 'A' : 'B';
            }
            if (!finalScore) {
                const saRaw = document.getElementById('sc_a_' + m.id)?.value;
                const sbRaw = document.getElementById('sc_b_' + m.id)?.value;
                if (saRaw !== undefined && sbRaw !== undefined && saRaw !== '' && sbRaw !== '') {
                    const na = Math.min(99, Math.max(0, parseInt(saRaw, 10)));
                    const nb = Math.min(99, Math.max(0, parseInt(sbRaw, 10)));
                    if (Number.isInteger(na) && Number.isInteger(nb)) {
                        if (na === nb) { toast('Pickleball không có hòa — tỉ số hai đội phải khác nhau!', 'error'); return; }
                        finalScore = { a: na, b: nb };
                    }
                }
            }
            if (finalScore && finalScore.a !== finalScore.b) {
                const sug = finalScore.a > finalScore.b ? 'A' : 'B';
                if (sug !== w && !confirm(`Tỉ số ${finalScore.a} - ${finalScore.b} (Đội ${sug} thắng).\nVẫn ghi Đội ${w} thắng?`)) return;
            }
            const winIds = w === 'A' ? m.teamA : m.teamB, loseIds = w === 'A' ? m.teamB : m.teamA;
            // betQty là mức giao lưu của cả đội: đánh đôi chia đều cho 2 người;
            // đánh đơn một người nhận/nộp toàn bộ mức giao lưu.
            const teamBet = m.betEnabled !== false && m.betQty > 0 ? num(m.betQty) : 0;
            const bet = isSinglesType(m.matchType) ? teamBet : teamBet / 2;
            const now = Date.now();
            const rkW = winIds.map(getPlayer).filter(Boolean).map(rankRef), rkL = loseIds.map(getPlayer).filter(Boolean).map(rankRef), rkDay = dayKeyOf(now);
            winIds.forEach(pid => { const p = getPlayer(pid); if (p) { p.won += bet; p.lastFinishedAt = now; } });
            loseIds.forEach(pid => { const p = getPlayer(pid); if (p) { p.lost += bet; p.lastFinishedAt = now; } });
            const winPsForDupr = winIds.map(getPlayer).filter(Boolean);
            const losePsForDupr = loseIds.map(getPlayer).filter(Boolean);
            const duprUpdateRes = applyDuprMatchUpdate(winPsForDupr, losePsForDupr, normMatchType(m.matchType), m, finalScore);
            if (duprUpdateRes.deltaW === 0) {
                toast(`⚖️ DUPR (${duprUpdateRes.mode === 'singles' ? 'Đơn' : 'Đôi'}): ${duprUpdateRes.reason}`, 'info');
            } else {
                toast(`📈 DUPR (${duprUpdateRes.mode === 'singles' ? 'Đơn' : 'Đôi'}): +${duprUpdateRes.deltaW.toFixed(3)} / ${duprUpdateRes.deltaL.toFixed(3)}`, 'success');
            }
            const nm = ids => ids.map(pid => getPlayer(pid)?.name || '?');
            const rmObj = getRoom(m.roomId);
            const facId = rmObj?.facilityId || state.settings.facilities?.[0]?.id || 'fac_main';
            const sesId = m.sessionId || (rmObj?.sessionLabel ? 'ses_' + m.roomId + '_' + rkDay + '_' + nameKey(rmObj.sessionLabel).slice(2, 18) : 'ses_' + m.roomId + '_' + rkDay);
            const mType = normMatchType(m.matchType);
            pushLog({ id: 'lm_' + m.id, kind: 'match', matchId: m.id, matchType: mType, roomId: m.roomId, facilityId: facId, sessionId: sesId, sessionLabel: rmObj?.sessionLabel || '', winTeam: w, time: nowTime(), ts: now, winIds: [...winIds], loseIds: [...loseIds], winNames: nm(winIds), loseNames: nm(loseIds), qty: bet, courtName: m.courtName, score: finalScore, match: JSON.parse(JSON.stringify(m)), undone: false, cancelled: false, status: 'completed', day: rkDay, rk: { w: rkW, l: rkL } });
            state.matches = state.matches.filter(x => x.id !== id);
            saveState(); renderAll();
            const room = getRoom(m.roomId);
            if (room && room.autoDispatch) autoPairMatch(room.id, true);
        }

        let pzGuestFinishBusy = false;
        function processGuestFinishRequests() {
            if (isGuest() || isSpectator() || !session?.role || pzGuestFinishBusy) return;
            const pending = (state.matches || []).filter(m => m.guestFinishRequestedAt && m.guestLosingTeamConfirmedAt && m.score && Number(m.score.a) !== Number(m.score.b));
            if (!pending.length) return;
            pzGuestFinishBusy = true;
            try {
                pending.forEach(m => {
                    const winner = Number(m.score.a) > Number(m.score.b) ? 'A' : 'B';
                    // finishMatch removes the active match after writing its single result log,
                    // so a repeated realtime event cannot count the same match twice.
                    finishMatch(m.id, winner);
                });
            } finally { pzGuestFinishBusy = false; }
        }
        function guestXeveControl(m, id) {
            const a = Number(m.score?.a), b = Number(m.score?.b);
            if (!m.score || a === b) return '<p class="text-[11px] text-amber-300">Chờ tỉ số hợp lệ.</p>';
            if (m.guestLosingTeamConfirmedAt) return '<p class="text-[11px] text-emerald-300">✅ Đội thua đã xác nhận chính xác tỉ số. Đang chờ hệ thống ghi nhận kết quả…</p>';
            const loserIds = a > b ? (m.teamB || []) : (m.teamA || []);
            const phone = String(session?.phone || '').replace(/\D/g, '');
            const me = (state.players || []).find(p => String(p.phone || '').replace(/\D/g, '') === phone && p.roomId === session.roomId);
            if (!me || !loserIds.includes(me.id)) return '<p class="text-[11px] text-amber-300">⏳ Chờ một thành viên ĐỘI THUA bấm xác nhận kết quả.</p>';
            const winner = a > b ? 'A' : 'B';
            return `<div class="rounded-lg bg-lime-400/10 border border-lime-400/30 p-2 text-left"><p class="text-xs text-lime-300 font-bold">Đội ${winner} thắng (${Math.max(a,b)}-${Math.min(a,b)})</p><p class="text-[11px] text-slate-300">Bạn thuộc Đội ${winner === 'A' ? 'B' : 'A'} — đội thua. Hãy kiểm tra đúng tỉ số ${a}-${b} trước khi xác nhận.</p><button onclick="requestGuestXeve('${esc(id)}')" class="w-full mt-2 py-2.5 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 text-sm font-extrabold tracking-wide">☑️ XÁC NHẬN ĐÚNG TỈ SỐ & XÉ VÉ</button></div>`;
        }
        function scoreBlock(m) {
            const s = m.score, id = esc(m.id);
            if (isGuest()) {
                if (s) return `<div class="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-center space-y-2"><p class="text-[11px] text-emerald-300">✅ Tỉ số đã gửi — không thể sửa</p><p class="font-display font-extrabold text-xl text-white">${s.a} <span class="text-slate-500">-</span> ${s.b}</p><p class="text-xs text-lime-300 font-bold">🏆 Đội ${Number(s.a) > Number(s.b) ? 'A' : 'B'} thắng</p>${guestXeveControl(m, id)}</div>`;
                const inp = (k, ph) => `<input type="number" inputmode="numeric" min="0" max="99" id="sc_${k}_${id}" placeholder="${ph}" class="w-full px-2 py-1.5 rounded-lg bg-[#142238] border border-[#40516a] text-white text-center font-mono text-sm outline-none focus:border-[#22d3ee]">`;
                return `<div class="space-y-1.5"><div class="grid grid-cols-[1fr_auto_1fr] gap-2 items-center">${inp('a', 'Đội A')}<span class="text-slate-500">-</span>${inp('b', 'Đội B')}</div><button onclick="submitScore('${id}')" class="w-full py-1.5 rounded bg-[#22d3ee]/15 text-[#22d3ee] text-xs font-bold">🏁 GỬI TỈ SỐ & KẾT THÚC TRẬN</button></div>`;
            }
            if (!s) {
                const inp = (k, ph) => `<input type="number" inputmode="numeric" min="0" max="99" id="sc_${k}_${id}" placeholder="${ph}" class="w-full px-2 py-1 rounded-lg bg-[#142238] border border-[#40516a] text-white text-center font-mono text-xs outline-none focus:border-[#2dd4bf]">`;
                return `<div class="space-y-1.5"><div class="grid grid-cols-[1fr_auto_1fr] gap-1.5 items-center pt-0.5">${inp('a', 'Điểm A')}<span class="text-slate-500 text-xs">-</span>${inp('b', 'Điểm B')}</div><button onclick="submitScore('${id}')" class="w-full py-1.5 rounded bg-[#22d3ee]/15 text-[#22d3ee] text-xs font-bold">🏁 GỬI TỈ SỐ & KẾT THÚC TRẬN</button></div>`;
            }
            const lead = s.a === s.b ? '' : (s.a > s.b ? ' → Đội A thắng' : ' → Đội B thắng');
            return `<div class="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-center"><p class="text-[11px] text-cyan-300">🔔 Khách báo tỉ số${s.by ? ' (' + esc(s.by) + ')' : ''}${lead}</p><p class="font-display font-extrabold text-xl text-white">${s.a} <span class="text-slate-500">-</span> ${s.b}</p><p class="text-[10px] text-slate-400">🔒 Tỉ số đã khóa — không thể sửa/xóa${m.guestLosingTeamConfirmedAt ? ' · ✅ Đội thua đã xác nhận' : ' · ⏳ Chờ đội thua xác nhận'}</p></div>`;
        }
        async function submitScore(id) {
            const a = parseInt((document.getElementById('sc_a_' + id) || {}).value, 10);
            const b = parseInt((document.getElementById('sc_b_' + id) || {}).value, 10);
            if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 99 || b > 99) { toast('Nhập tỉ số hợp lệ cho cả hai đội (0–99)!', 'error'); return; }
            if (a === b) { toast('Pickleball không có hòa — tỉ số hai đội phải khác nhau!', 'error'); return; }
            if (!confirm(`Gửi tỉ số ${a} - ${b}?\nSau khi gửi sẽ KHÔNG thể sửa.`)) return;
            await refreshBeforeGuestWrite();
            const m = state.matches.find(x => x.id === id);
            if (!m) { toast('Trận này đã kết thúc.', 'error'); renderAll(); return; }
            if (isGuest() && session.roomId && m.roomId !== session.roomId) { toast('Bạn không thuộc phòng của trận này.', 'error'); return; }
            if (m.score) { toast('Tỉ số đã được gửi trước đó, không thể sửa.', 'error'); renderAll(); return; }
            m.score = { a, b, by: String(session.phone || session.name || 'Chủ sân').slice(0, 20), at: Date.now() };
            m.winnerTeam = a > b ? 'A' : 'B';
            m.reportedDone = true;
            saveState(); playBeep(); renderAll(); toast('Đã gửi tỉ số!', 'success');
        }
        async function requestGuestXeve(id) {
            if (!isGuest()) return;
            await refreshBeforeGuestWrite();
            const m = state.matches.find(x => x.id === id);
            if (!m || m.roomId !== session.roomId) { toast('Trận không còn trong phòng của bạn.', 'error'); renderAll(); return; }
            const myPhone = String(session.phone || '').replace(/\D/g, '');
            const myPlayer = state.players.find(p => String(p.phone || '').replace(/\D/g, '') === myPhone && p.roomId === session.roomId);
            if (!myPlayer || ![...(m.teamA || []), ...(m.teamB || [])].includes(myPlayer.id)) { toast('Chỉ VĐV tham gia trận này mới được XÉ VÉ.', 'error'); return; }
            if (!m.score || Number(m.score.a) === Number(m.score.b)) { toast('Cần có tỉ số hợp lệ, không hòa, trước khi XÉ VÉ.', 'error'); return; }
            const losingTeam = Number(m.score.a) > Number(m.score.b) ? (m.teamB || []) : (m.teamA || []);
            if (!losingTeam.includes(myPlayer.id)) { toast('Chỉ thành viên ĐỘI THUA mới được xác nhận kết quả trận này.', 'error'); return; }
            if (m.guestLosingTeamConfirmedAt) { toast('Đội thua đã xác nhận kết quả này rồi.', 'info'); return; }
            const confirmedAt = Date.now();
            m.guestFinishRequestedAt = m.guestFinishRequestedAt || confirmedAt;
            m.guestFinishRequestedBy = m.guestFinishRequestedBy || String(session.phone || '').replace(/\D/g, '').slice(-4);
            m.guestLosingTeamConfirmedAt = confirmedAt;
            m.guestLosingTeamConfirmedBy = String(session.phone || '').replace(/\D/g, '').slice(-4);
            // Ghi nhận ngay trên máy khách, không cần chờ thiết bị chủ sân.
            finishMatch(m.id, Number(m.score.a) > Number(m.score.b) ? 'A' : 'B', true);
            toast('✅ Đội thua đã xác nhận — kết quả đã được ghi nhận, thắng/thua và DUPR đã cập nhật.', 'success');
        }
        function editScore(id) { toast('🔒 Tỉ số đã khóa, không thể sửa.', 'error'); }
        function clearScore(id) { toast('🔒 Tỉ số đã khóa, không thể xóa.', 'error'); }
        async function reportMatchDone(id) {
            await refreshBeforeGuestWrite();
            const m = state.matches.find(x => x.id === id);
            if (m) { m.reportedDone = true; saveState(); playBeep(); renderAll(); }
        }
        function cancelMatch(id) {
            if (guardAdmin()) return;
            const m = state.matches.find(x => x.id === id); if (!m) return;
            if (!confirm('Hủy trận này? Không tính thắng/thua và hoàn lại số trận đã chơi.')) return;
            [...m.teamA, ...m.teamB].forEach(pid => { const p = getPlayer(pid); if (p && p.playedCount > 0) p.playedCount -= 1; });
            state.matches = state.matches.filter(x => x.id !== id);
            addAuditLog('Hủy trận ' + m.courtName); saveState(); renderAll();
        }
        function undoLog(id) {
            if (guardAdmin()) return;
            const b = state.logs.find(x => x.id === id); if (!b || b.undone || !(b.winIds || []).length) return;
            const q = b.qty || 0;
            const wins = b.winIds.map(getPlayer).filter(Boolean), loses = b.loseIds.map(getPlayer).filter(Boolean);
            for (const p of wins) if (p.won - q < p.redeemed) { toast(`${p.name} đã nhận nước — hãy thu hồi nước đã phát trước khi hoàn tác!`, 'error'); return; }
            for (const p of loses) if (p.lost - q < p.lostPaid) { toast(`${p.name} đã nộp tiền nước — hãy hoàn tác thu tiền nước trước!`, 'error'); return; }
            if (!confirm('Hoàn tác kết quả này? Số chai thắng/thua sẽ trả về như trước.')) return;
            wins.forEach(p => p.won -= q); loses.forEach(p => p.lost -= q);
            b.undone = true; b.status = 'undone'; b.undoneAt = Date.now();
            syncDerivedToPlayers(state);
            let note = 'Đã hoàn tác!';
            if (b.kind === 'match' && b.match) {
                const busy = busyPlayerIds(), mem = [...b.match.teamA, ...b.match.teamB];
                if (mem.every(pid => getPlayer(pid) && !busy.has(pid))) { state.matches.push(b.match); note = 'Đã hoàn tác — trận được đưa về trạng thái đang đánh.'; }
            }
            addAuditLog('Hoàn tác kết quả: ' + (b.winNames || []).join(', ') + ' / ' + (b.loseNames || []).join(', '));
            saveState(); renderAll(); toast(note, 'success');
        }
        function renderLogLine(b) {
            const names = (ids, fb) => (ids && ids.length ? ids.map((id, i) => getPlayer(id)?.name ?? (fb || [])[i] ?? '?') : (fb || [])).map(esc).join(', ');
            const W = names(b.winIds, b.winNames), L = names(b.loseIds, b.loseNames);
            const txt = b.qty > 0 ? `<b class="text-[#2dd4bf]">${W}</b> húp ${b.qty}c từ <span class="text-[#22d3ee]">${L}</span>` : `<b class="text-[#2dd4bf]">${W}</b> thắng <span class="text-[#22d3ee]">${L}</span> <span class="text-slate-500">(giao lưu vui)</span>`;
            const mtBadge = b.kind === 'match' ? ` ${matchTypeBadge(b.matchType)}` : '';
            const edited = (b.editHistory || []).length ? ` <span class="text-cyan-300 text-[10px]">(đã sửa ${b.editHistory.length} lần)</span>` : '';
            const acts = !isGuest() && (b.winIds || []).length
                ? (!b.undone
                    ? `<button onclick="openEditLogModal('${esc(b.id)}')" class="ml-1.5 px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] font-bold">✏️ Sửa</button><button onclick="undoLog('${esc(b.id)}')" class="ml-1 px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-300 text-[10px] font-bold">↩ Hoàn tác</button>`
                    : `<button onclick="restoreLog('${esc(b.id)}')" class="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">♻️ Khôi phục</button>`)
                : '';
            const sc = b.score ? ` <span class="font-mono text-slate-300">[${b.score.a}-${b.score.b}]</span>` : '';
            return `<div class="p-2.5 rounded bg-[#142238] border border-[#40516a] text-xs ${b.undone ? 'opacity-60' : ''}"><span class="text-slate-500 mr-1">${esc(b.time || '')}</span>${mtBadge} <span class="${b.undone ? 'line-through' : ''}">${txt}</span>${sc}${edited}${b.undone ? ' <span class="text-amber-300 text-[10px]">đã hoàn tác</span>' : ''}${acts}</div>`;
        }

        function renderCourts() {
            document.getElementById('courtsGrid').innerHTML = state.courts.map(c => {
                const m = state.matches.find(x => x.courtName === c.name);
                return `<div class="pz-card p-4"><p class="font-bold text-white">${esc(c.name)}</p><p class="text-xs ${m ? 'text-emerald-300' : 'text-slate-400'}">${m ? '🟢 Đang đánh' : '⚪ Trống'}</p></div>`;
            }).join('');
        }
        function openAddCourtModal() { document.getElementById('addCourtModal').classList.remove('hidden'); }
        function handleAddCourt(e) { if (guardAdmin(e)) return; state.courts.push({ id: 'c_' + Date.now(), code: ncCode.value.toUpperCase(), name: ncName.value, status: 'empty', sessions: 0, hours: 0 }); saveState(); closeModal('addCourtModal'); renderAll(); }

        // ---------- Bảng xếp hạng tuần / tháng ----------
        let rankView = { mode: 'week', off: 0, sort: 'bw', q: '' };
        function setRankMode(m) { rankView.mode = m; rankView.off = 0; if (typeof lbState !== 'undefined') { lbState.timePreset = m === 'week' ? 'thisWeek' : m === 'month' ? 'thisMonth' : 'all'; lbState.shiftOff = 0; } renderRank(); }
        function shiftRank(d) { rankView.off = Math.min(0, rankView.off + d); if (typeof lbState !== 'undefined') { lbState.shiftOff = Math.min(0, lbState.shiftOff + d); } renderRank(); }
        function setRankSort(v) { rankView.sort = v; if (typeof lbState !== 'undefined') { if (v === 'bw') { lbState.tab = 'nh'; lbState.nhSort = 'hupQty'; } else if (v === 'net') { lbState.tab = 'nh'; lbState.nhSort = 'netHigh'; } else if (['gw','gm','wr'].includes(v)) { lbState.tab = 'perf'; lbState.perfSort = v; } } renderRank(); }
        function setRankQuery(v) { rankView.q = String(v || ''); if (typeof lbState !== 'undefined') lbState.q = String(v || ''); renderRank(); }
        function rankRange(off = rankView.off, mode = rankView.mode) {
            const now = new Date(); now.setHours(12, 0, 0, 0);
            const f = d => pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1);
            if (mode === 'week') {
                const s = new Date(now); s.setDate(s.getDate() - ((s.getDay() + 6) % 7) + off * 7);
                const e = new Date(s); e.setDate(e.getDate() + 6);
                return { week: true, from: dayKeyOf(s), to: dayKeyOf(e), label: `Tuần ${f(s)} – ${f(e)}/${e.getFullYear()}` + (off === 0 ? ' (tuần này)' : '') };
            }
            if (mode === 'month') {
                const s = new Date(now.getFullYear(), now.getMonth() + off, 1, 12);
                const e = new Date(s.getFullYear(), s.getMonth() + 1, 0, 12);
                return { from: dayKeyOf(s), to: dayKeyOf(e), month: dayKeyOf(s).slice(0, 7), label: `Tháng ${pad2(s.getMonth() + 1)}/${s.getFullYear()}` + (off === 0 ? ' (tháng này)' : '') };
            }
            return { from: '0000-00-00', to: '9999-99-99', all: true, label: 'Toàn thời gian' };
        }
        function rankCollect(st, r) {
            const out = {};
            const merge = (k, e) => { const t = out[k] = out[k] || { k, n: e.n, gw: 0, gl: 0, bw: 0, bl: 0 }; t.n = e.n; RANK_FIELDS.forEach(x => t[x] += e[x]); };
            const cutoff = dayKeyOf(Date.now() - RANK_KEEP_DAYS * 86400000);
            if (r.week && r.from < cutoff && st.rankWeekly && st.rankWeekly[r.from]) Object.entries(st.rankWeekly[r.from]).forEach(([k, e]) => merge(k, e));
            else {
                Object.entries(st.rankDaily || {}).forEach(([day, m]) => { if (day >= r.from && day <= r.to) Object.entries(m).forEach(([k, e]) => merge(k, e)); });
                Object.entries(st.rankMonthly || {}).forEach(([mk, m]) => { if (r.all || mk === r.month) Object.entries(m).forEach(([k, e]) => merge(k, e)); });
            }
            const byName = {};
            Object.values(out).forEach(x => { if (!x.k.startsWith('n:')) (byName[nameKey(x.n)] = byName[nameKey(x.n)] || []).push(x); });
            Object.values(out).forEach(x => {
                if (!x.k.startsWith('n:')) return;
                const c = byName[x.k];
                if (c && c.length === 1) { RANK_FIELDS.forEach(f => c[0][f] += x[f]); delete out[x.k]; }
            });
            return Object.values(out);
        }
        const rankWr = x => (x.gw + x.gl) ? x.gw / (x.gw + x.gl) : 0;
        const RANK_SORT = {
            bw: { cmp: (a, b) => b.bw - a.bw || b.gw - a.gw || a.bl - b.bl, val: x => x.bw },
            net: { cmp: (a, b) => (b.bl - b.bw) - (a.bl - a.bw) || b.bl - a.bl, val: x => x.bl - x.bw },
            gw: { cmp: (a, b) => b.gw - a.gw || rankWr(b) - rankWr(a) || b.bw - a.bw, val: x => x.gw },
            gm: { cmp: (a, b) => (b.gw + b.gl) - (a.gw + a.gl) || b.gw - a.gw, val: x => x.gw + x.gl },
            wr: { cmp: (a, b) => ((b.gw + b.gl >= 3) - (a.gw + a.gl >= 3)) || rankWr(b) - rankWr(a) || b.gw - a.gw, val: x => (x.gw + x.gl >= 3) ? Math.round(rankWr(x) * 10000) : -1 }
        };
        function rankSorted(r, sort) {
            const S = RANK_SORT[sort] || RANK_SORT.bw, rows = rankCollect(state, r).sort(S.cmp);
            let prev = null, pr = 0;
            rows.forEach((x, i) => { const v = S.val(x); if (prev === null || v !== prev) { pr = i + 1; prev = v; } x.rank = pr; x.ok = !(sort === 'wr' && v < 0); });
            return rows;
        }
        function renderRank() { if (typeof lbRender === 'function') lbRender(); }
        let rankDayStamp = dayKeyOf(Date.now());
        setInterval(() => {
            const d = dayKeyOf(Date.now());
            if (d === rankDayStamp || !state.players) return;
            rankDayStamp = d; rankSync(state);
            if (session.role && !isGuest()) saveState();
            renderRank();
        }, 60000);

        function rankPeople() {
            const m = {};
            [state.rankMonthly, state.rankDaily].forEach(st => Object.values(st || {}).forEach(b => Object.entries(b).forEach(([k, e]) => m[k] = e.n)));
            state.players.forEach(p => m[playerKey(p)] = p.name);
            return m;
        }
        function rankTarget(day) {
            const cutoff = dayKeyOf(Date.now() - RANK_KEEP_DAYS * 86400000);
            return day >= cutoff ? { store: 'rankDaily', bucket: day } : { store: 'rankMonthly', bucket: day.slice(0, 7) };
        }
        function openRankEdit() {
            if (guardAdmin()) return;
            const ppl = rankPeople();
            document.getElementById('reSel').innerHTML = Object.entries(ppl).sort((a, b) => a[1].localeCompare(b[1], 'vi')).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('');
            document.getElementById('reDate').value = dayKeyOf(Date.now());
            document.getElementById('reName').value = ''; document.getElementById('rePhone').value = '';
            loadRankEditValues();
            document.getElementById('rankEditModal').classList.remove('hidden');
        }
        function loadRankEditValues() {
            const k = document.getElementById('reSel').value, day = document.getElementById('reDate').value;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
            const t = rankTarget(day), e = ((state[t.store] || {})[t.bucket] || {})[k] || { gw: 0, gl: 0, bw: 0, bl: 0 };
            ['gw', 'gl', 'bw', 'bl'].forEach(f => document.getElementById('re' + f[0].toUpperCase() + f[1]).value = e[f]);
            document.getElementById('reHint').textContent = t.store === 'rankMonthly' ? `Ngày này đã được gộp vào tháng ${t.bucket.slice(5)}/${t.bucket.slice(0, 4)} — số liệu sửa ở đây là của CẢ THÁNG.` : '';
        }
        function saveRankEdit(e) {
            if (guardAdmin(e)) return;
            const name = document.getElementById('reName').value.trim().slice(0, 60), phone = document.getElementById('rePhone').value;
            const ppl = rankPeople();
            const key = name ? playerKey({ name, phone }) : document.getElementById('reSel').value;
            const dispName = name || ppl[key];
            const day = document.getElementById('reDate').value;
            if (!key || !dispName) { toast('Chọn VĐV hoặc nhập tên người mới!', 'error'); return; }
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > dayKeyOf(Date.now())) { toast('Ngày không hợp lệ!', 'error'); return; }
            const v = id => Math.min(99999, Math.max(0, Math.floor(num(document.getElementById(id).value))));
            const e2 = { n: dispName, gw: v('reGw'), gl: v('reGl'), bw: v('reBw'), bl: v('reBl') };
            const t = rankTarget(day);
            state[t.store] = state[t.store] || {};
            const b = state[t.store][t.bucket] = state[t.store][t.bucket] || {};
            if (!e2.gw && !e2.gl && !e2.bw && !e2.bl) delete b[key]; else b[key] = e2;
            if (!Object.keys(b).length) delete state[t.store][t.bucket];
            addAuditLog(`Chỉnh số liệu xếp hạng ${dispName} (${day}): thắng ${e2.gw}, thua ${e2.gl}, húp ${e2.bw}, nộp ${e2.bl}`);
            saveState(); closeModal('rankEditModal'); renderAll(); toast('Đã cập nhật số liệu xếp hạng!', 'success');
        }
        function confirmRankEst() { if (guardAdmin()) return; state.rankEst = false; saveState(); renderRank(); }
        function exportRankCsv() { if (typeof lbExportCsv === 'function') lbExportCsv(); }

        function renderAthletes() {
            const tbody = document.getElementById('athletesTableBody');
            if (!tbody) return;
            const active = {};
            state.matches.forEach(m => [...m.teamA, ...m.teamB].forEach(id => active[id] = (active[id] || 0) + 1));
            const people = {};
            state.players.forEach(p => {
                const k = playerKey(p);
                const hasExplicitDupr = p.dupr !== undefined && p.dupr !== null && p.dupr !== '' && Number.isFinite(Number(p.dupr)) && Number(p.dupr) >= 1.5 && Number(p.dupr) <= 7.0;
                const dVal = typeof effectiveDupr === 'function' ? effectiveDupr(p) : (hasExplicitDupr ? Number(p.dupr) : 2.0);
                const x = people[k] = people[k] || { k, sample: p, name: p.name, phone: p.phone, level: p.level, dupr: dVal, hasExplicitDupr, rooms: [], played: 0, won: 0, lost: 0 };
                if (hasExplicitDupr) {
                    if (!x.hasExplicitDupr || dVal >= x.dupr) x.dupr = dVal;
                    x.hasExplicitDupr = true;
                } else if (!x.hasExplicitDupr && dVal > x.dupr) {
                    x.dupr = dVal;
                }
                const code = getRoom(p.roomId)?.code;
                if (code && !x.rooms.includes(code)) x.rooms.push(code);
                x.played += Math.max(0, (p.playedCount || 0) - (active[p.id] || 0));
                x.won += p.won;
                x.lost += p.lost;
            });
            const canEdit = !isGuest() && !isSpectator() && !!session.role;
            const canDeleteAthlete = session.role === 'admin';
            tbody.innerHTML = Object.values(people).map(x => {
                const safeK = esc(x.k).replace(/'/g, '&#39;');
                const safeN = esc(x.name).replace(/'/g, '&#39;');
                const dS = effectiveDupr(x.sample || { dupr: x.dupr, level: x.level }, 'singles');
                const dD = effectiveDupr(x.sample || { dupr: x.dupr, level: x.level }, 'doubles');
                const duprCell = `<div class="inline-flex flex-col items-center gap-1">
                    <div class="flex flex-wrap items-center justify-center gap-1">
                        <span ${canEdit ? `onclick="editAthleteDupr('${safeK}', '${safeN}', ${dS}, 'singles')" title="Bấm để sửa DUPR Đơn"` : ''} class="font-mono font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded text-[11px] ${canEdit ? 'cursor-pointer hover:bg-amber-500/20 transition' : ''}">Đơn ${dS.toFixed(3)} <span class="opacity-75 text-[9px]">(${duprReliability(x.sample || {}, 'singles')}%)</span></span>
                        <span ${canEdit ? `onclick="editAthleteDupr('${safeK}', '${safeN}', ${dD}, 'doubles')" title="Bấm để sửa DUPR Đôi"` : ''} class="font-mono font-bold text-[#22d3ee] bg-[#22d3ee]/10 border border-[#22d3ee]/30 px-1.5 py-0.5 rounded text-[11px] ${canEdit ? 'cursor-pointer hover:bg-[#22d3ee]/20 transition' : ''}">Đôi ${dD.toFixed(3)} <span class="opacity-75 text-[9px]">(${duprReliability(x.sample || {}, 'doubles')}%)</span></span>
                    </div>
                </div>`;
                return `<tr>
                    <td class="py-2 px-3 font-semibold text-white">${esc(x.name)}<div class="text-[10px] text-slate-500 font-normal">${esc(x.rooms.join(', '))}</div></td>
                    <td class="py-2 px-3 text-xs">${esc(x.phone || '-')}</td>
                    <td class="py-2 px-3 text-xs">${esc(x.level)}</td>
                    <td class="py-2 px-3 text-center">${duprCell}</td>
                    <td class="py-2 px-3 text-center">${x.played}</td>
                    <td class="py-2 px-3 text-center">+${x.won}/-${x.lost}</td>
                    <td class="py-2 px-3 text-center">${canDeleteAthlete ? `<button type="button" onclick="deleteAthleteFromVenue('${safeK}')" class="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-400/25 text-rose-300 text-[10px] font-bold whitespace-nowrap">🗑 Xóa</button>` : '<span class="text-slate-600">—</span>'}</td>
                </tr>`;
            }).join('') || '<tr><td colspan="6" class="py-6 text-center text-xs text-slate-500">Chưa có dữ liệu vận động viên.</td></tr>';
        }

        function deleteAthleteFromVenue(key) {
            if (session.role !== 'admin') { toast('Chỉ chủ sân mới có quyền xóa vận động viên.', 'error'); return; }
            const targets = (state.players || []).filter(p => playerKey(p) === key);
            if (!targets.length) { toast('Không tìm thấy vận động viên trong danh sách.', 'error'); renderAthletes(); return; }
            const busy = busyPlayerIds();
            if (targets.some(p => busy.has(p.id))) { toast('Vận động viên đang trong trận. Hãy kết thúc hoặc hủy trận trước khi xóa.', 'error'); return; }
            const first = targets[0];
            const rooms = [...new Set(targets.map(p => getRoom(p.roomId)?.code).filter(Boolean))];
            const historyCount = targets.reduce((sum, p) => sum + Math.max(0, Number(p.playedCount || 0)), 0);
            const question = `Xóa vận động viên "${first.name}" khỏi danh sách sân?\n• Số bản ghi phòng sẽ xóa: ${targets.length}\n• Phòng: ${rooms.join(', ') || 'Không xác định'}\n• Số trận đã ghi nhận: ${historyCount}\n\nDoanh thu/công nợ còn lại sẽ được kết chuyển vào sổ ca; thao tác xóa hồ sơ khỏi danh sách không thể hoàn tác.`;
            if (!confirm(question)) return;
            targets.forEach(carryOutPlayer);
            const ids = new Set(targets.map(p => p.id));
            state.players = (state.players || []).filter(p => !ids.has(p.id));
            addAuditLog(`Chủ sân xóa vận động viên ${first.name} khỏi danh sách (${rooms.join(', ') || 'sân'}).`);
            saveState(); renderAll(); toast(`Đã xóa ${first.name} khỏi danh sách vận động viên.`, 'success');
        }

        function editAthleteDupr(key, name, currentDupr, mode = 'doubles') {
            if (guardAdmin()) return;
            const isS = mode === 'singles';
            const label = isS ? 'Đơn (Singles)' : 'Đôi (Doubles)';
            const raw = prompt(`Cập nhật điểm DUPR ${label} cho VĐV "${name}" (từ 2.000 đến 8.000):`, Number(currentDupr || 2.0).toFixed(3));
            if (raw === null) return;
            const parsed = parseFloat(String(raw).replace(',', '.'));
            if (!Number.isFinite(parsed) || parsed < 2.0 || parsed > 8.0) {
                toast('Điểm DUPR không hợp lệ. Vui lòng nhập từ 2.000 đến 8.000.', 'error');
                return;
            }
            const nextDupr = Math.round(parsed * 1000) / 1000;
            let count = 0;
            state.players.forEach(p => {
                if (playerKey(p) === key) {
                    if (isS) p.duprSingles = nextDupr;
                    else { p.duprDoubles = nextDupr; p.dupr = nextDupr; }
                    count++;
                }
            });
            if (count > 0) {
                addAuditLog(`Cập nhật DUPR ${label} cho VĐV ${name}: ${Number(currentDupr || 2.0).toFixed(3)} → ${nextDupr.toFixed(3)} (${count} bản ghi)`);
                saveState();
                renderAll();
                toast(`Đã cập nhật DUPR ${label} ${nextDupr.toFixed(3)} cho ${name}!`, 'success');
            }
        }

        function getFunTitleForPlayer(p) {
            if (!p) return '🏓 Tay Vợt Nhiệt Huyết';
            if ((p.lost || 0) >= 3 && p.lost > p.won) return '💸 Vua Nộp';
            if ((p.won || 0) >= 4 && p.won > p.lost) return '👑 Vua Húp';
            if ((p.won || 0) > 0 && (p.lost || 0) === 0 && (p.playedCount || 0) >= 3) return '🔥 Chiến Thần Kitchen';
            if ((p.playedCount || 0) >= 4) return '💪 Đôi Tay Không Mỏi';
            return '✨ Đại Sứ Vui Vẻ';
        }

        function renderWaterTab() {
            const guest = isGuest();
            const players = (guest && session.roomId ? state.players.filter(p => p.roomId === session.roomId) : state.players).filter(p => p.approved !== false);
            const king = [...players].sort((a, b) => b.won - a.won || a.lost - b.lost)[0];
            const spon = [...players].sort((a, b) => b.lost - a.lost || a.won - b.won)[0];
            document.getElementById('kingName').textContent = king && king.won > 0 ? king.name : 'Chưa có';
            document.getElementById('kingStats').textContent = king && king.won > 0 ? `Húp ${king.won} chai` : '';
            document.getElementById('sponsorName').textContent = spon && spon.lost > 0 ? spon.name : 'Chưa có';
            document.getElementById('sponsorStats').textContent = spon && spon.lost > 0 ? `Nộp ${spon.lost} chai` : '';

            const titles = [
                ['💸', 'Vua Nộp', spon && spon.lost > 0 ? spon.name : 'Chưa có'],
                ['👑', 'Vua Húp', king && king.won > 0 ? king.name : 'Chưa có'],
                ['🔥', 'Chiến Thần Kitchen', players.find(p => p.won > 0 && p.lost === 0 && (p.playedCount || 0) >= 3)?.name || 'Chưa có'],
                ['💪', 'Đôi Tay Không Mỏi', [...players].sort((a, b) => (b.playedCount || 0) - (a.playedCount || 0))[0]?.name || 'Chưa có']
            ];
            document.getElementById('funTitlesGrid').innerHTML = titles.map(([ic, t, n]) => `<div class="p-3 rounded-xl bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-[#2dd4bf] font-bold">${ic} ${t}</p><p class="font-bold text-white text-sm mt-0.5">${esc(n)}</p></div>`).join('');

            const prods = state.waterProducts;
            const prodOpts = prods.map(w => `<option value="${esc(w.id)}" ${w.id === lastRedeemProd ? 'selected' : ''} ${stockOf(w) < 1 ? 'disabled' : ''}>${esc(w.name)} (${stockOf(w)})</option>`).join('');
            document.getElementById('waterBalanceBody').innerHTML = players.map(p => {
                const b = billOf(p), owe = owedBottles(p);
                let act = '<span class="text-slate-600 text-xs">—</span>';
                if (!guest) {
                    act = '<div class="flex justify-end items-center gap-1">';
                    if (owe > 0) act += `<select id="rdp_${esc(p.id)}" onchange="lastRedeemProd=this.value" class="px-1.5 py-1 rounded bg-[#142238] border border-[#40516a] text-[11px] text-white max-w-[130px]">${prodOpts}</select><button onclick="redeemWater('${esc(p.id)}')" class="px-2 py-1 rounded bg-[#2dd4bf]/20 text-[#2dd4bf] text-[11px] font-bold whitespace-nowrap">Phát 1</button>`;
                    if (p.redeemed > 0) act += `<button onclick="unRedeemWater('${esc(p.id)}')" title="Thu hồi 1 chai đã phát" class="px-2 py-1 rounded bg-slate-700/60 text-slate-300 text-[11px] font-bold">↩</button>`;
                    act += '</div>';
                }
                const debt = b.debtQty > 0 ? `<span class="text-amber-300 font-bold">${b.debtQty} chai • ${fmtMoney(b.waterDue)}</span>` : (p.lost > 0 ? '<span class="text-emerald-400 text-xs">Đã thu đủ</span>' : '<span class="text-slate-500">—</span>');
                return `<tr><td class="py-2 px-3 font-semibold text-white">${esc(p.name)}</td><td class="py-2 px-3 text-xs">${esc(getRoom(p.roomId)?.code || '-')}</td><td class="py-2 px-3 text-center text-[#2dd4bf] font-bold">+${p.won}</td><td class="py-2 px-3 text-center text-[#22d3ee] font-bold">-${p.lost}</td><td class="py-2 px-3 text-center">${p.redeemed}/${p.won}${owe > 0 ? ` <span class="text-amber-300 text-[11px]">(còn ${owe})</span>` : ''}</td><td class="py-2 px-3 text-right font-mono">${debt}</td><td class="py-2 px-3 text-right">${act}</td></tr>`;
            }).join('');
        }
        let lastRedeemProd = null;
        function redeemWater(pid) {
            if (guardAdmin()) return;
            const p = getPlayer(pid); if (!p) return;
            if (owedBottles(p) < 1) { toast('Người này không còn chai để nhận!', 'error'); return; }
            const sel = document.getElementById('rdp_' + pid);
            const w = state.waterProducts.find(x => x.id === (sel && sel.value));
            if (!w) { toast('Chưa chọn sản phẩm nước!', 'error'); return; }
            if (stockOf(w) < 1) { toast('Hết hàng: ' + w.name, 'error'); return; }
            lastRedeemProd = w.id;
            w.outQty += 1; p.redeemed += 1; p.redeemHistory.push(w.id);
            addAuditLog(`Phát 1 ${w.name} cho ${p.name}`);
            saveState(); renderAll();
        }
        function unRedeemWater(pid) {
            if (guardAdmin()) return;
            const p = getPlayer(pid); if (!p || p.redeemed < 1) return;
            if (!confirm(`Thu hồi 1 chai đã phát cho ${p.name}? (trả lại kho)`)) return;
            const prod = p.redeemHistory.pop();
            const w = prod && state.waterProducts.find(x => x.id === prod);
            if (w && w.outQty > 0) w.outQty -= 1;
            p.redeemed -= 1;
            addAuditLog(`Thu hồi 1 chai đã phát của ${p.name}`);
            saveState(); renderAll();
        }

        function openOffCourtModal() {
            if (guardAdmin()) return;
            const opts = state.players.filter(p => p.approved !== false).map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(getRoom(p.roomId)?.code || '-')})</option>`).join('');
            document.getElementById('ocWinner').innerHTML = opts; document.getElementById('ocLoser').innerHTML = opts;
            document.getElementById('offCourtModal').classList.remove('hidden');
        }
        function handleOffCourtLog(e) {
            if (guardAdmin(e)) return;
            const w = getPlayer(document.getElementById('ocWinner').value), l = getPlayer(document.getElementById('ocLoser').value);
            const q = Math.max(1, parseInt(document.getElementById('ocQty').value, 10) || 1);
            if (!w || !l) return;
            if (w.id === l.id) { toast('Người thắng và người thua phải khác nhau!', 'error'); return; }
            w.won += q; l.lost += q;
            const rkDay = dayKeyOf(Date.now()), rkW = [rankRef(w)], rkL = [rankRef(l)];
            const nowTs = Date.now(), rmW = getRoom(w.roomId);
            const facId = rmW?.facilityId || state.settings.facilities?.[0]?.id || 'fac_main';
            const sesId = rmW?.sessionLabel ? 'ses_' + w.roomId + '_' + rkDay + '_' + nameKey(rmW.sessionLabel).slice(2, 18) : 'ses_' + w.roomId + '_' + rkDay;
            pushLog({ id: uid('l'), kind: 'off', roomId: w.roomId, loseRoomId: l.roomId, facilityId: facId, sessionId: sesId, sessionLabel: rmW?.sessionLabel || '', time: nowTime(), ts: nowTs, winIds: [w.id], loseIds: [l.id], winNames: [w.name], loseNames: [l.name], qty: q, undone: false, cancelled: false, status: 'completed', day: rkDay, rk: { w: rkW, l: rkL } });
            addAuditLog(`Giao lưu ngoài sân: ${w.name} thắng ${l.name} ${q} chai`);
            saveState(); closeModal('offCourtModal'); renderAll();
        }

        function renderInventory() {
            document.getElementById('inventoryBody').innerHTML = state.waterProducts.map(w => {
                const st = stockOf(w), cls = st <= 0 ? 'text-rose-400' : st <= LOW_STOCK ? 'text-amber-300' : 'text-[#2dd4bf]';
                return `<tr><td class="py-2 px-3 text-white font-semibold">${esc(w.name)}</td><td class="py-2 px-3 text-center">${w.opening}</td><td class="py-2 px-3 text-center text-emerald-400">+${w.inQty}</td><td class="py-2 px-3 text-center text-[#22d3ee]">-${w.outQty}</td><td class="py-2 px-3 text-center font-bold ${cls}">${st}${st <= LOW_STOCK ? ' ⚠️' : ''}</td></tr>`;
            }).join('');
        }
        function openWaterTxModal() {
            if (guardAdmin()) return;
            document.getElementById('wtProduct').innerHTML = state.waterProducts.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
            document.getElementById('waterTxModal').classList.remove('hidden');
        }
        function handleWaterTx(e) {
            if (guardAdmin(e)) return;
            const w = state.waterProducts.find(x => x.id === document.getElementById('wtProduct').value);
            const q = Math.max(1, parseInt(document.getElementById('wtQty').value, 10) || 1);
            const type = document.getElementById('wtType').value;
            if (!w) return;
            if ((type === 'out' || type === 'adjneg') && q > stockOf(w)) { toast(`Tồn kho không đủ (còn ${stockOf(w)})!`, 'error'); return; }
            if (type === 'in') w.inQty += q;
            else if (type === 'out') w.outQty += q;
            else if (type === 'adj') w.adjQty += q;
            else if (type === 'adjneg') w.adjQty -= q;
            addAuditLog(`Kho ${w.name}: ${{ in: 'nhập', out: 'xuất', adj: 'kiểm kê +', adjneg: 'kiểm kê −' }[type]} ${q}`);
            saveState(); closeModal('waterTxModal'); renderAll();
        }

        function statusBadge(b) {
            if (!b.ticketEligible && b.debtQty <= 0 && b.onlinePaid <= 0) return '<span class="text-slate-400 font-bold">Chưa bắt đầu xé vé</span>';
            if (b.due <= 0) return `<span class="text-emerald-400 font-bold">${b.onlinePaid > 0 ? 'Đã chuyển khoản' : 'Đã thu đủ'}</span>`;
            if (b.onlinePaid > 0) return '<span class="text-amber-300 font-bold">Chuyển khoản 1 phần</span>';
            if (b.paid > 0) return '<span class="text-amber-300 font-bold">Thu một phần</span>';
            return '<span class="text-rose-300 font-bold">Chưa thu</span>';
        }
        function renderBillingTab() {
            const q = (document.getElementById('billSearch')?.value || '').toLowerCase().trim();
            const list = state.players.filter(p => p.approved !== false);
            let rev = 0, paid = 0, due = 0, contrib = 0, debtQty = 0;
            list.forEach(p => { const b = billOf(p); rev += b.total; paid += b.paid; due += b.due; contrib += p.lost; debtQty += b.debtQty; });
            document.getElementById('billTotalRevenue').textContent = fmtMoney(rev);
            document.getElementById('billTotalPaid').textContent = fmtMoney(paid);
            document.getElementById('billTotalUnpaid').textContent = fmtMoney(due);
            document.getElementById('billTotalContrib').textContent = `${contrib} chai` + (debtQty ? ` • chưa thu ${debtQty}` : '');
            document.getElementById('billingTableBody').innerHTML = list
                .filter(p => !q || p.name.toLowerCase().includes(q) || String(p.phone || '').includes(q))
                .map(p => ({ p, b: billOf(p) })).sort((x, y) => y.b.due - x.b.due)
                .map(({ p, b }) => {
                    const id = esc(p.id);
                    const btn = (cls, fn, label) => `<button onclick="${fn}('${id}')" class="px-2 py-1 rounded ${cls} text-xs font-bold">${label}</button>`;
                    let acts = '';
                    if (b.due > 0) acts += btn('pz-btn-sub', 'openQrModal', 'QR');
                    if (b.ticketEligible) acts += btn('bg-emerald-500/20 text-emerald-300', 'toggleTicketPaid', b.ticketPaidToday ? 'Hoàn vé' : 'Thu vé');
                    else acts += '<span class="px-2 py-1 text-[11px] text-slate-500">Chưa bắt đầu xé vé</span>';
                    if (b.debtQty > 0) acts += btn('bg-cyan-500/20 text-cyan-300', 'payWater', 'Thu nước');
                    else if (p.lostPaid > 0) acts += btn('bg-slate-700/60 text-slate-300', 'undoWaterPayment', 'Hoàn nước');
                    if (b.due > 0) acts += btn('bg-[#2dd4bf]/20 text-[#2dd4bf]', 'payAll', 'Thu hết');
                    return `<tr><td class="py-2 px-3 text-white font-semibold">${esc(p.name)}<div class="text-[10px] text-slate-500 font-normal">${esc(p.phone || '')}</div></td><td class="py-2 px-3 text-xs">${esc(getRoom(p.roomId)?.code || '-')}</td><td class="py-2 px-3 font-mono ${b.due > 0 ? 'text-[#2dd4bf]' : 'text-slate-500'}">${fmtMoney(b.due)}</td><td class="py-2 px-3 text-[11px] text-slate-400 leading-snug">Vé ${fmtMoney(b.ticket)} ${b.ticketPaidToday ? '✓' : (b.ticketEligible ? '• chưa thu' : '• chưa bắt đầu')}<br>Nước: thua ${p.lost}, đã thu ${p.lostPaid}${b.debtQty ? `, <span class="text-amber-300">nợ ${b.debtQty} = ${fmtMoney(b.waterDue)}</span>` : ''}</td><td class="py-2 px-3 text-center text-xs">${statusBadge(b)}</td><td class="py-2 px-3 text-right space-x-1 whitespace-nowrap">${acts}</td></tr>`;
                }).join('') || '<tr><td colspan="6" class="py-4 px-3 text-xs text-slate-500 text-center">Chưa có khách.</td></tr>';
        }
        function renderGuestBilling() {
            const guestPhone = digitsOf(session.phone);
            const mine = state.players.filter(p => p.approved !== false && guestPhone && digitsOf(p.phone) === guestPhone);
            // Chỉ hiển thị hóa đơn gắn với đúng số điện thoại đang đăng nhập; tuyệt đối không fallback sang cả phòng.
            const list = mine;
            const note = !mine.length ? '<p class="text-xs text-slate-500">Chưa tìm thấy hóa đơn cá nhân theo số điện thoại này. Thông tin thanh toán của người chơi khác không được hiển thị.</p>' : '';
            const playerCards = list.map(p => {
                const b = billOf(p);
                const pay = b.due > 0 ? `<button onclick="openQrModal('${esc(p.id)}')" class="pz-btn-lime px-3 py-1.5 rounded-lg text-xs">Thanh toán QR</button>` : '<span class="text-emerald-400 text-xs font-bold">✅ Đã thu đủ</span>';
                const onlineStatus = b.onlinePaid > 0 ? `<p class="text-[10px] text-amber-300">${b.due > 0 ? 'Chuyển khoản một phần' : 'Đã chuyển khoản'} • SePay đã nhận ${fmtMoney(b.onlinePaid)}</p>` : '';
                return `<div class="p-4 rounded-xl bg-[#142238] border border-[#40516a] flex justify-between items-center gap-3"><div><p class="font-bold text-white">${esc(p.name)}</p><p class="text-xs text-[#2dd4bf] font-mono">Còn phải nộp: ${fmtMoney(b.due)}</p><p class="text-[11px] text-slate-400">Vé ${fmtMoney(b.ticket)}${b.ticketPaidToday ? ' ✓' : (!b.ticketEligible ? ' • chưa bắt đầu' : '')} • Thua ${p.lost} chai${b.debtQty ? ` (nợ ${b.debtQty})` : ''} • Thắng ${p.won} chai${owedBottles(p) ? ` (còn ${owedBottles(p)} chưa nhận)` : ''}</p>${onlineStatus}</div>${pay}</div>`;
            }).join('');
            const bookingCards = (state.bookings || []).filter(b => guestPhone && digitsOf(b.customerPhone) === guestPhone && b.status !== 'cancelled').map(b => {
                const due = Math.max(0, num(b.netAmount) - num(b.paidAmount));
                return `<div class="p-4 rounded-xl bg-[#142238] border border-[#40516a] flex justify-between items-center gap-3"><div><p class="font-bold text-white">Đặt sân • ${esc(b.courtName)}</p><p class="text-xs text-slate-400">${esc(b.date)} • ${esc(b.start)}–${esc(b.end)}</p><p class="text-xs text-[#2dd4bf] font-mono">Còn phải nộp: ${fmtMoney(due)}</p><p class="text-[10px] ${due > 0 && b.paidAmount > 0 ? 'text-amber-300' : 'text-slate-400'}">${due <= 0 ? 'Đã thanh toán' : b.paidAmount > 0 ? 'Chuyển khoản 1 phần / đã thu một phần' : 'Chưa thanh toán'} • Đã thu ${fmtMoney(b.paidAmount)}</p></div>${due > 0 ? `<button onclick="openBookingQrModal('${esc(b.id)}')" class="pz-btn-lime px-3 py-1.5 rounded-lg text-xs">Thanh toán QR</button>` : '<span class="text-emerald-400 text-xs font-bold">✅ Đã thu đủ</span>'}</div>`;
            }).join('');
            const memberCards = (state.memberships || []).filter(m => guestPhone && digitsOf(m.customerPhone) === guestPhone).map(m => {
                const plan = (state.memberPlans || []).find(x => x.id === m.planId);
                const total = num(m.totalAmount, num(plan?.price, num(m.paidAmount)));
                const due = Math.max(0, total - num(m.paidAmount));
                return `<div class="p-4 rounded-xl bg-[#142238] border border-[#40516a] flex justify-between items-center gap-3"><div><p class="font-bold text-white">Gói thành viên • ${esc(m.planName || 'Thành viên')}</p><p class="text-xs text-slate-400">${esc(m.startDate || '')} – ${esc(m.endDate || '')}</p><p class="text-xs text-[#2dd4bf] font-mono">Còn phải nộp: ${fmtMoney(due)}</p><p class="text-[10px] ${due > 0 ? 'text-amber-300' : 'text-emerald-400'}">${due > 0 ? 'Chưa thanh toán đủ' : 'Đã thanh toán'} • Đã thu ${fmtMoney(m.paidAmount)}</p></div>${due > 0 ? `<button onclick="openMembershipQrModal('${esc(m.id)}')" class="pz-btn-lime px-3 py-1.5 rounded-lg text-xs">Thanh toán QR</button>` : '<span class="text-emerald-400 text-xs font-bold">✅ Đã thu đủ</span>'}</div>`;
            }).join('');
            const cards = playerCards + bookingCards;
            const personalHeading = `<p class="text-xs text-slate-500">Khách: <b class="text-slate-800">${esc(session.name || mine[0]?.name || 'Khách')}</b></p>`;
            const paymentTarget = document.getElementById('pzGuestPaymentResult') || document.getElementById('guestBillResult');
            if (paymentTarget) paymentTarget.innerHTML = personalHeading + note + (cards || '<p class="text-xs text-slate-500">Chưa có khoản cần thanh toán của bạn.</p>');
        }
        async function finishMyXeveSession() {
            if (!isGuest()) return;
            if (!confirm('Kết thúc phiên xé vé của bạn? Những người chơi khác vẫn tiếp tục hoạt động.')) return;
            await refreshBeforeGuestWrite();
            const phone = digitsOf(session.phone);
            const mine = state.players.filter(p => p.approved !== false && p.roomId === session.roomId && phone && digitsOf(p.phone) === phone);
            if (!mine.length) { toast('Không tìm thấy hồ sơ xé vé của bạn trong phòng này.', 'error'); return; }
            const myIds = mine.map(p => p.id);
            if ((state.matches || []).some(m => [...(m.teamA || []), ...(m.teamB || [])].some(id => myIds.includes(id)))) {
                toast('Chưa thể kết thúc: bạn đang có trận chưa được ghi nhận kết quả. Hãy hoàn tất tỉ số/xác nhận trước.', 'error'); return;
            }
            const bills = mine.map(p => ({ p, b: billOf(p) }));
            const due = bills.reduce((sum, x) => sum + num(x.b.due), 0);
            if (due > 0) {
                toast(`Chưa thể kết thúc: bạn còn nợ ${fmtMoney(due)}. Vui lòng thanh toán đủ trước.`, 'error');
                renderGuestBilling(); return;
            }
            const totalWon = mine.reduce((n,p) => n + num(p.won), 0);
            const totalLost = mine.reduce((n,p) => n + num(p.lost), 0);
            const totalPlayed = mine.reduce((n,p) => n + num(p.playedCount), 0);
            const summary = `TỔNG KẾT XÉ VÉ\nKhách: ${session.name || mine[0].name}\nSố trận: ${totalPlayed}\nChai thắng: ${totalWon}\nChai thua: ${totalLost}\nCông nợ còn lại: ${fmtMoney(due)}\n\nPhiên của bạn sẽ kết thúc. Những người khác vẫn tiếp tục.`;
            alert(summary);
            clearPersistentGuestSession();
            logout(true);
        }
        function setTicketPaid(p, on) {
            if (on) {
                const b = billOf(p);
                if (!b.ticketEligible) return false;
                if (b.ticketPaidToday) return true;
                p.ticketPaid = true; p.ticketPaidAmt = b.ticket; p.ticketPaidDate = b.dayKey; p.ticketPaidAt = Date.now();
                return true;
            }
            p.ticketPaid = false; p.ticketPaidAmt = 0; p.ticketPaidDate = ''; p.ticketPaidAt = 0;
            return true;
        }
        function setWaterPaid(p) { const d = Math.max(0, p.lost - p.lostPaid); p.waterPaidAmt += d * state.settings.waterPrice; p.lostPaid = p.lost; }
        function toggleTicketPaid(id) {
            if (guardAdmin()) return;
            const p = getPlayer(id); if (!p) return;
            const before = billOf(p);
            if (!before.ticketEligible) { toast('Khách chưa bấm BẮT ĐẦU XÉ VÉ nên chưa phát sinh tiền vé.', 'info'); return; }
            const paying = !before.ticketPaidToday;
            if (!setTicketPaid(p, paying)) return;
            addAuditLog(`${paying ? 'Thu' : 'Hoàn'} tiền vé: ${p.name}`); saveState(); renderAll();
        }
        function payWater(id) {
            if (guardAdmin()) return;
            const p = getPlayer(id); if (!p) return;
            const b = billOf(p); if (b.debtQty < 1) return;
            setWaterPaid(p);
            addAuditLog(`Thu tiền nước ${fmtMoney(b.waterDue)} (${b.debtQty} chai): ${p.name}`); saveState(); renderAll();
        }
        function undoWaterPayment(id) {
            if (guardAdmin()) return;
            const p = getPlayer(id); if (!p || p.lostPaid < 1) return;
            if (!confirm(`Hoàn lại khoản đã thu tiền nước của ${p.name} (${fmtMoney(p.waterPaidAmt)})?`)) return;
            p.waterPaidAmt = 0; p.lostPaid = 0;
            addAuditLog('Hoàn thu tiền nước: ' + p.name); saveState(); renderAll();
        }
        function payAll(id) {
            if (guardAdmin()) return;
            const p = getPlayer(id); if (!p) return;
            const b = billOf(p); if (b.due <= 0) return;
            setTicketPaid(p, true); setWaterPaid(p);
            addAuditLog(`Thu đủ ${fmtMoney(b.due)}: ${p.name}`); saveState(); renderAll();
        }

        function togglePaid(id) {
            const p = getPlayer(id); if (!p) return;
            if (billOf(p).due > 0) payAll(id); else toggleTicketPaid(id);
        }
        function ensurePaymentRef(entity) {
            if (!entity.paymentRef) {
                const bytes = new Uint8Array(5);
                if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
                else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
                entity.paymentRef = 'PZ' + [...bytes].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
                saveState();
            }
            return entity.paymentRef;
        }
        function showSePayQr(entity, name, amount, note) {
            if (amount <= 0) { toast('Khoản này đã thu đủ!', 'success'); return; }
            const s = state.settings;
            const ref = ensurePaymentRef(entity);
            // Resolve the bank configured in Settings to the VietQR bank BIN.
            // VietinBank's VietQR BIN is 970415; do not hard-code MB (970422).
            const rawBank = String(s.bankCode || '').trim();
            const bankKey = rawBank.toUpperCase().replace(/[\s_-]+/g, '');
            const bankBins = {
                'VIETINBANK': '970415', 'ICB': '970415', '970415': '970415',
                'MB': '970422', 'MBBANK': '970422', '970422': '970422',
                'VIETCOMBANK': '970436', 'VCB': '970436', '970436': '970436',
                'BIDV': '970418', '970418': '970418',
                'AGRIBANK': '970405', '970405': '970405',
                'TECHCOMBANK': '970407', 'TCB': '970407', '970407': '970407',
                'ACB': '970416', '970416': '970416',
                'VPBANK': '970432', 'VPB': '970432', '970432': '970432',
                'TPBANK': '970423', 'TPB': '970423', '970423': '970423',
                'SACOMBANK': '970403', 'STB': '970403', '970403': '970403'
            };
            const bankBin = bankBins[bankKey] || (/^\d{6}$/.test(rawBank) ? rawBank : '');
            if (!bankBin) {
                toast('Mã ngân hàng chưa hợp lệ. Hãy nhập VietinBank, ICB hoặc BIN 970415.', 'error');
                return;
            }
            if (!String(s.bankAcc || '').trim()) {
                toast('Chưa nhập số tài khoản ngân hàng trong Thiết lập.', 'error');
                return;
            }
            document.getElementById('qrImage').src = `https://img.vietqr.io/image/${bankBin}-${encodeURIComponent(s.bankAcc.trim())}-compact2.png?amount=${Math.round(amount)}&addInfo=${encodeURIComponent(ref)}&accountName=${encodeURIComponent(s.bankOwner || '')}`;
            document.getElementById('qrName').textContent = name;
            document.getElementById('qrAmount').textContent = fmtMoney(amount);
            document.getElementById('qrNote').textContent = `Nội dung CK: ${ref} • ${note}`;
            const transferCode = document.getElementById('qrTransferCode');
            if (transferCode) transferCode.textContent = ref;
            const paidLine = document.getElementById('qrPaymentStatus');
            if (paidLine) paidLine.textContent = `Đang chờ SePay xác nhận • Còn phải nộp: ${fmtMoney(amount)}`;
            document.getElementById('qrModal').classList.remove('hidden');
        }
        function copyQrTransferCode() {
            const code = document.getElementById('qrTransferCode')?.textContent?.trim();
            if (!code || code === '—') return;
            if (navigator.clipboard && window.isSecureContext) {
                navigator.clipboard.writeText(code).then(() => toast('Đã sao chép mã chuyển khoản!', 'success')).catch(() => fallbackCopyQrCode(code));
            } else fallbackCopyQrCode(code);
        }
        function fallbackCopyQrCode(code) {
            const input = document.createElement('textarea');
            input.value = code; input.style.position = 'fixed'; input.style.opacity = '0';
            document.body.appendChild(input); input.select();
            try { document.execCommand('copy'); toast('Đã sao chép mã chuyển khoản!', 'success'); }
            catch (e) { toast('Không sao chép được, vui lòng ghi lại mã: ' + code, 'error'); }
            input.remove();
        }
        function openQrModal(id) {
            const p = getPlayer(id); if (!p) return;
            const b = billOf(p);
            showSePayQr(p, p.name, b.due, `Vé ${fmtMoney(b.ticketDue)} + nước ${b.debtQty} chai`);
        }
        function openBookingQrModal(id) {
            const b = (state.bookings || []).find(x => x.id === id); if (!b) return;
            const due = Math.max(0, num(b.netAmount) - num(b.paidAmount));
            showSePayQr(b, b.customerName || 'Khách đặt sân', due, `Đặt sân ${b.courtName} ${b.date} ${b.start}-${b.end}`);
        }
        function openMembershipQrModal(id) {
            const m = (state.memberships || []).find(x => x.id === id); if (!m) return;
            const plan = (state.memberPlans || []).find(x => x.id === m.planId);
            const total = num(m.totalAmount, num(plan?.price, num(m.paidAmount)));
            const due = Math.max(0, total - num(m.paidAmount));
            showSePayQr(m, m.customerName || 'Khách thành viên', due, `Gói thành viên ${m.planName || ''}`);
        }
        function closeShift() {
            if (guardAdmin()) return;
            const now = shiftNow();
            const warn = (now.owed ? `\n⚠️ Còn ${now.owed} chai thắng chưa phát.` : '') + (now.due ? `\n⚠️ Còn ${fmtMoney(now.due)} chưa thu (chuyển sang ca sau, không tính doanh thu lại).` : '');
            if (!confirm(`Chốt ca?\nDoanh thu ca này: ${fmtMoney(now.revenue)}\nĐã thu trong ca: ${fmtMoney(now.collected)}${warn}\n\nSẽ lưu báo cáo ca, xuất CSV và chuyển tồn kho cuối ca thành tồn đầu ca mới.`)) return;
            exportCsv();
            const ts = Date.now();
            const shift = {
                id: uid('sh'), time: new Date(ts).toLocaleString('vi-VN'), ts, revenue: now.revenue, collected: now.collected, due: now.due,
                bottlesLost: now.lost, bottlesOwed: now.owed, players: now.players,
                byRoom: Object.entries(now.byRoom).map(([id, v]) => ({ id, code: v.code, revenue: v.revenue, collected: v.collected })),
                stock: state.waterProducts.map(w => ({ name: w.name, qty: stockOf(w) })), archived: 0
            };
            state.players.filter(p => p.approved !== false).forEach(p => { const b = billOf(p); p.rep = { total: b.total, paid: b.paid, lost: p.lost }; });
            state.shiftCarry = { revenue: 0, collected: 0, lost: 0, byRoom: {} };
            state.waterProducts.forEach(w => { w.opening = stockOf(w); w.inQty = 0; w.outQty = 0; w.adjQty = 0; });
            const busy = busyPlayerIds();
            const settled = state.players.filter(p => p.approved !== false && !busy.has(p.id) && billOf(p).due <= 0 && owedBottles(p) === 0);
            if (settled.length && confirm(`Dọn ${settled.length} VĐV đã thu đủ & đã phát hết nước để bắt đầu buổi mới?\n(Số liệu đã nằm trong file CSV vừa xuất và trong bảng xếp hạng.)`)) {
                const ids = new Set(settled.map(p => p.id));
                state.players = state.players.filter(p => !ids.has(p.id));
                shift.archived = settled.length;
            }
            state.shifts.unshift(shift); if (state.shifts.length > 400) state.shifts.length = 400;
            addAuditLog(`Chốt ca: doanh thu ${fmtMoney(now.revenue)}, đã thu ${fmtMoney(now.collected)}`);
            saveState(); renderAll(); toast('Đã chốt ca thành công!', 'success');
        }
        function editShift(id) {
            if (guardAdmin()) return;
            const sh = state.shifts.find(x => x.id === id); if (!sh) return;
            const ask = (label, cur) => { const v = prompt(`${label}\n(hiện tại: ${cur})`, cur); if (v === null) return null; const n = Math.round(Number(String(v).replace(/[^\d.-]/g, ''))); return Number.isFinite(n) ? Math.max(0, n) : null; };
            const rev = ask(`Ca ${sh.time} — Doanh thu (đ):`, sh.revenue); if (rev === null) return;
            const col = ask('Đã thu trong ca (đ):', sh.collected); if (col === null) return;
            const lost = ask('Tổng vật phẩm nộp trong ca:', sh.bottlesLost); if (lost === null) return;
            const old = `${sh.revenue}/${sh.collected}/${sh.bottlesLost}`;
            sh.revenue = rev; sh.collected = col; sh.bottlesLost = lost; sh.edited = true;
            addAuditLog(`Sửa ca ${sh.time}: doanh thu/đã thu/chai thua ${old} → ${rev}/${col}/${lost}`);
            saveState(); renderAll(); toast('Đã sửa ca.', 'success');
        }
        function deleteShift(id) {
            if (guardAdmin()) return;
            const sh = state.shifts.find(x => x.id === id); if (!sh) return;
            if (!confirm(`Xóa ca ${sh.time} khỏi lịch sử? (doanh thu ${fmtMoney(sh.revenue)} sẽ không còn trong báo cáo tuần/tháng)`)) return;
            state.shifts = state.shifts.filter(x => x.id !== id);
            addAuditLog('Xóa ca ' + sh.time); saveState(); renderAll();
        }
        const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
        function downloadCsv(rows, filename) {
            const blob = new Blob(['\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8;' });
            const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }
        function exportCsv() {
            if (guardAdmin()) return;
            const head = ['Tên', 'SĐT', 'Phòng', 'Số trận', 'Húp (SL)', 'Đã phát', 'Còn được nhận', 'Nộp (SL)', 'Chai nợ', 'Tiền vé', 'Tiền nước còn nợ', 'Đã thu', 'Còn phải thu'];
            const rows = state.players.filter(p => p.approved !== false).map(p => {
                const b = billOf(p);
                return [p.name, p.phone, getRoom(p.roomId)?.code || '', p.playedCount, p.won, p.redeemed, owedBottles(p), p.lost, b.debtQty, b.ticket, b.waterDue, b.paid, b.due];
            });
            downloadCsv([head, ...rows], 'peakzone_' + new Date().toISOString().slice(0, 10) + '.csv');
        }

        function renderAudit() { auditLogList.innerHTML = state.auditLogs.map(a => `<div class="p-2 rounded bg-[#142238] border border-[#40516a] flex justify-between"><span>${esc(a.action)}</span><span class="text-slate-500">${esc(a.time)}</span></div>`).join(''); }
        function renderReports() {
            if (isGuest()) { document.getElementById('reportCards').innerHTML = ''; return; }
            const list = state.players.filter(p => p.approved !== false);
            const now = shiftNow();
            let due = 0, lost = 0, owed = 0, debtQty = 0;
            list.forEach(p => { const b = billOf(p); due += b.due; lost += p.lost; owed += owedBottles(p); debtQty += b.debtQty; });
            const stock = state.waterProducts.reduce((s, w) => s + stockOf(w), 0);
            const card = (label, val, cls = 'text-white') => `<div class="pz-card p-4"><p class="text-xs text-slate-400">${label}</p><p class="text-2xl font-bold ${cls}">${val}</p></div>`;
            const byRoom = Object.entries(now.byRoom).map(([id, v]) =>
                `<tr><td class="py-1.5 px-2 font-semibold text-white">${esc(v.code || id)}${getRoom(id) ? ' • ' + esc(getRoom(id).name) : ''}</td><td class="py-1.5 px-2 text-center">${v.players}</td><td class="py-1.5 px-2 text-right font-mono">${fmtMoney(v.revenue)}</td><td class="py-1.5 px-2 text-right font-mono text-emerald-400">${fmtMoney(v.collected)}</td><td class="py-1.5 px-2 text-right font-mono text-amber-300">${fmtMoney(v.due)}</td></tr>`).join('');
            const shifts = state.shifts.map(s => `<tr><td class="py-1.5 px-2">${esc(s.time)}${s.edited ? ' <span class="text-[10px] text-amber-300">(đã sửa)</span>' : ''}</td><td class="py-1.5 px-2 text-right font-mono">${fmtMoney(s.revenue)}</td><td class="py-1.5 px-2 text-right font-mono text-emerald-400">${fmtMoney(s.collected)}</td><td class="py-1.5 px-2 text-right font-mono text-amber-300">${fmtMoney(s.due)}</td><td class="py-1.5 px-2 text-center">${s.bottlesLost}</td><td class="py-1.5 px-2 text-center">${s.players}${s.archived ? ` (dọn ${s.archived})` : ''}</td><td class="py-1.5 px-2 text-center whitespace-nowrap"><button onclick="editShift('${esc(s.id)}')" class="px-2 py-0.5 rounded bg-slate-700/60 text-slate-200 text-[10px] font-bold">Sửa</button> <button onclick="deleteShift('${esc(s.id)}')" class="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">Xóa</button></td></tr>`).join('');
            const weekKey = ts => { const d = new Date(ts); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dayKeyOf(d); };
            const agg = keyFn => { const m = {}; state.shifts.forEach(sh => { if (!sh.ts) return; const k = keyFn(sh.ts), a = m[k] = m[k] || { k, n: 0, revenue: 0, collected: 0, lost: 0 }; a.n++; a.revenue += sh.revenue; a.collected += sh.collected; a.lost += sh.bottlesLost; }); return Object.values(m).sort((x, y) => x.k < y.k ? 1 : -1); };
            const periodRows = (rows, label) => rows.map(a => `<tr><td class="py-1.5 px-2">${label(a.k)}</td><td class="py-1.5 px-2 text-center">${a.n}</td><td class="py-1.5 px-2 text-right font-mono">${fmtMoney(a.revenue)}</td><td class="py-1.5 px-2 text-right font-mono text-emerald-400">${fmtMoney(a.collected)}</td><td class="py-1.5 px-2 text-center">${a.lost}</td></tr>`).join('');
            const weekLabel = k => { const [y, m, d] = k.split('-').map(Number), s = new Date(y, m - 1, d, 12), e = new Date(y, m - 1, d + 6, 12), f = x => pad2(x.getDate()) + '/' + pad2(x.getMonth() + 1); return `Tuần ${f(s)} – ${f(e)}/${e.getFullYear()}`; };
            const monthLabel = k => 'Tháng ' + k.slice(5, 7) + '/' + k.slice(0, 4);
            const tbl = (title, head, body, empty) => `<div class="pz-card p-4 md:col-span-3 overflow-x-auto"><h3 class="font-bold text-white text-sm mb-2">${title}</h3>${body ? `<table class="w-full text-xs text-left min-w-[520px]"><thead class="text-slate-400 border-b border-[#40516a]">${head}</thead><tbody class="divide-y divide-[#40516a]/60">${body}</tbody></table>` : `<p class="text-xs text-slate-500">${empty}</p>`}</div>`;
            document.getElementById('reportCards').innerHTML =
                card('Doanh thu ca này', fmtMoney(now.revenue), 'text-[#2dd4bf]') +
                card('Đã thu trong ca', fmtMoney(now.collected), 'text-emerald-400') +
                card('Tổng công nợ chưa thu', fmtMoney(due), 'text-amber-300') +
                card('Vật phẩm nộp ca này / còn nợ', `${now.lost} / ${debtQty}`, 'text-[#22d3ee]') +
                card('Chai thắng chưa phát', owed, owed ? 'text-amber-300' : 'text-white') +
                card('Tồn kho hiện tại', stock, 'text-white') +
                tbl('Theo phòng (ca này)', '<tr><th class="py-1.5 px-2">Phòng</th><th class="py-1.5 px-2 text-center">Khách</th><th class="py-1.5 px-2 text-right">Doanh thu ca</th><th class="py-1.5 px-2 text-right">Đã thu ca</th><th class="py-1.5 px-2 text-right">Còn nợ</th></tr>', byRoom, 'Chưa có dữ liệu.') +
                tbl('Tổng hợp theo tuần (các ca đã chốt)', '<tr><th class="py-1.5 px-2">Tuần</th><th class="py-1.5 px-2 text-center">Số ca</th><th class="py-1.5 px-2 text-right">Doanh thu</th><th class="py-1.5 px-2 text-right">Đã thu</th><th class="py-1.5 px-2 text-center">Vật phẩm nộp</th></tr>', periodRows(agg(weekKey), weekLabel), 'Chưa có ca nào có ngày chốt.') +
                tbl('Tổng hợp theo tháng (các ca đã chốt)', '<tr><th class="py-1.5 px-2">Tháng</th><th class="py-1.5 px-2 text-center">Số ca</th><th class="py-1.5 px-2 text-right">Doanh thu</th><th class="py-1.5 px-2 text-right">Đã thu</th><th class="py-1.5 px-2 text-center">Vật phẩm nộp</th></tr>', periodRows(agg(ts => dayKeyOf(ts).slice(0, 7)), monthLabel), 'Chưa có ca nào có ngày chốt.') +
                tbl('Lịch sử chốt ca', '<tr><th class="py-1.5 px-2">Thời điểm</th><th class="py-1.5 px-2 text-right">Doanh thu</th><th class="py-1.5 px-2 text-right">Đã thu</th><th class="py-1.5 px-2 text-right">Chuyển nợ</th><th class="py-1.5 px-2 text-center">Vật phẩm nộp</th><th class="py-1.5 px-2 text-center">Khách</th><th class="py-1.5 px-2 text-center">Thao tác</th></tr>', shifts, 'Chưa có ca nào được chốt.');
        }

        async function saveSettingsForm(e) {
            if (guardAdmin(e)) return;
            const oldKey = courtKey();
            const newCode = document.getElementById('setCourtCode').value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
            if (!newCode) { toast('Mã sân không hợp lệ (chỉ chữ, số, dấu -).', 'error'); return; }
            const price = Math.max(0, parseInt(document.getElementById('setWaterPrice').value, 10) || 0);
            const email = document.getElementById('setAdminEmail').value.trim();
            const pin = document.getElementById('setAdminPin').value.trim();
            if (pin && pin.length < 4) { toast('Mã PIN cần ít nhất 4 ký tự!', 'error'); return; }
            if (newCode !== oldKey && !confirm(`Đổi mã sân từ ${oldKey} sang ${newCode}?\nDữ liệu sẽ được lưu sang mã sân mới — khách phải dùng mã mới để vào phòng.`)) return;
            state.settings.venueName = document.getElementById('setVenueName').value.trim();
            state.settings.courtCode = newCode;
            state.settings.waterPrice = price;
            state.settings.bankCode = document.getElementById('setBankCode').value.trim().toUpperCase();
            state.settings.bankAcc = document.getElementById('setBankAcc').value.trim();
            state.settings.bankOwner = document.getElementById('setBankOwner').value.trim().toUpperCase();
            if (email) { state.settings.adminEmail = email; session.email = email; try { localStorage.setItem('pz_admin_email', email); } catch (er) {} }
            if (pin) { state.settings.adminPinHash = await hashPin(pin); delete state.settings.adminPin; document.getElementById('setAdminPin').value = ''; }
            const pubChk = document.getElementById('setPublicRankEnabled');
            if (pubChk) state.settings.publicRankEnabled = !!pubChk.checked;
            const gScope = document.getElementById('setGuestRankScope');
            if (gScope) state.settings.guestRankScope = gScope.value === 'room' ? 'room' : 'all';
            updatePublicRankLinkDisplay();
            if (newCode !== oldKey) remoteReady = true;
            addAuditLog('Cập nhật thiết lập cụm sân');
            saveState(); applyRoleUI(); renderAll(); toast('Đã lưu thiết lập!', 'success');
        }

        function openTvModal() { renderTvModal(); document.getElementById('tvModal').classList.remove('hidden'); }
        function renderTvModal() {
            document.getElementById('tvMatches').innerHTML = state.matches.map(m => `<div class="pz-card p-4"><p class="font-bold text-[#2dd4bf]">${esc(m.courtName)}</p><p class="text-white font-bold mt-2">${m.teamA.map(id => esc(getPlayer(id)?.name || '?')).join(' & ')} VS ${m.teamB.map(id => esc(getPlayer(id)?.name || '?')).join(' & ')}</p></div>`).join('') || '<p class="text-slate-400">Chưa có trận.</p>';
            document.getElementById('tvLeaderboard').innerHTML = [...state.players].filter(p => p.approved !== false).sort((a, b) => b.won - a.won).slice(0, 5).map((p, i) => `<div class="flex justify-between p-2 rounded bg-[#142238]"><span>#${i + 1} ${esc(p.name)}</span><b class="text-[#2dd4bf]">+${p.won}c</b></div>`).join('');
        }

        function openCheckinModal(pid) {
            const guestMode = typeof isGuest === 'function' && isGuest();
            const sel = document.getElementById('ciPlayer');
            const label = sel?.closest('label');
            const chooseBtn = document.getElementById('ciChoosePlayerBtn');
            if (chooseBtn) chooseBtn.classList.toggle('hidden', guestMode);
            document.getElementById('ciPlayerBox')?.classList.toggle('hidden', guestMode);
            if (guestMode) {
                const digits = v => String(v || '').replace(/\D/g, '');
                const phone = digits((window.session || session || {}).phone);
                const own = (state.players || []).find(p => digits(p.phone) === phone) || null;
                sel.innerHTML = own
                    ? `<option value="${esc(own.id)}">${esc(own.name)}</option>`
                    : `<option value="__guest__">${esc((window.session || session || {}).name || 'Khách')}</option>`;
                sel.value = own ? own.id : '__guest__';
                if (label) label.classList.add('hidden');
            } else {
                const approved = state.players.filter(p => p.approved !== false);
                sel.innerHTML = '<option value="">— Chọn vận động viên đã duyệt —</option>' +
                    approved.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
                if (label) label.classList.remove('hidden');
                sel.value = pid && approved.some(p => String(p.id) === String(pid)) ? String(pid) : '';
            }
            if (!guestMode && !sel.value && sel.options.length > 1) sel.selectedIndex = 1;
            updateCheckinPreview();
            const _m = document.getElementById('checkinModal');
            _m.classList.remove('hidden');
            _m.scrollTop = 0;
        }

        function focusCheckinPlayerPicker() {
            const sel = document.getElementById('ciPlayer');
            if (!sel || (typeof isGuest === 'function' && isGuest())) return;
            sel.focus();
            if (typeof sel.showPicker === 'function') {
                try { sel.showPicker(); } catch (e) { sel.click(); }
            } else sel.click();
        }

        window.openGuestPersonalCheckin = function () {
            if (!(typeof isGuest === 'function' && isGuest())) return;
            window.__pzGuestCheckinMode = true;
            openCheckinModal();
        };
        function updateCheckinCaptionPreview() {
            const cap = (document.getElementById('ciCaption')?.value || '').trim();
            const el = document.getElementById('ciPreviewNote');
            if (el) el.textContent = cap ? `“${cap}”` : '“Caption giao lưu của bạn sẽ hiển thị tại đây.”';
        }
        function getCheckinPlayer() {
            const guestMode = typeof isGuest === 'function' && isGuest();
            const gs = window.session || session || {};
            if (guestMode) {
                const digits = v => String(v || '').replace(/\D/g, '');
                return (state.players || []).find(x => digits(x.phone) === digits(gs.phone)) || {
                    id: '__guest__', name: gs.name || 'Khách', phone: gs.phone || '',
                    roomId: gs.roomId || '', playedCount: 0, won: 0, lost: 0
                };
            }
            return getPlayer(document.getElementById('ciPlayer')?.value) || null;
        }
        function updateCheckinPreview() {
            const guestMode = typeof isGuest === 'function' && isGuest();
            const gs = window.session || session || {};
            const p = getCheckinPlayer();
            if (!p) return;
            const r = getRoom(p.roomId) || (guestMode ? (state.rooms || []).find(x => x.id === gs.roomId || x.code === gs.roomCode) : null);
            const t = guestMode ? (typeof getFunTitleForPlayer === 'function' ? getFunTitleForPlayer(p) : 'THÀNH VIÊN PEAKZONE') : getFunTitleForPlayer(p);
            const dupr = typeof effectiveDupr === 'function' ? effectiveDupr(p, 'doubles') : Number(p.dupr || 0);
            const venue = (state.settings && state.settings.venueName) || 'Sân Pickleball';
            document.getElementById('ciPreviewVenue').textContent = venue;
            document.getElementById('ciPreviewVenueFooter').textContent = venue;
            document.getElementById('ciPreviewDate').textContent = `SÂN · ${new Date().toLocaleDateString('vi-VN')}`;
            document.getElementById('ciPreviewName').textContent = p.name;
            document.getElementById('ciPreviewMeta').textContent = `DUPR ${Number(dupr || 0).toFixed(3)} · Phòng ${r ? r.code : '—'}`;
            document.getElementById('ciPreviewTitle').textContent = `✦ ${t}`;
            document.getElementById('ciPreviewMatches').textContent = p.playedCount || 0;
            document.getElementById('ciPreviewWon').textContent = `+${p.won || 0}`;
            document.getElementById('ciPreviewLost').textContent = `-${p.lost || 0}`;
            updateCheckinCaptionPreview();
        }
        function copyCheckinCaption() { navigator.clipboard.writeText(document.getElementById('ciCaption').value).then(() => toast('Đã copy caption!', 'success')); }
        const facebookCheckinCaptions = [
            'Một ngày thật nhiều năng lượng tại Vân Trì! 🏓🔥 Ai ra sân làm vài set cùng mình nào? #pickleballVanTri',
            'Thêm một buổi giao lưu vui hết nấc, gặp gỡ thêm nhiều anh em đam mê Pickleball! 💚 #pickleballVanTri',
            'Ra sân là có niềm vui, có đồng đội và có những pha bóng đáng nhớ. Hẹn gặp mọi người tại Vân Trì! 🏓 #pickleballVanTri',
            'Nắng đẹp, sân vui, tinh thần lên cao! Một ngày tuyệt vời cùng cộng đồng Pickleball. ✨ #pickleballVanTri',
            'Không chỉ là những trận đấu, mà còn là những kết nối mới. Cảm ơn Vân Trì và mọi người! 🤝🏓 #pickleballVanTri',
            'Lưu lại khoảnh khắc tại sân, nạp thêm năng lượng và tiếp tục chinh phục những trận đấu mới! 💪 #pickleballVanTri',
            'Check-in tại sân Vân Trì! Hôm nay đánh hết mình, thua thắng tính sau, vui là chính! 😄🏓 #pickleballVanTri',
            'Sáng sớm ra sân khởi động, cả ngày tràn đầy năng lượng. Vân Trì hẹn gặp bạn! ☀️ #pickleballVanTri',
            'Một cú dink khéo, một pha smash đẹp, và cả sân cùng cười. Pickleball là vậy! 🎯 #pickleballVanTri',
            'Đam mê không cần lý do, chỉ cần một cây vợt và một sân Vân Trì. 🏓💚 #pickleballVanTri',
            'Hôm nay mình đã có một buổi chơi cực chất cùng anh em. Cảm ơn mọi người đã cùng mình lên sân! 🙌 #pickleballVanTri',
            'Mồ hôi rơi, nụ cười nở. Mỗi trận đấu tại Vân Trì là một kỷ niệm đáng nhớ! 💦😆 #pickleballVanTri',
            'Tối nay sân Vân Trì rực lửa! Ai còn kèo thì ra sân luôn nào! 🔥🏓 #pickleballVanTri',
            'Đánh pickleball xong, nước húp mát lạnh, bạn bè vui vẻ. Còn gì bằng! 🥤✨ #pickleballVanTri',
            'Mỗi ngày một trận, sức khỏe và niềm vui cứ thế tăng lên. Hẹn mọi người tại Vân Trì! 💪 #pickleballVanTri',
            'Team mình hôm nay phối hợp ăn ý lắm, thắng thua không quan trọng bằng tiếng cười! 🤝😁 #pickleballVanTri',
            'Một buổi giao lưu thật vui cùng cộng đồng pickleball Vân Trì. Cảm ơn tất cả! 💚 #pickleballVanTri',
            'Ra sân để thư giãn, ở lại vì quá vui. Vân Trì luôn có chỗ cho bạn! 🏟️ #pickleballVanTri',
            'Khoảnh khắc đáng nhớ hôm nay tại Vân Trì. Hẹn mọi người buổi sau, đánh tiếp nhé! 📸🏓 #pickleballVanTri',
            'Không có gì tuyệt hơn một buổi chiều cùng bạn bè và những pha bóng đẹp mắt. 🌇 #pickleballVanTri',
            'Tinh thần thể thao, niềm vui lan tỏa. Pickleball Vân Trì, ra sân thôi! 🏆 #pickleballVanTri',
            'Hôm nay lên level mới rồi nhé! Cảm ơn đồng đội đã cùng mình chinh phục từng điểm số. 📈🏓 #pickleballVanTri',
            'Bóng bay vèo vèo, tiếng cười rộn rã. Một ngày chơi pickleball thật trọn vẹn tại Vân Trì! 😍 #pickleballVanTri',
            'Ai chưa thử pickleball thì ra Vân Trì thử ngay, đảm bảo nghiện! 🏓😜 #pickleballVanTri',
            'Cuối tuần là phải ra sân! Cùng anh em đánh vài set cho khỏe người, vui đầu. 🎉 #pickleballVanTri',
            'Thêm một trận đáng nhớ, thêm một người bạn mới. Cảm ơn Vân Trì! 🤗 #pickleballVanTri',
            'Sân đẹp, bạn vui, trận hay. Check-in một ngày hoàn hảo tại Vân Trì! ✅🏓 #pickleballVanTri',
            'Mỗi lần ra sân là một lần được nạp lại năng lượng. Vân Trì, hẹn gặp lại! ⚡ #pickleballVanTri',
            'Chơi hết mình, nghỉ hết ga, cười hết cỡ. Đó là tinh thần pickleball Vân Trì! 😎 #pickleballVanTri',
            'Một chút cạnh tranh, thật nhiều tiếng cười. Hôm nay tại Vân Trì thật là tuyệt! 🏓💥 #pickleballVanTri'
        ];
        let lastFacebookCaptionIndex = -1;
        async function shareToFacebook() {
            let index = Math.floor(Math.random() * facebookCheckinCaptions.length);
            if (facebookCheckinCaptions.length > 1 && index === lastFacebookCaptionIndex) {
                index = (index + 1 + Math.floor(Math.random() * (facebookCheckinCaptions.length - 1))) % facebookCheckinCaptions.length;
            }
            lastFacebookCaptionIndex = index;
            const facebookCaption = facebookCheckinCaptions[index];
            try {
                await navigator.clipboard.writeText(facebookCaption);
                toast('Đã sao chép caption Facebook ngẫu nhiên. Dán vào bài đăng nhé!', 'success');
            } catch (err) {
                window.prompt('Sao chép caption Facebook này:', facebookCaption);
            }
            const pub = /^https?:$/.test(location.protocol) && !/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname);
    const url = pub
      ? 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(location.href)
      : 'https://www.facebook.com/';
    if (!pub) toast('Facebook không nhận link file trên máy. Hãy tạo bài viết, dán caption và đính kèm ảnh thẻ đã tải về.', 'success');
    window.open(url, '_blank', 'noopener,noreferrer');
        }
        function drawCheckinBottle(ctx, x, y, color) {
            ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            ctx.beginPath(); ctx.moveTo(x + 15, y); ctx.lineTo(x + 35, y); ctx.lineTo(x + 35, y + 18); ctx.lineTo(x + 43, y + 30); ctx.lineTo(x + 43, y + 105); ctx.quadraticCurveTo(x + 43, y + 118, x + 30, y + 118); ctx.lineTo(x + 17, y + 118); ctx.quadraticCurveTo(x + 4, y + 118, x + 4, y + 105); ctx.lineTo(x + 4, y + 30); ctx.lineTo(x + 15, y + 18); ctx.closePath(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(x + 13, y + 18); ctx.lineTo(x + 37, y + 18); ctx.moveTo(x + 6, y + 52); ctx.lineTo(x + 41, y + 52); ctx.stroke(); ctx.restore();
        }

        function downloadCheckinImage() {
            const p = getCheckinPlayer();
            if (!p) { toast('Không tìm thấy thông tin người check-in.', 'error'); return; }
            const c = document.createElement('canvas'); c.width = 1080; c.height = 1080; const ctx = c.getContext('2d');
            ctx.fillStyle = '#142238'; ctx.fillRect(0, 0, 1080, 1080);
            ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = 8; ctx.strokeRect(48, 48, 984, 984);
            ctx.fillStyle = '#2dd4bf'; ctx.font = 'bold 42px sans-serif'; ctx.fillText(state.settings.venueName, 96, 150);
            ctx.fillStyle = '#ffffff'; ctx.font = 'bold 88px sans-serif'; ctx.fillText(p.name, 96, 360);
            ctx.fillStyle = '#22d3ee'; ctx.font = 'bold 44px sans-serif'; ctx.fillText(getFunTitleForPlayer(p), 96, 440);
            const checkinDupr = typeof effectiveDupr === 'function' ? effectiveDupr(p, 'doubles') : Number(p.dupr || 0);
            ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 34px sans-serif'; ctx.fillText(`DUPR ${Number(checkinDupr || 0).toFixed(3)}`, 96, 505);
            ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 38px sans-serif'; ctx.fillText(`TRẬN  ${p.playedCount || 0}`, 100, 570);
            ctx.fillStyle = '#2dd4bf'; ctx.fillText(`HÚP  +${p.won || 0}`, 420, 570);
            drawCheckinBottle(ctx, 650, 525, '#2dd4bf');
            ctx.fillStyle = '#22d3ee'; ctx.fillText(`NỘP  -${p.lost || 0}`, 735, 570);
            drawCheckinBottle(ctx, 965, 525, '#22d3ee');
            const caption = (document.getElementById('ciCaption')?.value || '').trim();
            if (caption) { ctx.fillStyle = '#f9a8d4'; ctx.font = 'italic bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(caption.slice(0, 90), 540, 760, 900); ctx.textAlign = 'left'; }
            const a = document.createElement('a'); a.download = 'peakzone-checkin.png'; a.href = c.toDataURL('image/png'); a.click();
        }

        // =====================================================================
        //  PHASE 2: ĐỒNG BỘ TỪ NGUỒN, SỬA KẾT QUẢ, ĐỐI SOÁT 8 MỤC & KIỂM THỬ A/B/C
        //  Công thức chuẩn: Ròng = Nộp − Húp
        // =====================================================================
        function syncDerivedToPlayers(st) {
            if (!st || !Array.isArray(st.players)) return;
            const map = {};
            st.players.forEach(p => { map[p.id] = p; p.matchWins = 0; p.matchLosses = 0; });
            const logs = Array.isArray(st.logs) ? st.logs : [];
            const activeLogs = logs.filter(l => !l.undone && !l.cancelled && l.status !== 'cancelled');
            activeLogs.forEach(l => {
                if (l.kind === 'match') {
                    (l.winIds || []).forEach(id => { if (map[id]) map[id].matchWins += 1; });
                    (l.loseIds || []).forEach(id => { if (map[id]) map[id].matchLosses += 1; });
                }
            });
        }

        function openEditLogModal(logId) {
            if (guardAdmin()) return;
            const l = (state.logs || []).find(x => x.id === logId);
            if (!l || l.undone) { toast('Chỉ sửa được bản ghi đang hiệu lực!', 'error'); return; }
            document.getElementById('elId').value = l.id;
            document.getElementById('elQty').value = l.qty || 0;
            document.getElementById('elSwap').checked = false;
            document.getElementById('elScoreA').value = l.score && l.score.a !== undefined ? l.score.a : '';
            document.getElementById('elScoreB').value = l.score && l.score.b !== undefined ? l.score.b : '';
            document.getElementById('elReason').value = '';
            document.getElementById('editLogModal').classList.remove('hidden');
        }

        function handleEditLogSave(e) {
            if (guardAdmin(e)) return;
            const id = document.getElementById('elId').value;
            const newQty = Math.max(0, Math.floor(num(document.getElementById('elQty').value, 0)));
            const swap = document.getElementById('elSwap').checked;
            const sARaw = document.getElementById('elScoreA').value;
            const sBRaw = document.getElementById('elScoreB').value;
            let newScore = undefined;
            if (sARaw !== '' || sBRaw !== '') {
                const sa = Math.min(99, Math.max(0, Math.floor(num(sARaw, -1))));
                const sb = Math.min(99, Math.max(0, Math.floor(num(sBRaw, -1))));
                if (!Number.isInteger(sa) || !Number.isInteger(sb) || sa < 0 || sb < 0) {
                    toast('Tỉ số không hợp lệ (nhập số nguyên 0–99 cho cả 2 đội)!', 'error'); return;
                }
                if (sa === sb) { toast('Pickleball không có hòa — tỉ số 2 đội phải khác nhau!', 'error'); return; }
                newScore = { a: sa, b: sb };
            }
            const reason = document.getElementById('elReason').value.trim();
            const l = (state.logs || []).find(x => x.id === id);
            if (!l || l.undone) return;
            const oldQty = l.qty || 0;
            const wins = (l.winIds || []).map(getPlayer).filter(Boolean);
            const loses = (l.loseIds || []).map(getPlayer).filter(Boolean);

            // Kiểm tra bảo toàn phát nước / thu tiền nước trước khi sửa
            if (!swap) {
                const diff = newQty - oldQty;
                if (diff < 0) {
                    for (const p of wins) if (p.won + diff < p.redeemed) { toast(`${p.name} đã nhận nước, không thể giảm thấp hơn số đã phát!`, 'error'); return; }
                    for (const p of loses) if (p.lost + diff < p.lostPaid) { toast(`${p.name} đã nộp tiền nước, không thể giảm thấp hơn số đã thu!`, 'error'); return; }
                }
            } else {
                for (const p of wins) if (p.won - oldQty < p.redeemed) { toast(`${p.name} đã nhận nước, hãy thu hồi trước khi đổi đội thắng!`, 'error'); return; }
                for (const p of loses) if (p.lost - oldQty < p.lostPaid) { toast(`${p.name} đã nộp tiền nước, hãy hoàn tác thu tiền trước khi đổi đội!`, 'error'); return; }
            }

            // Hoàn tác khỏi rankDaily trước
            const day = l.day || dayFromId(l.id) || dayKeyOf(Date.now());
            const isGame = l.kind === 'match';
            if (l.rk && state.rankLedger && state.rankLedger[l.id]) {
                rankApply(day, l.rk.w, l.rk.l, oldQty, isGame, -1, state);
                delete state.rankLedger[l.id];
            }

            // Lưu snapshot lịch sử trước/sau
            const prevScore = l.score ? { a: l.score.a, b: l.score.b } : null;
            const beforeSnap = { qty: oldQty, winNames: [...(l.winNames || [])], loseNames: [...(l.loseNames || [])], score: prevScore };

            // Trừ số cũ trên player
            wins.forEach(p => { p.won = Math.max(0, p.won - oldQty); });
            loses.forEach(p => { p.lost = Math.max(0, p.lost - oldQty); });

            // Áp dụng đổi bên nếu có
            if (swap) {
                const tmpIds = l.winIds; l.winIds = l.loseIds; l.loseIds = tmpIds;
                const tmpNames = l.winNames; l.winNames = l.loseNames; l.loseNames = tmpNames;
                if (l.rk) { const tmpRk = l.rk.w; l.rk.w = l.rk.l; l.rk.l = tmpRk; }
                if (l.winTeam === 'A') l.winTeam = 'B';
                else if (l.winTeam === 'B') l.winTeam = 'A';
            }
            if (newScore !== undefined) l.score = newScore;
            l.qty = newQty;
            l.editHistory = Array.isArray(l.editHistory) ? l.editHistory : [];
            l.editHistory.push({ at: new Date().toLocaleString('vi-VN'), reason, before: beforeSnap, after: { qty: newQty, winNames: [...(l.winNames || [])], loseNames: [...(l.loseNames || [])], score: l.score ? { a: l.score.a, b: l.score.b } : null } });

            // Cộng số mới trên player
            (l.winIds || []).map(getPlayer).filter(Boolean).forEach(p => { p.won += newQty; });
            (l.loseIds || []).map(getPlayer).filter(Boolean).forEach(p => { p.lost += newQty; });

            // Ghi lại vào rankDaily
            if (l.rk) {
                rankApply(day, l.rk.w, l.rk.l, newQty, isGame, 1, state);
                state.rankLedger[l.id] = 1;
            }
            syncDerivedToPlayers(state);
            addAuditLog(`Sửa kết quả (${reason}): ${oldQty} → ${newQty} chai${swap ? ' (đổi bên)' : ''}${newScore ? ` [${newScore.a}-${newScore.b}]` : ''}`);
            saveState(); closeModal('editLogModal'); renderAll();
            toast('Đã cập nhật kết quả và tính lại toàn bộ thống kê!', 'success');
        }

        function restoreLog(id) {
            if (guardAdmin()) return;
            const l = (state.logs || []).find(x => x.id === id);
            if (!l || !l.undone) return;
            const q = l.qty || 0;
            (l.winIds || []).map(getPlayer).filter(Boolean).forEach(p => { p.won += q; });
            (l.loseIds || []).map(getPlayer).filter(Boolean).forEach(p => { p.lost += q; });
            l.undone = false; l.cancelled = false; l.status = 'completed';
            if (l.rk && l.day) {
                rankApply(l.day, l.rk.w, l.rk.l, q, l.kind === 'match', 1, state);
                state.rankLedger[l.id] = 1;
            }
            syncDerivedToPlayers(state);
            addAuditLog('Khôi phục kết quả đã hoàn tác: ' + (l.winNames || []).join(', '));
            saveState(); renderAll(); toast('Đã khôi phục bản ghi!', 'success');
        }

        function recalculateAllFromSource() {
            if (guardAdmin()) return;
            state.rankDaily = {}; state.rankMonthly = {}; state.rankWeekly = {}; state.rankLedger = {};
            rankSync(state);
            syncDerivedToPlayers(state);
            addAuditLog('Tính lại toàn bộ BXH & thống kê từ nhật ký nguồn');
            saveState(); renderAll(); runReconciliation();
            toast('Đã tính lại toàn bộ dữ liệu từ nhật ký nguồn!', 'success');
        }

        function runReconciliation() {
            const activeLogs = (state.logs || []).filter(l => !l.undone && !l.cancelled && l.status !== 'cancelled');
            const totalMatchLogs = activeLogs.filter(l => l.kind === 'match').length;
            const totalOffLogs = activeLogs.filter(l => l.kind !== 'match').length;
            let totalHupLog = 0, totalNopLog = 0;
            const logCheck = { win: {}, lose: {} };
            const issues = [];

            activeLogs.forEach(l => {
                const q = Math.max(0, num(l.qty, 0));
                (l.winIds || []).forEach(id => { totalHupLog += q; logCheck.win[id] = (logCheck.win[id] || 0) + q; });
                (l.loseIds || []).forEach(id => { totalNopLog += q; logCheck.lose[id] = (logCheck.lose[id] || 0) + q; });
            });

            // 1. Đối soát tổng Húp = tổng Nộp
            const hupNopBalanced = totalHupLog === totalNopLog;
            if (!hupNopBalanced) issues.push(`Lệch cân bằng toàn sân: Tổng Húp (${totalHupLog}) ≠ Tổng Nộp (${totalNopLog}).`);

            // 2. Đối soát từng người chơi với log
            const pMap = {};
            let playerWonSum = 0, playerLostSum = 0, totalRedeemed = 0;
            (state.players || []).filter(p => p.approved !== false).forEach(p => {
                pMap[p.id] = p;
                playerWonSum += num(p.won); playerLostSum += num(p.lost); totalRedeemed += num(p.redeemed);
                if (p.redeemed > p.won) issues.push(`VĐV ${p.name}: đã phát (${p.redeemed}) vượt số Húp (${p.won}).`);
                if (p.lostPaid > p.lost) issues.push(`VĐV ${p.name}: đã thu (${p.lostPaid}) vượt số Nộp (${p.lost}).`);
            });

            // 3. Đối soát tồn kho âm
            const negStocks = (state.waterProducts || []).filter(w => stockOf(w) < 0);
            negStocks.forEach(w => issues.push(`Kho âm: ${w.name} đang tồn ${stockOf(w)}.`));

            // 4. Kiểm tra trùng người trong 1 trận đang diễn ra
            const activeBusy = {};
            (state.matches || []).forEach(m => {
                const ids = [...(m.teamA || []), ...(m.teamB || [])];
                if (new Set(ids).size < ids.length) issues.push(`Trận ${m.courtName} có VĐV bị trùng đội hình.`);
                ids.forEach(id => {
                    if (activeBusy[id]) issues.push(`VĐV ${getPlayer(id)?.name || id} đang ở đồng thời 2 sân (${activeBusy[id]} & ${m.courtName}).`);
                    activeBusy[id] = m.courtName;
                });
            });

            // 5. Đối soát rankLedger
            const unledgered = activeLogs.filter(l => (l.winIds || []).length && !state.rankLedger?.[l.id]).length;
            if (unledgered > 0) issues.push(`Có ${unledgered} nhật ký chưa đồng bộ sang sổ BXH (nhấn "Tính lại từ gốc").`);

            // 6. Kiểm tra tổng Ròng (Nộp − Húp)
            const netAll = totalNopLog - totalHupLog;
            const netPlayers = playerLostSum - playerWonSum;

            // 7. Tổng nợ chưa thu
            let totalDue = 0;
            (state.players || []).filter(p => p.approved !== false).forEach(p => { totalDue += billOf(p).due; });

            const cards = [
                ['1. Trận hợp lệ (log)', `${totalMatchLogs} trận / ${totalOffLogs} ngoài sân`, 'text-[#22d3ee]'],
                ['2. Tổng Húp / Nộp (log)', `${totalHupLog} / ${totalNopLog}`, hupNopBalanced ? 'text-[#2dd4bf]' : 'text-rose-400'],
                ['3. Tổng Húp / Nộp (VĐV)', `${playerWonSum} / ${playerLostSum}`, playerWonSum === playerLostSum ? 'text-[#2dd4bf]' : 'text-amber-300'],
                ['4. Ròng toàn sân (Nộp−Húp)', `${netAll} (VĐV: ${netPlayers})`, netAll === 0 ? 'text-emerald-400' : 'text-amber-300'],
                ['5. Đã phát / Húp', `${totalRedeemed} / ${playerWonSum}`, 'text-white'],
                ['6. Công nợ chưa thu', fmtMoney(totalDue), 'text-amber-300'],
                ['7. Kho vật phẩm âm', `${negStocks.length} mặt hàng`, negStocks.length ? 'text-rose-400' : 'text-emerald-400'],
                ['8. Trạng thái đối soát', issues.length ? `${issues.length} cảnh báo` : 'ĐẠT 100%', issues.length ? 'text-amber-300' : 'text-emerald-400']
            ];
            const grid = document.getElementById('auditSummaryGrid');
            if (grid) grid.innerHTML = cards.map(([t, v, c]) => `<div class="p-3 rounded-xl bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400 uppercase">${t}</p><p class="font-bold text-base ${c} mt-0.5">${v}</p></div>`).join('');
            const box = document.getElementById('auditIssuesBox');
            if (box) box.innerHTML = issues.length
                ? issues.map(m => `<div class="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">⚠️ ${esc(m)}</div>`).join('')
                : `<div class="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 font-semibold">✅ Toàn bộ 8 mục kiểm tra đều khớp dữ liệu, không có sai lệch!</div>`;
        }

        function exportBackupJson() {
            if (guardAdmin()) return;
            const payload = JSON.stringify({ exportedAt: new Date().toISOString(), version: PZ_VERSION, state }, null, 2);
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
            a.download = `peakzone_backup_${dayKeyOf(Date.now())}.json`;
            document.body.appendChild(a); a.click(); a.remove();
            toast('Đã tải xuống file sao lưu JSON!', 'success');
        }

        function importBackupJson(event) {
            if (guardAdmin()) return;
            const file = event.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    const obj = JSON.parse(String(reader.result || '{}'));
                    const raw = obj.state || obj;
                    if (!raw || !raw.settings || !Array.isArray(raw.rooms)) throw new Error('Cấu trúc file không hợp lệ');
                    if (!confirm('Phục hồi dữ liệu từ file JSON này? Dữ liệu hiện tại sẽ được thay thế.')) return;
                    state = normalizeState(raw);
                    selectedRoomId = state.rooms[0]?.id || null;
                    addAuditLog('Phục hồi dữ liệu từ file JSON: ' + file.name);
                    saveState(); renderAll(); runReconciliation();
                    toast('Đã phục hồi dữ liệu thành công!', 'success');
                } catch (err) {
                    toast('File JSON không hợp lệ: ' + err.message, 'error');
                } finally { event.target.value = ''; }
            };
            reader.readAsText(file);
        }

        function loadSampleRoomTest() {
            if (guardAdmin()) return;
            if (state.rooms.some(r => r.code === 'P-TEST')) { toast('Phòng mẫu P-TEST đã tồn tại!', 'info'); return; }
            const rid = 'r_test_' + Date.now();
            state.rooms.push({ id: rid, code: 'P-TEST', name: 'Phòng Kiểm Thử Mẫu', courtName: 'Sân 1, Sân 2', courts: ['Sân 1', 'Sân 2'], timeRange: '18:00 - 20:00', level: 'Trung Bình', maxSlots: 12, ticketPrice: 60000, defaultBet: 2, defaultMatchType: 'OD', courtMatchTypes: {'Sân 1':'OD','Sân 2':'OD'}, locked: false, autoDispatch: false });
            const names = ['Test A1', 'Test A2', 'Test B1', 'Test B2', 'Test C1', 'Test C2'];
            const pids = names.map((n, i) => {
                const pid = uid('pt');
                state.players.push({ id: pid, roomId: rid, name: n, phone: '099900000' + i, level: 'Trung Bình', won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true, ticketPaid: false, ticketPaidAmt: 0, lostPaid: 0, waterPaidAmt: 0, redeemHistory: [], lastFinishedAt: 0 });
                return pid;
            });
            selectedRoomId = rid;
            addAuditLog('Nạp phòng kiểm thử mẫu P-TEST với 6 VĐV');
            saveState(); switchTab('roomDetail'); renderAll();
            toast('Đã nạp phòng mẫu P-TEST!', 'success');
        }

        function runSelfTestABC() {
            const results = [];
            const assert = (name, ok, detail) => results.push({ name, ok, detail });

            // Cô lập hoàn toàn — không chạm state thật
            const sandbox = normalizeState(getDefaultState());
            const r = sandbox.rooms[0];
            const p = (id, name) => ({ id, roomId: r.id, name, phone: '090000' + id, level: 'TB', won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true, ticketPaid: false, ticketPaidAmt: 0, lostPaid: 0, waterPaidAmt: 0, redeemHistory: [] });
            sandbox.players = [p('a1', 'A1'), p('a2', 'A2'), p('b1', 'B1'), p('b2', 'B2')];
            sandbox.logs = []; sandbox.rankDaily = {}; sandbox.rankLedger = {};

            const day = dayKeyOf(Date.now());
            const addLog = (id, wIds, lIds, qty) => {
                const wN = wIds.map(i => sandbox.players.find(x => x.id === i).name);
                const lN = lIds.map(i => sandbox.players.find(x => x.id === i).name);
                const wR = wIds.map(i => rankRef(sandbox.players.find(x => x.id === i)));
                const lR = lIds.map(i => rankRef(sandbox.players.find(x => x.id === i)));
                wIds.forEach(i => sandbox.players.find(x => x.id === i).won += qty);
                lIds.forEach(i => sandbox.players.find(x => x.id === i).lost += qty);
                sandbox.logs.push({ id, kind: 'match', roomId: r.id, winIds: wIds, loseIds: lIds, winNames: wN, loseNames: lN, qty, undone: false, day, rk: { w: wR, l: lR } });
            };

            // Kịch bản A: Giao lưu 2 đôi, mức 2
            addLog('l_t1', ['a1', 'a2'], ['b1', 'b2'], 2);
            rankSync(sandbox);
            const sumW = sandbox.players.reduce((s, x) => s + x.won, 0);
            const sumL = sandbox.players.reduce((s, x) => s + x.lost, 0);
            const netA1 = sandbox.players[0].lost - sandbox.players[0].won;
            const netB1 = sandbox.players[2].lost - sandbox.players[2].won;
            assert('Kịch bản A — 2 đôi mức 2 (Ròng = Nộp − Húp)', sumW === 4 && sumL === 4 && netA1 === -2 && netB1 === 2, `Húp=${sumW}, Nộp=${sumL}, Ròng A1=${netA1}, Ròng B1=${netB1}`);

            // Kịch bản B: Giao lưu vui mức 0 (không phát sinh vật phẩm)
            addLog('l_t2', ['b1', 'b2'], ['a1', 'a2'], 0);
            rankSync(sandbox);
            const sumW2 = sandbox.players.reduce((s, x) => s + x.won, 0);
            assert('Kịch bản B — Trận vui mức 0 (không cộng vật phẩm)', sumW2 === 4, `Tổng Húp giữ nguyên = ${sumW2}`);

            // Kịch bản C: Hoàn tác l_t1 & đồng bộ lại
            const l1 = sandbox.logs.find(x => x.id === 'l_t1');
            l1.undone = true;
            ['a1', 'a2'].forEach(i => sandbox.players.find(x => x.id === i).won -= 2);
            ['b1', 'b2'].forEach(i => sandbox.players.find(x => x.id === i).lost -= 2);
            rankSync(sandbox);
            const sumW3 = sandbox.players.reduce((s, x) => s + x.won, 0);
            assert('Kịch bản C — Hoàn tác trận (xóa sổ BXH & cân bằng về 0)', sumW3 === 0 && !sandbox.rankLedger['l_t1'], `Tổng Húp sau hoàn tác=${sumW3}`);

            // Kịch bản D: Tải lại & Normalize (giữ nguyên toàn bộ trường dữ liệu)
            const cloned = normalizeState(JSON.parse(JSON.stringify(sandbox)));
            assert('Kịch bản D — Lưu & phục hồi JSON (normalizeState)', cloned.players.length === 4 && cloned.logs.length === 2, `Phục hồi ${cloned.players.length} VĐV, ${cloned.logs.length} nhật ký`);

            const box = document.getElementById('selfTestResults');
            if (box) box.innerHTML = results.map(x => `<div class="p-2.5 rounded-lg border ${x.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-rose-500/10 border-rose-500/30 text-rose-200'}"><b>${x.ok ? '✅ ĐẠT' : '❌ LỖI'}</b> — ${esc(x.name)}<div class="text-[11px] opacity-85 mt-0.5">${esc(x.detail)}</div></div>`).join('');
            toast(results.every(x => x.ok) ? 'Tất cả 4 kịch bản A/B/C/D đều ĐẠT!' : 'Có kịch bản kiểm thử chưa đạt!', results.every(x => x.ok) ? 'success' : 'error');
        }

        // =====================================================================
        //  PHASE 3: HỆ THỐNG BẢNG XẾP HẠNG v3 (Thành tích • Nộp & Húp • Tổng hợp)
        //  Tương thích ngược 100% dữ liệu cũ, công thức Ròng = Nộp − Húp
        // =====================================================================
        const LB_PREF_KEY = 'pz_lb_filters_v1';
        let lbState = {
            tab: 'perf',             // 'perf' | 'nh' | 'overview'
            timePreset: 'thisWeek',  // today|yesterday|7d|30d|thisWeek|thisMonth|lastMonth|custom|all
            shiftOff: 0,
            dateFrom: '',
            dateTo: '',
            facilityId: '',
            roomId: '',
            sessionId: '',
            group: '',
            playerKey: '',
            focusPlayerKey: '',
            perfSort: 'gw',          // gw|wr|gm|streak|diff
            minMatches: 3,
            nhSort: 'hupQty',        // hupQty|nopQty|netHigh|netLow|hupTurns|nopTurns
            q: '',
            loading: false,
            error: '',
            lastUpdated: ''
        };
        const lbCache = { key: '', data: null };

        function lbLoadPrefs() {
            try {
                const raw = localStorage.getItem(LB_PREF_KEY);
                if (!raw) return;
                const p = JSON.parse(raw);
                if (p && typeof p === 'object') {
                    ['tab', 'timePreset', 'dateFrom', 'dateTo', 'facilityId', 'roomId', 'sessionId', 'group', 'perfSort', 'nhSort'].forEach(k => {
                        if (typeof p[k] === 'string') lbState[k] = p[k];
                    });
                    if (Number.isFinite(Number(p.minMatches))) lbState.minMatches = Math.max(1, Math.min(50, Math.floor(Number(p.minMatches))));
                }
            } catch (e) {}
        }
        function lbSavePrefs() {
            try {
                localStorage.setItem(LB_PREF_KEY, JSON.stringify({
                    tab: lbState.tab, timePreset: lbState.timePreset, dateFrom: lbState.dateFrom, dateTo: lbState.dateTo,
                    facilityId: lbState.facilityId, roomId: lbState.roomId, sessionId: lbState.sessionId,
                    group: lbState.group, perfSort: lbState.perfSort, minMatches: lbState.minMatches, nhSort: lbState.nhSort
                }));
            } catch (e) {}
        }

        function lbToggleFilterPanel() {
            const p = document.getElementById('lbFilterPanel');
            if (p) p.classList.toggle('hidden');
        }
        function lbSetTab(tab) {
            if (!['perf', 'nh', 'overview'].includes(tab)) return;
            lbState.tab = tab; lbSavePrefs(); lbRender();
        }
        function lbSetTimePreset(preset) {
            lbState.timePreset = preset; lbState.shiftOff = 0;
            if (preset === 'thisWeek') { rankView.mode = 'week'; rankView.off = 0; }
            else if (preset === 'thisMonth') { rankView.mode = 'month'; rankView.off = 0; }
            else if (preset === 'lastMonth') { rankView.mode = 'month'; rankView.off = -1; }
            else if (preset === 'all') { rankView.mode = 'all'; rankView.off = 0; }
            if (preset === 'custom' && (!lbState.dateFrom || !lbState.dateTo)) {
                const today = dayKeyOf(Date.now());
                lbState.dateTo = today;
                lbState.dateFrom = dayAdd(today, -6);
            }
            lbCache.key = ''; lbSavePrefs(); lbRender();
        }
        function lbApplyCustomDates() {
            const f = document.getElementById('lbDateFrom')?.value || '';
            const t = document.getElementById('lbDateTo')?.value || '';
            const err = document.getElementById('lbDateErr');
            if (!f || !t) return;
            if (f > t) {
                if (err) { err.textContent = 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.'; err.classList.remove('hidden'); }
                return;
            }
            if (err) err.classList.add('hidden');
            lbState.dateFrom = f; lbState.dateTo = t; lbState.timePreset = 'custom';
            lbCache.key = ''; lbSavePrefs(); lbRender();
        }
        function lbSetScope(field, val) {
            lbState[field] = String(val || '');
            if (field === 'facilityId') { lbState.roomId = ''; lbState.sessionId = ''; }
            if (field === 'roomId') { lbState.sessionId = ''; }
            if (field === 'playerKey') { lbState.focusPlayerKey = lbState.playerKey; }
            lbCache.key = ''; lbSavePrefs(); lbRender();
        }
        function lbSetPerfSort(v) { lbState.perfSort = v; lbSavePrefs(); lbRender(); }
        function lbSetMinMatches(v) { lbState.minMatches = Math.max(1, parseInt(v, 10) || 1); lbSavePrefs(); lbRender(); }
        function lbSetNhSort(v) { lbState.nhSort = v; lbSavePrefs(); lbRender(); }
        function lbFocusAthlete(k) {
            lbState.focusPlayerKey = lbState.focusPlayerKey === k ? '' : k;
            lbRender();
            if (lbState.focusPlayerKey) document.getElementById('lbAthleteFocus')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        function lbResetFilters() {
            lbState.timePreset = 'thisWeek'; lbState.shiftOff = 0; lbState.dateFrom = ''; lbState.dateTo = '';
            lbState.facilityId = ''; lbState.roomId = isGuest() && state.settings.guestRankScope === 'room' ? (session.roomId || '') : '';
            lbState.sessionId = ''; lbState.group = ''; lbState.playerKey = ''; lbState.focusPlayerKey = '';
            lbState.perfSort = 'gw'; lbState.minMatches = 3; lbState.nhSort = 'hupQty'; lbState.q = '';
            const si = document.getElementById('rankSearch'); if (si) si.value = '';
            lbCache.key = ''; lbSavePrefs(); lbRender();
            toast('Đã đặt lại bộ lọc mặc định.', 'info');
        }

        function lbTimeRange(f = lbState) {
            const today = dayKeyOf(Date.now());
            const off = Number(f.shiftOff) || 0;
            const dObj = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12); };
            const fmtD = day => { const [, m, d] = day.split('-'); return `${d}/${m}`; };
            const p = f.timePreset || 'thisWeek';
            if (p === 'today') return { from: today, to: today, label: `Hôm nay (${fmtD(today)})`, canShift: false };
            if (p === 'yesterday') { const y = dayAdd(today, -1); return { from: y, to: y, label: `Hôm qua (${fmtD(y)})`, canShift: false }; }
            if (p === '7d') { const fr = dayAdd(today, -6); return { from: fr, to: today, label: `7 ngày gần nhất (${fmtD(fr)} – ${fmtD(today)})`, canShift: false }; }
            if (p === '30d') { const fr = dayAdd(today, -29); return { from: fr, to: today, label: `30 ngày gần nhất (${fmtD(fr)} – ${fmtD(today)})`, canShift: false }; }
            if (p === 'thisWeek') {
                const ws = dayAdd(weekStartOf(today), off * 7), we = dayAdd(ws, 6);
                return { week: true, from: ws, to: we, label: `Tuần ${fmtD(ws)} – ${fmtD(we)}/${we.slice(0, 4)}${off === 0 ? ' (tuần này)' : ''}`, canShift: true };
            }
            if (p === 'thisMonth' || p === 'lastMonth') {
                const baseOff = p === 'lastMonth' ? off - 1 : off;
                const dt = dObj(today), s = new Date(dt.getFullYear(), dt.getMonth() + baseOff, 1, 12), e = new Date(s.getFullYear(), s.getMonth() + 1, 0, 12);
                const fr = dayKeyOf(s), to = dayKeyOf(e);
                return { month: fr.slice(0, 7), from: fr, to, label: `Tháng ${pad2(s.getMonth() + 1)}/${s.getFullYear()}${baseOff === 0 ? ' (tháng này)' : ''}`, canShift: true };
            }
            if (p === 'custom') {
                const fr = f.dateFrom || dayAdd(today, -6), to = f.dateTo || today;
                return { from: fr <= to ? fr : to, to: fr <= to ? to : fr, label: `Tùy chọn (${fmtD(fr <= to ? fr : to)} – ${fmtD(fr <= to ? to : fr)})`, canShift: false };
            }
            return { all: true, from: '0000-00-00', to: '9999-99-99', label: 'Toàn bộ lịch sử', canShift: false };
        }

        function lbCanSeeRoom(roomId) {
            if (!isGuest()) return true;
            if (state.settings.guestRankScope === 'room') return roomId === session.roomId;
            return true;
        }
        function lbMaskName(name) { return String(name || 'VĐV'); }

        // Core calculation engine — isolated & reusable by the 10-case test suite
        function lbCompute(st, filters = {}) {
            const range = filters.range || lbTimeRange(filters);
            const facFilter = filters.facilityId || '';
            const roomFilter = filters.roomId || '';
            const sesFilter = filters.sessionId || '';
            const grpFilter = (filters.group || '').trim().toLowerCase();
            const restrictRoomId = filters.restrictRoomId || '';
            const pById = {}, pGroupByKey = {};
            (st.players || []).forEach(p => {
                pById[p.id] = p;
                const k = playerKey(p);
                if (p.group) pGroupByKey[k] = p.group;
            });
            const rById = {};
            (st.rooms || []).forEach(r => rById[r.id] = r);
            const defaultFacId = st.settings?.facilities?.[0]?.id || 'fac_main';

            const ensure = (map, k, n) => {
                if (!map[k]) map[k] = {
                    k, n: n || 'VĐV', gw: 0, gl: 0, gm: 0, wr: 0,
                    curStreak: 0, maxStreak: 0,
                    ptsFor: 0, ptsAgainst: 0, diff: 0, hasScore: false,
                    recent: [], // 'W' | 'L'
                    nopQty: 0, hupQty: 0, nopTurns: 0, hupTurns: 0, net: 0,
                    group: pGroupByKey[k] || ''
                };
                if (n) map[k].n = n;
                if (!map[k].group && pGroupByKey[k]) map[k].group = pGroupByKey[k];
                return map[k];
            };

            const playersMap = {};
            const dailyMap = {}; // day -> { matches, nhQty }
            const sessionsSeen = {};
            let totalMatches = 0, totalScoredMatches = 0, totalNhTurns = 0, totalHupQty = 0, totalNopQty = 0;
            const logDaysCovered = new Set();

            const logs = (st.logs || []).filter(l => !l.undone && !l.cancelled && l.status !== 'cancelled');
            // Process chronologically for accurate streaks & recent form
            const sortedLogs = logs.map((l, idx) => ({ l, idx, t: num(l.ts) || (l.day ? new Date(l.day + 'T12:00:00').getTime() : 0) + (logs.length - idx) }))
                .sort((a, b) => a.t - b.t || a.idx - b.idx);

            const hasScopeFilter = !!(facFilter || roomFilter || sesFilter || grpFilter || restrictRoomId);

            sortedLogs.forEach(({ l }) => {
                const day = l.day || dayFromId(l.id) || (num(l.ts) ? dayKeyOf(l.ts) : '');
                if (day && (day < range.from || day > range.to)) return;
                if (!day && !range.all) return;

                const rm = rById[l.roomId];
                const lFac = l.facilityId || rm?.facilityId || defaultFacId;
                const lSes = l.sessionId || (l.roomId && day ? `ses_${l.roomId}_${day}` : '');
                const lSesLabel = l.sessionLabel || rm?.sessionLabel || (rm ? `${rm.code} • ${day || ''}` : lSes);
                if (lSes) sessionsSeen[lSes] = lSesLabel;

                if (restrictRoomId && l.roomId !== restrictRoomId && l.loseRoomId !== restrictRoomId) return;
                if (facFilter && lFac !== facFilter) return;
                if (roomFilter && l.roomId !== roomFilter && l.loseRoomId !== roomFilter) return;
                if (sesFilter && lSes !== sesFilter) return;

                if (day) logDaysCovered.add(day);
                const qty = Math.max(0, Math.floor(num(l.qty, 0)));
                const isGame = l.kind === 'match';
                const wIds = Array.isArray(l.winIds) ? l.winIds : [];
                const lIds = Array.isArray(l.loseIds) ? l.loseIds : [];
                const refOf = (id, name, rkArr, i) => {
                    if (pById[id]) return rankRef(pById[id]);
                    if (rkArr && rkArr[i] && rkArr[i].k) return { k: rkArr[i].k, n: rkArr[i].n || name || '?' };
                    return { k: nameKey(name), n: String(name || '?').slice(0, 60) };
                };
                const wRefs = wIds.map((id, i) => refOf(id, (l.winNames || [])[i], l.rk?.w, i));
                const lRefs = lIds.map((id, i) => refOf(id, (l.loseNames || [])[i], l.rk?.l, i));
                const matchGrp = r => !grpFilter || String(pGroupByKey[r.k] || '').toLowerCase() === grpFilter;

                // Score diff calculation (if match score exists)
                let wPts = 0, lPts = 0, validScore = false;
                if (isGame && l.score && Number.isFinite(num(l.score.a)) && Number.isFinite(num(l.score.b)) && l.score.a !== l.score.b) {
                    const a = num(l.score.a), b = num(l.score.b);
                    validScore = true;
                    wPts = Math.max(a, b); lPts = Math.min(a, b);
                }

                const anyMatch = wRefs.some(matchGrp) || lRefs.some(matchGrp);
                if (!anyMatch) return;

                if (isGame) { totalMatches++; if (validScore) totalScoredMatches++; }
                if (qty > 0) totalNhTurns++;
                if (day) {
                    const dm = dailyMap[day] = dailyMap[day] || { day, matches: 0, nhQty: 0 };
                    if (isGame) dm.matches++;
                    if (qty > 0) dm.nhQty += qty * (wRefs.length + lRefs.length) / 2;
                }

                wRefs.forEach(r => {
                    if (!matchGrp(r)) return;
                    const e = ensure(playersMap, r.k, r.n);
                    if (isGame) {
                        e.gw++; e.gm++;
                        e.curStreak++; if (e.curStreak > e.maxStreak) e.maxStreak = e.curStreak;
                        e.recent.push('W'); if (e.recent.length > 5) e.recent.shift();
                        if (validScore) { e.hasScore = true; e.ptsFor += wPts; e.ptsAgainst += lPts; e.diff = e.ptsFor - e.ptsAgainst; }
                    }
                    if (qty > 0) { e.hupQty += qty; e.hupTurns++; totalHupQty += qty; }
                });
                lRefs.forEach(r => {
                    if (!matchGrp(r)) return;
                    const e = ensure(playersMap, r.k, r.n);
                    if (isGame) {
                        e.gl++; e.gm++;
                        e.curStreak = 0;
                        e.recent.push('L'); if (e.recent.length > 5) e.recent.shift();
                        if (validScore) { e.hasScore = true; e.ptsFor += lPts; e.ptsAgainst += wPts; e.diff = e.ptsFor - e.ptsAgainst; }
                    }
                    if (qty > 0) { e.nopQty += qty; e.nopTurns++; totalNopQty += qty; }
                });
            });

            // Backward compatibility: include historical buckets (rankDaily/rankMonthly/rankWeekly)
            // only when no room/facility/session/group scope filter is active and day is not already in logs.
            if (!hasScopeFilter) {
                const mergeBucket = (k, e) => {
                    if (grpFilter && String(pGroupByKey[k] || '').toLowerCase() !== grpFilter) return;
                    const t = ensure(playersMap, k, e.n);
                    t.gw += num(e.gw); t.gl += num(e.gl); t.gm = t.gw + t.gl;
                    t.hupQty += num(e.bw); t.nopQty += num(e.bl);
                    if (num(e.bw) > 0 && t.hupTurns === 0) t.hupTurns = 1;
                    if (num(e.bl) > 0 && t.nopTurns === 0) t.nopTurns = 1;
                };
                const cutoff = dayKeyOf(Date.now() - RANK_KEEP_DAYS * 86400000);
                if (range.week && range.from < cutoff && st.rankWeekly && st.rankWeekly[range.from]) {
                    Object.entries(st.rankWeekly[range.from]).forEach(([k, e]) => mergeBucket(k, e));
                } else {
                    Object.entries(st.rankDaily || {}).forEach(([day, m]) => {
                        if (day < range.from || day > range.to || logDaysCovered.has(day)) return;
                        Object.entries(m).forEach(([k, e]) => mergeBucket(k, e));
                    });
                    if (range.all || range.month) {
                        Object.entries(st.rankMonthly || {}).forEach(([mk, m]) => {
                            if (range.all || mk === range.month) Object.entries(m).forEach(([k, e]) => mergeBucket(k, e));
                        });
                    }
                }
            }

            // Finalize derived metrics: Ròng = Nộp − Húp
            const rows = Object.values(playersMap).map(e => {
                e.gm = e.gw + e.gl;
                e.wr = e.gm > 0 ? (e.gw / e.gm) : 0;
                e.net = e.nopQty - e.hupQty;
                e.diff = e.ptsFor - e.ptsAgainst;
                e.titles = [];
                return e;
            });

            // Compute fun titles across active rows
            const pickBest = (arr, fn, minVal = 1) => {
                const c = arr.filter(x => fn(x) >= minVal).sort((a, b) => fn(b) - fn(a));
                return c.length ? c[0] : null;
            };
            const tVuaHup = pickBest(rows, x => x.hupQty, 1);
            const tVuaNop = pickBest(rows, x => x.nopQty, 1);
            const tNhiet = pickBest(rows, x => x.hupTurns + x.nopTurns, 1);
            const tCham = pickBest(rows, x => x.gm, 1);
            const tStreak = pickBest(rows, x => x.maxStreak, 2);
            const tWins = pickBest(rows, x => x.gw, 1);
            const tWr = rows.filter(x => x.gm >= 3).sort((a, b) => b.wr - a.wr || b.gw - a.gw)[0] || null;
            const tDiff = rows.filter(x => x.hasScore).sort((a, b) => b.diff - a.diff || b.gw - a.gw)[0] || null;

            if (tVuaHup) tVuaHup.titles.push('🥤 Vua Húp');
            if (tVuaNop) tVuaNop.titles.push('💸 Vua Nộp');
            if (tWins) tWins.titles.push('🏆 Vô địch');
            if (tStreak) tStreak.titles.push(`🔥 Chuỗi ${tStreak.maxStreak}`);
            if (tWr) tWr.titles.push('🎯 Tỷ lệ đỉnh');

            const titles = [
                { key: 'vuaHup', icon: '🥤', label: 'Vua Húp', desc: 'Tổng chai Húp nhiều nhất', holder: tVuaHup, metric: tVuaHup ? `${tVuaHup.hupQty} chai` : '—', tab: 'nh', sort: 'hupQty', accent: 'lime' },
                { key: 'vuaNop', icon: '💸', label: 'Vua Nộp', desc: 'Tổng chai Nộp nhiều nhất', holder: tVuaNop, metric: tVuaNop ? `${tVuaNop.nopQty} chai` : '—', tab: 'nh', sort: 'nopQty', accent: 'cyan' },
                { key: 'nhiet', icon: '🤝', label: 'Tay chơi nhiệt tình', desc: 'Tham gia nhiều lượt giao lưu nhất', holder: tNhiet, metric: tNhiet ? `${tNhiet.hupTurns + tNhiet.nopTurns} lượt` : '—', tab: 'nh', sort: 'hupTurns', accent: 'emerald' },
                { key: 'cham', icon: '💪', label: 'Chăm chỉ nhất', desc: 'Tổng số trận tham gia cao nhất', holder: tCham, metric: tCham ? `${tCham.gm} trận` : '—', tab: 'perf', sort: 'gm', accent: 'amber' },
                { key: 'streak', icon: '🔥', label: 'Chuỗi thắng ấn tượng', desc: 'Chuỗi thắng liên tiếp dài nhất', holder: tStreak, metric: tStreak ? `${tStreak.maxStreak} trận` : '—', tab: 'perf', sort: 'streak', accent: 'orange' },
                { key: 'wins', icon: '🥇', label: 'Vua Chiến Thắng', desc: 'Số trận thắng nhiều nhất', holder: tWins, metric: tWins ? `${tWins.gw} thắng` : '—', tab: 'perf', sort: 'gw', accent: 'yellow' },
                { key: 'wr', icon: '🎯', label: 'Hiệu suất cao nhất', desc: 'Tỷ lệ thắng cao nhất (≥ 3 trận)', holder: tWr, metric: tWr ? `${Math.round(tWr.wr * 100)}%` : '—', tab: 'perf', sort: 'wr', accent: 'purple' },
                { key: 'diff', icon: '⚡', label: 'Hiệu số điểm đỉnh', desc: 'Tổng hiệu số điểm thắng − thua', holder: tDiff, metric: tDiff ? `${tDiff.diff > 0 ? '+' : ''}${tDiff.diff}` : '—', tab: 'perf', sort: 'diff', accent: 'sky' }
            ];

            const dailySeries = Object.values(dailyMap).sort((a, b) => a.day.localeCompare(b.day)).slice(-14);
            return {
                range, rows, titles, dailySeries, sessionsSeen,
                stats: {
                    totalMatches, totalScoredMatches, totalNhTurns,
                    totalHupQty, totalNopQty,
                    activePlayers: rows.filter(x => x.gm > 0 || x.hupQty > 0 || x.nopQty > 0).length
                }
            };
        }

        function lbAssignRanks(list, valFn) {
            let prev = null, pr = 0;
            list.forEach((x, i) => {
                const v = valFn(x);
                if (prev === null || v !== prev) { pr = i + 1; prev = v; }
                x._rank = pr;
            });
            return list;
        }

        function lbSortPerf(rows, sort = 'gw', minMatches = 3) {
            const list = rows.filter(x => x.gm > 0);
            const qual = x => sort !== 'wr' || x.gm >= minMatches;
            const valFn = x => {
                if (sort === 'wr') return qual(x) ? Math.round(x.wr * 10000) : -1;
                if (sort === 'gm') return x.gm;
                if (sort === 'streak') return x.maxStreak;
                if (sort === 'diff') return x.hasScore ? x.diff : -999999;
                return x.gw;
            };
            list.sort((a, b) => {
                const qa = qual(a) ? 1 : 0, qb = qual(b) ? 1 : 0;
                if (qa !== qb) return qb - qa;
                const d = valFn(b) - valFn(a);
                if (d !== 0) return d;
                return b.gw - a.gw || b.wr - a.wr || b.diff - a.diff || a.n.localeCompare(b.n, 'vi');
            });
            list.forEach(x => x._qual = qual(x));
            return lbAssignRanks(list, valFn);
        }

        function lbSortNh(rows, sort = 'hupQty') {
            const list = rows.filter(x => x.hupQty > 0 || x.nopQty > 0 || x.hupTurns > 0 || x.nopTurns > 0);
            const valFn = x => {
                if (sort === 'nopQty') return x.nopQty;
                if (sort === 'netHigh') return x.net;
                if (sort === 'netLow') return -x.net;
                if (sort === 'hupTurns') return x.hupTurns;
                if (sort === 'nopTurns') return x.nopTurns;
                return x.hupQty;
            };
            list.sort((a, b) => {
                const d = valFn(b) - valFn(a);
                if (d !== 0) return d;
                return b.hupQty - a.hupQty || a.nopQty - b.nopQty || a.n.localeCompare(b.n, 'vi');
            });
            return lbAssignRanks(list, valFn);
        }

        function lbRankBadge(r) {
            if (r === 1) return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-yellow-400/20 text-yellow-300 border border-yellow-400/40 font-extrabold text-xs">🥇 #1</span>`;
            if (r === 2) return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-300/20 text-slate-200 border border-slate-300/40 font-extrabold text-xs">🥈 #2</span>`;
            if (r === 3) return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-400/20 text-orange-300 border border-orange-400/40 font-extrabold text-xs">🥉 #3</span>`;
            return `<span class="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-[#142238] border border-[#40516a] text-slate-400 font-mono font-bold text-xs">#${r}</span>`;
        }
        function lbFormDots(arr) {
            if (!arr || !arr.length) return '<span class="text-slate-600 text-[10px]">—</span>';
            return `<div class="inline-flex items-center gap-1">${arr.map(x => `<span title="${x === 'W' ? 'Thắng' : 'Thua'}" class="w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center ${x === 'W' ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40' : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'}">${x}</span>`).join('')}</div>`;
        }
        function lbNetHtml(n) {
            if (n > 0) return `<span class="font-mono font-bold text-[#22d3ee]">+${n}</span>`;
            if (n < 0) return `<span class="font-mono font-bold text-[#2dd4bf]">${n}</span>`;
            return `<span class="font-mono font-semibold text-slate-400">0</span>`;
        }

        function lbRenderBarChart(elId, items, color = '#2dd4bf', unit = '') {
            const el = document.getElementById(elId); if (!el) return;
            if (!items || !items.length) { el.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">Chưa có dữ liệu biểu đồ trong bộ lọc này.</p>`; return; }
            const max = Math.max(1, ...items.map(i => i.val));
            el.innerHTML = `<div class="space-y-2">${items.map(it => {
                const pct = Math.max(4, Math.round((it.val / max) * 100));
                return `<div class="space-y-0.5"><div class="flex justify-between text-[11px]"><span class="text-slate-200 truncate max-w-[70%]">${esc(it.label)}</span><span class="font-mono font-bold" style="color:${color}">${it.val}${unit ? ' ' + unit : ''}</span></div><div class="h-2 rounded-full bg-[#142238] border border-[#40516a]/80 overflow-hidden"><div class="h-full rounded-full transition-all duration-300" style="width:${pct}%;background:${color}"></div></div></div>`;
            }).join('')}</div>`;
        }
        function lbRenderDualChart(elId, items) {
            const el = document.getElementById(elId); if (!el) return;
            if (!items || !items.length) { el.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">Chưa có dữ liệu Húp / Nộp trong bộ lọc này.</p>`; return; }
            const max = Math.max(1, ...items.map(i => Math.max(i.hup, i.nop)));
            el.innerHTML = `<div class="flex items-center gap-3 text-[10px] text-slate-400 mb-2"><span class="flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm bg-[#2dd4bf]"></span>Húp</span><span class="flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm bg-[#22d3ee]"></span>Nộp</span></div><div class="space-y-2.5">${items.map(it => `<div><div class="flex justify-between text-[11px] mb-1"><span class="text-slate-200 truncate">${esc(it.label)}</span><span class="font-mono text-[10px] text-slate-400">Húp <b class="text-[#2dd4bf]">${it.hup}</b> / Nộp <b class="text-[#22d3ee]">${it.nop}</b></span></div><div class="space-y-1"><div class="h-1.5 rounded-full bg-[#142238] overflow-hidden"><div class="h-full rounded-full bg-[#2dd4bf]" style="width:${Math.max(it.hup ? 4 : 0, Math.round((it.hup / max) * 100))}%"></div></div><div class="h-1.5 rounded-full bg-[#142238] overflow-hidden"><div class="h-full rounded-full bg-[#22d3ee]" style="width:${Math.max(it.nop ? 4 : 0, Math.round((it.nop / max) * 100))}%"></div></div></div></div>`).join('')}</div>`;
        }

        function lbRenderScopeDropdowns(computed) {
            const facSel = document.getElementById('lbScopeFacility');
            const rmSel = document.getElementById('lbScopeRoom');
            const sesSel = document.getElementById('lbScopeSession');
            const grpSel = document.getElementById('lbScopeGroup');
            const plSel = document.getElementById('lbScopePlayer');
            if (!facSel || !rmSel || !sesSel || !grpSel || !plSel) return;

            const facs = state.settings?.facilities || [];
            facSel.innerHTML = `<option value="">Tất cả cơ sở</option>` + facs.map(f => `<option value="${esc(f.id)}">${esc(f.code)} • ${esc(f.name)}</option>`).join('');
            facSel.value = lbState.facilityId;

            const restrictRoom = isGuest() && state.settings.guestRankScope === 'room' ? (session.roomId || '') : '';
            const rooms = (state.rooms || []).filter(r => (!lbState.facilityId || r.facilityId === lbState.facilityId) && (!restrictRoom || r.id === restrictRoom));
            rmSel.innerHTML = (restrictRoom ? '' : `<option value="">Tất cả phòng</option>`) + rooms.map(r => `<option value="${esc(r.id)}">${esc(r.code)} • ${esc(r.name)}</option>`).join('');
            if (restrictRoom) lbState.roomId = restrictRoom;
            rmSel.value = lbState.roomId;

            const sesEntries = Object.entries(computed.sessionsSeen || {});
            sesSel.innerHTML = `<option value="">Tất cả phiên</option>` + sesEntries.map(([id, lbl]) => `<option value="${esc(id)}">${esc(lbl)}</option>`).join('');
            sesSel.value = lbState.sessionId;

            const grps = [...new Set((state.players || []).map(p => String(p.group || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
            grpSel.innerHTML = `<option value="">Tất cả nhóm</option>` + grps.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
            grpSel.value = lbState.group;

            const ppl = {};
            computed.rows.forEach(x => ppl[x.k] = x.n);
            (state.players || []).forEach(p => { if (p.approved !== false && (!restrictRoom || p.roomId === restrictRoom)) ppl[playerKey(p)] = p.name; });
            plSel.innerHTML = `<option value="">Tất cả VĐV</option>` + Object.entries(ppl).sort((a, b) => a[1].localeCompare(b[1], 'vi')).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('');
            plSel.value = lbState.playerKey;
        }

        function lbRenderPresets() {
            const bar = document.getElementById('lbPresetsBar'); if (!bar) return;
            const list = state.rankPresets || [];
            const canEdit = !isGuest() && !isSpectator();
            const defaults = [
                { id: '_today', name: 'Top hôm nay', tab: 'perf', timePreset: 'today', perfSort: 'gw' },
                { id: '_month', name: 'Top tháng này', tab: 'perf', timePreset: 'thisMonth', perfSort: 'gw' },
                { id: '_hup', name: 'Vua Húp tuần', tab: 'nh', timePreset: 'thisWeek', nhSort: 'hupQty' }
            ];
            const chips = defaults.map(d => `<button type="button" onclick="lbApplyQuickPreset('${d.id}')" class="px-2.5 py-1 rounded-full bg-[#142238] hover:bg-[#263449] border border-[#40516a] text-[11px] text-slate-300 whitespace-nowrap">${esc(d.name)}</button>`).join('');
            const saved = list.map(pr => `<span class="inline-flex items-center rounded-full bg-[#2dd4bf]/10 border border-[#2dd4bf]/30 text-[#d9f99d] text-[11px] whitespace-nowrap overflow-hidden"><button type="button" onclick="lbApplySavedPreset('${esc(pr.id)}')" class="px-2.5 py-1 hover:bg-[#2dd4bf]/20">${esc(pr.name)}</button>${canEdit ? `<button type="button" onclick="lbDeletePreset('${esc(pr.id)}')" class="px-1.5 py-1 text-slate-400 hover:text-rose-400" title="Xóa bộ lọc">×</button>` : ''}</span>`).join('');
            bar.innerHTML = chips + saved;
        }
        function lbApplyQuickPreset(id) {
            if (id === '_today') { lbState.tab = 'perf'; lbState.timePreset = 'today'; lbState.perfSort = 'gw'; lbState.shiftOff = 0; }
            else if (id === '_month') { lbState.tab = 'perf'; lbState.timePreset = 'thisMonth'; lbState.perfSort = 'gw'; lbState.shiftOff = 0; }
            else if (id === '_hup') { lbState.tab = 'nh'; lbState.timePreset = 'thisWeek'; lbState.nhSort = 'hupQty'; lbState.shiftOff = 0; }
            lbCache.key = ''; lbSavePrefs(); lbRender();
        }
        function lbApplySavedPreset(id) {
            const pr = (state.rankPresets || []).find(x => x.id === id); if (!pr) return;
            Object.assign(lbState, { tab: pr.tab, timePreset: pr.timePreset, dateFrom: pr.dateFrom, dateTo: pr.dateTo, facilityId: pr.facilityId, roomId: pr.roomId, sessionId: pr.sessionId, group: pr.group, playerKey: pr.playerKey, perfSort: pr.perfSort, minMatches: pr.minMatches, nhSort: pr.nhSort, shiftOff: 0 });
            lbCache.key = ''; lbSavePrefs(); lbRender();
            toast(`Đã áp dụng bộ lọc "${pr.name}".`, 'success');
        }
        function lbDeletePreset(id) {
            if (guardAdmin()) return;
            state.rankPresets = (state.rankPresets || []).filter(x => x.id !== id);
            saveState(); lbRenderPresets();
        }
        function openSaveRankPresetModal() {
            if (isSpectator()) { toast('Khán giả không thể lưu bộ lọc.', 'info'); return; }
            const r = lbTimeRange();
            const tabName = lbState.tab === 'perf' ? 'Thành tích' : lbState.tab === 'nh' ? 'Nộp & Húp' : 'Tổng hợp';
            document.getElementById('srpSummary').textContent = `${tabName} • ${r.label}`;
            document.getElementById('srpName').value = '';
            document.getElementById('saveRankPresetModal').classList.remove('hidden');
        }
        function handleSaveRankPreset(e) {
            e.preventDefault();
            if (guardAdmin()) return;
            const name = document.getElementById('srpName').value.trim().slice(0, 40);
            if (!name) return;
            state.rankPresets = state.rankPresets || [];
            state.rankPresets.unshift({
                id: uid('rp'), name, tab: lbState.tab, timePreset: lbState.timePreset,
                dateFrom: lbState.dateFrom, dateTo: lbState.dateTo,
                facilityId: lbState.facilityId, roomId: lbState.roomId, sessionId: lbState.sessionId,
                group: lbState.group, playerKey: lbState.playerKey,
                perfSort: lbState.perfSort, minMatches: lbState.minMatches, nhSort: lbState.nhSort,
                createdAt: Date.now()
            });
            if (state.rankPresets.length > 30) state.rankPresets.length = 30;
            saveState(); closeModal('saveRankPresetModal'); lbRenderPresets();
            toast(`Đã lưu bộ lọc yêu thích "${name}"!`, 'success');
        }

        function lbRender() {
            const rankSec = document.getElementById('tab-rank');
            if (!rankSec) return;
            const ro = isGuest() || isSpectator();
            const spec = isSpectator();
            const restrictRoomId = isGuest() && state.settings.guestRankScope === 'room' ? (session.roomId || '') : '';

            // Toggle role buttons
            ['rankEditBtn', 'lbRecalcBtn', 'lbSavePresetBtn', 'lbPublicToggleBtn'].forEach(id => {
                document.getElementById(id)?.classList.toggle('hidden', ro);
            });
            document.getElementById('rankCsvBtn')?.classList.toggle('hidden', spec);
            const pubBtn = document.getElementById('lbPublicToggleBtn');
            if (pubBtn && !ro) {
                pubBtn.textContent = state.settings.publicRankEnabled ? '👁️ Công khai: BẬT' : '👁️ Công khai: TẮT';
                pubBtn.classList.toggle('text-[#2dd4bf]', !!state.settings.publicRankEnabled);
            }
            const scopeBadge = document.getElementById('lbRoleScopeBadge');
            if (scopeBadge) scopeBadge.textContent = spec ? 'Công khai (Chỉ đọc)' : (isGuest() ? (restrictRoomId ? 'Phạm vi: Phòng của bạn' : 'VĐV (Chỉ đọc)') : 'Chủ sân (Toàn quyền)');

            // Highlight tabs & chips
            ['perf', 'nh', 'overview'].forEach(t => document.getElementById('lbTab-' + t)?.classList.toggle('active', lbState.tab === t));
            ['today', 'yesterday', '7d', '30d', 'thisWeek', 'thisMonth', 'lastMonth', 'custom', 'all'].forEach(t => document.getElementById('lbTime-' + t)?.classList.toggle('active', lbState.timePreset === t));
            document.getElementById('lbCustomDateRow')?.classList.toggle('hidden', lbState.timePreset !== 'custom');
            if (lbState.timePreset === 'custom') {
                const df = document.getElementById('lbDateFrom'), dt = document.getElementById('lbDateTo');
                if (df && !df.value) df.value = lbState.dateFrom || dayAdd(dayKeyOf(Date.now()), -6);
                if (dt && !dt.value) dt.value = lbState.dateTo || dayKeyOf(Date.now());
            }

            // Tab-specific controls
            document.getElementById('lbPerfControls')?.classList.toggle('hidden', lbState.tab !== 'perf');
            document.getElementById('lbNhControls')?.classList.toggle('hidden', lbState.tab !== 'nh');
            document.getElementById('lbMinMatchesWrap')?.classList.toggle('hidden', lbState.perfSort !== 'wr');
            const ps = document.getElementById('lbPerfSort'); if (ps) ps.value = lbState.perfSort;
            const mm = document.getElementById('lbMinMatches'); if (mm) mm.value = String(lbState.minMatches);
            const ns = document.getElementById('lbNhSort'); if (ns) ns.value = lbState.nhSort;
            document.getElementById('lbViewPerf')?.classList.toggle('hidden', lbState.tab !== 'perf');
            document.getElementById('lbViewNh')?.classList.toggle('hidden', lbState.tab !== 'nh');
            document.getElementById('lbViewOverview')?.classList.toggle('hidden', lbState.tab !== 'overview');

            // Compute data
            const range = lbTimeRange();
            document.getElementById('rankLabel').textContent = range.label;
            document.getElementById('rankNav').classList.toggle('hidden', !range.canShift);
            document.getElementById('rankNext').disabled = lbState.shiftOff >= 0;

            const activeFiltersCount = [lbState.facilityId, lbState.roomId, lbState.sessionId, lbState.group, lbState.playerKey, lbState.timePreset !== 'thisWeek' ? 't' : ''].filter(Boolean).length;
            const badge = document.getElementById('lbFilterCountBadge'); if (badge) badge.textContent = String(Math.max(1, activeFiltersCount));

            const computed = lbCompute(state, { ...lbState, range, restrictRoomId });
            lbRenderScopeDropdowns(computed);
            lbRenderPresets();

            // Scope summary text
            const facName = lbState.facilityId ? ((state.settings.facilities || []).find(f => f.id === lbState.facilityId)?.name || 'Cơ sở') : 'Toàn cơ sở';
            const roomName = lbState.roomId ? (getRoom(lbState.roomId)?.code || 'Phòng') : 'Tất cả phòng';
            document.getElementById('lbActiveScopeText').textContent = `${facName} • ${roomName} • ${range.label}`;
            lbState.lastUpdated = nowTime();
            const lu = document.getElementById('lbLastUpdated'); if (lu) lu.textContent = `Cập nhật: ${lbState.lastUpdated}`;

            // State banner (loading / error)
            const banner = document.getElementById('lbStateBanner');
            if (banner) {
                if (lbState.loading) {
                    banner.className = 'pz-card p-3 flex items-center gap-2 text-xs text-[#2dd4bf] border-[#2dd4bf]/30';
                    banner.innerHTML = `<span class="lb-spinner"></span><span>Đang đồng bộ và tính toán lại Bảng xếp hạng...</span>`;
                } else if (lbState.error) {
                    banner.className = 'pz-card p-3 flex items-center justify-between gap-2 text-xs text-rose-300 border-rose-500/40 bg-rose-950/30';
                    banner.innerHTML = `<span>⚠️ ${esc(lbState.error)}</span><button type="button" onclick="lbRefresh()" class="pz-btn-sub px-2.5 py-1 rounded text-[11px] font-bold">Thử lại</button>`;
                } else { banner.className = 'hidden'; banner.innerHTML = ''; }
            }

            // Diagnostic notes
            const note = document.getElementById('rankNote'), okBtn = document.getElementById('rankEstOk');
            const notes = [];
            if (state.rankEst) notes.push('Một phần dữ liệu cũ được ước tính từ tổng trước khi nâng cấp.');
            if (note) { note.textContent = notes.join(' '); note.classList.toggle('hidden', !notes.length); }
            if (okBtn) okBtn.classList.toggle('hidden', !state.rankEst || ro);

            // Search filter
            const q = noAccent(lbState.q || '').toLowerCase().trim();
            const matchSearch = x => (!q || noAccent(x.n).toLowerCase().includes(q)) && (!lbState.playerKey || x.k === lbState.playerKey);

            // Summary KPI cards
            const sumEl = document.getElementById('rankSummary');
            const s = computed.stats;
            const kpi = (label, val, sub, cls = 'text-white') => `<div class="pz-card p-3 sm:p-4"><p class="text-[10px] font-semibold uppercase tracking-wide text-slate-400">${label}</p><p class="font-display font-extrabold text-xl sm:text-2xl ${cls} mt-0.5">${val}</p><p class="text-[10px] text-slate-500 mt-0.5">${sub}</p></div>`;
            if (sumEl) {
                sumEl.innerHTML =
                    kpi('VĐV hoạt động', s.activePlayers, 'có trận hoặc giao lưu', 'text-white') +
                    kpi('Trận đã đấu', s.totalMatches, `${s.totalScoredMatches} trận có tỉ số`, 'text-[#2dd4bf]') +
                    kpi('Lượt giao lưu', s.totalNhTurns, 'giao dịch hợp lệ', 'text-[#22d3ee]') +
                    kpi('Tổng chai Húp / Nộp', `${s.totalHupQty} / ${s.totalNopQty}`, 'cân bằng phi tiền mặt', s.totalHupQty === s.totalNopQty ? 'text-emerald-400' : 'text-amber-300');
            }

            // Athlete focus panel
            const focusEl = document.getElementById('lbAthleteFocus');
            const fk = lbState.focusPlayerKey || lbState.playerKey;
            const fp = fk ? computed.rows.find(x => x.k === fk) : null;
            if (focusEl && fp) {
                focusEl.classList.remove('hidden');
                focusEl.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2"><div><p class="text-[10px] font-bold uppercase text-[#22d3ee]">Hồ sơ nhanh VĐV</p><h4 class="font-display font-extrabold text-lg text-white">${esc(fp.n)} ${fp.titles.map(t => `<span class="ml-1 px-2 py-0.5 rounded-full bg-[#2dd4bf]/15 text-[#2dd4bf] text-[10px] font-bold">${esc(t)}</span>`).join('')}</h4></div><button type="button" onclick="lbState.focusPlayerKey='';lbState.playerKey='';lbRender()" class="text-xs text-slate-400 hover:text-white">Đóng ✕</button></div><div class="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs"><div class="p-2.5 rounded-lg bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400">Trận / Thắng</p><p class="font-bold text-white mt-0.5">${fp.gm} / <span class="text-emerald-400">${fp.gw}</span></p></div><div class="p-2.5 rounded-lg bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400">Tỷ lệ thắng</p><p class="font-bold text-[#2dd4bf] mt-0.5">${fp.gm ? Math.round(fp.wr * 100) + '%' : '—'}</p></div><div class="p-2.5 rounded-lg bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400">Chuỗi dài nhất</p><p class="font-bold text-orange-300 mt-0.5">${fp.maxStreak} trận</p></div><div class="p-2.5 rounded-lg bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400">chai Húp (${fp.hupTurns} lượt)</p><p class="font-bold text-[#2dd4bf] mt-0.5">+${fp.hupQty}</p></div><div class="p-2.5 rounded-lg bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400">chai Nộp (${fp.nopTurns} lượt)</p><p class="font-bold text-[#22d3ee] mt-0.5">-${fp.nopQty}</p></div><div class="p-2.5 rounded-lg bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400">Ròng (Nộp−Húp)</p><p class="mt-0.5">${lbNetHtml(fp.net)}</p></div></div>`;
            } else if (focusEl) { focusEl.classList.add('hidden'); }

            // VIEW 1: ACHIEVEMENT
            if (lbState.tab === 'perf') {
                const sorted = lbSortPerf(computed.rows, lbState.perfSort, lbState.minMatches).filter(matchSearch);
                document.getElementById('lbPerfCountTag').textContent = `${sorted.length} VĐV`;
                const sh = document.getElementById('lbScoreHint');
                if (sh) {
                    const needHint = lbState.perfSort === 'diff' && s.totalScoredMatches === 0 && s.totalMatches > 0;
                    sh.classList.toggle('hidden', !needHint);
                    if (needHint) sh.textContent = '💡 Chưa có trận nào ghi tỉ số cụ thể — hiệu số điểm sẽ tự cập nhật khi chủ sân hoặc khách nhập tỉ số khi kết thúc trận.';
                }
                const pod = document.getElementById('rankPodium');
                if (pod) {
                    const top3 = sorted.slice(0, 3);
                    pod.innerHTML = top3.map((x, i) => {
                        const cls = i === 0 ? 'lb-podium-1' : i === 1 ? 'lb-podium-2' : 'lb-podium-3';
                        return `<button type="button" onclick="lbFocusAthlete('${esc(x.k)}')" class="pz-card ${cls} p-4 text-left space-y-1.5 hover:scale-[1.01] transition"><div class="flex items-center justify-between">${lbRankBadge(x._rank)}<span class="text-[10px] font-mono text-slate-400">${x.gm} trận</span></div><p class="font-display font-extrabold text-base text-white truncate">${esc(x.n)}</p><p class="text-xs text-slate-300">Thắng <b class="text-[#2dd4bf]">${x.gw}</b> • Tỷ lệ <b class="text-[#22d3ee]">${Math.round(x.wr * 100)}%</b></p></button>`;
                    }).join('');
                }
                const tbody = document.getElementById('rankBody');
                const mList = document.getElementById('lbPerfMobileList');
                if (!sorted.length) {
                    const emptyHtml = `<div class="py-10 text-center space-y-2"><p class="text-2xl">🏓</p><p class="text-sm font-semibold text-slate-300">Chưa có dữ liệu thi đấu phù hợp bộ lọc</p><p class="text-xs text-slate-500">Thử đổi khoảng thời gian hoặc nhấn "Đặt lại bộ lọc".</p></div>`;
                    tbody.innerHTML = `<tr><td colspan="9">${emptyHtml}</td></tr>`;
                    mList.innerHTML = emptyHtml;
                } else {
                    tbody.innerHTML = sorted.map(x => `<tr onclick="lbFocusAthlete('${esc(x.k)}')" class="cursor-pointer hover:bg-[#263449]/70 transition ${x._qual ? '' : 'opacity-60'}">
                        <td class="py-2.5 px-3">${lbRankBadge(x._rank)}</td>
                        <td class="py-2.5 px-3"><div class="font-semibold text-white">${esc(x.n)}</div>${x.group ? `<span class="text-[10px] text-slate-500">${esc(x.group)}</span>` : ''}${!x._qual ? ` <span class="text-[10px] text-amber-300">(chưa đủ ${lbState.minMatches} trận)</span>` : ''}</td>
                        <td class="py-2.5 px-3 text-center font-mono text-slate-200">${x.gm}</td>
                        <td class="py-2.5 px-3 text-center font-mono font-bold text-[#2dd4bf]">${x.gw}</td>
                        <td class="py-2.5 px-3 text-center font-mono text-slate-400">${x.gl}</td>
                        <td class="py-2.5 px-3 text-center font-mono font-bold text-[#22d3ee]">${Math.round(x.wr * 100)}%</td>
                        <td class="py-2.5 px-3 text-center font-mono text-orange-300">${x.maxStreak || '—'}</td>
                        <td class="py-2.5 px-3 text-center font-mono ${x.hasScore ? (x.diff > 0 ? 'text-emerald-400' : x.diff < 0 ? 'text-rose-400' : 'text-slate-300') : 'text-slate-600'}">${x.hasScore ? (x.diff > 0 ? '+' + x.diff : x.diff) : '—'}</td>
                        <td class="py-2.5 px-3 text-center">${lbFormDots(x.recent)}</td>
                    </tr>`).join('');
                    mList.innerHTML = sorted.map(x => `<div onclick="lbFocusAthlete('${esc(x.k)}')" class="p-3 rounded-xl bg-[#142238] border border-[#40516a] space-y-2 ${x._qual ? '' : 'opacity-65'}"><div class="flex items-center justify-between gap-2"><div class="flex items-center gap-2 min-w-0">${lbRankBadge(x._rank)}<span class="font-bold text-white text-sm truncate">${esc(x.n)}</span></div>${lbFormDots(x.recent)}</div><div class="grid grid-cols-4 gap-1 text-center text-[11px] pt-1 border-t border-[#40516a]/70"><div><p class="text-[9px] text-slate-500">Trận</p><b class="text-white">${x.gm}</b></div><div><p class="text-[9px] text-slate-500">Thắng</p><b class="text-[#2dd4bf]">${x.gw}</b></div><div><p class="text-[9px] text-slate-500">Tỷ lệ</p><b class="text-[#22d3ee]">${Math.round(x.wr * 100)}%</b></div><div><p class="text-[9px] text-slate-500">Chuỗi</p><b class="text-orange-300">${x.maxStreak || '—'}</b></div></div></div>`).join('');
                }
                lbRenderBarChart('lbChartPerfTop', sorted.slice(0, 6).map(x => ({ label: x.n, val: x.gw })), '#2dd4bf', 'thắng');
                lbRenderBarChart('lbChartPerfDaily', computed.dailySeries.map(d => ({ label: d.day.slice(5).split('-').reverse().join('/'), val: d.matches })), '#22d3ee', 'trận');
            }

            // VIEW 2: NỘP & HÚP
            if (lbState.tab === 'nh') {
                const sorted = lbSortNh(computed.rows, lbState.nhSort).filter(matchSearch);
                document.getElementById('lbNhCountTag').textContent = `${sorted.length} người chơi`;
                const pod = document.getElementById('lbNhPodium');
                if (pod) {
                    pod.innerHTML = sorted.slice(0, 3).map((x, i) => {
                        const cls = i === 0 ? 'lb-podium-1' : i === 1 ? 'lb-podium-2' : 'lb-podium-3';
                        return `<button type="button" onclick="lbFocusAthlete('${esc(x.k)}')" class="pz-card ${cls} p-4 text-left space-y-1.5"><div class="flex items-center justify-between">${lbRankBadge(x._rank)}<span class="text-[10px] text-slate-400">Ròng ${lbNetHtml(x.net)}</span></div><p class="font-display font-extrabold text-base text-white truncate">${esc(x.n)}</p><p class="text-xs text-slate-300">Húp <b class="text-[#2dd4bf]">${x.hupQty}</b> • Nộp <b class="text-[#22d3ee]">${x.nopQty}</b></p></button>`;
                    }).join('');
                }
                const tbody = document.getElementById('lbNhBody');
                const mList = document.getElementById('lbNhMobileList');
                if (!sorted.length) {
                    const emptyHtml = `<div class="py-10 text-center space-y-2"><p class="text-2xl">🥤</p><p class="text-sm font-semibold text-slate-300">Chưa có giao lưu Nộp &amp; Húp trong bộ lọc này</p><p class="text-xs text-slate-500">Các trận mức 0 (giao lưu vui) không phát sinh vật phẩm Nộp &amp; Húp.</p></div>`;
                    tbody.innerHTML = `<tr><td colspan="7">${emptyHtml}</td></tr>`;
                    mList.innerHTML = emptyHtml;
                } else {
                    tbody.innerHTML = sorted.map(x => `<tr onclick="lbFocusAthlete('${esc(x.k)}')" class="cursor-pointer hover:bg-[#263449]/70 transition">
                        <td class="py-2.5 px-3">${lbRankBadge(x._rank)}</td>
                        <td class="py-2.5 px-3"><div class="font-semibold text-white">${esc(x.n)}</div><div class="flex flex-wrap gap-1 mt-0.5">${x.titles.slice(0, 2).map(t => `<span class="px-1.5 py-0.5 rounded bg-[#2dd4bf]/10 text-[#2dd4bf] text-[10px]">${esc(t)}</span>`).join('')}</div></td>
                        <td class="py-2.5 px-3 text-center font-mono text-slate-300">${x.nopTurns} lượt</td>
                        <td class="py-2.5 px-3 text-center font-mono text-slate-300">${x.hupTurns} lượt</td>
                        <td class="py-2.5 px-3 text-center font-mono font-bold text-[#22d3ee]">${x.nopQty}</td>
                        <td class="py-2.5 px-3 text-center font-mono font-bold text-[#2dd4bf]">${x.hupQty}</td>
                        <td class="py-2.5 px-3 text-center">${lbNetHtml(x.net)}</td>
                    </tr>`).join('');
                    mList.innerHTML = sorted.map(x => `<div onclick="lbFocusAthlete('${esc(x.k)}')" class="p-3 rounded-xl bg-[#142238] border border-[#40516a] space-y-2"><div class="flex items-center justify-between"><div class="flex items-center gap-2 min-w-0">${lbRankBadge(x._rank)}<span class="font-bold text-white text-sm truncate">${esc(x.n)}</span></div><span class="text-xs">Ròng ${lbNetHtml(x.net)}</span></div><div class="grid grid-cols-4 gap-1 text-center text-[11px] pt-1 border-t border-[#40516a]/70"><div><p class="text-[9px] text-slate-500">Lượt Nộp</p><b class="text-slate-200">${x.nopTurns}</b></div><div><p class="text-[9px] text-slate-500">Lượt Húp</p><b class="text-slate-200">${x.hupTurns}</b></div><div><p class="text-[9px] text-slate-500">chai Nộp</p><b class="text-[#22d3ee]">${x.nopQty}</b></div><div><p class="text-[9px] text-slate-500">chai Húp</p><b class="text-[#2dd4bf]">${x.hupQty}</b></div></div></div>`).join('');
                }
                lbRenderDualChart('lbChartNhCompare', sorted.slice(0, 6).map(x => ({ label: x.n, hup: x.hupQty, nop: x.nopQty })));
                lbRenderBarChart('lbChartNhDaily', computed.dailySeries.map(d => ({ label: d.day.slice(5).split('-').reverse().join('/'), val: Math.round(d.nhQty) })), '#2dd4bf', 'chai');
            }

            // VIEW 3: COMBINED OVERVIEW
            if (lbState.tab === 'overview') {
                const tg = document.getElementById('lbTitlesGrid');
                if (tg) tg.innerHTML = computed.titles.map(t => `<button type="button" onclick="lbOpenTitle('${t.tab}','${t.sort}')" class="lb-title-card pz-card p-4 text-left space-y-2 border-t-2 border-t-[#2dd4bf]/40"><div class="flex items-center justify-between"><span class="text-2xl">${t.icon}</span><span class="font-mono font-bold text-xs text-[#22d3ee]">${esc(t.metric)}</span></div><div><p class="text-xs font-bold text-[#2dd4bf]">${esc(t.label)}</p><p class="font-display font-extrabold text-sm text-white truncate mt-0.5">${t.holder ? esc(t.holder.n) : 'Chưa có'}</p><p class="text-[10px] text-slate-500 mt-0.5">${esc(t.desc)}</p></div></button>`).join('');
                const topP = lbSortPerf(computed.rows, 'gw', 1).slice(0, 5);
                const topN = lbSortNh(computed.rows, 'hupQty').slice(0, 5);
                lbRenderBarChart('lbChartOvPerf', topP.map(x => ({ label: x.n, val: x.gw })), '#2dd4bf', 'thắng');
                lbRenderDualChart('lbChartOvNh', topN.map(x => ({ label: x.n, hup: x.hupQty, nop: x.nopQty })));
            }

            // Historical Champions
            const hc = document.getElementById('rankHistoryCard'), hb = document.getElementById('rankHistory');
            if (hc && hb) {
                const thisWeek = weekStartOf(dayKeyOf(Date.now()));
                const wks = Object.keys(state.rankWeekly || {}).filter(w => w < thisWeek).sort().reverse().slice(0, 8);
                if (wks.length) {
                    hc.classList.remove('hidden');
                    hb.innerHTML = wks.map(w => {
                        const rows = Object.values(state.rankWeekly[w] || {}).sort((a, b) => b.bw - a.bw || b.gw - a.gw);
                        const win = rows[0];
                        return `<div class="flex flex-wrap justify-between gap-2 p-2.5 rounded-lg bg-[#142238] border border-[#40516a]"><span class="text-slate-400">Tuần ${w.slice(8)}/${w.slice(5, 7)}/${w.slice(0, 4)}</span><span class="font-semibold text-white">${win ? `👑 ${esc(win.n)} — Húp ${win.bw}, Thắng ${win.gw}` : '—'}</span></div>`;
                    }).join('');
                } else hc.classList.add('hidden');
            }
        }
        function lbOpenTitle(tab, sort) {
            lbState.tab = tab;
            if (tab === 'perf') lbState.perfSort = sort;
            else if (tab === 'nh') lbState.nhSort = sort;
            lbSavePrefs(); lbRender();
        }
        async function lbRefresh() {
            const ic = document.getElementById('lbRefreshIcon');
            if (ic) ic.innerHTML = '<span class="lb-spinner"></span>';
            lbState.loading = true; lbState.error = ''; lbRender();
            try {
                if (sbClient) await pullWithTimeout();
                rankSync(state);
                lbState.loading = false; lbRender();
                toast('Đã làm mới Bảng xếp hạng!', 'success');
            } catch (e) {
                lbState.loading = false; lbState.error = 'Không thể làm mới dữ liệu. Đang hiển thị bản lưu cục bộ.';
                lbRender();
            } finally {
                if (ic) ic.textContent = '🔄';
            }
        }
        function lbRecalcAndRefresh() {
            if (guardAdmin()) return;
            recalculateAllFromSource();
            lbRender();
        }
        function lbExportCsv() {
            if (isSpectator()) { toast('Khán giả không thể xuất CSV.', 'error'); return; }
            const restrictRoomId = isGuest() && state.settings.guestRankScope === 'room' ? (session.roomId || '') : '';
            const c = lbCompute(state, { ...lbState, restrictRoomId });
            if (lbState.tab === 'nh') {
                const rows = lbSortNh(c.rows, lbState.nhSort);
                downloadCsv([['Hạng', 'Người chơi', 'Lượt Nộp', 'Lượt Húp', 'Tổng chai Nộp', 'Tổng chai Húp', 'Ròng (Nộp − Húp)'], ...rows.map(x => [x._rank, x.n, x.nopTurns, x.hupTurns, x.nopQty, x.hupQty, x.net])], `bxh_nop_hup_${dayKeyOf(Date.now())}.csv`);
            } else {
                const rows = lbSortPerf(c.rows, lbState.perfSort, lbState.minMatches);
                downloadCsv([['Hạng', 'VĐV', 'Tổng trận', 'Thắng', 'Thua', 'Tỷ lệ thắng (%)', 'Chuỗi thắng dài nhất', 'Hiệu số điểm'], ...rows.map(x => [x._rank, x.n, x.gm, x.gw, x.gl, Math.round(x.wr * 100), x.maxStreak, x.hasScore ? x.diff : ''])], `bxh_thanh_tich_${dayKeyOf(Date.now())}.csv`);
            }
            toast('Đã xuất file CSV!', 'success');
        }

        // Public Spectator View
        function updatePublicRankLinkDisplay() {
            const el = document.getElementById('setPublicRankLink'); if (!el) return;
            const u = new URL(location.href);
            u.searchParams.set('view', 'public_rank');
            u.searchParams.set('court', state.settings.courtCode || 'PZ-HN01');
            el.textContent = u.toString();
        }
        function copyPublicRankLink() {
            const t = document.getElementById('setPublicRankLink')?.textContent || '';
            if (!t) return;
            navigator.clipboard.writeText(t).then(() => toast('Đã sao chép link BXH công khai!', 'success'));
        }
        function togglePublicRankQuick() {
            if (guardAdmin()) return;
            state.settings.publicRankEnabled = !state.settings.publicRankEnabled;
            saveState(); lbRender();
            toast(state.settings.publicRankEnabled ? 'Đã BẬT Bảng xếp hạng công khai cho khán giả.' : 'Đã TẮT Bảng xếp hạng công khai.', 'info');
        }
        async function openPublicRankView(courtParam) {
            if (courtParam) await pullWithTimeout(courtParam);
            else await pullWithTimeout();
            if (!state.settings.publicRankEnabled) {
                const n = document.getElementById('publicRankGateNote');
                if (n) { n.textContent = '🔒 Chủ sân chưa bật chế độ xem Bảng xếp hạng công khai.'; n.classList.remove('hidden'); }
                toast('Chủ sân chưa bật BXH công khai.', 'error');
                return;
            }
            session = { role: 'spectator', roomId: null, email: '', phone: '' };
            enterApp();
            switchTab('rank');
        }

        // Facilities Management in Settings
        function renderFacilitiesSettings() {
            const box = document.getElementById('setFacilitiesList'); if (!box) return;
            const list = state.settings.facilities || [];
            box.innerHTML = list.map((f, i) => `<div class="flex items-center justify-between p-2 rounded-lg bg-[#142238] border border-[#40516a]"><span><b class="font-mono text-[#22d3ee]">${esc(f.code)}</b> • <span class="text-white">${esc(f.name)}</span></span>${i > 0 ? `<button type="button" onclick="deleteFacility('${esc(f.id)}')" class="text-[11px] text-rose-400 hover:underline">Xóa</button>` : '<span class="text-[10px] text-slate-500">Mặc định</span>'}</div>`).join('');
        }
        function addFacilityFromSettings() {
            if (guardAdmin()) return;
            const code = (document.getElementById('newFacCode')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
            const name = (document.getElementById('newFacName')?.value || '').trim().slice(0, 80);
            if (!code || !name) { toast('Nhập đủ mã và tên cơ sở!', 'error'); return; }
            state.settings.facilities = state.settings.facilities || [];
            state.settings.facilities.push({ id: uid('fac'), code, name });
            document.getElementById('newFacCode').value = ''; document.getElementById('newFacName').value = '';
            addAuditLog(`Thêm cơ sở mới: ${code} • ${name}`);
            saveState(); renderFacilitiesSettings(); toast('Đã thêm cơ sở mới!', 'success');
        }
        function deleteFacility(id) {
            if (guardAdmin()) return;
            if ((state.settings.facilities || []).length <= 1) return;
            state.settings.facilities = state.settings.facilities.filter(f => f.id !== id);
            saveState(); renderFacilitiesSettings();
        }

        // 10-Case Automated Leaderboard Test Suite (isolated sandbox)
        function runLeaderboardTestSuite() {
            const out = [];
            const ok = (id, name, pass, detail) => out.push({ id, name, pass, detail });
            const today = dayKeyOf(Date.now());
            const yday = dayAdd(today, -1);
            const lastMo = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return dayKeyOf(d); })();

            const mk = () => {
                const s = normalizeState(getDefaultState());
                s.players = [
                    { id: 'p1', roomId: 'r1', name: 'Minh', phone: '0901', level: 'TB', group: 'VIP', won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true },
                    { id: 'p2', roomId: 'r1', name: 'Hùng', phone: '0902', level: 'TB', group: 'VIP', won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true },
                    { id: 'p3', roomId: 'r2', name: 'Lan', phone: '0903', level: 'TB', group: 'Mới', won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true },
                    { id: 'p4', roomId: 'r2', name: 'Tuấn', phone: '0904', level: 'TB', group: 'Mới', won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true }
                ];
                s.logs = []; s.rankDaily = {}; s.rankMonthly = {}; s.rankWeekly = {}; s.rankLedger = {};
                return s;
            };
            const addMatch = (s, id, day, roomId, w, l, qty, score = null) => {
                const nm = arr => arr.map(x => s.players.find(p => p.id === x).name);
                const rk = arr => arr.map(x => rankRef(s.players.find(p => p.id === x)));
                s.logs.push({ id, kind: 'match', roomId, day, ts: new Date(day + 'T10:00:00').getTime(), winIds: w, loseIds: l, winNames: nm(w), loseNames: nm(l), qty, score, undone: false, cancelled: false, status: 'completed', rk: { w: rk(w), l: rk(l) } });
            };

            // 1. Có trận giao lưu hợp lệ
            const s1 = mk();
            addMatch(s1, 't1', today, 'r1', ['p1'], ['p2'], 2, { a: 11, b: 6 });
            const c1 = lbCompute(s1, { range: { from: today, to: today } });
            const p1 = c1.rows.find(x => x.n === 'Minh'), p2 = c1.rows.find(x => x.n === 'Hùng');
            ok(1, 'Trận giao lưu hợp lệ (Thành tích + Nộp & Húp + Ròng)', p1.gw === 1 && p1.hupQty === 2 && p1.net === -2 && p2.gl === 1 && p2.nopQty === 2 && p2.net === 2 && p1.diff === 5, `Minh: +1 thắng, Húp 2, Ròng ${p1.net}, hiệu số +${p1.diff} | Hùng: Nộp 2, Ròng ${p2.net}`);

            // 2. Đánh giao lưu vui không tính Nộp & Húp (qty = 0)
            const s2 = mk();
            addMatch(s2, 't2', today, 'r1', ['p1'], ['p2'], 0);
            const c2 = lbCompute(s2, { range: { from: today, to: today } });
            const p1_2 = c2.rows.find(x => x.n === 'Minh');
            ok(2, 'Trận giao lưu vui (mức 0) không tính Nộp & Húp', p1_2.gw === 1 && p1_2.hupQty === 0 && p1_2.nopTurns === 0 && c2.stats.totalNhTurns === 0, `Thắng=${p1_2.gw}, Húp=${p1_2.hupQty}, Lượt N&H=${c2.stats.totalNhTurns}`);

            // 3. Sửa kết quả trận sau khi kết thúc
            const s3 = mk();
            addMatch(s3, 't3', today, 'r1', ['p1'], ['p2'], 2);
            s3.logs[0].winIds = ['p2']; s3.logs[0].loseIds = ['p1']; s3.logs[0].rk = { w: [rankRef(s3.players[1])], l: [rankRef(s3.players[0])] }; s3.logs[0].qty = 3;
            const c3 = lbCompute(s3, { range: { from: today, to: today } });
            ok(3, 'Sửa kết quả trận & tự cập nhật BXH', c3.rows.find(x => x.n === 'Hùng').hupQty === 3 && c3.rows.find(x => x.n === 'Minh').nopQty === 3, `Hùng Húp=3, Minh Nộp=3`);

            // 4. Hủy hoặc hoàn tác trận đấu
            const s4 = mk();
            addMatch(s4, 't4', today, 'r1', ['p1'], ['p2'], 2);
            s4.logs[0].undone = true; s4.logs[0].status = 'undone';
            const c4 = lbCompute(s4, { range: { from: today, to: today } });
            ok(4, 'Hủy / hoàn tác trận bị loại khỏi mọi BXH', c4.stats.totalMatches === 0 && c4.stats.totalHupQty === 0, `Tổng trận=${c4.stats.totalMatches}, Húp=${c4.stats.totalHupQty}`);

            // 5. Đồng hạng (tie rank)
            const s5 = mk();
            addMatch(s5, 't5a', today, 'r1', ['p1'], ['p3'], 2);
            addMatch(s5, 't5b', today, 'r1', ['p2'], ['p4'], 2);
            const r5 = lbSortPerf(lbCompute(s5, { range: { from: today, to: today } }).rows, 'gw', 1);
            const top2 = r5.filter(x => x._rank === 1);
            ok(5, 'Hai người đồng hạng (#1 cùng điểm)', top2.length === 2, `Số người #1: ${top2.map(x => x.n).join(', ')}`);

            // 6. Chưa đủ số trận tối thiểu khi xếp tỷ lệ thắng
            const s6 = mk();
            addMatch(s6, 't6a', today, 'r1', ['p1'], ['p2'], 1); // Minh 1/1 = 100% (chưa đủ 3)
            addMatch(s6, 't6b', today, 'r1', ['p3'], ['p4'], 1);
            addMatch(s6, 't6c', today, 'r1', ['p3'], ['p4'], 1);
            addMatch(s6, 't6d', today, 'r1', ['p4'], ['p3'], 1); // Lan 2/3 = 67% (đủ 3)
            const r6 = lbSortPerf(lbCompute(s6, { range: { from: today, to: today } }).rows, 'wr', 3);
            ok(6, 'Ngưỡng trận tối thiểu khi xếp tỷ lệ thắng (≥ 3 trận)', r6[0].n === 'Lan' && r6.find(x => x.n === 'Minh')._qual === false, `Hạng 1 đủ điều kiện: ${r6[0].n} (${Math.round(r6[0].wr * 100)}%)`);

            // 7. Lọc chuyển từ tuần sang tháng / hôm qua
            const s7 = mk();
            addMatch(s7, 't7a', today, 'r1', ['p1'], ['p2'], 1);
            addMatch(s7, 't7b', yday, 'r1', ['p3'], ['p4'], 4);
            addMatch(s7, 't7c', lastMo, 'r1', ['p4'], ['p3'], 5);
            const c7Today = lbCompute(s7, { range: { from: today, to: today } });
            const c7All = lbCompute(s7, { range: { all: true, from: '0000-00-00', to: '9999-99-99' } });
            ok(7, 'Bộ lọc thời gian (Hôm nay vs Toàn bộ)', c7Today.stats.totalMatches === 1 && c7All.stats.totalMatches === 3, `Hôm nay=${c7Today.stats.totalMatches} trận, Toàn bộ=${c7All.stats.totalMatches} trận`);

            // 8. Lọc kết hợp theo phòng / nhóm
            const s8 = mk();
            addMatch(s8, 't8a', today, 'r1', ['p1'], ['p2'], 2);
            addMatch(s8, 't8b', today, 'r2', ['p3'], ['p4'], 3);
            const c8r1 = lbCompute(s8, { range: { from: today, to: today }, roomId: 'r1' });
            const c8grp = lbCompute(s8, { range: { from: today, to: today }, group: 'Mới' });
            ok(8, 'Lọc kết hợp theo phòng chơi & nhóm người chơi', c8r1.stats.totalMatches === 1 && c8r1.stats.totalHupQty === 2 && c8grp.stats.totalHupQty === 3, `Phòng r1 Húp=${c8r1.stats.totalHupQty}, Nhóm Mới Húp=${c8grp.stats.totalHupQty}`);

            // 9. Tải lại trang / normalizeState vẫn giữ dữ liệu
            const s9 = normalizeState(JSON.parse(JSON.stringify(s1)));
            const c9 = lbCompute(s9, { range: { all: true, from: '0000-00-00', to: '9999-99-99' } });
            ok(9, 'Tải lại & phục hồi JSON vẫn giữ nguyên BXH', c9.stats.totalMatches === 1 && c9.stats.totalHupQty === 2, `Sau serialize: ${c9.stats.totalMatches} trận, Húp=${c9.stats.totalHupQty}`);

            // 10. Phát hiện chênh lệch / cân bằng Nộp = Húp & số liệu đồng bộ
            const c10 = lbCompute(s8, { range: { all: true, from: '0000-00-00', to: '9999-99-99' } });
            ok(10, 'Đảm bảo cân bằng phi tiền mặt (Tổng Húp = Tổng Nộp)', c10.stats.totalHupQty === c10.stats.totalNopQty, `Húp=${c10.stats.totalHupQty}, Nộp=${c10.stats.totalNopQty}`);

            const box = document.getElementById('lbTestSuiteResults');
            if (box) box.innerHTML = out.map(x => `<div class="p-2.5 rounded-lg border ${x.pass ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-rose-500/10 border-rose-500/30 text-rose-200'}"><b>${x.pass ? '✅ ĐẠT' : '❌ LỖI'} • Tình huống ${x.id}:</b> ${esc(x.name)}<div class="text-[11px] opacity-85 mt-0.5">${esc(x.detail)}</div></div>`).join('');
            const allPass = out.every(x => x.pass);
            toast(allPass ? 'Xuất sắc! Toàn bộ 10/10 tình huống BXH đều ĐẠT!' : 'Có tình huống kiểm thử chưa đạt!', allPass ? 'success' : 'error');
        }

        // =====================================================================
        //  PHASE 4: VẬN HÀNH THÔNG MINH (DUPR • HÀNG CHỜ • CHUYỂN SÂN • LỊCH SỬ)
        // =====================================================================
        function getRoomSmartConfig(r) {
            const c = (r && r.smartConfig) || {};
            return {
                maxDuprGap: Math.min(2.5, Math.max(0.2, num(c.maxDuprGap, 0.8))),
                balanceGender: c.balanceGender !== false,
                longWaitMin: Math.min(120, Math.max(5, Math.floor(num(c.longWaitMin, 20))))
            };
        }
        function effectiveDupr(p, mode = 'doubles') {
            const isSingles = mode === 'singles' || mode === 'S';
            const raw = isSingles ? p?.duprSingles : p?.duprDoubles;
            if (Number.isFinite(Number(raw)) && Number(raw) >= 2.0 && Number(raw) <= 8.0) return Number(raw);
            // Legacy `dupr` is the historical doubles value only. Never reuse it for singles.
            if (!isSingles && Number.isFinite(Number(p?.dupr)) && Number(p.dupr) >= 1.5 && Number(p.dupr) <= 8.0) return Number(p.dupr);
            // All unranked players share the neutral 2.000 baseline; gender never changes DUPR.
            return 2.0;
        }

        // Thuật toán tính điểm DUPR tách riêng Đơn/Đôi + Quy tắc chênh lệch 0.50 (Luật 11/2026)
        function duprReliability(p, mode = 'doubles') {
            const relField = (mode === 'singles' || mode === 'S') ? 'duprSinglesMatches' : 'duprDoublesMatches';
            const played = num(p?.[relField], p?.playedCount || 0);
            return Math.min(100, Math.round(15 + (played / 20) * 85));
        }

        // Single source of truth: confirmed xé vé results use the shared PEAKZONE DUPR Engine.
        // This removes the former local K=0.16/0.10/0.05 formula so xé vé and tournaments
        // cannot drift into different rating systems.
        function applyDuprMatchUpdate(winPlayers, losePlayers, matchType, matchRecord, score) {
            const engine = window.PeakZoneDuprEngine;
            const bridge = window.PeakZoneDuprMatchBridge;
            if (!engine || !bridge) {
                return { mode: isSinglesType(matchType) ? 'singles' : 'doubles', deltaW: 0, deltaL: 0,
                    reason: 'PEAKZONE DUPR Engine chưa được tải; kết quả trận vẫn được lưu nhưng DUPR chưa cập nhật.' };
            }
            if (!score || !Number.isInteger(Number(score.a)) || !Number.isInteger(Number(score.b)) || Number(score.a) === Number(score.b)) {
                return { mode: isSinglesType(matchType) ? 'singles' : 'doubles', deltaW: 0, deltaL: 0,
                    reason: 'Chưa có tỷ số chính xác; trận không được tính DUPR.' };
            }
            const sourceMatch = matchRecord || {};
            const teamA = (sourceMatch.teamA || []).map(getPlayer).filter(Boolean);
            const teamB = (sourceMatch.teamB || []).map(getPlayer).filter(Boolean);
            if (!sourceMatch.id || !teamA.length || !teamB.length) {
                return { mode: isSinglesType(matchType) ? 'singles' : 'doubles', deltaW: 0, deltaL: 0,
                    reason: 'Trận thiếu match_id hoặc danh sách người chơi hợp lệ; DUPR chưa cập nhật.' };
            }
            try {
                const processedMatchIds = (state.logs || [])
                    .filter(log => log.kind === 'match' && log.status !== 'cancelled' && !log.cancelled)
                    .map(log => String(log.matchId || ''));
                const applied = bridge.applyMatch(engine, state.players || [], {
                    id: String(sourceMatch.id),
                    matchType: normMatchType(matchType),
                    teamA,
                    teamB
                }, score, { playedAt: new Date().toISOString(), processedMatchIds });
                if (applied.status !== 'applied' || !applied.calculation) {
                    return { mode: applied.mode || (teamA.length === 1 ? 'singles' : 'doubles'), deltaW: 0, deltaL: 0,
                        reason: applied.reason || 'Chưa đủ dữ liệu để tính DUPR.' };
                }

                const updatedById = new Map(applied.players.map(player => [String(player.id), player]));
                for (const player of state.players || []) {
                    const updated = updatedById.get(String(player.id));
                    if (updated) Object.assign(player, updated);
                }

                // Keep the cross-room athlete summary in sync with the same exact
                // per-player deltas produced by the engine (not a second formula).
                const store = loadGlobalAthletesStore();
                for (const change of applied.calculation.playerUpdates) {
                    const player = (state.players || []).find(item => String(item.id) === String(change.playerId));
                    if (!player) continue;
                    const key = playerKey(player);
                    const existing = store[key] || {
                        profileCode: athleteProfileCode(key), key, name: player.name || '', phone: player.phone || '',
                        level: player.level || 'Trung Bình', dupr: Number(player.duprDoubles || player.dupr || 2.0),
                        duprHistory: [], venuesVisited: [], updatedAt: Date.now()
                    };
                    const history = Array.isArray(existing.duprHistory) ? [...existing.duprHistory] : [];
                    history.push({
                        id: `dupr:${applied.calculation.matchId}:${change.playerId}`,
                        matchId: applied.calculation.matchId,
                        day: dayKeyOf(Date.now()), time: nowTime(), mode: applied.mode,
                        dupr: change.ratingAfter, delta: change.delta, k: change.k,
                        expectedWinProbability: change.expectedWinProbability,
                        marginMultiplier: applied.calculation.marginMultiplier,
                        score: { ...applied.calculation.score },
                        note: `${change.result === 'win' ? 'Thắng' : 'Thua'} ${applied.mode === 'singles' ? 'Đơn' : 'Đôi'} (${score.a}-${score.b})`
                    });
                    store[key] = {
                        ...existing, profileCode: athleteProfileCode(key), key,
                        name: player.name || existing.name, phone: player.phone || existing.phone,
                        level: player.level || existing.level,
                        dupr: applied.mode === 'doubles' ? Number(player.duprDoubles) : Number(existing.dupr || player.duprDoubles || 2.0),
                        duprHistory: history.slice(-40), updatedAt: Date.now()
                    };
                }
                saveGlobalAthletesStore(store);

                const updates = applied.calculation.playerUpdates;
                const winner = Number(score.a) > Number(score.b) ? 'A' : 'B';
                const winningDelta = updates.filter(item => item.side === winner).reduce((sum, item) => sum + item.delta, 0) /
                    Math.max(1, updates.filter(item => item.side === winner).length);
                const losingDelta = updates.filter(item => item.side !== winner).reduce((sum, item) => sum + item.delta, 0) /
                    Math.max(1, updates.filter(item => item.side !== winner).length);
                return { mode: applied.mode, deltaW: Number(winningDelta.toFixed(3)), deltaL: Number(losingDelta.toFixed(3)),
                    reason: `Engine ${engine.VERSION} · M=${applied.calculation.marginMultiplier.toFixed(6)}` };
            } catch (error) {
                console.error('[PEAKZONE DUPR Engine] xé vé result was not rated:', error);
                return { mode: isSinglesType(matchType) ? 'singles' : 'doubles', deltaW: 0, deltaL: 0,
                    reason: error?.message || 'Không tính được DUPR cho trận này.' };
            }
        }
        function updateRoomSmartConfig() {
            if (guardAdmin()) return;
            const r = getRoom(selectedRoomId); if (!r) return;
            r.smartConfig = {
                maxDuprGap: Math.min(2.5, Math.max(0.2, parseFloat(document.getElementById('scMaxGap')?.value) || 0.8)),
                balanceGender: !!document.getElementById('scBalanceGender')?.checked,
                longWaitMin: Math.min(120, Math.max(5, parseInt(document.getElementById('scLongWaitMin')?.value, 10) || 20))
            };
            saveState(); renderRoomDetail();
        }
        function getSmartQueue(r) {
            if (!r) return [];
            const busy = busyPlayerIds();
            return state.players
                .filter(p => p.roomId === r.id && p.approved !== false && !busy.has(p.id))
                .sort((a, b) => (a.playedCount || 0) - (b.playedCount || 0) || (a.lastFinishedAt || 0) - (b.lastFinishedAt || 0));
        }
        function pickSmartFour(pool, cfg) {
            if (pool.length < 4) return null;
            const cands = pool.slice(0, Math.min(8, pool.length));
            let best = null, bestScore = Infinity;
            const n = cands.length;
            for (let i = 0; i < n - 3; i++) {
                for (let j = i + 1; j < n - 2; j++) {
                    for (let k = j + 1; k < n - 1; k++) {
                        for (let l = k + 1; l < n; l++) {
                            const g = [cands[i], cands[j], cands[k], cands[l]];
                            const ds = g.map(effectiveDupr);
                            const gap = Math.max(...ds) - Math.min(...ds);
                            const waits = i + j + k + l; // ưu tiên người đứng đầu hàng chờ
                            let penalty = waits * 1.2 + gap * 2;
                            if (gap > cfg.maxDuprGap) penalty += 100 + (gap - cfg.maxDuprGap) * 20;
                            if (cfg.balanceGender) {
                                const m = g.filter(p => p.gender === 'M').length;
                                const f = g.filter(p => p.gender === 'F').length;
                                if (m > 0 && f > 0 && m !== f) penalty += 4;
                            }
                            if (penalty < bestScore) { bestScore = penalty; best = g; }
                        }
                    }
                }
            }
            const pk = (best || pool.slice(0, 4)).sort((a, b) => effectiveDupr(b) - effectiveDupr(a));
            return { teamA: [pk[0], pk[3]], teamB: [pk[1], pk[2]], gap: Math.max(...pk.map(effectiveDupr)) - Math.min(...pk.map(effectiveDupr)) };
        }
        function runAutoSessionLoop(roomId) {
            if (guardAdmin()) return;
            const r = getRoom(roomId || selectedRoomId); if (!r) return;
            let count = 0;
            while (freeCourtFor(r) && getSmartQueue(r).length >= (isSinglesType(courtMatchType(r, freeCourtFor(r))) ? 2 : 4) && count < 8) {
                autoPairMatch(r.id, true);
                count++;
            }
            if (count > 0) toast(`⚡ Đã tự động xếp ${count} trận kín sân trống!`, 'success');
            else toast(`Không còn sân trống hoặc chưa đủ ${isSinglesType(courtMatchType(r, freeCourtFor(r))) ? 2 : 4} VĐV đang chờ.`, 'info');
            renderAll();
        }
        function openTransferCourtModal(matchId) {
            if (guardAdmin()) return;
            const m = state.matches.find(x => x.id === matchId); if (!m) return;
            const r = getRoom(m.roomId);
            const allCourts = [...new Set([...courtsOfRoom(r), ...state.courts.map(c => c.name)])].filter(c => c !== m.courtName);
            const busyCourts = new Set(state.matches.map(x => x.courtName));
            document.getElementById('tcMatchId').value = m.id;
            document.getElementById('tcInfo').textContent = `Trận hiện tại ở ${m.courtName} (${m.teamA.map(id => getPlayer(id)?.name || '?').join(' & ')} VS ${m.teamB.map(id => getPlayer(id)?.name || '?').join(' & ')})`;
            document.getElementById('tcTargetCourt').innerHTML = allCourts.map(c => `<option value="${esc(c)}">${esc(c)}${busyCourts.has(c) ? ' (đang có trận)' : ' (trống)'}</option>`).join('');
            document.getElementById('transferCourtModal').classList.remove('hidden');
        }
        function confirmTransferCourt() {
            if (guardAdmin()) return;
            const id = document.getElementById('tcMatchId').value;
            const target = document.getElementById('tcTargetCourt').value;
            const m = state.matches.find(x => x.id === id);
            if (!m || !target || target === m.courtName) return;
            const old = m.courtName;
            m.courtName = target;
            m.transfers = Array.isArray(m.transfers) ? m.transfers : [];
            m.transfers.push({ from: old, to: target, at: nowTime() });
            addAuditLog(`Chuyển sân: ${old} → ${target} (giữ nguyên đội hình & tỉ số)`);
            saveState(); closeModal('transferCourtModal'); renderAll();
            toast(`Đã chuyển trận từ ${old} sang ${target}!`, 'success');
        }
        function openMatchHistoryModal() {
            const rf = document.getElementById('mhRoomFilter');
            if (rf) {
                rf.innerHTML = `<option value="">Tất cả phòng</option>` + state.rooms.map(r => `<option value="${esc(r.id)}">${esc(r.code)} • ${esc(r.name)}</option>`).join('');
                rf.value = selectedRoomId || '';
            }
            const tf = document.getElementById('mhTypeFilter');
            if (tf) tf.value = '';
            const s = document.getElementById('mhSearch'); if (s) s.value = '';
            renderMatchHistoryModal();
            document.getElementById('matchHistoryModal').classList.remove('hidden');
        }
        function renderMatchHistoryModal() {
            const box = document.getElementById('mhList'); if (!box) return;
            const rf = document.getElementById('mhRoomFilter')?.value || '';
            const tf = document.getElementById('mhTypeFilter')?.value || '';
            const q = noAccent(document.getElementById('mhSearch')?.value || '').toLowerCase().trim();
            const list = state.logs.filter(l => l.kind === 'match')
                .filter(l => !rf || l.roomId === rf)
                .filter(l => !tf || normMatchType(l.matchType) === tf)
                .filter(l => {
                    if (!q) return true;
                    const txt = noAccent([...(l.winNames || []), ...(l.loseNames || []), l.courtName || '', MATCH_TYPES[normMatchType(l.matchType)].label].join(' ')).toLowerCase();
                    return txt.includes(q);
                }).slice(0, 80);
            if (!list.length) {
                box.innerHTML = `<div class="py-10 text-center text-xs text-slate-500">Chưa có trận đấu nào trong lịch sử khớp bộ lọc.</div>`;
                return;
            }
            box.innerHTML = list.map(l => {
                const rm = getRoom(l.roomId);
                const sc = l.score ? `<span class="font-mono font-bold text-[#22d3ee]">[${l.score.a} - ${l.score.b}]</span>` : `<span class="text-slate-500 text-[10px]">Chưa ghi tỉ số</span>`;
                const tr = (l.match && Array.isArray(l.match.transfers) && l.match.transfers.length) ? `<span class="text-[10px] text-amber-300">• 🔀 ${l.match.transfers.map(t => esc(t.from + '→' + t.to)).join(', ')}</span>` : '';
                const stCls = l.undone ? 'opacity-60 border-amber-500/30' : 'border-[#40516a]';
                return `<div class="p-3 rounded-xl bg-[#142238] border ${stCls} space-y-1 text-xs">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="px-1.5 py-0.5 rounded bg-[#2dd4bf]/15 text-[#2dd4bf] font-mono text-[10px] font-bold">${esc(rm ? rm.code : '')}</span>
                            ${matchTypeBadge(l.matchType)}
                            <span class="font-semibold text-white">${esc(l.courtName || 'Sân')}</span>
                            <span class="text-slate-500">${esc(l.day || '')} ${esc(l.time || '')}</span>
                            ${tr}
                        </div>
                        <div class="flex items-center gap-2">${sc}${l.undone ? '<span class="text-[10px] text-amber-300 font-bold">Đã hoàn tác</span>' : '<span class="text-[10px] text-emerald-400 font-bold">Hoàn tất</span>'}</div>
                    </div>
                    <p class="text-slate-200"><b class="text-[#2dd4bf]">🏆 ${(l.winNames || []).map(esc).join(' & ')}</b> thắng <span class="text-slate-300">${(l.loseNames || []).map(esc).join(' & ')}</span> ${l.qty > 0 ? `<span class="text-[#22d3ee]">(giao lưu ${l.qty} chai)</span>` : '<span class="text-slate-500">(giao lưu vui)</span>'}</p>
                </div>`;
            }).join('');
        }
        // Smart enhancement hook called after renderRoomDetail
        const _origRenderRoomDetail = renderRoomDetail;
        renderRoomDetail = function () {
            _origRenderRoomDetail();
            const r = getRoom(selectedRoomId); if (!r) return;
            const cfg = getRoomSmartConfig(r);
            const gEl = document.getElementById('scMaxGap'), bgEl = document.getElementById('scBalanceGender'), lwEl = document.getElementById('scLongWaitMin');
            if (gEl) gEl.value = cfg.maxDuprGap;
            if (bgEl) bgEl.checked = cfg.balanceGender;
            if (lwEl) lwEl.value = cfg.longWaitMin;
            const queue = getSmartQueue(r);
            const free = courtsOfRoom(r).filter(c => !state.matches.some(m => m.courtName === c));
            const info = document.getElementById('rdFreeCourtsInfo');
            if (info) info.textContent = free.length ? `Trống: ${free.join(', ')}` : 'Tất cả sân đang bận';
            const qBox = document.getElementById('rdQueueList');
            if (qBox) {
                qBox.innerHTML = queue.length ? queue.map((p, i) => {
                    const waitMin = p.lastFinishedAt ? Math.floor((Date.now() - p.lastFinishedAt) / 60000) : 0;
                    const longW = waitMin >= cfg.longWaitMin;
                    const gd = p.gender === 'M' ? 'Nam' : p.gender === 'F' ? 'Nữ' : '';
                    return `<div class="p-2.5 rounded-xl bg-[#142238] border ${longW ? 'border-amber-400/50' : 'border-[#40516a]'} flex items-center justify-between text-xs">
                        <div class="min-w-0"><span class="font-mono font-bold text-[#2dd4bf] mr-1">#${i + 1}</span><span class="font-semibold text-white truncate">${esc(p.name)}</span><div class="text-[10px] text-slate-400">DUPR ${effectiveDupr(p).toFixed(1)}${gd ? ' • ' + gd : ''} • ${p.playedCount || 0} trận</div></div>
                        <span class="text-[10px] font-mono ${longW ? 'text-amber-300 font-bold' : 'text-slate-500'}">${waitMin > 0 ? `Chờ ${waitMin}p` : 'Sẵn sàng'}</span>
                    </div>`;
                }).join('') : `<p class="text-xs text-slate-500 col-span-2">Tất cả VĐV đã duyệt đang ở trên sân.</p>`;
            }
            const alerts = [];
            const longWaiters = queue.filter(p => p.lastFinishedAt && Math.floor((Date.now() - p.lastFinishedAt) / 60000) >= cfg.longWaitMin);
            if (longWaiters.length) alerts.push(`⏰ ${longWaiters.length} VĐV chờ quá ${cfg.longWaitMin} phút: <b>${longWaiters.map(p => esc(p.name)).join(', ')}</b>`);
            if (free.length && queue.length >= 4) alerts.push(`🟢 Đang có <b>${free.length}</b> sân trống (${free.join(', ')}) và ${queue.length} VĐV chờ — có thể xếp trận ngay!`);
            const aBox = document.getElementById('rdSmartAlerts');
            if (aBox) aBox.innerHTML = alerts.map(t => `<div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">${t}</div>`).join('');
            // Inject transfer court button for admin on active match cards
            if (!isGuest()) {
                state.matches.filter(m => m.roomId === r.id).forEach(m => {
                    const card = [...document.querySelectorAll('#rdMatchesList .pz-card')].find(el => el.innerHTML.includes(`finishMatch('${m.id}'`));
                    if (card && !card.querySelector('.btn-transfer-court')) {
                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = 'btn-transfer-court w-full py-1 rounded bg-[#263449] border border-[#263449] text-slate-300 hover:text-[#22d3ee] text-[11px] font-bold';
                        btn.textContent = '🔀 Chuyển sân';
                        btn.onclick = () => openTransferCourtModal(m.id);
                        card.appendChild(btn);
                    }
                });
            }
        };

        setInterval(() => {
            document.querySelectorAll('.live-timer').forEach(el => {
                if (el.dataset.start) el.textContent = fmtElapsed(el.dataset.start);
            });
        }, 1000);

        // Chốt lại: thử đẩy lên máy chủ khi người dùng đóng / ẩn tab
        document.addEventListener('visibilitychange', () => { if (document.hidden && dirty && remoteReady) pushNow(); });
        window.addEventListener('beforeunload', () => { if (dirty && remoteReady) persistLocal(); });

        // ---- Dự phòng đồng bộ: realtime có thể không chạy (RLS, tab nền, mạng yếu) ----
        async function pollRemote(force) {
            if (!sbClient || !session.role || document.hidden) return;
            if (dirty) {
                // Khách gửi dữ liệu lỗi quá lâu (thường do thiếu quyền ghi) -> báo và vẫn cho xem dữ liệu mới
                if (isGuest() && Date.now() - dirtySince > 30000) {
                    if (!stuckWarned) { stuckWarned = true; toast('Không gửi được thay đổi của bạn lên máy chủ. Đang hiển thị dữ liệu mới nhất từ chủ sân.', 'error'); }
                    clearTimeout(pushTimer); dirty = false;
                } else { return; }
            }
            try {
                const key = courtKey();
                const { data, error } = await sbClient.from('peakzone_state').select('data,updated_at,revision').eq('court_code', key).maybeSingle();
                if (error || !data || !data.data || !data.data.settings) return;
                if (!force && data.updated_at && data.updated_at === lastRemoteStamp) return;
                if (dirty) return;
                lastRemoteStamp = data.updated_at || '';
                remoteRevision = Number(data.revision || 0);
                const _prevReq = (typeof snapGuestReqs === 'function') ? snapGuestReqs() : null;
                state = normalizeState(data.data); persistLocal(); lastSyncedState = structuredClone(state); setSyncBadge(true);
                renderAll(); renderQuickRoomChips();
                if (_prevReq && typeof notifyGuestRequestChanges === 'function') notifyGuestRequestChanges(_prevReq);
            } catch (e) {}
        }
        setInterval(() => pollRemote(false), 8000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) pollRemote(true); });
        window.addEventListener('focus', () => pollRemote(true));
        window.addEventListener('online', () => pollRemote(true));

        window.addEventListener('DOMContentLoaded', () => {
            loadState();
            if (typeof lbLoadPrefs === 'function') lbLoadPrefs();
            try { const saved = localStorage.getItem('pz_admin_email'); if (saved) document.getElementById('loginAdminEmail').value = saved; } catch (e) {}
            renderQuickRoomChips();
            const qp = new URLSearchParams(location.search);
            const urlCourt = (qp.get('court') || '').trim().toUpperCase();
            if (qp.get('view') === 'public_rank') {
                setTimeout(() => openPublicRankView(urlCourt || undefined), 200);
            }
            if (sbClient) {
                pullFromSupabase().then(() => { listenRealtime(); })
                    .catch(err => console.warn('[PeakZone] Startup sync failed:', err))
                    .then(async () => {
                        // Khôi phục phiên khách đã lưu; nếu mạng chập chờn thì thử lại vài lần, không đăng xuất.
                        for (let i = 0; i < 5; i++) {
                            let r = null;
                            try { r = await restorePersistentGuestSession(); } catch (e) { console.warn('[PeakZone] restore error', e); }
                            if (r !== null) break;
                            await new Promise(res => setTimeout(res, 3000));
                        }
                    });
            } else {
                setSyncBadge(false);
            }
        });
    
        // =====================================================================
        //  NHÓM B: HỒ SƠ VĐV TOÀN SÂN, XUYÊN SÂN, HUY HIỆU & QR CHECK-IN
        // =====================================================================
        const GLOBAL_ATHLETES_KEY = 'peakzone_global_athletes_v1';
        let currentProfileKey = '';
        let profilePeriod = 'week';
        let profileSubTab = 'matches';

        function athleteProfileCode(key) {
            const s = String(key || 'player');
            let h = 2166136261;
            for (let i = 0; i < s.length; i++) {
                h ^= s.charCodeAt(i);
                h = Math.imul(h, 16777619);
            }
            const numCode = ((h >>> 0) % 89999) + 10000;
            return 'PZ-VDV-' + numCode;
        }

        function loadGlobalAthletesStore() {
            try {
                const raw = localStorage.getItem(GLOBAL_ATHLETES_KEY);
                const parsed = raw ? JSON.parse(raw) : {};
                return parsed && typeof parsed === 'object' ? parsed : {};
            } catch (e) { return {}; }
        }

        function saveGlobalAthletesStore(store) {
            try { localStorage.setItem(GLOBAL_ATHLETES_KEY, JSON.stringify(store)); } catch (e) {}
        }

        function getDuprHistoryForKey(key) {
            const gStore = loadGlobalAthletesStore();
            const gItem = gStore[key];
            const hist = Array.isArray(gItem && gItem.duprHistory) ? [...gItem.duprHistory] : [];
            const activeLogs = (state.logs || []).filter(l => !l.undone && !l.cancelled && l.kind === 'match');
            const pById = {};
            (state.players || []).forEach(p => { pById[p.id] = p; });
            let runningDupr = null;
            (state.players || []).forEach(p => {
                if (playerKey(p) === key && Number.isFinite(Number(p.dupr)) && Number(p.dupr) >= 1.5 && Number(p.dupr) <= 7.0) {
                    runningDupr = Number(p.dupr);
                }
            });
            if (runningDupr === null) {
                const sampleP = (state.players || []).find(p => playerKey(p) === key);
                runningDupr = effectiveDupr(sampleP || { level: 'Trung Bình' });
            }
            if (!hist.length) {
                const chrono = [...activeLogs].reverse();
                chrono.forEach(l => {
                    const wHit = (l.winIds || []).some(id => pById[id] && playerKey(pById[id]) === key);
                    const lHit = (l.loseIds || []).some(id => pById[id] && playerKey(pById[id]) === key);
                    if (!wHit && !lHit) return;
                    const delta = wHit ? 0.1 : -0.1;
                    runningDupr = Math.min(6.5, Math.max(2.0, Math.round((runningDupr + delta) * 10) / 10));
                    hist.push({
                        day: l.day || dayKeyOf(l.ts || Date.now()),
                        time: l.time || '',
                        dupr: runningDupr,
                        delta,
                        note: wHit ? `Thắng trận (${l.courtName || 'Sân'})` : `Thua trận (${l.courtName || 'Sân'})`
                    });
                });
            }
            return hist;
        }

        function syncGlobalAthleteProfile(playerObj) {
            if (!playerObj) return null;
            const key = playerKey(playerObj);
            const code = athleteProfileCode(key);
            const duprVal = effectiveDupr(playerObj);
            const gStore = loadGlobalAthletesStore();
            const existing = gStore[key] || {
                profileCode: code,
                key,
                name: playerObj.name,
                phone: playerObj.phone || '',
                level: playerObj.level || 'Trung Bình',
                dupr: duprVal,
                duprHistory: [],
                venuesVisited: [],
                updatedAt: Date.now()
            };
            const venueLabel = `${state.settings.courtCode || 'PZ'} • ${state.settings.venueName || 'Cụm sân'}`;
            const venues = new Set([...(existing.venuesVisited || []), venueLabel]);
            const prevDupr = Number(existing.dupr);
            const hist = Array.isArray(existing.duprHistory) ? [...existing.duprHistory] : [];
            if (Number.isFinite(prevDupr) && Math.abs(prevDupr - duprVal) >= 0.05) {
                const diff = Math.round((duprVal - prevDupr) * 10) / 10;
                hist.push({
                    day: dayKeyOf(Date.now()),
                    time: nowTime(),
                    dupr: duprVal,
                    delta: diff,
                    note: `Cập nhật DUPR tại ${venueLabel}`
                });
            }
            gStore[key] = {
                ...existing,
                profileCode: code,
                key,
                name: playerObj.name || existing.name,
                phone: playerObj.phone || existing.phone,
                level: playerObj.level || existing.level,
                dupr: duprVal,
                duprHistory: hist.slice(-40),
                venuesVisited: [...venues],
                updatedAt: Date.now()
            };
            saveGlobalAthletesStore(gStore);
            return gStore[key];
        }

        function syncAllAthletesToGlobalStore() {
            (state.players || []).forEach(p => {
                if (p && p.approved !== false) syncGlobalAthleteProfile(p);
            });
        }

        function getProfilePeriodRange(period) {
            const today = dayKeyOf(Date.now());
            const dObj = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12); };
            if (period === 'day') return { from: today, to: today, label: 'Hôm nay' };
            if (period === 'week') return { from: weekStartOf(today), to: today, label: 'Tuần này' };
            if (period === 'month') {
                const dt = dObj(today);
                const s = new Date(dt.getFullYear(), dt.getMonth(), 1, 12);
                return { from: dayKeyOf(s), to: today, label: 'Tháng này' };
            }
            if (period === 'year') {
                return { from: today.slice(0, 4) + '-01-01', to: today, label: 'Năm ' + today.slice(0, 4) };
            }
            return { from: '0000-00-00', to: '9999-99-99', label: 'Toàn bộ lịch sử' };
        }

        function computeAthleteFullProfile(key, period = 'week') {
            const range = getProfilePeriodRange(period);
            const gStore = loadGlobalAthletesStore();
            const gRec = gStore[key] || {};
            const pById = {};
            const matchedPlayers = [];
            (state.players || []).forEach(p => {
                pById[p.id] = p;
                if (playerKey(p) === key) matchedPlayers.push(p);
            });

            const sample = matchedPlayers[0] || { name: gRec.name || 'VĐV', phone: gRec.phone || '', level: gRec.level || 'Trung Bình' };
            const roomsSet = new Set();
            matchedPlayers.forEach(p => {
                const rm = getRoom(p.roomId);
                if (rm) roomsSet.add(`${rm.code} (${rm.name})`);
            });

            const activeLogs = (state.logs || []).filter(l => !l.undone && !l.cancelled && l.status !== 'cancelled');
            const matchesHistory = [];
            const nhHistory = [];
            let wins = 0, losses = 0, curStreak = 0, maxStreak = 0;
            let hupQty = 0, nopQty = 0, hupTurns = 0, nopTurns = 0;

            const chronoLogs = [...activeLogs].reverse();
            chronoLogs.forEach(l => {
                const day = l.day || dayFromId(l.id) || (num(l.ts) ? dayKeyOf(l.ts) : '');
                if (day && (day < range.from || day > range.to)) return;

                const wIds = Array.isArray(l.winIds) ? l.winIds : [];
                const lIds = Array.isArray(l.loseIds) ? l.loseIds : [];
                const isWin = wIds.some((id, idx) => (pById[id] ? playerKey(pById[id]) : nameKey((l.winNames || [])[idx])) === key);
                const isLose = lIds.some((id, idx) => (pById[id] ? playerKey(pById[id]) : nameKey((l.loseNames || [])[idx])) === key);
                if (!isWin && !isLose) return;

                const rm = getRoom(l.roomId);
                const roomLabel = rm ? `${rm.code}` : (l.courtName || 'Sân');
                const qty = Math.max(0, num(l.qty, 0));

                if (l.kind === 'match') {
                    if (isWin) {
                        wins++; curStreak++; if (curStreak > maxStreak) maxStreak = curStreak;
                    } else {
                        losses++; curStreak = 0;
                    }
                    matchesHistory.push({
                        id: l.id,
                        day,
                        time: l.time || '',
                        roomLabel,
                        courtName: l.courtName || 'Sân',
                        matchType: normMatchType(l.matchType),
                        result: isWin ? 'WIN' : 'LOSS',
                        winNames: l.winNames || [],
                        loseNames: l.loseNames || [],
                        score: l.score || null,
                        qty
                    });
                }

                if (qty > 0) {
                    if (isWin) {
                        hupQty += qty; hupTurns++;
                        nhHistory.push({
                            id: l.id,
                            day,
                            time: l.time || '',
                            roomLabel,
                            type: 'HUP',
                            qty,
                            counterparty: (l.loseNames || []).join(', ') || 'Đối thủ',
                            kindLabel: l.kind === 'match' ? 'Trên sân' : 'Ngoài sân'
                        });
                    } else if (isLose) {
                        nopQty += qty; nopTurns++;
                        nhHistory.push({
                            id: l.id,
                            day,
                            time: l.time || '',
                            roomLabel,
                            type: 'NOP',
                            qty,
                            counterparty: (l.winNames || []).join(', ') || 'Đối thủ',
                            kindLabel: l.kind === 'match' ? 'Trên sân' : 'Ngoài sân'
                        });
                    }
                }
            });

            const totalMatches = wins + losses;
            const winRate = totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0;
            const net = nopQty - hupQty;

            // Badges calculation (Vua thắng, Vua phong độ, Vua Húp, Vua Nộp)
            const allComp = lbCompute(state, { range: { all: true, from: '0000-00-00', to: '9999-99-99' } }).rows;
            const topWinKey = [...allComp].sort((a, b) => b.gw - a.gw)[0]?.k;
            const topStreakKey = [...allComp].sort((a, b) => b.maxStreak - a.maxStreak)[0]?.k;
            const topHupKey = [...allComp].sort((a, b) => b.hupQty - a.hupQty)[0]?.k;
            const topNopKey = [...allComp].sort((a, b) => b.nopQty - a.nopQty)[0]?.k;

            const badges = [];
            if ((topWinKey === key && wins > 0) || wins >= 8) {
                badges.push({ id: 'king_win', icon: '🏆', label: 'Vua thắng', desc: `${wins} trận thắng` });
            }
            if ((topStreakKey === key && maxStreak >= 2) || maxStreak >= 3 || (totalMatches >= 3 && winRate >= 65)) {
                badges.push({ id: 'king_form', icon: '🔥', label: 'Vua phong độ', desc: `Chuỗi ${maxStreak} • ${winRate}% thắng` });
            }
            if ((topHupKey === key && hupQty > 0) || hupQty >= 6) {
                badges.push({ id: 'king_hup', icon: '🥤', label: 'Vua Húp', desc: `Húp ${hupQty} chai` });
            }
            if ((topNopKey === key && nopQty > 0) || nopQty >= 6) {
                badges.push({ id: 'king_nop', icon: '💸', label: 'Vua Nộp', desc: `Nộp ${nopQty} chai` });
            }

            const duprCurrent = Number.isFinite(Number(gRec.dupr)) ? Number(gRec.dupr) : effectiveDupr(sample);
            const venuesList = Array.isArray(gRec.venuesVisited) && gRec.venuesVisited.length
                ? gRec.venuesVisited
                : [`${state.settings.courtCode || 'PZ'} • ${state.settings.venueName || 'Cụm sân'}`];

            return {
                key,
                profileCode: athleteProfileCode(key),
                name: sample.name,
                phone: sample.phone || gRec.phone || '',
                level: sample.level || gRec.level || 'Trung Bình',
                dupr: duprCurrent,
                duprHistory: getDuprHistoryForKey(key),
                venuesList,
                roomsList: [...roomsSet],
                periodLabel: range.label,
                totalMatches,
                wins,
                losses,
                winRate,
                curStreak,
                maxStreak,
                hupQty,
                nopQty,
                hupTurns,
                nopTurns,
                net,
                badges,
                matchesHistory: matchesHistory.reverse(),
                nhHistory: nhHistory.reverse()
            };
        }

        function openAthleteProfileModal(key) {
            if (!key) return;
            syncAllAthletesToGlobalStore();
            currentProfileKey = key;
            renderAthleteProfileModal();
            document.getElementById('athleteProfileModal')?.classList.remove('hidden');
        }

        function setProfilePeriod(p) {
            profilePeriod = p;
            renderAthleteProfileModal();
        }

        function setProfileSubTab(st) {
            profileSubTab = st;
            renderAthleteProfileModal();
        }

        function renderAthleteProfileModal() {
            if (!currentProfileKey) return;
            const prof = computeAthleteFullProfile(currentProfileKey, profilePeriod);

            document.getElementById('apfCodeBadge').textContent = prof.profileCode;
            document.getElementById('apfDuprBadge').textContent = `DUPR ${prof.dupr.toFixed(1)}`;
            document.getElementById('apfLevelBadge').textContent = prof.level;
            document.getElementById('apfName').textContent = prof.name;

            const maskedPhone = (isGuest() || isSpectator()) && prof.phone
                ? prof.phone.slice(0, 3) + '****' + prof.phone.slice(-3)
                : (prof.phone || 'Chưa cập nhật SĐT');
            const venueText = `Cụm sân: ${prof.venuesList.join(', ')}${prof.roomsList.length ? ' • Phòng: ' + prof.roomsList.join(', ') : ''}`;
            document.getElementById('apfSubMeta').textContent = `${maskedPhone} • ${venueText}`;

            // Period chips active state
            document.querySelectorAll('.apf-pchip').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.period === profilePeriod);
            });

            // Sub-tabs active state
            ['matches', 'nh', 'dupr'].forEach(t => {
                document.getElementById('apfTab-' + t)?.classList.toggle('active', profileSubTab === t);
                const el = document.getElementById('apfBody' + t.charAt(0).toUpperCase() + t.slice(1));
                if (el) el.classList.toggle('hidden', profileSubTab !== t);
            });

            // Badges strip
            const bStrip = document.getElementById('apfBadgesStrip');
            if (bStrip) {
                bStrip.innerHTML = prof.badges.length
                    ? prof.badges.map(b => `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#142238] border border-[#2dd4bf]/35 text-xs font-bold text-[#d9f99d]"><span>${b.icon}</span><span>${esc(b.label)}</span><span class="text-[10px] text-slate-400 font-normal">(${esc(b.desc)})</span></span>`).join('')
                    : `<span class="text-xs text-slate-500">Chưa mở khóa huy hiệu đặc biệt — tiếp tục thi đấu và giao lưu để nhận huy hiệu!</span>`;
            }

            // KPI cards
            const kGrid = document.getElementById('apfKpiGrid');
            if (kGrid) {
                const kCard = (lbl, val, sub, cls = 'text-white') => `<div class="p-3 rounded-xl bg-[#142238] border border-[#40516a]"><p class="text-[10px] text-slate-400 uppercase">${lbl}</p><p class="font-display font-extrabold text-lg sm:text-xl ${cls} mt-0.5">${val}</p><p class="text-[10px] text-slate-500">${sub}</p></div>`;
                kGrid.innerHTML =
                    kCard('Trận (' + prof.periodLabel + ')', prof.totalMatches, `Thắng ${prof.wins} • Thua ${prof.losses}`, 'text-white') +
                    kCard('Tỷ lệ thắng', prof.winRate + '%', `${prof.wins}/${prof.totalMatches} trận`, 'text-[#2dd4bf]') +
                    kCard('Chuỗi thắng', `${prof.curStreak} / ${prof.maxStreak}`, 'hiện tại / dài nhất', 'text-orange-300') +
                    kCard('Húp / Nộp', `+${prof.hupQty} / -${prof.nopQty}`, `${prof.hupTurns} lượt Húp • ${prof.nopTurns} lượt Nộp`, 'text-[#22d3ee]') +
                    kCard('Ròng (Nộp−Húp)', prof.net > 0 ? '+' + prof.net : String(prof.net), 'giao lưu phi tiền mặt', prof.net > 0 ? 'text-[#22d3ee]' : (prof.net < 0 ? 'text-[#2dd4bf]' : 'text-slate-300'));
            }

            // Body 1: Matches history
            const mBody = document.getElementById('apfBodyMatches');
            if (mBody) {
                mBody.innerHTML = prof.matchesHistory.length
                    ? prof.matchesHistory.map(m => {
                        const isW = m.result === 'WIN';
                        const scStr = m.score ? `<span class="font-mono font-bold text-[#22d3ee]">[${m.score.a}-${m.score.b}]</span>` : '';
                        return `<div class="p-3 rounded-xl bg-[#142238] border border-[#40516a] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div class="space-y-0.5">
                                <div class="flex items-center gap-1.5">
                                    <span class="px-2 py-0.5 rounded font-bold text-[10px] ${isW ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}">${isW ? 'THẮNG' : 'THUA'}</span>
                                    ${matchTypeBadge(m.matchType)}
                                    <span class="font-semibold text-white">${esc(m.courtName)}</span>
                                    <span class="text-slate-500">${esc(m.roomLabel)} • ${esc(m.day)} ${esc(m.time)}</span>
                                </div>
                                <p class="text-slate-300"><b class="text-[#2dd4bf]">${(m.winNames || []).map(esc).join(' & ')}</b> VS <span class="text-slate-400">${(m.loseNames || []).map(esc).join(' & ')}</span></p>
                            </div>
                            <div class="text-right font-mono">
                                ${scStr}
                                <div class="text-[11px] ${isW ? 'text-[#2dd4bf]' : 'text-[#22d3ee]'}">${m.qty > 0 ? (isW ? '+' + m.qty + ' chai Húp' : '-' + m.qty + ' chai Nộp') : 'Giao lưu vui'}</div>
                            </div>
                        </div>`;
                    }).join('')
                    : `<p class="text-xs text-slate-500 text-center py-6">Chưa có trận đấu nào trong kỳ "${esc(prof.periodLabel)}".</p>`;
            }

            // Body 2: Water / item exchange history
            const nhBody = document.getElementById('apfBodyNh');
            if (nhBody) {
                nhBody.innerHTML = prof.nhHistory.length
                    ? prof.nhHistory.map(n => {
                        const isH = n.type === 'HUP';
                        return `<div class="p-3 rounded-xl bg-[#142238] border border-[#40516a] flex items-center justify-between gap-2 text-xs">
                            <div>
                                <span class="px-2 py-0.5 rounded font-bold text-[10px] mr-1.5 ${isH ? 'bg-[#2dd4bf]/20 text-[#2dd4bf]' : 'bg-[#22d3ee]/20 text-[#22d3ee]'}">${isH ? 'HÚP' : 'NỘP'}</span>
                                <span class="font-semibold text-white">${isH ? 'Nhận từ' : 'Giao lưu với'} ${esc(n.counterparty)}</span>
                                <div class="text-[10px] text-slate-500 mt-0.5">${esc(n.roomLabel)} • ${esc(n.kindLabel)} • ${esc(n.day)} ${esc(n.time)}</div>
                            </div>
                            <span class="font-mono font-extrabold text-sm ${isH ? 'text-[#2dd4bf]' : 'text-[#22d3ee]'}">${isH ? '+' : '-'}${n.qty} chai</span>
                        </div>`;
                    }).join('')
                    : `<p class="text-xs text-slate-500 text-center py-6">Chưa có lượt giao lưu vật phẩm nào trong kỳ "${esc(prof.periodLabel)}".</p>`;
            }

            // Body 3: Level & DUPR progression
            const dBody = document.getElementById('apfBodyDupr');
            if (dBody) {
                const histRows = prof.duprHistory.length
                    ? [...prof.duprHistory].reverse().map(h => `<div class="p-2.5 rounded-lg bg-[#142238] border border-[#40516a] flex items-center justify-between text-xs">
                        <div><span class="font-semibold text-white">${esc(h.note || 'Cập nhật DUPR')}</span><div class="text-[10px] text-slate-500">${esc(h.day || '')} ${esc(h.time || '')}</div></div>
                        <span class="font-mono font-bold text-[#22d3ee]">DUPR ${Number(h.dupr).toFixed(1)} ${h.delta ? `<span class="${h.delta > 0 ? 'text-emerald-400' : 'text-rose-400'}">(${h.delta > 0 ? '+' : ''}${Number(h.delta).toFixed(1)})</span>` : ''}</span>
                    </div>`).join('')
                    : `<p class="text-xs text-slate-400">DUPR hiện tại: <b class="text-[#22d3ee]">${prof.dupr.toFixed(1)}</b> • Trình độ: <b class="text-white">${esc(prof.level)}</b>.</p>`;
                dBody.innerHTML = `<div class="p-3 rounded-xl bg-[#142238] border border-[#22d3ee]/25 flex items-center justify-between text-xs"><span>Trình độ hiện tại: <b class="text-white">${esc(prof.level)}</b></span><span>Điểm DUPR: <b class="font-mono text-base text-[#22d3ee]">${prof.dupr.toFixed(1)}</b></span></div>` + histRows;
            }
        }

        function shareAthleteProfileLink(key) {
            const prof = computeAthleteFullProfile(key, profilePeriod);
            const u = new URL(location.href);
            u.searchParams.set('court', state.settings.courtCode || 'PZ-HN01');
            u.searchParams.set('athlete', prof.profileCode);
            const shareText = `🏓 Hồ sơ VĐV ${prof.name} (${prof.profileCode}) • DUPR ${prof.dupr.toFixed(1)} • Thắng ${prof.wins}/${prof.totalMatches} trận (${prof.winRate}%) • ${u.toString()}`;
            navigator.clipboard.writeText(shareText).then(() => {
                toast(`Đã sao chép thẻ & link hồ sơ ${prof.profileCode}!`, 'success');
            }).catch(() => toast(shareText, 'info'));
        }

        function openQrCheckinModal(preselectKey = '') {
            const rSel = document.getElementById('qrcRoomSel');
            const aSel = document.getElementById('qrcAthleteSel');
            if (rSel) {
                rSel.innerHTML = (state.rooms || []).map(r => `<option value="${esc(r.id)}">${esc(r.code)} • ${esc(r.name)}</option>`).join('');
                if (selectedRoomId && [...rSel.options].some(o => o.value === selectedRoomId)) rSel.value = selectedRoomId;
            }
            if (aSel) {
                const seen = {};
                (state.players || []).filter(p => p.approved !== false).forEach(p => { seen[playerKey(p)] = p.name; });
                aSel.innerHTML = `<option value="">Khách mới / Tự nhập</option>` + Object.entries(seen).map(([k, n]) => `<option value="${esc(k)}">${esc(n)} (${athleteProfileCode(k)})</option>`).join('');
                if (preselectKey && [...aSel.options].some(o => o.value === preselectKey)) aSel.value = preselectKey;
            }
            refreshQrCheckinPreview();
            document.getElementById('qrCheckinModal')?.classList.remove('hidden');
        }

        function refreshQrCheckinPreview() {
            const rid = document.getElementById('qrcRoomSel')?.value || selectedRoomId || state.rooms[0]?.id;
            const rm = getRoom(rid);
            const aKey = document.getElementById('qrcAthleteSel')?.value || '';
            const aRec = aKey ? loadGlobalAthletesStore()[aKey] : null;
            const pMatch = aKey ? (state.players || []).find(p => playerKey(p) === aKey) : null;

            const u = new URL(location.href);
            u.searchParams.set('court', state.settings.courtCode || 'PZ-HN01');
            if (rm) u.searchParams.set('room', rm.code);
            if (aKey) u.searchParams.set('vdk', athleteProfileCode(aKey));
            u.searchParams.set('quick_join', '1');

            const finalUrl = u.toString();
            const img = document.getElementById('qrcImg');
            if (img) {
                img.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(finalUrl)}`;
            }
            const titleEl = document.getElementById('qrcTitle');
            if (titleEl) titleEl.textContent = `${state.settings.courtCode || 'PZ'} • ${rm ? rm.code + ' - ' + rm.name : 'Phòng'} ${pMatch ? '(' + pMatch.name + ')' : ''}`;
            const descEl = document.getElementById('qrcDesc');
            if (descEl) {
                descEl.textContent = aRec
                    ? `Hồ sơ xuyên sân ${athleteProfileCode(aKey)} • DUPR ${Number(aRec.dupr || 2.0).toFixed(1)} • Đã đến ${((aRec.venuesVisited && aRec.venuesVisited.length) || 1)} cụm sân.`
                    : 'Quét mã QR để vào nhanh phòng xé vé và đăng ký slot chơi.';
            }
            const urlEl = document.getElementById('qrcUrlText');
            if (urlEl) urlEl.textContent = finalUrl;
        }

        function copyQrCheckinLink() {
            const txt = document.getElementById('qrcUrlText')?.textContent || '';
            if (!txt) return;
            navigator.clipboard.writeText(txt).then(() => toast('Đã sao chép link QR check-in!', 'success'));
        }

        function quickJoinFromQrContext() {
            const rid = document.getElementById('qrcRoomSel')?.value || selectedRoomId || state.rooms[0]?.id;
            const aKey = document.getElementById('qrcAthleteSel')?.value || '';
            closeModal('qrCheckinModal');
            openAddPlayerModal(rid);
            if (aKey) {
                const p = (state.players || []).find(x => playerKey(x) === aKey);
                const gRec = loadGlobalAthletesStore()[aKey];
                if (document.getElementById('apName')) document.getElementById('apName').value = (p && p.name) || (gRec && gRec.name) || '';
                if (document.getElementById('apPhone')) document.getElementById('apPhone').value = (p && p.phone) || (gRec && gRec.phone) || '';
                if (document.getElementById('apLevel')) document.getElementById('apLevel').value = (p && p.level) || (gRec && gRec.level) || 'Trung Bình';
                if (document.getElementById('apDupr') && gRec && gRec.dupr) document.getElementById('apDupr').value = Number(gRec.dupr).toFixed(1);
            }
        }

        // Enhance renderAthletes with profile code, cross-venue badge & clickable profile button
        const _origRenderAthletes = renderAthletes;
        renderAthletes = function () {
            _origRenderAthletes();
            syncAllAthletesToGlobalStore();
            const tbody = document.getElementById('athletesTableBody');
            if (!tbody) return;
            const gStore = loadGlobalAthletesStore();
            const rows = [...tbody.querySelectorAll('tr')];
            const people = {};
            (state.players || []).forEach(p => {
                const k = playerKey(p);
                if (!people[k]) people[k] = { k, name: p.name };
            });
            const orderedKeys = Object.keys(people);
            rows.forEach((tr, idx) => {
                const key = orderedKeys[idx];
                if (!key) return;
                const code = athleteProfileCode(key);
                const gItem = gStore[key];
                const venuesCount = (gItem && Array.isArray(gItem.venuesVisited) && gItem.venuesVisited.length) ? gItem.venuesVisited.length : 1;
                const firstTd = tr.querySelector('td');
                if (firstTd && !firstTd.querySelector('.pz-vdk-badge')) {
                    const extra = document.createElement('div');
                    extra.className = 'pz-vdk-badge flex flex-wrap items-center gap-1.5 mt-1';
                    extra.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-[#2dd4bf]/10 text-[#2dd4bf] border border-[#2dd4bf]/25 font-mono text-[10px] font-bold">${esc(code)}</span>` +
                        `<span class="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 text-[10px] font-semibold">🌐 ${venuesCount} sân</span>` +
                        `<button type="button" onclick="openAthleteProfileModal('${esc(key).replace(/'/g, '&#39;')}')" class="px-2 py-0.5 rounded bg-[#263449] hover:bg-[#22d3ee]/20 border border-[#263449] text-[10px] font-bold text-[#22d3ee] transition">🪪 Hồ sơ</button>`;
                    firstTd.appendChild(extra);
                }
            });
        };

        // Handle URL params for QR check-in / profile share link
        window.addEventListener('DOMContentLoaded', () => {
            const qp = new URLSearchParams(location.search);
            const qrRoom = (qp.get('room') || '').trim().toUpperCase();
            const qrVdk = (qp.get('vdk') || '').trim().toUpperCase();
            const shareCode = (qp.get('athlete') || '').trim().toUpperCase();
            if (qrRoom) {
                const lc = document.getElementById('loginCourtCode');
                const lr = document.getElementById('loginRoomCode');
                if (lc && !lc.value) lc.value = (qp.get('court') || state.settings.courtCode || 'PZ-HN01').toUpperCase();
                if (lr) lr.value = qrRoom;
            }
            if (shareCode || qrVdk) {
                const targetCode = shareCode || qrVdk;
                setTimeout(() => {
                    syncAllAthletesToGlobalStore();
                    const gStore = loadGlobalAthletesStore();
                    const foundKey = Object.keys(gStore).find(k => athleteProfileCode(k) === targetCode);
                    if (foundKey) {
                        if (!session.role) {
                            session = { role: 'spectator', roomId: null, email: '', phone: '' };
                            enterApp();
                        }
                        openAthleteProfileModal(foundKey);
                    }
                }, 350);
            }
        });

    
