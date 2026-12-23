/* 꿀쿠지 레이더 — 온라인쿠지 실시간 분석기 (비공식)
 * 공개 판매 현황만 읽습니다. 당첨 배정값(assignedNums)·posMap 등 비공개 필드는 받는 즉시 버립니다.
 * 표시 순서 gridOrder는 오픈된 칸의 실제 보드 위치 표시에만 쓰며, 미오픈 당첨칸 예측에는 쓰지 않습니다.
 */
(() => {
  'use strict';

  // ───────────────────────── constants
  const SITE = 'https://legendkuji.com';
  const SITE_ORIGIN_RE = /^https:\/\/(www\.)?legendkuji\.com$/;
  const APP_URL = location.origin + location.pathname.replace(/index\.html$/, '');
  const PATH_RE = /^\/(online-kuji\/(sets(\/[A-Za-z0-9_-]+)?|stats|live-wins)|market\/products)(\?[A-Za-z0-9=&_%.-]*)?$/;
  const LS = {
    prices: 'kr.prices.v1',
    prefs: 'kr.prefs.v1',
    proxy: 'kr.proxy.v1',
    hist: 'kr.hist.v1:',
  };
  // gridOrder(표시 순서)는 오픈된 칸의 실제 보드 위치 표시에만 사용 — 공개·비노출성 검증 완료.
  // 당첨 배정값 assignedNums와 posMap 등은 계속 즉시 폐기한다.
  const PRIVATE_FIELDS = ['posMap', 'test_whitelist', 'isWhitelisted'];
  const DEFAULT_PREFS = { randomValue: 3000, feeRate: 0, refreshSec: 15, notify: false, budget: null };

  // ───────────────────────── tiny helpers
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
  const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
  const won = (n) => `${fmt(n)}원`;
  const signedWon = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}원`;
  const man = (n) => {
    const a = Math.abs(n), s = n < 0 ? '−' : '';
    if (a >= 1e8) return `${s}${(a / 1e8).toFixed(a >= 1e9 ? 0 : 1).replace(/\.0$/, '')}억원`;
    if (a >= 1e4) return `${s}${fmt(a / 1e4)}만원`;
    return `${s}${fmt(a)}원`;
  };
  const signedMan = (n) => (n > 0 ? '+' : '') + man(n);
  const pct = (p, d = 1) => `${(p * 100).toFixed(d).replace(/\.0+$/, '')}%`;
  // 원본 사이트가 이미지 외부 사용을 막고 있어(CORP same-origin) 이미지는 등급 타일로 대신 표시
  const rankShort = (r) => String(r || '').replace(/상$/, '').slice(0, 3) || '?';
  const tile = (label, cls = '') => `<span class="ph ${cls}" aria-hidden="true">${esc(label)}</span>`;
  const seasonEmoji = (s) => (/정식/.test(s || '') ? '🎫' : /자체/.test(s || '') ? '🎁' : '🎲');
  const ago = (t) => {
    const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
    if (s < 60) return '방금';
    if (s < 3600) return `${Math.floor(s / 60)}분 전`;
    if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
    return `${Math.floor(s / 86400)}일 전`;
  };
  const maskNick = (n) => { n = String(n || '익명'); if (n.includes('*')) return n; return n.length <= 2 ? n[0] + '*' : n[0] + '*'.repeat(n.length - 2) + n[n.length - 1]; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* noop */ } },
  };
  const cryptoInt = (max) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return Math.floor((a[0] / 4294967296) * max); };

  // ───────────────────────── state
  const S = {
    mode: null,          // 'proxy' | 'bridge' | 'direct' | 'snapshot' | 'demo'
    setId: null,
    set: null,
    model: null,
    wins: [],
    sample: null,
    timer: null,
    picks: [],
    simN: null,
    lastTopRemain: null,
    lastHoney: null,
    rankCache: null,
  };
  let prefs = { ...DEFAULT_PREFS, ...store.get(LS.prefs, {}) };
  let priceBook = store.get(LS.prices, {});
  const savePrefs = () => store.set(LS.prefs, prefs);
  const savePrices = () => store.set(LS.prices, priceBook);

  // ───────────────────────── 관리자 모드
  // 정적 사이트라 서버가 없어 '진짜' 접근 제어는 불가능. 이 게이트는 공개 API 주소를
  // 일반 화면에서 숨겨두는 UX 장치이며, 비밀번호는 평문이 아니라 해시만 이 기기에 저장한다.
  const ADMIN = { hash: 'kr.admin.hash.v1', on: 'kr.admin.on.v1' };
  let isAdmin = store.get(ADMIN.on, false) === true;
  async function sha256(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function adminApiList(id) {
    const e = encodeURIComponent(id || '');
    return [
      ['세트 상세', `${SITE}/online-kuji/sets/${e}`],
      ['당첨 피드', `${SITE}/online-kuji/live-wins?setId=${e}&limit=50`],
      ['전체 통계', `${SITE}/online-kuji/stats`],
    ];
  }
  function renderAdminApi() {
    const box = $('#adminApi');
    if (!box) return;
    if (!isAdmin || !S.setId) { box.hidden = true; return; }
    box.hidden = false;
    const rows = adminApiList(S.setId).map(([label, url]) =>
      `<div class="api-row"><span class="api-label">${esc(label)}</span>`
      + `<code class="api-url">${esc(url)}</code>`
      + `<button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(url)}">복사</button>`
      + `<a class="btn btn-ghost btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">열기 ↗</a></div>`
    ).join('');
    $('#adminApiRows').innerHTML = rows
      + `<div class="api-row"><span class="api-label">세트 ID</span><code class="api-url">${esc(S.setId)}</code>`
      + `<button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(S.setId)}">복사</button><span></span></div>`;
  }
  function syncAdminUI() {
    const hint = $('#adminHint'); if (!hint) return;
    const pass = $('#adminPass'), btn = $('#btnAdminUnlock');
    const hasPass = !!store.get(ADMIN.hash, null);
    if (isAdmin) {
      pass.style.display = 'none';
      btn.textContent = '관리자 끄기'; btn.dataset.act = 'off';
      hint.textContent = '관리자 모드가 켜져 있어요. 쿠지를 열면 결과 화면 위쪽에 공개 API 주소가 보여요.';
    } else {
      pass.style.display = ''; pass.type = 'password';
      pass.placeholder = hasPass ? '관리자 비밀번호' : '새 관리자 비밀번호 (4자 이상)';
      btn.textContent = hasPass ? '확인' : '설정'; btn.dataset.act = hasPass ? 'unlock' : 'set';
      hint.textContent = hasPass
        ? '관리자 비밀번호를 입력하면 각 쿠지의 공개 API 주소를 볼 수 있어요.'
        : '관리자 비밀번호를 설정하면 각 쿠지의 공개 API 주소를 볼 수 있어요. (이 기기에만 저장되는 UX 장치이며, 정적 사이트라 실제 접근 제어는 아니에요.)';
    }
  }
  function setAdmin(on) { isAdmin = on; store.set(ADMIN.on, on); renderAdminApi(); syncAdminUI(); renderPicker(); }
  async function onAdminBtn() {
    const btn = $('#btnAdminUnlock'), pass = $('#adminPass'), msg = $('#adminMsg');
    const act = btn.dataset.act;
    if (act === 'off') { setAdmin(false); msg.className = 'field-msg'; msg.textContent = '관리자 모드를 껐어요.'; return; }
    const v = (pass.value || '').trim();
    if (act === 'set') {
      if (v.length < 4) { msg.className = 'field-msg err'; msg.textContent = '4자 이상으로 정해 주세요.'; return; }
      store.set(ADMIN.hash, await sha256(v)); pass.value = '';
      setAdmin(true); msg.className = 'field-msg ok'; msg.textContent = '관리자 비밀번호를 설정하고 켰어요.'; return;
    }
    const ok = v && (await sha256(v)) === store.get(ADMIN.hash, null);
    pass.value = '';
    if (ok) { setAdmin(true); msg.className = 'field-msg ok'; msg.textContent = '관리자 모드를 켰어요.'; }
    else { msg.className = 'field-msg err'; msg.textContent = '비밀번호가 맞지 않아요.'; }
  }

  // ───────────────────────── sanitize: 비공개 필드는 즉시 폐기
  function sanitize(d) {
    const one = (s) => {
      if (!s || typeof s !== 'object') return s;
      PRIVATE_FIELDS.forEach((k) => delete s[k]);
      ['prizes', 'prizeSummary'].forEach((k) => { if (Array.isArray(s[k])) s[k].forEach((p) => { if (p) delete p.assignedNums; }); });
      return s;
    };
    return Array.isArray(d) ? d.map(one) : one(d);
  }

  // ───────────────────────── data sources
  const bridge = {
    win: null, pending: new Map(), seq: 0,
    get ok() { return !!(this.win && !this.win.closed); },
    request(path) {
      return new Promise((resolve, reject) => {
        if (!this.ok) return reject(new Error('bridge-closed'));
        const id = `r${++this.seq}`;
        const to = setTimeout(() => { this.pending.delete(id); reject(new Error('bridge-timeout')); }, 9000);
        this.pending.set(id, { resolve, reject, to });
        // 요청에는 공개 경로만 담기므로 targetOrigin 제한이 필요 없음 (www/비www 모두 대응)
        this.win.postMessage({ type: 'kuji-radar-req', id, path }, '*');
      });
    },
  };
  window.addEventListener('message', (e) => {
    if (!SITE_ORIGIN_RE.test(e.origin)) return;
    const m = e.data;
    if (!m || m.type !== 'kuji-radar-res') return;
    const p = bridge.pending.get(m.id);
    if (!p) return;
    clearTimeout(p.to);
    bridge.pending.delete(m.id);
    m.ok ? p.resolve(m.data) : p.reject(new Error(m.error || 'bridge-error'));
  });

  const getProxy = () => (store.get(LS.proxy, '') || '').replace(/\/+$/, '');

  async function fetchTimeout(url, ms = 9000) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    try {
      const r = await fetch(url, { signal: ac.signal, cache: 'no-store', credentials: 'omit' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  class NeedConnect extends Error {}

  async function api(path) {
    if (!PATH_RE.test(path)) throw new Error('blocked-path');
    if (S.mode === 'demo') return demoApi(path);
    if (bridge.ok) {
      try { const d = await bridge.request(path); S.mode = 'bridge'; return sanitize(d); }
      catch (e) {
        if (e.message === 'bridge-timeout' && !S.bridgeWarned) {
          S.bridgeWarned = true;
          toast('전설의쿠지 탭이 응답하지 않아요. 그 탭이 다른 화면(로그인 등)으로 이동했다면 북마클릿을 다시 눌러 주세요.', 6000);
        }
        throw e;
      }
    }
    const proxy = getProxy();
    if (proxy) { const d = await fetchTimeout(proxy + path); S.mode = 'proxy'; return sanitize(d); }
    try { const d = await fetchTimeout(SITE + path, 6000); S.mode = 'direct'; return sanitize(d); }
    catch { throw new NeedConnect('no-source'); }
  }

  async function loadSample() {
    if (S.sample) return S.sample;
    const r = await fetch('data/sample.json?v=5', { cache: 'no-cache' });
    S.sample = sanitize(await r.json());
    return S.sample;
  }
  async function demoApi(path) {
    const s = await loadSample();
    const clone = (o) => JSON.parse(JSON.stringify(o));
    let m;
    if (/^\/online-kuji\/sets$/.test(path)) return clone(s.list);
    if ((m = path.match(/^\/online-kuji\/sets\/([A-Za-z0-9_-]+)/))) {
      // 기본 세트는 등급(soldRanks)까지 담긴 상세를 우선 사용
      const d = (s.detail && s.detail.id === m[1]) ? s.detail : s.details[m[1]];
      if (!d) throw new Error('데모 데이터에 없는 세트예요');
      return clone(d);
    }
    if (/^\/online-kuji\/live-wins/.test(path)) {
      const id = (path.match(/setId=([^&]+)/) || [])[1];
      return clone(s.wins.filter((w) => !id || w.set_id === decodeURIComponent(id)));
    }
    if (/^\/market\/products/.test(path)) return clone(s.market || []);
    return {};
  }

  // ───────────────────────── link parsing
  function parseSetId(raw) {
    const v = String(raw || '').trim();
    if (!v) return null;
    try {
      const u = new URL(v.startsWith('http') ? v : `https://${v}`);
      const id = u.searchParams.get('setId') || u.searchParams.get('resumeSet');
      if (id && /^[A-Za-z0-9_-]{6,32}$/.test(id)) return id;
      const seg = u.pathname.match(/online-kuji\/sets\/([A-Za-z0-9_-]{6,32})/);
      if (seg) return seg[1];
    } catch { /* not a url */ }
    if (/^[A-Za-z0-9_-]{6,32}$/.test(v) && !/^https?$/i.test(v)) return v;
    return null;
  }

  // ───────────────────────── price model
  const priceKey = (name) => String(name || '').replace(/\s+/g, ' ').trim();
  function estimatePrice(name, rank, isTop, season) {
    const n = String(name || '');
    const U = n.toUpperCase();
    const has = (...k) => k.some((x) => U.includes(x.toUpperCase()));
    const scale = (n.match(/1\/(\d{1,2})/) || [])[1];
    // 프리미엄 브랜드(스케일 피규어 시세가 높게 형성되는 라인)
    const premium = has('애니플렉스', 'ANIPLEX', '굿스마일', 'GOODSMILE', 'GSC', '벨파인', 'BELLFINE',
      'F:NEX', 'FNEX', '페넥스', '이스트림', 'ESTREAM', '스피리테일', 'SPIRITALE', '코토부키야', 'KOTOBUKIYA');
    if (has('레진')) return 400000;
    if (scale) {
      const s = +scale;
      if (s <= 4) return 450000;
      if (s <= 6) return 380000;
      if (s <= 7) return premium ? 350000 : 260000;
      if (s <= 8) return premium ? 230000 : 170000;
      if (s <= 12) return 90000;
      // 1/16 등 소형 스케일은 일반 경품 피규어 수준으로 보고 아래 규칙으로 계속 판단
    } else if (has('스케일')) return premium ? 320000 : 220000;
    if (has('애니플렉스', 'ANIPLEX')) return 220000;
    if (has('GEM', 'G.E.M')) return 170000;
    if (has('DX')) return 180000;
    if (has('9종', '24체')) return 90000;
    if (has('라스트원', 'LAST ONE')) return isTop ? 90000 : 70000;
    if (has('MASTERLISE', '마스터라이즈')) return 90000;
    if (has('특별상')) return 60000;
    const goods = has('아크릴', '타월', '타올', '파일', '스티커', '고무', '러버', '포스터', '코스터', '스트랩', '문구', '배지', '뱃지',
      '키링', '키홀더', '손수건', '컵', '접시', '어소트', '아소트', '매력', '보드', '파우치', '마그넷', '퍼펫', '카드', '머그', '토트', '백', '소품함', '랜덤');
    if (goods) return isTop ? 20000 : 7000;
    if (has('봉제', '인형', '담요', '쿠션')) return 45000;
    const nameLetter = (n.match(/(?:^|[\s(])([A-H])상/) || [])[1];
    const rankLetter = season === '정식쿠지' && isTop ? (String(rank || '').match(/^([A-H])상$/) || [])[1] : null;
    const letter = nameLetter || rankLetter;
    const byLetter = { A: 85000, B: 62000, C: 46000, D: 36000, E: 26000, F: 17000, G: 11000, H: 9000 };
    if (letter) return byLetter[letter];
    if (has('피규어')) return 60000;
    return isTop ? 45000 : 7000;
  }
  // 가격 우선순위: 사용자 입력 > 확신 장터 시세 > 추정값
  function resolvePrice(key, est, market, isRandom) {
    if (isRandom) return { v: num(prefs.randomValue), source: 'user' };
    const o = priceBook[key];
    if (Number.isFinite(o) && o >= 0) return { v: o, source: 'user' };
    if (market && market.confident) return { v: market.med, source: 'market' };
    return { v: est, source: 'est' };
  }

  // ───────────────────────── 전설의장터 실거래 시세 매칭 (공개 매물 목록)
  const MK_STOP = new Set('스케일 피규어 피겨 라스트원 한정 특전 미개봉 팝니다 제일복권 이치방쿠지 쿠지 신상 자체 세트 묶음 일괄 버전 스탠드 아크릴 보드 주인공 콜렉션 컬렉션 피규 재판 구버전 신버전'.split(' '));
  const MK_BRAND = new Set('애니플렉스 ANIPLEX 굿스마일 GOODSMILE GSC 벨파인 BELLFINE FNEX 페넥스 이스트림 ESTREAM 스피리테일 SPIRITALE 코토부키야 KOTOBUKIYA 반프레스토 반다이 세가 메가하우스 타카라토미 GEM DX VER MASTERLISE 마스터라이즈'.split(' ').map((s) => s.toUpperCase()));
  const MK_ALIAS = { 나히아: '나의히어로아카데미아', 헌헌: '헌터' };
  const MK_BUNDLE = ['묶음', '일괄', '2명', '3명', '전킬', '뽁당', '명분', '세트로'];
  // 여러 상품을 묶어 파는 매물 (단품 시세로 쓰면 안 됨)
  const MK_MULTI = /\+|\*\s*\d|[2-9]\s*(개|종|장)|,| 외 |&.*상.*상/;
  // 상품을 특정하지 못하는 흔한 단어
  const MK_WEAK = /^(\d+(탄|주년|종|체|번판)|대형|소형|봉제|인형|레진|흉상|아트|특전|메가|스페셜|컬러|버전|극장판\d*|이중테잎|개봉양품|상의?|the|of|ver|extra|figure)$/i;
  const mkGrades = (n) => [...new Set((String(n).toUpperCase().match(/[A-Z](?=(?:-?\d)?\s?상)/g) || []))];
  const mkIsLast = (n) => /라스트\s?원|라원|LAST\s?ONE/i.test(n);
  const mkBrands = (n) => { const u = mkNorm(n); return [...MK_BRAND].filter((b) => b.length > 2 && b !== '반다이' && u.includes(b)); };
  // 등급·라스트원·브랜드가 서로 같은 상품군인지 확인
  function mkSameKind(prize, listing) {
    if (mkIsLast(prize) !== mkIsLast(listing)) return false;
    const lg = mkGrades(listing);
    if (lg.length > 1) return false;
    if (mkIsLast(prize)) return !lg.length;
    const pg = mkGrades(prize);
    if (pg.length) return pg.length === 1 && lg[0] === pg[0];
    const pb = mkBrands(prize);
    return pb.length > 0 && !lg.length && mkBrands(listing).some((b) => pb.includes(b));
  }
  const mkNorm = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();
  const MK_GRADE = /^[A-Z]{1,2}상$|^[A-Z]$|^\d+$/;
  function mkToks(s) {
    s = String(s || '').replace(/\([^)]*\)/g, ' ').replace(/1\/\d+/g, ' ').replace(/[^0-9A-Za-z가-힣& ]/g, ' ');
    const out = [];
    for (const w of s.split(/\s+/)) { if (!w) continue; if (MK_GRADE.test(w) || MK_STOP.has(w) || w.length < 2 || MK_BRAND.has(w.toUpperCase())) continue; out.push(w); }
    return out;
  }
  function buildMarketIndex(raw) {
    const items = [];
    for (const x of (Array.isArray(raw) ? raw : [])) {
      const price = +x.price;
      if (!(price > 0)) continue;
      items.push({ name: x.name || '', anime: mkNorm(x.anime), price, status: x.saleStatus || '', condition: x.condition || '', toks: new Set(mkToks(x.name)) });
    }
    const animes = [...new Set(items.map((i) => i.anime).filter((a) => a && a.length >= 2))].sort((a, b) => b.length - a.length);
    S.market = { items, animes }; S.mkCache = new Map();
  }
  function mkAnimeOf(name) {
    let pn = mkNorm(name);
    for (const [a, full] of Object.entries(MK_ALIAS)) if (name.includes(a)) pn = mkNorm(full) + pn;
    for (const a of S.market.animes) if (pn.includes(a)) return a;
    return null;
  }
  function marketMatch(name) {
    if (!S.market || !name) return null;
    if (S.mkCache.has(name)) return S.mkCache.get(name);
    const a = mkAnimeOf(name);
    const ctoks = mkToks(name).filter((t) => { const n = mkNorm(t); return !(t in MK_ALIAS) && !MK_WEAK.test(t) && n !== a && (!a || !a.includes(n)); });
    const need = a ? 1 : 2; // 작품을 모르면 고유 단어가 2개 이상 겹쳐야 인정
    const pool = a ? S.market.items.filter((x) => x.anime === a) : S.market.items;
    const hits = [];
    for (const x of pool) {
      if (MK_BUNDLE.some((k) => x.name.includes(k)) || MK_MULTI.test(x.name) || !mkSameKind(name, x.name)) continue;
      if (!(x.price > 3000 && x.price < 2000000)) continue;
      let cm = 0; for (const t of ctoks) if (x.toks.has(t)) cm++;
      if (cm < need) continue;
      hits.push({ cm, price: x.price, status: x.status, name: x.name, condition: x.condition });
    }
    let res = null;
    if (hits.length) {
      const mx = Math.max(...hits.map((h) => h.cm));
      const sel = hits.filter((h) => h.cm === mx).sort((p, q) => ((/완료/.test(q.status) ? 1 : 0) - (/완료/.test(p.status) ? 1 : 0)) || p.price - q.price);
      const sold = sel.filter((h) => /완료/.test(h.status)).map((h) => h.price).sort((x, y) => x - y);
      const base = (sold.length ? sold : sel.map((h) => h.price).sort((x, y) => x - y));
      const med = base[Math.floor((base.length - 1) / 2)];
      res = { med: Math.round(med), n: sel.length, nSold: sold.length, confident: sold.length >= 3, anime: a, listings: sel.slice(0, 16) };
    }
    S.mkCache.set(name, res);
    return res;
  }
  async function loadMarket() {
    if (S.market || S.marketLoading || !(isLive() || S.mode === 'demo')) return;
    S.marketLoading = true;
    try {
      const raw = await api('/market/products?q=');
      buildMarketIndex(raw);
      S.marketLoading = false;
      recompute();
    } catch { S.marketLoading = false; /* 장터를 못 받으면 추정값으로 동작 */ }
  }

  // ───────────────────────── analysis engine
  function analyze(set) {
    const prizes = Array.isArray(set.prizes) ? set.prizes : [];
    const stats = Array.isArray(set.prizeStats) ? set.prizeStats : [];
    const fee = clamp(num(prefs.feeRate), 0, 90) / 100;
    const season = set.season || '';
    const price = num(set.unitPrice) || num(set.displayPrice) || 0;

    const items = prizes.map((p, i) => {
      const st = stats[i] || {};
      const isRandom = !!p.isRandom;
      const isTop = !!p.is_top && !isRandom;
      const total = Number.isFinite(+st.total) ? +st.total : 0;
      const remain = Number.isFinite(+st.remain) ? +st.remain : Math.max(0, total - (+st.sold || 0));
      const key = isRandom ? '__random__' : priceKey(p.name);
      const est = isRandom ? prefs.randomValue : estimatePrice(p.name, p.rank, isTop, season);
      const market = isRandom ? null : marketMatch(p.name);
      const pr = resolvePrice(key, est, market, isRandom);
      return {
        rank: p.rank || '', name: p.name || '', image: p.image || '', isTop, isRandom,
        total, remain, sold: Math.max(0, total - remain), key, value: pr.v, source: pr.source, isEst: pr.source === 'est', market,
        net: pr.v * (1 - fee),
      };
    });

    const totalCount = num(set.totalCount);
    const soldCount = num(set.soldCount);
    const remainTickets = Math.max(0, totalCount - soldCount);
    const pool = items.reduce((a, b) => a + b.remain, 0) || remainTickets;
    const topRemain = items.filter((x) => x.isTop).reduce((a, b) => a + b.remain, 0);
    const topTotal = items.filter((x) => x.isTop).reduce((a, b) => a + b.total, 0);
    const poolValue = items.reduce((a, b) => a + b.remain * b.net, 0);

    let lastOne = null;
    if (set.lastOneEnabled && set.lastOneProduct) {
      const key = priceKey(set.lastOneProduct);
      const market = marketMatch(set.lastOneProduct);
      const pr = resolvePrice(key, estimatePrice(set.lastOneProduct, '', true, season), market, false);
      lastOne = { name: set.lastOneProduct, image: set.lastOneImage || '', key, value: pr.v, source: pr.source, isEst: pr.source === 'est', market, net: pr.v * (1 - fee) };
    }

    const ev = pool ? poolValue / pool : 0;
    const roi = price ? ev / price : 0;
    const pTop = pool ? topRemain / pool : 0;
    const p0 = totalCount ? topTotal / totalCount : 0;
    const honey = p0 ? pTop / p0 : 0;
    const boardCost = remainTickets * price;
    const boardValue = poolValue + (lastOne ? lastOne.net : 0);
    const boardProfit = boardValue - boardCost;
    const boardRoi = boardCost ? boardValue / boardCost : 0;
    const score = Math.round(clamp(60 + (roi - 1) * 100, 0, 100));
    const estShare = poolValue ? items.filter((x) => x.isEst && !x.isRandom).reduce((a, b) => a + b.remain * b.net, 0) / poolValue : 0;

    return {
      set, items, price, totalCount, soldCount, remainTickets, pool, topRemain, topTotal, poolValue,
      lastOne, ev, roi, pTop, p0, honey, boardCost, boardValue, boardProfit, boardRoi, score, estShare,
      ended: set.status && set.status !== 'active' && set.status !== 'scheduled',
    };
  }

  function verdictOf(m) {
    if (m.remainTickets <= 0 || m.ended) return { cls: 'v-hold', badge: '⏹ 종료', title: '판매가 끝난 쿠지예요', reason: '남은 장수가 없어 진입할 수 없어요.' };
    const s = m.score;
    if (s >= 75) return { cls: 'v-great', badge: '🍯 꿀쿠지', title: '지금 들어가기 좋은 판이에요', reason: `장당 평균 ${won(m.ev)}어치 상품이 남아 있어 가격(${won(m.price)})보다 ${pct(m.roi - 1, 0)} 더 회수할 것으로 기대돼요.` };
    if (s >= 60) return { cls: 'v-good', badge: '👍 진입 가능', title: '손해 보지 않는 수준이에요', reason: `기대 회수율 ${pct(m.roi, 0)}. 남은 상위상 비중이 ${m.honey >= 1 ? '처음보다 높아서' : '아직 유지되고 있어'} 소량 진입은 무난해요.` };
    if (s >= 45) return { cls: 'v-hold', badge: '⏳ 관망', title: '조금 더 지켜보는 게 좋아요', reason: `기대 회수율 ${pct(m.roi, 0)}. 하위상이 먼저 빠져 상위상 비중이 오를 때까지 기다려 보세요.` };
    return { cls: 'v-bad', badge: '🚫 비추천', title: '지금은 들어가지 않는 게 좋아요', reason: `장당 평균 ${won(m.ev)}어치만 남아 ${won(m.price)}을 내면 장당 약 ${won(m.price - m.ev)} 손해가 예상돼요.` };
  }

  // ───────────────────────── simulation (중복 없는 실제 뽑기 재현)
  function makePool(m) {
    const vals = new Float64Array(m.pool);
    const tops = new Uint8Array(m.pool);
    let k = 0;
    m.items.forEach((it) => { for (let i = 0; i < it.remain && k < m.pool; i++, k++) { vals[k] = it.net; tops[k] = it.isTop ? 1 : 0; } });
    const idx = new Uint32Array(m.pool);
    for (let i = 0; i < m.pool; i++) idx[i] = i;
    return { vals, tops, idx, size: m.pool };
  }
  function simulate(m, P, n) {
    const cost = n * m.price;
    if (n >= P.size) {
      return { n, cost, mean: m.boardValue, p10: m.boardValue, p50: m.boardValue, p90: m.boardValue, pProfit: m.boardProfit >= 0 ? 1 : 0, topMean: m.topRemain, sums: null, exact: true };
    }
    const iters = clamp(Math.floor(5e6 / Math.max(1, n)), 300, 3000);
    const sums = new Float64Array(iters);
    let topAcc = 0;
    const { vals, tops, idx, size } = P;
    for (let it = 0; it < iters; it++) {
      let s = 0;
      for (let i = 0; i < n; i++) {
        const j = i + Math.floor(Math.random() * (size - i));
        const t = idx[i]; idx[i] = idx[j]; idx[j] = t;
        s += vals[idx[i]];
        topAcc += tops[idx[i]];
      }
      sums[it] = s;
    }
    const sorted = Float64Array.from(sums).sort();
    const q = (p) => sorted[Math.min(iters - 1, Math.floor(p * iters))];
    let win = 0; for (let i = 0; i < iters; i++) if (sums[i] >= cost) win++;
    return { n, cost, mean: n * m.ev, p10: q(0.1), p50: q(0.5), p90: q(0.9), pProfit: win / iters, topMean: topAcc / iters, sums, exact: false };
  }
  function pAtLeastOneTop(m, n) {
    const N = m.pool, K = m.topRemain;
    if (K <= 0 || N <= 0) return 0;
    if (n > N - K) return 1;
    let lp = 0;
    for (let i = 0; i < n; i++) lp += Math.log((N - K - i) / (N - i));
    return 1 - Math.exp(lp);
  }
  function nForTopProb(m, target) {
    if (m.topRemain <= 0) return null;
    let lo = 1, hi = m.pool;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pAtLeastOneTop(m, mid) >= target) hi = mid; else lo = mid + 1; }
    return lo;
  }
  function candidates(m) {
    const R = m.remainTickets;
    const base = [1, 3, 5, 10, 20, 30, 50, 100, 200, 300, 500, 1000, 2000];
    const set = new Set(base.filter((n) => n < R));
    const n50 = nForTopProb(m, 0.5); if (n50 && n50 < R) set.add(n50);
    set.add(R);
    let arr = Array.from(set).sort((a, b) => a - b);
    if (arr.length > 10) { // 너무 많으면 고르게 솎아내기 (n50과 전체는 유지)
      const keep = new Set([arr[0], R, n50]);
      const step = (arr.length - 1) / 8;
      for (let i = 0; i <= 8; i++) keep.add(arr[Math.round(i * step)]);
      arr = arr.filter((x) => keep.has(x));
    }
    return arr.filter((n) => n > 0);
  }
  function recommend(m, rows) {
    const budget = prefs.budget && prefs.budget > 0 ? prefs.budget : Infinity;
    const within = rows.filter((r) => r.cost <= budget);
    const buyout = rows.find((r) => r.n === m.remainTickets);
    if (m.remainTickets <= 0) return { type: 'none' };
    if (buyout && buyout.cost <= budget && m.boardProfit > 0) return { type: 'buyout', row: buyout };
    if (m.roi < 1) {
      const fun = within.find((r) => r.n <= 3) || within[0];
      return { type: 'skip', row: fun };
    }
    if (!within.length) return { type: 'over', row: rows[0] };
    // 이익 확률 최대, 동률(±1.5%p)이면 적은 장수
    let best = within[0];
    within.forEach((r) => { if (r.pProfit > best.pProfit + 0.015) best = r; });
    return { type: 'buy', row: best };
  }

  // ───────────────────────── history / trend (localStorage)
  function pushHistory(m) {
    const k = LS.hist + m.set.id;
    const h = store.get(k, []);
    const now = Date.now();
    const last = h[h.length - 1];
    const snap = { t: now, sold: m.soldCount, top: m.topRemain, pool: m.pool, pTop: m.pTop };
    if (!last || last.sold !== snap.sold || last.top !== snap.top || now - last.t > 5 * 60e3) {
      h.push(snap);
      while (h.length > 400) h.shift();
      store.set(k, h);
    }
    return h;
  }

  // ───────────────────────── UI: status pill / toasts
  function setPill(kind, text) {
    const p = $('#connPill');
    p.className = `pill pill-${kind}`;
    $('.pill-text', p).textContent = text;
  }
  function toast(msg, ms = 3200) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 220); }, ms);
  }
  function notify(title, body) {
    if (!prefs.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    try { new Notification(title, { body, icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🍯</text></svg>' }); } catch { /* noop */ }
  }
  function modeLabel() {
    return { bridge: ['live', '실시간 · 북마클릿'], proxy: ['live', '실시간 · 프록시'], direct: ['live', '실시간'], snapshot: ['snap', '스냅샷'], demo: ['demo', '데모 데이터'] }[S.mode] || ['idle', '연결 대기'];
  }
  const isLive = () => ['bridge', 'proxy', 'direct'].includes(S.mode);

  // ───────────────────────── render: main result
  function render() {
    const m = S.model; if (!m) return;
    const set = m.set;
    $('#result').hidden = false;
    $('#connectPanel').hidden = true;
    $('#loading').hidden = true;

    // header
    $('#setImg').textContent = seasonEmoji(set.season);
    const tags = [];
    if (set.season) tags.push(`<span class="tag tag-violet">${esc(set.season)}</span>`);
    tags.push(m.ended ? '<span class="tag">종료</span>' : set.status === 'scheduled' ? '<span class="tag tag-blue">오픈 예정</span>' : '<span class="tag tag-good">판매 중</span>');
    if (set.lastOneEnabled) tags.push('<span class="tag tag-amber">라스트원</span>');
    if (set.yongja_mode === true) tags.push(`<span class="tag tag-hero">🛡️ 용사쿠지${set.yongja_status === 'recruiting' ? ' · 모집중' : ''}</span>`);
    if (num(set.maxPurchase) > 0) tags.push(`<span class="tag">1회 최대 ${fmt(set.maxPurchase)}장</span>`);
    if (S.mode === 'demo') tags.push('<span class="tag tag-dark">데모 스냅샷</span>');
    $('#setTags').innerHTML = tags.join('');
    $('#setTitle').textContent = set.title || '이름 없는 쿠지';
    const soldPct = m.totalCount ? m.soldCount / m.totalCount : 0;
    $('#setProgressFill').style.width = `${(soldPct * 100).toFixed(1)}%`;
    $('#setProgress').setAttribute('aria-valuenow', (soldPct * 100).toFixed(0));
    $('#setSold').innerHTML = `<b>${fmt(m.soldCount)}</b> / ${fmt(m.totalCount)}장 판매 (${pct(soldPct)}) · 장당 <b>${won(m.price)}</b>`;
    const stamp = S.mode === 'demo' && S.sample ? new Date(S.sample.capturedAt) : new Date();
    $('#setUpdated').textContent = `${stamp.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} 기준`;
    $('#btnOpenSite').href = `${SITE}/shop.html?tab=tabOnlineKuji&setId=${encodeURIComponent(set.id || '')}`;
    $('#autoRefresh').disabled = !isLive();
    $('#autoRefresh').closest('.switch').title = isLive() ? '실시간 자동 갱신' : '실시간 연결 시 사용할 수 있어요';
    $('#btnRefresh').disabled = S.mode === 'snapshot';

    // verdict
    const v = verdictOf(m);
    const badge = $('#verdictBadge');
    badge.className = `verdict-badge ${v.cls}`;
    badge.textContent = v.badge;
    $('#verdictTitle').textContent = v.title;
    const yongjaNote = (set.yongja_mode === true && set.yongja_status === 'recruiting')
      ? ` 🛡️ 용사쿠지 최종 모집 단계예요 — 남은 ${fmt(m.remainTickets)}칸만 판매하며, 남은 상위상이 많을수록 꿀도가 높아요.`
      : '';
    $('#verdictReason').textContent = v.reason + yongjaNote + (m.estShare > 0.5 ? ' (시세 대부분이 추정값이라, 아래 표에서 실제 시세로 고치면 더 정확해져요.)' : '');
    $('#honeyScore').textContent = m.remainTickets > 0 ? m.score : '–';
    $('#gaugeVal').style.strokeDashoffset = String(157.08 * (1 - (m.remainTickets > 0 ? m.score : 0) / 100));

    // KPIs
    $('#kpiBoard').textContent = man(m.boardCost);
    $('#kpiBoardSub').innerHTML = `남은 ${fmt(m.remainTickets)}장 × ${won(m.price)}`;
    $('#kpiTop').textContent = `${fmt(m.topRemain)}개`;
    $('#kpiTopSub').textContent = `전체 ${fmt(m.topTotal)}개 중 ${m.topTotal ? pct(m.topRemain / m.topTotal, 0) : '–'} 남음`;
    $('#kpiProb').textContent = m.pTop ? `${pct(m.pTop, m.pTop < 0.01 ? 2 : 1)}` : '0%';
    const hcls = m.honey >= 1.05 ? 'up' : m.honey <= 0.95 ? 'down' : '';
    $('#kpiProbSub').innerHTML = m.pTop ? `약 ${fmt(1 / m.pTop)}장에 1개 · 꿀도 <span class="${hcls}">${m.honey.toFixed(2)}배</span>` : '남은 상위상 없음';
    $('#kpiRoi').textContent = pct(m.roi, 0);
    $('#kpiRoi').className = `kpi-val ${m.roi >= 1 ? 'pos' : 'neg'}`;
    $('#kpiRoiSub').innerHTML = `장당 기대값 ${won(m.ev)}`;

    renderPlan();
    renderPrizes();
    renderNumbers();
    renderTrend();
    renderFeed();
    renderAdminApi();
  }

  function renderPlan() {
    const m = S.model;
    if (!m.remainTickets) {
      $('#planHero').innerHTML = '<div class="empty">남은 장수가 없어 추천할 수 없어요.</div>';
      $('#planTable tbody').innerHTML = '';
      $('#simBox').hidden = true;
      return;
    }
    $('#simBox').hidden = false;
    const P = makePool(m);
    const rows = candidates(m).map((n) => {
      const r = simulate(m, P, n);
      r.pTop1 = pAtLeastOneTop(m, n);
      r.profit = r.mean - r.cost;
      return r;
    });
    S.rows = rows; S.pool = P;
    const reco = recommend(m, rows);
    const budget = prefs.budget && prefs.budget > 0 ? prefs.budget : Infinity;

    // hero boxes
    const boxes = [];
    if (reco.type === 'buyout') {
      boxes.push(planBox('main', '추천', `남은 ${fmt(m.remainTickets)}장 전부`, `라스트원 포함 확정 손익 <b class="pos">${signedMan(m.boardProfit)}</b> · 회수율 ${pct(m.boardRoi, 0)}`));
    } else if (reco.type === 'buy') {
      const r = reco.row;
      boxes.push(planBox('main', '추천 구매 장수', `${fmt(r.n)}장 <small class="muted" style="font-size:15px">(${man(r.cost)})</small>`, `이익 확률 <b>${pct(r.pProfit, 0)}</b> · 기대 손익 <b class="${r.profit >= 0 ? 'pos' : 'neg'}">${signedMan(r.profit)}</b> · 상위상 1개 이상 ${pct(r.pTop1, 0)}`));
    } else if (reco.type === 'skip') {
      const r = reco.row;
      boxes.push(planBox('main', '추천', '진입하지 않기', r ? `재미로 ${fmt(r.n)}장만 산다면 기대 손실 <b class="neg">${signedMan(r.profit)}</b>, 상위상 확률 ${pct(r.pTop1, 1)}` : '기대 회수율이 100% 미만이에요.'));
    } else if (reco.type === 'over') {
      boxes.push(planBox('main', '추천', '예산을 늘려야 해요', `1장 가격 ${won(m.price)}이 설정한 예산보다 커요.`));
    }
    const n50 = nForTopProb(m, 0.5), n80 = nForTopProb(m, 0.8);
    if (n50) boxes.push(planBox('', '상위상 1개 이상 뽑으려면', `50%: ${fmt(n50)}장`, `${man(n50 * m.price)} · 80%는 ${fmt(n80)}장 (${man(n80 * m.price)})`));
    boxes.push(planBox('', '남은 판 싹쓸이 시', signedMan(m.boardProfit), `비용 ${man(m.boardCost)} → 상품 시세 ${man(m.boardValue)}${m.lastOne ? ' (라스트원 포함)' : ''}${m.boardCost > budget ? ' · <b>예산 초과</b>' : ''}`, m.boardProfit >= 0 ? 'pos' : 'neg'));
    $('#planHero').innerHTML = boxes.join('');

    // table
    const recoN = reco.row && (reco.type === 'buy' || reco.type === 'buyout') ? reco.row.n : null;
    $('#planTable tbody').innerHTML = rows.map((r) => {
      const over = r.cost > budget;
      const isAll = r.n === m.remainTickets;
      return `<tr class="${r.n === recoN ? 'is-reco' : ''}" ${over ? 'style="opacity:.5"' : ''}>
        <td><b>${fmt(r.n)}장</b>${isAll ? ' <span class="tag tag-amber">전부</span>' : ''}${r.n === recoN ? ' <span class="tag tag-violet">추천</span>' : ''}${over ? ' <span class="tag">예산 초과</span>' : ''}</td>
        <td>${man(r.cost)}</td>
        <td>${pct(r.pTop1, r.pTop1 < 0.1 ? 1 : 0)}<span class="bar"><i style="width:${(r.pTop1 * 100).toFixed(1)}%"></i></span></td>
        <td>${r.topMean.toFixed(r.topMean < 10 ? 2 : 0)}개</td>
        <td class="${r.profit >= 0 ? 'pos' : 'neg'}"><b>${signedMan(r.profit)}</b></td>
        <td>${r.exact ? (r.pProfit ? '확정 이익' : '확정 손실') : pct(r.pProfit, 0)}</td>
        <td>${r.exact ? '' : `<button class="link-btn" type="button" data-sim="${r.n}">분포 보기</button>`}</td>
      </tr>`;
    }).join('');

    // sim segment
    const simList = rows.filter((r) => !r.exact);
    if (!simList.length) { $('#simBox').hidden = true; return; }
    if (!S.simN || !simList.some((r) => r.n === S.simN)) {
      const prefer = reco.type === 'buy' ? reco.row.n : n50;
      S.simN = (simList.find((r) => r.n === prefer) || simList[Math.min(simList.length - 1, 3)]).n;
    }
    $('#simSeg').innerHTML = simList.map((r) => `<button type="button" role="tab" aria-selected="${r.n === S.simN}" data-sim="${r.n}">${fmt(r.n)}장</button>`).join('');
    renderSim();
  }
  function planBox(cls, h, big, p, bigCls = '') {
    return `<div class="plan-box ${cls}"><h4>${h}</h4><div class="big ${bigCls}">${big}</div><p>${p}</p></div>`;
  }

  function renderSim() {
    const m = S.model;
    const r = S.rows.find((x) => x.n === S.simN);
    if (!r || !r.sums) return;
    $$('#simSeg button').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.sim === r.n)));
    $('#simTitle').textContent = `${fmt(r.n)}장 샀을 때 받을 상품 시세 분포`;
    const W = 640, H = 190, pad = { l: 8, r: 8, t: 10, b: 26 };
    const sums = r.sums;
    let lo = Infinity, hi = -Infinity;
    for (const s of sums) { if (s < lo) lo = s; if (s > hi) hi = s; }
    hi = Math.max(hi, r.cost * 1.05); lo = Math.min(lo, r.cost * 0.6);
    // 상위 1% 꼬리는 잘라서 보기 좋게
    const sorted = Float64Array.from(sums).sort();
    hi = Math.min(hi, Math.max(sorted[Math.floor(sorted.length * 0.99)], r.cost * 1.2));
    const B = 36, bw = (hi - lo) / B || 1;
    const bins = new Array(B).fill(0);
    for (const s of sums) bins[clamp(Math.floor((s - lo) / bw), 0, B - 1)]++;
    const maxB = Math.max(...bins);
    const x = (v) => pad.l + ((v - lo) / (hi - lo)) * (W - pad.l - pad.r);
    const cw = (W - pad.l - pad.r) / B;
    const bars = bins.map((c, i) => {
      const v0 = lo + i * bw;
      const h = maxB ? (c / maxB) * (H - pad.t - pad.b) : 0;
      const profit = v0 + bw / 2 >= r.cost;
      return `<rect x="${(pad.l + i * cw + 1).toFixed(1)}" y="${(H - pad.b - h).toFixed(1)}" width="${Math.max(1, cw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${profit ? '#22c55e' : '#a5b4fc'}"><title>${man(v0)} ~ ${man(v0 + bw)}: ${pct(c / sums.length, 1)}</title></rect>`;
    }).join('');
    const cx = x(r.cost);
    const ticks = [lo, (lo + hi) / 2, hi].map((v) => `<text class="axis" x="${x(v).toFixed(1)}" y="${H - 6}" text-anchor="${v === lo ? 'start' : v === hi ? 'end' : 'middle'}">${man(v)}</text>`).join('');
    $('#simChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${fmt(r.n)}장 구매 결과 분포. 이익 확률 ${pct(r.pProfit, 0)}">
      ${bars}
      <line x1="${cx}" x2="${cx}" y1="${pad.t - 4}" y2="${H - pad.b}" stroke="#0f172a" stroke-width="1.5" stroke-dasharray="4 3"/>
      <text x="${cx + 6}" y="${pad.t + 8}" font-size="11" font-weight="700" fill="#0f172a">본전 ${man(r.cost)}</text>
      <line x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b}" y2="${H - pad.b}" stroke="#e2e8f0"/>
      ${ticks}
    </svg>`;
    $('#simNote').innerHTML = `초록 막대가 본전 이상이에요. 이익 확률 <b>${pct(r.pProfit, 0)}</b> · 중간값 ${man(r.p50)} · 운 나쁠 때(하위 10%) ${man(r.p10)} · 운 좋을 때(상위 10%) ${man(r.p90)}`;
  }

  function renderPrizes() {
    const m = S.model;
    const showSold = $('#showSoldOut').checked;
    // 같은 상품명은 하나로 묶어서 시세를 한 번만 입력
    const groups = new Map();
    m.items.forEach((it) => {
      const g = groups.get(it.key) || { ...it, ranks: [], total: 0, remain: 0 };
      g.ranks.push(it.rank); g.total += it.total; g.remain += it.remain;
      groups.set(it.key, g);
    });
    let list = Array.from(groups.values());
    list.sort((a, b) => (b.isTop - a.isTop) || (a.isRandom - b.isRandom) || (b.value - a.value));
    const hidden = list.filter((g) => !g.remain).length;
    if (!showSold) list = list.filter((g) => g.remain > 0);
    S.mkByKey = {};
    const priceCell = (g) => {
      S.mkByKey[g.key] = { name: g.name, market: g.market };
      const mk = g.market;
      const badge = g.source === 'market'
        ? `<span class="mk-badge" title="전설의장터 판매완료 ${mk.nSold}건 중앙값">장터 ${mk.nSold}건</span>`
        : g.isEst ? '<span class="est-badge">추정</span>' : '';
      const btn = mk ? `<button class="mk-btn" type="button" data-mk="${esc(g.key)}" title="장터 매물 ${mk.n}건 보기">장터 ${mk.n}▾</button>` : '';
      return `<input class="price-in ${g.source === 'market' ? 'mk' : ''} ${g.isEst ? 'est' : ''}" type="text" inputmode="numeric" value="${fmt(g.value)}" data-key="${esc(g.key)}" aria-label="${esc(g.name)} 시세" />${badge}${btn}`;
    };
    const rows = list.map((g) => {
      const prob = m.pool ? g.remain / m.pool : 0;
      const contrib = m.pool ? (g.remain * g.net) / m.pool : 0;
      const rankLabel = g.ranks.length > 1 ? `${g.ranks[0]} 외 ${g.ranks.length - 1}` : g.ranks[0];
      return `<tr class="${g.remain ? '' : 'sold-out'}">
        <td><span class="rank ${g.isTop ? 'top' : ''}">${esc(rankLabel)}</span></td>
        <td><div class="p-cell"><span class="p-img ph ${g.isTop ? 'top' : g.isRandom ? '' : 'low'}" aria-hidden="true">${g.isRandom ? '🎲' : esc(rankShort(g.ranks[0]))}</span><div><div class="p-name">${esc(g.name)}</div>${g.isTop ? '<div class="p-dup">상위상</div>' : ''}</div></div></td>
        <td><b>${fmt(g.remain)}</b> / ${fmt(g.total)}</td>
        <td>${prob ? pct(prob, prob < 0.01 ? 2 : 1) : '–'}</td>
        <td>${g.isRandom
          ? `<button class="link-btn" type="button" data-open-settings="prefs">${won(g.value)} · 설정</button>`
          : priceCell(g)}</td>
        <td class="r">${contrib ? won(contrib) : '–'}</td>
      </tr>`;
    });
    if (m.lastOne) {
      const lo = m.lastOne;
      rows.unshift(`<tr>
        <td><span class="rank last">LAST</span></td>
        <td><div class="p-cell"><span class="p-img ph last" aria-hidden="true">👑</span><div><div class="p-name">${esc(lo.name)}</div><div class="p-dup">마지막 1장 구매자에게 추가 지급</div></div></div></td>
        <td>${m.remainTickets ? '1' : '0'} / 1</td><td>마지막 장</td>
        <td>${priceCell(lo)}</td>
        <td class="r muted">싹쓸이 시 반영</td>
      </tr>`);
    }
    const LIMIT = 12;
    const extra = rows.length - LIMIT;
    const shown = S.prizeAll || extra <= 2 ? rows : rows.slice(0, LIMIT);
    $('#prizeTable tbody').innerHTML = (shown.join('') || '<tr><td colspan="6"><div class="empty">표시할 상품이 없어요.</div></td></tr>')
      + (extra > 2 ? `<tr class="more-row"><td colspan="6"><button class="btn btn-ghost btn-sm" type="button" id="btnPrizeMore" aria-expanded="${!!S.prizeAll}">${S.prizeAll ? '접기' : `나머지 ${extra}종 모두 보기`}</button></td></tr>` : '');
    const estCnt = list.filter((g) => g.isEst && !g.isRandom && g.remain).length;
    const mkCnt = list.filter((g) => g.source === 'market' && g.remain).length;
    const mkState = S.marketLoading ? '전설의장터 시세 불러오는 중… ' : (S.market && mkCnt ? `초록 '장터' 칸 ${mkCnt}개는 장터 실거래가(판매완료 중앙값)예요. ` : '');
    $('#prizeFoot').textContent = `${!showSold && hidden ? `소진된 상품 ${hidden}종은 숨겼어요. ` : ''}${mkState}${estCnt ? `노란 칸 ${estCnt}개는 상품명 기반 추정값이에요(‘장터’ 버튼으로 실제 매물 확인 가능). ` : ''}재판매 손실률 ${prefs.feeRate}% 반영.`;
  }

  function openMarketModal(key) {
    const info = (S.mkByKey || {})[key]; if (!info || !info.market) return;
    const { name, market } = info;
    const rows = market.listings.map((l) => `<tr><td class="mk-nm">${esc(l.name)}</td><td>${/완료/.test(l.status) ? '<span class="ms-sold">판매완료</span>' : /예약/.test(l.status) ? '<span class="ms-wait">예약중</span>' : '<span class="ms-ing">판매중</span>'}</td><td class="muted">${esc(l.condition || '')}</td><td class="r"><b>${won(l.price)}</b></td></tr>`).join('');
    let el = $('#mkModal');
    if (!el) { el = document.createElement('div'); el.id = 'mkModal'; document.body.appendChild(el); }
    el.className = 'mk-modal';
    el.innerHTML = `<div class="mk-dim" data-close></div><div class="mk-card" role="dialog" aria-modal="true" aria-label="전설의장터 실거래 시세">
      <div class="mk-head"><div><h3>전설의장터 실거래</h3><p class="muted">${esc(name)}</p></div><button class="icon-btn dark" data-close type="button" aria-label="닫기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="mk-sum">판매완료 <b>${market.nSold}</b>건 · 매칭 <b>${market.n}</b>건 · 중앙값 <b>${won(market.med)}</b></div>
      <div class="table-scroll"><table class="tbl mk-tbl"><thead><tr><th>매물</th><th>상태</th><th>상품상태</th><th class="r">가격</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="mk-act"><button class="btn btn-primary" data-apply type="button">이 중앙값 ${won(market.med)} 적용</button><a class="btn btn-ghost" href="${SITE}/market.html" target="_blank" rel="noopener noreferrer">장터 직접 열기 ↗</a></div>
      <p class="mk-note muted">키워드 매칭이라 다른 상품이 섞일 수 있어요. 값을 직접 보고 입력하는 게 가장 정확합니다.</p></div>`;
    el.hidden = false; document.body.style.overflow = 'hidden';
    const close = () => { el.hidden = true; document.body.style.overflow = ''; };
    el.querySelectorAll('[data-close]').forEach((b) => { b.onclick = close; });
    el.querySelector('[data-apply]').onclick = () => { priceBook[key] = market.med; savePrices(); close(); recompute(); toast(`장터 중앙값 ${won(market.med)}을 적용했어요`); };
    el.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  }

  function soldSets() {
    const set = S.model.set;
    const sold = new Set((Array.isArray(set.soldNumbers) ? set.soldNumbers : []).map(Number));
    const topRanks = new Set(S.model.items.filter((x) => x.isTop).map((x) => x.rank));
    const soldTop = new Set();
    if (set.soldRanks && typeof set.soldRanks === 'object') {
      Object.entries(set.soldRanks).forEach(([n, r]) => { if (topRanks.has(r)) soldTop.add(Number(n)); });
    }
    return { sold, soldTop, hasInfo: Array.isArray(set.soldNumbers) };
  }

  function renderNumbers() {
    const m = S.model;
    $('#numRemain').textContent = fmt(m.remainTickets);
    $('#numRemain2').textContent = fmt(m.remainTickets || 0);
    const pc = $('#pickCount');
    pc.max = String(Math.max(1, m.remainTickets));
    if (+pc.value > m.remainTickets) pc.value = String(Math.max(1, m.remainTickets));
    S.picks = S.picks.filter((n) => !soldSets().sold.has(n));
    renderPicks();
    const details = $('.board-details');
    if (details.open) renderBoard();
    $('#boardLegendSummary').textContent = `(${fmt(m.totalCount)}칸)`;
  }
  function renderPicks() {
    $('#picked').innerHTML = S.picks.length
      ? S.picks.map((n, i) => `<span class="ball" style="animation-delay:${Math.min(i, 20) * 35}ms">${n}</span>`).join('')
      : '';
  }
  const LG = {
    open: '<span><i class="lg lg-open"></i>남은 번호</span>',
    closed: '<span><i class="lg lg-closed"></i>미오픈</span>',
    sold: '<span><i class="lg lg-sold"></i>판매됨</span>',
    top: '<span><i class="lg lg-top"></i>판매된 상위상</span>',
    pick: '<span><i class="lg lg-pick"></i>추천</span>',
  };
  function renderBoard() {
    const m = S.model;
    const { sold, soldTop, hasInfo } = soldSets();
    const board = $('#board'), list = $('#boardList'), legend = $('#boardLegend');
    const total = m.totalCount;
    const ranks = (m.set.soldRanks && typeof m.set.soldRanks === 'object') ? m.set.soldRanks : {};
    const grid = Array.isArray(m.set.gridOrder) && m.set.gridOrder.length === total ? m.set.gridOrder : null;
    const view = grid ? (S.bview || 'num') : 'num';
    // 뷰 버튼: gridOrder 없으면 실제배치/오픈목록 비활성
    $$('#boardViews .seg-btn').forEach((b) => {
      const need = b.dataset.bview !== 'num';
      b.disabled = need && !grid;
      b.title = (need && !grid) ? 'gridOrder가 있는 데이터(실시간 연결 또는 데모 기본 쿠지)에서 볼 수 있어요' : '';
      const on = b.dataset.bview === view;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
    });
    if (!hasInfo || !total) { board.hidden = false; list.hidden = true; legend.innerHTML = ''; board.className = 'board'; board.innerHTML = '<div class="empty">이 데이터에는 판매된 번호 목록이 없어요.</div>'; return; }

    // 오픈 목록 (표)
    if (view === 'list') {
      board.hidden = true; list.hidden = false;
      legend.innerHTML = LG.sold + LG.top;
      const rows = [];
      for (let i = 0; i < total; i++) { const num = grid[i]; if (sold.has(num)) rows.push({ seq: i + 1, num, rank: ranks[num] || '', top: soldTop.has(num) }); }
      rows.sort((a, b) => a.seq - b.seq);
      list.innerHTML = `<p class="muted small board-list-sub">오픈된 <b>${fmt(rows.length)}</b>칸 · 순번(실제 보드 위치) · 번호 · 등급</p>`
        + `<div class="otbl-wrap"><table class="otbl"><thead><tr><th>순번</th><th>번호</th><th>등급</th></tr></thead><tbody>`
        + rows.map((r) => `<tr class="${r.top ? 'top' : ''}"><td>${fmt(r.seq)}</td><td><b>${r.num}</b></td><td>${esc(r.rank || '-')}</td></tr>`).join('')
        + `</tbody></table></div>`;
      return;
    }

    // 보드 (번호순 / 실제배치)
    board.hidden = false; list.hidden = true;
    const size = total <= 400 ? 'big' : total <= 1500 ? 'mid' : 'sm';
    board.className = `board ${size}`;
    const pick = new Set(S.picks);
    let html = '';
    if (view === 'grid') {
      legend.innerHTML = LG.closed + LG.sold + LG.top;
      for (let i = 0; i < total; i++) {
        const num = grid[i], seq = i + 1;
        if (!sold.has(num)) { html += `<i class="c" title="순번 ${seq} · 미오픈">·</i>`; continue; }
        const c = soldTop.has(num) ? 't' : 's';
        html += `<i class="${c}" title="순번 ${seq} · ${num}번 · ${esc(ranks[num] || '오픈')}">${num}</i>`;
      }
    } else {
      legend.innerHTML = LG.open + LG.sold + LG.top + LG.pick;
      for (let n = 1; n <= total; n++) {
        const c = pick.has(n) ? 'p' : soldTop.has(n) ? 't' : sold.has(n) ? 's' : '';
        const rk = ranks[n];
        const tip = `${n}번${c === 'p' ? ' · 추천(미오픈)' : c === 't' ? ` · 오픈 · ${esc(rk || '상위상')}` : c === 's' ? ` · 오픈${rk ? ' · ' + esc(rk) : ''}` : ' · 미오픈'}`;
        html += `<i class="${c}" title="${tip}">${n}</i>`;
      }
    }
    board.innerHTML = html;
  }
  function pickNumbers() {
    const m = S.model;
    if (!m || !m.remainTickets) { toast('남은 번호가 없어요.'); return; }
    const { sold, hasInfo } = soldSets();
    const k = clamp(Math.floor(+$('#pickCount').value || 1), 1, m.remainTickets);
    $('#pickCount').value = String(k);
    const open = [];
    for (let n = 1; n <= m.totalCount; n++) if (!sold.has(n)) open.push(n);
    if (!hasInfo) toast('판매된 번호 정보가 없어 전체 번호에서 골랐어요.');
    // 층화 추출: 판 전체에 고르게 퍼지도록 구간마다 1개씩 보안 난수로 선택
    const picks = [];
    const step = open.length / k;
    for (let i = 0; i < k; i++) {
      const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step));
      picks.push(open[a + cryptoInt(b - a)]);
    }
    S.picks = picks.sort((a, b) => a - b);
    renderPicks();
    if ($('.board-details').open) renderBoard();
  }

  function renderTrend() {
    const m = S.model;
    const box = $('#trend');
    if (S.mode === 'demo' || S.mode === 'snapshot') {
      box.innerHTML = `<div class="trend-cell wide"><span>판매 속도 · 매진 예상</span><strong>실시간 연결 시 표시</strong><p class="muted small" style="margin:4px 0 0">스냅샷은 한 시점 데이터라 추이를 계산할 수 없어요.</p></div>`;
      return;
    }
    const h = store.get(LS.hist + m.set.id, []);
    const now = Date.now();
    const recent = h.filter((x) => now - x.t <= 6 * 3600e3);
    let speed = null;
    if (recent.length >= 2) {
      const a = recent[0], b = recent[recent.length - 1];
      const hrs = (b.t - a.t) / 3600e3;
      if (hrs > 0.02) speed = (b.sold - a.sold) / hrs;
    }
    const eta = speed && speed > 0 ? m.remainTickets / speed : null;
    const etaTxt = eta == null ? '데이터 모으는 중' : eta < 1 ? `약 ${Math.max(1, Math.round(eta * 60))}분` : eta < 48 ? `약 ${eta.toFixed(1)}시간` : `약 ${Math.round(eta / 24)}일`;
    const pts = h.slice(-60).map((x) => (m.p0 ? x.pTop / m.p0 : 0));
    box.innerHTML = `
      <div class="trend-cell"><span>판매 속도</span><strong>${speed == null ? '측정 중' : `시간당 ${fmt(speed)}장`}</strong></div>
      <div class="trend-cell"><span>매진 예상</span><strong>${etaTxt}</strong></div>
      <div class="trend-cell wide"><span>꿀도 추이 (초기 대비 상위상 확률) · 현재 ${m.honey.toFixed(2)}배</span>${spark(pts)}</div>`;
  }
  function spark(pts) {
    if (pts.length < 2) return '<p class="muted small" style="margin:6px 0 0">자동 갱신을 켜 두면 이 브라우저에 추이가 쌓여요.</p>';
    const W = 300, H = 54, mn = Math.min(...pts, 1) * 0.97, mx = Math.max(...pts, 1) * 1.03;
    const x = (i) => (i / (pts.length - 1)) * W;
    const y = (v) => H - ((v - mn) / (mx - mn || 1)) * H;
    const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const base = y(1).toFixed(1);
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#cbd5e1" stroke-dasharray="3 3"/>
      <path d="${d}" fill="none" stroke="#6366f1" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    </svg>`;
  }

  function renderFeed() {
    const list = (S.wins || []).slice(0, 20);
    $('#feed').innerHTML = list.length ? list.map((w) => {
      return `<li>${w.is_lastone ? tile('👑', 'last') : tile(rankShort(w.rank), 'top')}
        <div class="f-main"><div class="f-name">${w.is_lastone ? '👑 ' : ''}${esc(w.prize_name)}</div>
        <div class="f-sub">${esc(maskNick(w.nick))} · ${esc(w.rank || '')} · ${esc(ago(w.created_at))}</div></div></li>`;
    }).join('') : '<li class="empty" style="display:block">아직 표시할 당첨 기록이 없어요.</li>';
  }

  // ───────────────────────── flows
  function showLoading(on) {
    $('#loading').hidden = !on;
    const b = $('#btnAnalyze');
    b.disabled = on;
    $('.btn-label', b).textContent = on ? '분석 중…' : '분석하기';
  }

  async function loadSet(id, { silent = false } = {}) {
    if (!silent) { showLoading(true); $('#result').hidden = true; $('#connectPanel').hidden = true; }
    try {
      const set = await api(`/online-kuji/sets/${encodeURIComponent(id)}`);
      if (!set || !Array.isArray(set.prizes)) throw new Error('세트 데이터를 해석하지 못했어요');
      applySet(set);
      api(`/online-kuji/live-wins?setId=${encodeURIComponent(id)}&limit=20`).then((w) => { S.wins = Array.isArray(w) ? w : []; renderFeed(); }).catch(() => {});
      loadMarket();
      const [k, t] = modeLabel(); setPill(k, t);
      if (!silent) {
        history.replaceState(null, '', `?setId=${encodeURIComponent(id)}${S.mode === 'demo' ? '&demo=1' : ''}`);
        $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (isLive()) { if (!S.userToggled) $('#autoRefresh').checked = true; if ($('#autoRefresh').checked) startTimer(); }
      }
    } catch (err) {
      if (silent) { setPill('err', '갱신 실패'); return; }
      showLoading(false);
      if (err instanceof NeedConnect) {
        $('#connectPanel').hidden = false;
        $('#pasteUrl').value = `${SITE}/online-kuji/sets/${id}`;
        $('#pasteUrlOpen').href = $('#pasteUrl').value;
        setPill('idle', '연결 필요');
        $('#connectPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        setPill('err', '불러오기 실패');
        showFieldError(`데이터를 불러오지 못했어요 (${err.message}). 링크가 맞는지 확인하고 다시 시도해 주세요.`);
      }
    } finally { if (!silent) showLoading(false); }
  }

  function applySet(set) {
    set = sanitize(set);
    S.set = set; S.setId = set.id;
    const m = analyze(set);
    const prevTop = S.lastTopRemain, prevHoney = S.lastHoney;
    S.model = m;
    if (isLive()) pushHistory(m);
    if (prevTop != null && S.setId === set.id) {
      if (m.topRemain < prevTop) {
        const msg = `상위상 ${prevTop - m.topRemain}개가 방금 나갔어요 (남은 ${m.topRemain}개)`;
        toast(`📉 ${msg}`); notify('상위상 소진', msg);
      }
      if (prevHoney && m.honey >= prevHoney * 1.1) {
        const msg = `꿀도가 ${prevHoney.toFixed(2)} → ${m.honey.toFixed(2)}배로 올랐어요`;
        toast(`🍯 ${msg}`); notify('꿀도 상승', msg);
      }
    }
    S.lastTopRemain = m.topRemain; S.lastHoney = m.honey;
    render();
  }

  function recompute() {
    if (S.set) { S.model = analyze(S.set); render(); }
    if (S.rankCache && !$('#ranking').hidden) renderRanking();
  }

  // auto refresh
  function startTimer() {
    stopTimer();
    if (!isLive() || !S.setId) return;
    S.timer = setInterval(() => { if (!document.hidden) loadSet(S.setId, { silent: true }); }, clamp(+prefs.refreshSec || 15, 10, 120) * 1000);
  }
  function stopTimer() { if (S.timer) clearInterval(S.timer); S.timer = null; }

  // ───────────────────────── 진입 타이밍 순위
  const EST_LIMIT = 0.5; // 가치의 절반 이상이 추정값이면 '유리' 판정을 보류
  const TM = {
    now: { o: 0, label: '지금 유리', icon: '✅' },
    check: { o: 1, label: '시세 확인 필요', icon: '🔎' },
    wait: { o: 2, label: '대기', icon: '⏳' },
    bad: { o: 3, label: '비추천', icon: '🚫' },
  };
  function timing(m) {
    const best = Math.max(m.roi, m.boardRoi);
    const t = { m, best, waitN: null, waitP: 0, buyoutAt: null, buyoutOnly: m.roi < 1 && m.boardRoi >= 1 };
    // 상위상이 그대로인 채 하위상만 n장 빠지면 회수율이 100%가 되는 최소 n
    const low = m.items.filter((x) => !x.isTop);
    const lowN = low.reduce((a, b) => a + b.remain, 0);
    const lowAvg = lowN ? low.reduce((a, b) => a + b.remain * b.net, 0) / lowN : 0;
    if (m.roi < 1 && m.topRemain > 0 && lowAvg < m.price) {
      const n = Math.max(1, Math.ceil((m.price * m.pool - m.poolValue) / (m.price - lowAvg)));
      if (n <= lowN) { t.waitN = n; t.waitP = 1 - pAtLeastOneTop(m, n); }
    }
    // 장당 기대값이 지금과 같다면, 라스트원 덕분에 전부 구매가 본전이 되는 남은 장수
    if (m.lastOne && m.price > m.ev && m.boardRoi < 1) t.buyoutAt = Math.floor(m.lastOne.net / (m.price - m.ev));
    const near = t.waitP >= 0.2 || (t.buyoutAt && t.buyoutAt >= m.remainTickets * 0.5);
    t.st = best >= 1 ? (m.estShare > EST_LIMIT ? 'check' : 'now') : near ? 'wait' : 'bad';
    return t;
  }
  function timingLine(t) {
    const m = t.m;
    if (t.best >= 1) {
      return t.buyoutOnly
        ? `남은 <b>${fmt(m.remainTickets)}장을 전부</b> 살 때만 유리해요 · ${man(m.boardCost)} 필요`
        : `낱장으로 사도 유리해요 · 회수율 <b>${pct(m.roi, 0)}</b> (장당 평균 ${won(m.ev)}어치)`;
    }
    const a = [];
    if (t.waitN) a.push(`상위상이 안 나가고 <b>${fmt(t.waitN)}장</b> 더 팔리면 본전 <span class="tm-p">가능성 ${t.waitP < 0.01 ? '1% 미만' : pct(t.waitP, 0)}</span>`);
    if (t.buyoutAt >= 1) a.push(`<b>${fmt(t.buyoutAt)}장</b> 이하로 남으면 전부 구매가 본전`);
    return a.join('<br>') || (m.topRemain ? '하위상이 다 빠져도 본전이 어려운 판이에요' : '남은 상위상이 없어요');
  }

  let rankSeq = 0;
  async function loadRanking() {
    const seq = ++rankSeq;
    const sec = $('#ranking');
    sec.hidden = false;
    $('#rankFilter').hidden = true;
    $('#rankSub').textContent = '진행 중인 쿠지를 불러오는 중…';
    $('#rankList').innerHTML = '<li><div class="sk" style="height:88px"></div></li>'.repeat(3);
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const list = await api('/online-kuji/sets');
      const active = (Array.isArray(list) ? list : []).filter((s) => s.status === 'active' && !s.isFree && !s.isPointKuji && num(s.totalCount) > num(s.soldCount));
      await loadMarket(); // 장터 시세를 먼저 받아야 순위가 추정값으로만 계산되지 않음
      const sets = [];
      let i = 0;
      const worker = async () => {
        while (i < active.length) {
          const s = active[i++];
          try { sets.push(await api(`/online-kuji/sets/${encodeURIComponent(s.id)}`)); } catch (e) { console.warn('rank skip', s.id, e.message); }
          if (seq === rankSeq) $('#rankSub').textContent = `쿠지 ${sets.length}/${active.length}개 분석 중…`;
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      if (seq !== rankSeq) return;
      if (active.length && !sets.length) throw new Error('세트 정보를 받지 못했어요');
      S.rankCache = { sets, missed: active.length - sets.length, at: new Date() };
      S.rankFilter = 'all';
      renderRanking();
      const [k, t] = modeLabel(); setPill(k, t);
    } catch (err) {
      if (seq !== rankSeq) return;
      sec.hidden = true;
      if (err instanceof NeedConnect) {
        $('#connectPanel').hidden = false; setPill('idle', '연결 필요');
        $('#connectPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        toast('순위는 실시간 연결 후 볼 수 있어요. 데모로도 체험할 수 있어요.');
      } else { toast(`순위를 불러오지 못했어요 (${err.message})`); }
    }
  }
  function renderRanking() {
    const c = S.rankCache;
    if (!c) return;
    const all = c.sets.map((s) => timing(analyze(s))).filter((t) => t.m.remainTickets > 0 && !t.m.ended)
      .sort((a, b) => TM[a.st].o - TM[b.st].o || b.best - a.best);
    const f = S.rankFilter || 'all';
    const rows = f === 'all' ? all : all.filter((t) => t.st === f);
    const nowN = all.filter((t) => t.st === 'now').length;
    const at = S.mode === 'demo' && S.sample?.capturedAt ? `${new Date(S.sample.capturedAt).toLocaleDateString('ko-KR')} 데모 스냅샷` : `${c.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 기준`;
    $('#rankSub').textContent = `${all.length}개 중 지금 유리한 쿠지 ${nowN}개 · ${at}${c.missed ? ` · ${c.missed}개는 불러오지 못했어요` : ''}`;
    $('#rankFilter').hidden = false;
    $('#rankFilter').innerHTML = ['all', ...Object.keys(TM)].map((k) => {
      const n = k === 'all' ? all.length : all.filter((t) => t.st === k).length;
      return `<button type="button" class="seg-btn${k === f ? ' on' : ''}" data-tm="${k}" aria-pressed="${k === f}"${n ? '' : ' disabled'}>${k === 'all' ? '전체' : TM[k].label} ${n}</button>`;
    }).join('');
    $('#rankList').innerHTML = rows.map((t) => {
      const m = t.m, s = TM[t.st];
      return `<li><button class="rank-item" type="button" data-set="${esc(m.set.id)}">
        <span class="rank-pos">${all.indexOf(t) + 1}</span>
        ${tile(seasonEmoji(m.set.season))}
        <span><span class="tm-badges"><span class="tm-badge tm-${t.st}"><span aria-hidden="true">${s.icon}</span> ${s.label}</span>${m.set.yongja_mode === true ? '<span class="tag tag-hero">🛡️ 용사</span>' : ''}</span>
          <span class="rank-title">${esc(m.set.title)}</span>
          <span class="tm-line">${timingLine(t)}</span>
          <span class="rank-meta"><span>남은 ${fmt(m.remainTickets)}장 · 장당 ${won(m.price)}</span><span>상위상 ${fmt(m.topRemain)}개 (${pct(m.pTop, 1)})</span>${m.estShare > EST_LIMIT ? `<span>시세 ${pct(m.estShare, 0)} 추정</span>` : ''}</span></span>
        <span class="rank-score"><strong>${pct(t.best, 0)}</strong><span>${m.boardRoi > m.roi ? '전부 구매 회수율' : '낱장 회수율'}</span></span>
      </button></li>`;
    }).join('') || '<li class="empty">진행 중인 쿠지가 없어요.</li>';
  }

  // ───────────────────────── 과거 당첨 통계 (종료 세트의 공개 결과표만 사용)
  const BT = { hot: '많이 나온 칸', gbm: '머신러닝', logit: '로지스틱 회귀' };
  const times = (r) => `${r.toFixed(2)}배`;
  async function loadStats() {
    const sec = $('#stats');
    sec.hidden = false;
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!S.stats) {
      try {
        const r = await fetch('data/stats.json?v=5', { cache: 'no-cache' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        S.stats = await r.json();
      } catch (e) { $('#statsSub').textContent = `통계를 불러오지 못했어요 (${e.message}). 잠시 후 다시 열어 주세요.`; return; }
    }
    renderStats(S.statsDef || '10');
  }
  const outOf = (c) => c[0] < c[2] || c[0] > c[3];
  function heatColor(r) { // 중립 회색 ↔ 파랑(더 나옴) / 빨강(덜 나옴), 0.3~1.7배에서 포화
    const k = Math.round(clamp(Math.abs(r - 1) / 0.7, 0, 1) * 4);
    return k ? `var(--hv-${r > 1 ? 'up' : 'dn'}${k})` : 'var(--hv-0)';
  }
  function renderStats(def) {
    const D = S.stats, d = D.defs[def];
    S.statsDef = def;
    const day = (t) => new Date(t).toLocaleDateString('ko-KR');
    $('#statsBody').hidden = false;
    $$('#statsDef .seg-btn').forEach((b) => { const on = b.dataset.def === def; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $('#statsSub').textContent = `종료된 쿠지 ${fmt(D.sets)}개 · ${fmt(D.cells)}칸 · 상위상 ${fmt(d.tops)}개 · ${day(D.from)}~${day(D.to)}`;

    const over = d.backtest.filter((b) => b.hit / b.exp > b.hi);
    const lateOver = over.filter((b) => b.late.hit / b.late.exp > b.late.hi);
    $('#statsVerdict').innerHTML = !over.length
      ? '<b>과거 통계로 고른 칸이 무작위보다 낫다는 증거가 없어요.</b><span>쿠지는 세트마다 새로 섞여서 지난 판 결과가 다음 판에 이어지지 않아요. 재미로만 봐 주세요.</span>'
      : lateOver.length
        ? `<b>‘${over.map((b) => BT[b.id]).join('·')}’ 성적이 우연 범위를 넘었어요.</b><span>최근 세트에서도 이어져 추가 확인이 필요해요. 그래도 당첨을 보장하지는 않아요.</span>`
        : `<b>믿고 따라 할 만한 패턴은 확인되지 않았어요.</b><span>${over.map((b) => `‘${BT[b.id]}’이 전체 기간에서는 ${times(b.hit / b.exp)}로 우연 범위를 살짝 넘었지만, 최근 절반에서는 ${times(b.late.hit / b.late.exp)}로 우연 범위 안이에요.`).join(' ')} 쿠지는 세트마다 새로 섞이니 재미로만 봐 주세요.</span>`;

    // 백테스트: 0.7~1.3배 한 축
    const X = (r) => (clamp(r, 0.7, 1.3) - 0.7) / 0.6 * 100;
    $('#btDesc').textContent = `앞선 세트로 학습한 뒤, 이후 ${d.testSets}개 세트에서 칸을 5%씩 골라 봤어요. 1.00배가 무작위로 고른 것과 같은 성적이에요.`;
    $('#btChart').innerHTML = d.backtest.map((b) => {
      const r = b.hit / b.exp;
      return `<div class="bt-row" tabindex="0" data-tip="${esc(`${BT[b.id]}|상위상 ${b.hit}개 (무작위 기대 ${b.exp}개)|우연 범위 ${times(b.lo)}~${times(b.hi)}|최근 절반 ${times(b.late.hit / b.late.exp)}`)}">
        <span class="bt-name">${BT[b.id]}</span>
        <span class="bt-plot"><i class="bt-band" style="left:${X(b.lo)}%;width:${X(b.hi) - X(b.lo)}%"></i><i class="bt-one"></i><i class="bt-dot" style="left:${X(r)}%"></i></span>
        <span class="bt-val"><b>${times(r)}</b><small>${b.hit}개 / 기대 ${Math.round(b.exp)}개</small></span></div>`;
    }).join('') + '<div class="bt-row bt-axis" aria-hidden="true"><span></span><span class="bt-plot"><em style="left:0">0.7</em><em style="left:50%">1.0 무작위</em><em style="left:100%">1.3배</em></span><span></span></div>';

    const out = d.cells.filter(outOf).length;
    $('#heatDesc').textContent = `우연 범위를 벗어난 칸은 100칸 중 ${out}칸이에요. 완전히 무작위여도 평균 ${d.cellsOutExp}칸은 벗어나요. 칸을 누르면 자세히 보여요.`;
    $('#heat').innerHTML = d.cells.map((c, i) => {
      const r = c[0] / c[1], k = Math.abs(r - 1) / 0.7 >= 0.875;
      return `<button type="button" tabindex="${i ? -1 : 0}" class="${outOf(c) ? 'out' : ''}${k ? ' inv' : ''}" style="background:${heatColor(r)}" aria-label="${i + 1}번째 칸 ${times(r)}" data-tip="${esc(`${i + 1}번째 칸 · ${times(r)}|상위상 ${c[0]}회 (기대 ${c[1].toFixed(1)}회)|우연 범위 ${c[2]}~${c[3]}회 · 세트 ${c[4]}개`)}">${i + 1}</button>`;
    }).join('');

    const dOut = d.digits.filter(outOf).length;
    $('#digitDesc').textContent = dOut ? `끝자리 10개 중 ${dOut}개가 우연 범위를 벗어났어요.` : '끝자리 10개 모두 우연 범위 안이에요. 막대는 무작위(1.00배)와의 차이예요.';
    const order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
    $('#digits').innerHTML = order.map((n) => {
      const c = d.digits[n], r = c[0] / c[1], hgt = clamp(Math.abs(r - 1) / 0.2, 0, 1) * 50;
      return `<div class="dg-col" tabindex="0" data-tip="${esc(`끝자리 ${n} · ${times(r)}|상위상 ${fmt(c[0])}개 (기대 ${fmt(c[1])}개)|우연 범위 ${fmt(c[2])}~${fmt(c[3])}개`)}">
        <span class="dg-plot"><i class="${r >= 1 ? 'up' : 'dn'}" style="height:${hgt.toFixed(1)}%"></i></span><b>${n}</b><small>${r.toFixed(2)}</small></div>`;
    }).join('');

    $('#statsTable').innerHTML = `<thead><tr><th scope="col">칸</th><th scope="col">당첨</th><th scope="col">기대</th><th scope="col">배율</th><th scope="col">우연 범위</th></tr></thead><tbody>${d.cells.map((c, i) => `<tr><td><b>${i + 1}</b></td><td>${c[0]}</td><td>${c[1].toFixed(1)}</td><td>${times(c[0] / c[1])}</td><td>${c[2]}~${c[3]}${outOf(c) ? ' · 벗어남' : ''}</td></tr>`).join('')}</tbody>`;
    $('#statsFoot').textContent = `상위상은 각 세트에서 수량이 가장 적은 등급부터 전체의 ${def}%까지로 잡았어요. 50장 이상이고 전체 결과표가 공개된 종료 세트만 썼고, 판매 중인 쿠지의 결과는 포함하지 않아요. ${day(D.generatedAt)} 집계.`;
    hideTip();
  }
  function showTip(el) {
    const tip = $('#vizTip'), [h, ...rest] = el.dataset.tip.split('|');
    tip.innerHTML = `<b>${esc(h)}</b>${rest.map((x) => `<span>${esc(x)}</span>`).join('')}`;
    tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, t = tip.offsetHeight;
    tip.style.left = `${clamp(r.left + r.width / 2 - w / 2, 8, document.documentElement.clientWidth - w - 8)}px`;
    tip.style.top = `${r.top - t - 8 > 8 ? r.top - t - 8 : r.bottom + 8}px`;
  }
  const hideTip = () => { $('#vizTip').hidden = true; };
  function bindStats() {
    const box = $('#stats');
    $('#btnStats').addEventListener('click', loadStats);
    $('#btnStatsClose').addEventListener('click', () => { box.hidden = true; hideTip(); $('#btnStats').focus(); });
    $('#statsDef').addEventListener('click', (e) => { const b = e.target.closest('[data-def]'); if (b && S.stats) renderStats(b.dataset.def); });
    ['pointerover', 'focusin', 'click'].forEach((ev) => box.addEventListener(ev, (e) => { const t = e.target.closest('[data-tip]'); t ? showTip(t) : hideTip(); }));
    box.addEventListener('pointerleave', hideTip);
    box.addEventListener('focusout', hideTip);
    window.addEventListener('scroll', hideTip, { passive: true });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
    $('#heat').addEventListener('keydown', (e) => { // 방향키로 칸 이동 (탭 정지는 1곳)
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 }[e.key];
      if (!step) return;
      const cells = $$('#heat button'), i = cells.indexOf(document.activeElement), n = cells[i + step];
      e.preventDefault();
      if (n) { cells[i].tabIndex = -1; n.tabIndex = 0; n.focus(); }
    });
    $('#rankFilter').addEventListener('click', (e) => { const b = e.target.closest('[data-tm]'); if (b) { S.rankFilter = b.dataset.tm; renderRanking(); } });
  }

  // ───────────────────────── 진행 중인 쿠지 피커
  let pickerRaw = [];
  const pkRemain = (s) => num(s.totalCount) - num(s.soldCount);
  const pkProg = (s) => (num(s.totalCount) ? num(s.soldCount) / num(s.totalCount) : 0);
  function showPicker(on) {
    $('#pickerBackdrop').hidden = !on;
    $('#picker').hidden = !on;
    document.body.style.overflow = on ? 'hidden' : '';
    if (on) { S.lastFocusP = document.activeElement; setTimeout(() => $('#pickerSearch').focus(), 40); }
    else if (S.lastFocusP && S.lastFocusP.focus) S.lastFocusP.focus();
  }
  async function openPicker() {
    showPicker(true);
    $('#pickerSub').textContent = '진행 중인 쿠지를 불러오는 중…';
    $('#pickerList').innerHTML = '<div class="sk" style="height:84px"></div><div class="sk" style="height:84px"></div><div class="sk" style="height:84px"></div>';
    try {
      const list = await api('/online-kuji/sets');
      pickerRaw = (Array.isArray(list) ? list : []).filter((s) => s.status === 'active' && !s.isFree && !s.isPointKuji && num(s.totalCount) > num(s.soldCount));
      const [k, t] = modeLabel(); setPill(k, t);
      renderPicker();
    } catch (err) {
      showPicker(false);
      if (err instanceof NeedConnect) {
        $('#connectPanel').hidden = false; setPill('idle', '연결 필요');
        $('#connectPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        toast('목록은 실시간 연결 후 볼 수 있어요. 데모로도 체험할 수 있어요.');
      } else { toast(`목록을 불러오지 못했어요 (${err.message})`); }
    }
  }
  function renderPicker() {
    if ($('#picker').hidden) return;
    const q = ($('#pickerSearch').value || '').trim().toLowerCase();
    const sort = $('#pickerSort').value;
    const rows = pickerRaw.filter((s) => !q || String(s.title || '').toLowerCase().includes(q));
    rows.sort((a, b) =>
      sort === 'progress' ? pkProg(b) - pkProg(a) :
        sort === 'remain' ? pkRemain(a) - pkRemain(b) :
          sort === 'price' ? num(a.unitPrice) - num(b.unitPrice) :
            new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    $('#pickerSub').textContent = pickerRaw.length
      ? `진행 중 ${pickerRaw.length}개${q ? ` · '${q}' ${rows.length}개` : ''}${S.mode === 'demo' ? ' · 데모 스냅샷' : ''} · 하나를 골라 분석해요`
      : '진행 중인 쿠지가 없어요.';
    $('#pickerList').innerHTML = rows.map((s) => {
      const r = pkRemain(s), p = pkProg(s);
      const badges = [];
      if (s.season) badges.push(`<span class="tag tag-violet">${esc(s.season)}</span>`);
      if (s.lastOneEnabled || s.hasLastOne) badges.push('<span class="tag tag-amber">라스트원</span>');
      if (s.yongja_mode === true) badges.push(`<span class="tag tag-hero">🛡️ 용사${s.yongja_status === 'recruiting' ? '·모집중' : ''}</span>`);
      if (s.hasFirstPrize) badges.push('<span class="tag tag-good">1등 잔여</span>');
      const url = `${SITE}/online-kuji/sets/${s.id}`;
      const apiRow = isAdmin
        ? `<div class="picker-api"><code>${esc(url)}</code><button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(url)}">복사</button></div>`
        : '';
      return `<div class="picker-row" role="listitem">
        <button class="picker-item" type="button" data-set="${esc(s.id)}">
          ${tile(seasonEmoji(s.season))}
          <span class="pk-main">
            <span class="pk-title">${esc(s.title || '이름 없는 쿠지')}</span>
            <span class="pk-tags">${badges.join('')}</span>
            <span class="progress sm" aria-hidden="true"><span class="progress-fill" style="width:${(p * 100).toFixed(1)}%"></span></span>
            <span class="pk-meta">남은 <b>${fmt(r)}</b>장 / ${fmt(num(s.totalCount))} · 장당 <b>${won(num(s.unitPrice))}</b> · ${pct(p, 0)} 판매</span>
          </span>
          <span class="pk-go" aria-hidden="true">›</span>
        </button>${apiRow}
      </div>`;
    }).join('') || `<p class="empty">${q ? '검색 결과가 없어요.' : '진행 중인 쿠지가 없어요.'}</p>`;
  }
  function pickSet(id) {
    showPicker(false);
    $('#linkInput').value = `${SITE}/shop.html?tab=tabOnlineKuji&setId=${id}`;
    loadSet(id);
  }

  // ───────────────────────── settings sheet
  function openSheet(tab = 'bridge') {
    $('#sheetBackdrop').hidden = false;
    $('#settingsSheet').hidden = false;
    selectTab(tab);
    document.body.style.overflow = 'hidden';
    S.lastFocus = document.activeElement;
    setTimeout(() => $(`.sheet-tabs [data-tab="${tab}"]`).focus(), 30);
  }
  function closeSheet() {
    $('#sheetBackdrop').hidden = true;
    $('#settingsSheet').hidden = true;
    document.body.style.overflow = '';
    if (S.lastFocus && S.lastFocus.focus) S.lastFocus.focus();
  }
  function selectTab(tab) {
    $$('.sheet-tabs [role="tab"]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $$('.sheet-body [data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  }

  function bookmarkletSource() {
    const O = location.origin;
    const U = APP_URL;
    // 로그인 쿠키는 보내지 않고(credentials:'omit') 공개 경로만, 비공개 필드는 지워서 전달
    const code = `(()=>{const O=${JSON.stringify(O)},U=${JSON.stringify(U)};if(!/(^|\\.)legendkuji\\.com$/.test(location.hostname)){alert('전설의쿠지샵(legendkuji.com) 페이지에서 눌러 주세요.');return}const id=new URLSearchParams(location.search).get('setId')||'';const w=window.open(U+'?bridge=1'+(id?'&setId='+encodeURIComponent(id):'&rank=1'),'kujiradar');if(!w){alert('팝업이 차단됐어요. 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.');return}const ok=p=>/^\\/(online-kuji\\/(sets(\\/[A-Za-z0-9_-]+)?|stats|live-wins)|market\\/products)(\\?[A-Za-z0-9=&_%.-]*)?$/.test(p);const cl=s=>{if(s&&typeof s==='object'){['posMap','test_whitelist','isWhitelisted'].forEach(k=>delete s[k]);['prizes','prizeSummary'].forEach(k=>(s[k]||[]).forEach(p=>p&&delete p.assignedNums))}return s};if(window.__kr)window.removeEventListener('message',window.__kr);window.__kr=async e=>{const m=e.data;if(e.origin!==O||!m||m.type!=='kuji-radar-req')return;let r;try{if(!ok(m.path))throw new Error('blocked');const x=await fetch(m.path,{credentials:'omit',cache:'no-store'});if(!x.ok)throw new Error('HTTP '+x.status);const d=await x.json();r={ok:true,data:Array.isArray(d)?d.map(cl):cl(d)}}catch(err){r={ok:false,error:String(err&&err.message||err)}}e.source.postMessage({type:'kuji-radar-res',id:m.id,...r},O)};window.addEventListener('message',window.__kr)})();`;
    return `javascript:${encodeURIComponent(code)}`;
  }

  // ───────────────────────── events
  function showFieldError(msg) {
    const e = $('#linkError');
    if (!msg) { e.hidden = true; e.textContent = ''; $('#linkInput').removeAttribute('aria-invalid'); return; }
    e.hidden = false; e.textContent = msg; $('#linkInput').setAttribute('aria-invalid', 'true');
  }

  function bind() {
    $('#linkForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = parseSetId($('#linkInput').value);
      if (!id) { showFieldError('링크에서 세트 ID를 찾지 못했어요. 쿠지 화면 주소(…setId=영문숫자)를 그대로 붙여넣어 주세요.'); $('#linkInput').focus(); return; }
      showFieldError('');
      if (S.mode === 'demo' || S.mode === 'snapshot') S.mode = null;
      S.lastTopRemain = null; S.lastHoney = null; S.picks = []; S.simN = null;
      loadSet(id);
    });
    $('#linkInput').addEventListener('input', () => { if (!$('#linkError').hidden) showFieldError(''); });

    $('#btnDemo').addEventListener('click', async () => {
      S.mode = 'demo'; stopTimer();
      const s = await loadSample();
      S.lastTopRemain = null; S.lastHoney = null; S.picks = []; S.simN = null;
      $('#linkInput').value = `${SITE}/shop.html?tab=tabOnlineKuji&setId=${s.detail.id}`;
      toast(`데모: ${new Date(s.capturedAt).toLocaleString('ko-KR')} 시점 실제 데이터 스냅샷이에요`);
      loadSet(s.detail.id);
    });
    $('#btnRanking').addEventListener('click', loadRanking);
    $('#btnRankRefresh').addEventListener('click', loadRanking);
    $('#btnHowto').addEventListener('click', () => openSheet('bridge'));

    // 진행 중인 쿠지 피커
    $('#btnPicker').addEventListener('click', openPicker);
    $('#btnPickerClose').addEventListener('click', () => showPicker(false));
    $('#pickerBackdrop').addEventListener('click', () => showPicker(false));
    $('#pickerSearch').addEventListener('input', renderPicker);
    $('#pickerSort').addEventListener('change', renderPicker);
    $('#pickerList').addEventListener('click', (e) => {
      const c = e.target.closest('[data-copy]');
      if (c) { navigator.clipboard.writeText(c.getAttribute('data-copy')).then(() => toast('주소를 복사했어요')).catch(() => toast('복사하지 못했어요')); return; }
      const b = e.target.closest('.picker-item'); if (b) pickSet(b.dataset.set);
    });
    document.addEventListener('keydown', (e) => { if (!$('#picker').hidden && e.key === 'Escape') showPicker(false); });
    $('#rankList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-set]'); if (!b) return;
      S.lastTopRemain = null; S.lastHoney = null; S.picks = []; S.simN = null;
      $('#linkInput').value = `${SITE}/shop.html?tab=tabOnlineKuji&setId=${b.dataset.set}`;
      loadSet(b.dataset.set);
    });

    $('#btnRefresh').addEventListener('click', () => { if (S.setId) loadSet(S.setId, { silent: true }).then(() => toast('최신 데이터로 갱신했어요')); });
    $('#autoRefresh').addEventListener('change', (e) => { S.userToggled = true; e.target.checked ? (startTimer(), toast(`${prefs.refreshSec}초마다 자동 갱신해요`)) : stopTimer(); });

    // budget
    const bi = $('#budgetInput');
    if (prefs.budget) bi.value = fmt(prefs.budget);
    let bt;
    bi.addEventListener('input', () => {
      const v = num(bi.value);
      bi.value = v ? fmt(v) : '';
      clearTimeout(bt);
      bt = setTimeout(() => { prefs.budget = v || null; savePrefs(); if (S.model) renderPlan(); }, 350);
    });

    // sim select
    document.addEventListener('click', (e) => {
      const s = e.target.closest('[data-sim]');
      if (s && S.rows) { S.simN = +s.dataset.sim; const r = S.rows.find((x) => x.n === S.simN); if (r && r.sums) { renderSim(); if (s.closest('#planTable')) $('#simBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } else toast('전부 구매는 결과가 확정이라 분포가 없어요'); }
      const o = e.target.closest('[data-open-settings]');
      if (o) openSheet(o.dataset.openSettings);
    });

    // price edit
    $('#prizeTable').addEventListener('change', (e) => {
      const inp = e.target.closest('.price-in'); if (!inp) return;
      const v = num(inp.value);
      if (inp.value.trim() === '') delete priceBook[inp.dataset.key];
      else priceBook[inp.dataset.key] = Math.max(0, Math.round(v));
      savePrices();
      recompute();
      toast('시세를 저장하고 다시 계산했어요');
    });
    $('#prizeTable').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('price-in')) e.target.blur(); });
    $('#prizeTable').addEventListener('focusin', (e) => { if (e.target.classList.contains('price-in')) e.target.select(); });
    $('#prizeTable').addEventListener('click', (e) => {
      if (e.target.closest('#btnPrizeMore')) { S.prizeAll = !S.prizeAll; renderPrizes(); return; }
      const mb = e.target.closest('.mk-btn'); if (mb) openMarketModal(mb.dataset.mk);
    });
    $('#showSoldOut').addEventListener('change', () => S.model && renderPrizes());

    // numbers
    $('#btnPick').addEventListener('click', pickNumbers);
    $$('.step').forEach((b) => b.addEventListener('click', () => {
      const pc = $('#pickCount');
      pc.value = String(clamp((+pc.value || 1) + +b.dataset.step, 1, +pc.max || 9999));
    }));
    $('.board-details').addEventListener('toggle', (e) => { if (e.target.open && S.model) renderBoard(); });
    $('#boardViews').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn'); if (!b || b.disabled) return;
      S.bview = b.dataset.bview; if (S.model) renderBoard();
    });

    // sheet
    $('#btnSettings').addEventListener('click', () => openSheet('bridge'));
    $('#btnSheetClose').addEventListener('click', closeSheet);
    $('#sheetBackdrop').addEventListener('click', closeSheet);
    document.addEventListener('keydown', (e) => {
      if ($('#settingsSheet').hidden) return;
      if (e.key === 'Escape') closeSheet();
      if (e.key === 'Tab') { // focus trap
        const f = $$('#settingsSheet button, #settingsSheet a[href], #settingsSheet input, #settingsSheet select, #settingsSheet textarea, #settingsSheet label[for]').filter((x) => x.offsetParent !== null && !x.disabled);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    $('.sheet-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) selectTab(b.dataset.tab); });
    $('.sheet-tabs').addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const tabs = $$('.sheet-tabs [role="tab"]'); const i = tabs.indexOf(document.activeElement);
      const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); selectTab(n.dataset.tab);
    });

    // 관리자 모드
    syncAdminUI();
    $('#btnAdminUnlock').addEventListener('click', onAdminBtn);
    $('#adminPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onAdminBtn(); } });
    $('#adminApi').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-copy]'); if (!b) return;
      const t = b.getAttribute('data-copy');
      try { await navigator.clipboard.writeText(t); toast('주소를 복사했어요'); }
      catch { toast('복사하지 못했어요'); }
    });
    $('#btnAdminLock').addEventListener('click', () => { setAdmin(false); toast('관리자 모드를 껐어요'); });

    // bookmarklet
    const bm = bookmarkletSource();
    $('#bookmarklet').setAttribute('href', bm);
    $('#bookmarklet').addEventListener('click', (e) => { e.preventDefault(); toast('클릭 말고 북마크바로 끌어다 놓아 주세요'); });
    $('#bookmarkletCode').value = bm;
    $('#btnCopyBm').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(bm); toast('북마클릿 코드를 복사했어요'); }
      catch { $('#bookmarkletCode').select(); document.execCommand('copy'); toast('북마클릿 코드를 복사했어요'); }
    });

    // proxy
    $('#proxyInput').value = getProxy();
    $('#btnProxySave').addEventListener('click', async () => {
      const v = $('#proxyInput').value.trim().replace(/\/+$/, '');
      const msg = $('#proxyMsg');
      if (!v) { store.del(LS.proxy); msg.className = 'field-msg'; msg.textContent = '프록시 연결을 해제했어요.'; return; }
      if (!/^https:\/\//.test(v)) { msg.className = 'field-msg err'; msg.textContent = 'https:// 로 시작하는 주소를 넣어 주세요.'; return; }
      msg.className = 'field-msg'; msg.textContent = '연결 테스트 중…';
      try {
        const d = await fetchTimeout(`${v}/online-kuji/sets`, 9000);
        if (!Array.isArray(d)) throw new Error('응답 형식이 달라요');
        store.set(LS.proxy, v);
        msg.className = 'field-msg ok'; msg.textContent = `연결됐어요. 쿠지 ${d.length}개를 확인했어요.`;
        if (S.mode !== 'demo') S.mode = null;
      } catch (err) {
        msg.className = 'field-msg err'; msg.textContent = `연결하지 못했어요 (${err.message}). 주소와 Worker 코드를 확인해 주세요.`;
      }
    });

    // paste
    $('#btnPasteGo').addEventListener('click', () => {
      const err = $('#pasteError');
      try {
        const d = sanitize(JSON.parse($('#pasteInput').value));
        if (!d || !Array.isArray(d.prizes) || !Array.isArray(d.prizeStats)) throw new Error('세트 상세 데이터(prizes, prizeStats)가 아니에요');
        err.hidden = true;
        stopTimer();
        S.mode = 'snapshot'; S.lastTopRemain = null; S.lastHoney = null; S.picks = []; S.simN = null;
        closeSheet();
        applySet(d);
        setPill('snap', '스냅샷');
        $('#result').scrollIntoView({ behavior: 'smooth' });
      } catch (e) {
        err.hidden = false; err.textContent = `분석할 수 없는 내용이에요: ${e.message}. 주소를 열어 화면 전체를 복사했는지 확인해 주세요.`;
      }
    });
    $('#pasteUrl').value = `${SITE}/online-kuji/sets/세트ID`;

    // prefs
    $('#randomValue').value = fmt(prefs.randomValue);
    $('#feeRate').value = String(prefs.feeRate);
    $('#refreshSec').value = String(prefs.refreshSec);
    $('#notifyOn').checked = !!prefs.notify;
    $('#randomValue').addEventListener('change', (e) => { prefs.randomValue = Math.max(0, num(e.target.value)); e.target.value = fmt(prefs.randomValue); savePrefs(); recompute(); });
    $('#feeRate').addEventListener('change', (e) => { prefs.feeRate = clamp(num(e.target.value), 0, 90); e.target.value = String(prefs.feeRate); savePrefs(); recompute(); });
    $('#refreshSec').addEventListener('change', (e) => { prefs.refreshSec = +e.target.value; savePrefs(); if (S.timer) startTimer(); });
    $('#notifyOn').addEventListener('change', async (e) => {
      if (e.target.checked && 'Notification' in window && Notification.permission !== 'granted') {
        const p = await Notification.requestPermission();
        if (p !== 'granted') { e.target.checked = false; toast('브라우저에서 알림 권한을 허용해야 해요'); }
      }
      prefs.notify = e.target.checked; savePrefs();
    });
    $('#btnExport').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ kind: 'kuji-radar-prices', v: 1, prices: priceBook, randomValue: prefs.randomValue }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `kuji-prices-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $('#importFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        if (d.kind !== 'kuji-radar-prices' || typeof d.prices !== 'object') throw new Error('형식 오류');
        Object.entries(d.prices).forEach(([k, v]) => { if (Number.isFinite(+v)) priceBook[k] = +v; });
        if (Number.isFinite(+d.randomValue)) prefs.randomValue = +d.randomValue;
        savePrices(); savePrefs(); recompute();
        toast(`시세 ${Object.keys(d.prices).length}개를 가져왔어요`);
      } catch { toast('꿀쿠지 레이더에서 내보낸 시세 파일만 가져올 수 있어요'); }
      e.target.value = '';
    });
    $('#btnResetPrices').addEventListener('click', () => {
      const n = Object.keys(priceBook).length;
      if (!n) { toast('지울 시세가 없어요'); return; }
      if (!confirm(`직접 입력한 시세 ${n}개를 모두 지울까요? 되돌릴 수 없어요.`)) return;
      priceBook = {}; savePrices(); recompute(); toast('입력한 시세를 모두 지웠어요');
    });

    document.addEventListener('visibilitychange', () => { if (!document.hidden && S.timer && S.setId) loadSet(S.setId, { silent: true }); });
  }

  // ───────────────────────── boot
  function boot() {
    bind();
    bindStats();
    const q = new URLSearchParams(location.search);
    if (q.get('bridge') === '1' && window.opener) {
      bridge.win = window.opener;
      S.mode = 'bridge';
      setPill('live', '실시간 · 북마클릿');
      $('#autoRefresh').checked = true;
      // 북마클릿 창은 주소에서 bridge 표시를 지워 새로고침 시 혼선 방지
    }
    const id = q.get('setId');
    if (q.get('demo') === '1') {
      S.mode = 'demo';
      loadSample().then((s) => { loadSet(id && (s.details[id] || s.detail.id === id) ? id : s.detail.id); });
      return;
    }
    if (id) { $('#linkInput').value = `${SITE}/shop.html?tab=tabOnlineKuji&setId=${id}`; loadSet(id); }
    else if (q.get('rank') === '1') loadRanking();
    else if (q.get('stats') === '1') loadStats();
    else if (getProxy()) { setPill('live', '프록시 연결됨'); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
