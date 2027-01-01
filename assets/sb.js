/* 토익 공부 · 공용 로그인 모듈 (Supabase)
   페이지에서: <script src="assets/config.js"></script><script src="assets/sb.js"></script>
   그다음 SB.ready / SB.account(el, opts) 등을 씀 */
(function () {
  const cfg = window.SB_CONFIG || {};
  const enabled = !!(cfg.url && cfg.anonKey);
  const LEGACY_KEY = 'p5lb';
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 로그인 라이브러리: 저장소에 넣어 둔 고정 버전(2.121.0)을 쓰고, 파일이 바뀌면 브라우저가 실행을 거부함(SRI)
  const HERE = (document.currentScript && document.currentScript.src) || location.href;
  const LIB = { src: new URL('supabase-2.121.0.js', HERE).href,
                integrity: 'sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p' };
  function loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = LIB.src; s.integrity = LIB.integrity; s.crossOrigin = 'anonymous';
      s.onload = res; s.onerror = () => rej(new Error('로그인 도구를 불러오지 못했어요 (파일 검사 실패 또는 연결 문제)'));
      document.head.appendChild(s);
    });
  }

  let client = null;
  const ready = enabled ? loadLib().then(() => {
    client = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
    });
    return client;
  }).catch(e => { console.error(e); return null; }) : Promise.resolve(null);

  // 서버 오류를 사람이 읽을 말로
  function msg(e) {
    const m = (e && (e.message || e.error_description)) || String(e || '');
    if (/JWT|token is expired|not authenticated/i.test(m)) return '로그인이 풀렸어요. 다시 로그인해 주세요';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '연결이 불안정해요. 잠시 뒤 다시 시도해 주세요';
    if (/row-level security|permission denied/i.test(m)) return '권한이 없어요';
    return m.replace(/^.*?ERROR:\s*/, '');
  }

  async function session() {
    const c = await ready; if (!c) return null;
    const { data } = await c.auth.getSession();
    return data.session || null;
  }
  async function profile() {
    const c = await ready; if (!c) return null;
    if (!(await session())) return null;
    const { data, error } = await c.rpc('my_profile');
    if (error) throw error;
    return (data && data[0]) || null;
  }
  async function signIn() {
    const c = await ready; if (!c) return;
    const back = location.href.split('#')[0].replace(/[?&](code|error[^=]*)=[^&]*/g, '');
    const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back } });
    if (error) throw error;
  }
  async function signOut() { const c = await ready; if (c) await c.auth.signOut(); }

  // 예전(구글 시트) 순위표 기록: 이 폰에 남아 있는 닉네임 + 열쇠
  function legacyLocal() {
    try { const s = JSON.parse(localStorage.getItem(LEGACY_KEY)) || {}; return s; } catch (e) { return {}; }
  }
  function saveLegacyLocal(s) { try { localStorage.setItem(LEGACY_KEY, JSON.stringify(s)); } catch (e) {} }
  function legacy() { const s = legacyLocal(); return s.nick && s.token && !s.claimed && !s.gone ? s : null; }
  async function claim() {
    const c = await ready, l = legacy(); if (!c || !l) return 0;
    const { data, error } = await c.rpc('claim_legacy', { p_nick: l.nick, p_token: l.token });
    if (error) {
      if (/예전 기록이 없어요/.test(error.message || '')) { const s = legacyLocal(); s.gone = true; saveLegacyLocal(s); }
      throw error;
    }
    const s = legacyLocal(); s.claimed = true; saveLegacyLocal(s);
    return data;
  }
  async function rpc(name, args) {
    const c = await ready; if (!c) throw new Error('아직 준비 중이에요');
    const { data, error } = await c.rpc(name, args || {});
    if (error) throw error;
    return data;
  }

  // 계정 상자: 로그인 / 닉네임 / 예전 기록 연결 / 반 코드 / 로그아웃
  // opts.needMember: 게시판처럼 반 회원이어야 하는 페이지
  // opts.compact: 한 줄로 작게
  // opts.onChange(profile|null): 상태가 정해질 때마다
  function account(el, opts) {
    opts = opts || {};
    if (!enabled) { el.innerHTML = '<div class="sb-note">로그인 기능 준비 중이에요.</div>'; opts.onChange && opts.onChange(null); return; }
    let busy = false;
    const set = (html) => { el.innerHTML = html; };
    const note = (t, bad) => '<div class="sb-note' + (bad ? ' sb-bad' : '') + '">' + esc(t) + '</div>';

    async function draw(flash, bad) {
      let p = null, s = null;
      try { s = await session(); p = s ? await profile() : null; }
      catch (e) { set(note(msg(e), true) + '<button class="sb-btn" data-a="retry">다시 시도</button>'); bind(); return; }
      const lg = legacy();
      if (!s) {
        set('<div class="sb-row"><button class="sb-btn sb-main" data-a="login">구글로 로그인</button>' +
            (opts.compact ? '<span class="sb-sub">로그인하면 순위표에 기록돼요</span>' : '') + '</div>' +
            (lg ? note('이 폰에 예전 닉네임 "' + lg.nick + '" 기록이 있어요. 로그인하면 그대로 이어받을 수 있어요.') : '') +
            (flash ? note(flash, bad) : ''));
      } else if (!p || !p.nickname) {
        set((lg ? '<div class="sb-row"><button class="sb-btn sb-main" data-a="claim">예전 기록 "' + esc(lg.nick) + '" 이어받기</button></div>' +
                  note('예전에 이 폰에서 쓰던 닉네임과 푼 문제 수가 그대로 이 계정으로 옮겨져요.') +
                  '<div class="sb-or">또는 새 닉네임</div>' : '') +
            '<div class="sb-row"><span>닉네임</span><input class="sb-in" maxlength="12" placeholder="2~12자"><button class="sb-btn" data-a="nick">정하기</button>' +
            '<button class="sb-link" data-a="logout">로그아웃</button></div>' +
            note('한 번 정하면 바꿀 수 없고, 다른 사람과 겹칠 수 없어요.') + (flash ? note(flash, bad) : ''));
      } else {
        const needCode = opts.needMember && !p.is_member;
        set('<div class="sb-row"><span><b>' + esc(p.nickname) + '</b>' + (p.role === 'teacher' ? ' <span class="sb-badge">선생님</span>' : '') +
            ' · 전체 ' + Number(p.total || 0).toLocaleString() + '문제</span>' +
            (lg && !p.legacy_claimed ? '<button class="sb-btn" data-a="claim">예전 기록 "' + esc(lg.nick) + '" 합치기</button>' : '') +
            '<button class="sb-link" data-a="logout">로그아웃</button></div>' +
            (needCode ? '<div class="sb-row"><span>게시판 비밀번호</span><input class="sb-in" type="password" autocomplete="off" maxlength="100" placeholder="안내받은 비밀번호"><button class="sb-btn sb-main" data-a="code">입장</button></div>' +
                        note('게시판은 비밀번호를 입력한 사람만 볼 수 있어요. 한 번 입력하면 이 계정은 계속 들어올 수 있어요.') : '') +
            (flash ? note(flash, bad) : ''));
      }
      bind();
      opts.onChange && opts.onChange(p && p.nickname ? p : null);
    }
    async function act(a) {
      if (busy) return; busy = true;
      const input = el.querySelector('.sb-in');
      try {
        if (a === 'login') { await signIn(); return; }
        if (a === 'logout') { await signOut(); await draw('로그아웃했어요'); }
        if (a === 'retry') await draw();
        if (a === 'claim') { const n = await claim(); await draw('예전 기록 ' + n + '문제를 이어받았어요'); }
        if (a === 'nick') { await rpc('set_nickname', { p_nick: input.value.trim() }); await draw(); }
        if (a === 'code') {
          const r = String(await rpc('join_class', { p_code: input.value }));
          if (r.startsWith('ok')) { SB.joined = Number(r.split(':')[1]) || null; await draw('입장했어요'); }
          else if (r.startsWith('wrong')) await draw('비밀번호가 맞지 않아요. 10분 안에 ' + r.split(':')[1] + '번 더 시도할 수 있어요', true);
          else if (r === 'locked') await draw('너무 많이 틀려서 10분 동안 잠겼어요. 잠시 뒤 다시 시도해 주세요', true);
          else await draw('지금 시도가 너무 많아요. 10분 뒤 다시 시도해 주세요', true);
        }
      } catch (e) { await draw(msg(e), true); }
      finally { busy = false; }
    }
    function bind() {
      el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a));
      const input = el.querySelector('.sb-in');
      if (input) input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { const b = el.querySelector('[data-a="nick"],[data-a="code"]'); b && b.click(); } };
    }
    set(note('확인 중…'));
    ready.then(c => {
      if (!c) { set(note('로그인 도구를 불러오지 못했어요. 새로고침해 주세요.', true)); opts.onChange && opts.onChange(null); return; }
      c.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') draw(); });
      draw();
    });
    return { refresh: () => draw() };
  }

  // 공용 스타일 (밝은 바탕, 큰 글씨)
  const css = document.createElement('style');
  css.textContent =
    '.sb-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0}' +
    '.sb-btn{font:inherit;padding:8px 14px;border:1.5px solid #222;border-radius:8px;background:#fff;color:#111;cursor:pointer}' +
    '.sb-main{background:#111;color:#fff}' +
    '.sb-link{font:inherit;background:none;border:0;color:#333;text-decoration:underline;cursor:pointer;padding:4px}' +
    '.sb-in{font:inherit;padding:8px 10px;border:1.5px solid #222;border-radius:8px;width:11em;background:#fff;color:#111}' +
    '.sb-note{color:#555;font-size:14px;margin:4px 0}.sb-bad{color:#b00020}' +
    '.sb-or{color:#555;font-size:14px;margin:10px 0 2px}' +
    '.sb-sub{color:#555;font-size:14px}' +
    '.sb-badge{display:inline-block;font-size:12px;padding:1px 6px;border-radius:6px;background:#1a5d1a;color:#fff;vertical-align:1px}';
  document.head.appendChild(css);

  window.SB = { enabled, ready, session, profile, signIn, signOut, legacy, legacyLocal, saveLegacyLocal, claim, rpc, account, msg, esc, get client() { return client; } };
})();
