/**
 * 꿀쿠지 레이더 — 읽기 전용 CORS 프록시 (Cloudflare Workers 무료 플랜용)
 *
 * - 전설의쿠지샵의 "공개 판매 현황" GET 경로만 통과시킵니다.
 * - 쿠키·로그인 정보는 전달하지 않습니다.
 * - 당첨 배정값(assignedNums)과 posMap 등 비공개 필드는 지운 뒤 응답합니다.
 *   표시 순서 gridOrder는 오픈된 칸의 실제 보드 위치 표시용으로만 통과시킵니다(미오픈 당첨칸은 알 수 없음).
 * - 아래 ALLOWED_ORIGINS 에 분석기 주소를 넣으세요.
 */
const UPSTREAM = 'https://legendkuji.com';
const ALLOWED_ORIGINS = [
  'https://dewey-k.github.io',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
];
const PATH_RE = /^\/(online-kuji\/(sets(\/[A-Za-z0-9_-]+)?|stats|live-wins)|market\/products)(\?[A-Za-z0-9=&_%.-]*)?$/;
const PRIVATE_FIELDS = ['posMap', 'test_whitelist', 'isWhitelisted'];

function clean(d) {
  const one = (s) => {
    if (!s || typeof s !== 'object') return s;
    PRIVATE_FIELDS.forEach((k) => delete s[k]);
    ['prizes', 'prizeSummary'].forEach((k) => {
      if (Array.isArray(s[k])) s[k].forEach((p) => { if (p) delete p.assignedNums; });
    });
    return s;
  };
  return Array.isArray(d) ? d.map(one) : one(d);
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405, headers: cors });

    const url = new URL(request.url);
    const path = url.pathname + url.search;
    if (!PATH_RE.test(path)) return new Response('Not Found', { status: 404, headers: cors });

    const upstream = await fetch(UPSTREAM + path, {
      headers: { Accept: 'application/json', 'User-Agent': 'kuji-radar-proxy/1.0' },
      cf: { cacheTtl: 5, cacheEverything: true },
    });
    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: `upstream ${upstream.status}` }), {
        status: upstream.status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    const data = clean(await upstream.json());
    return new Response(JSON.stringify(data), {
      headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=5' },
    });
  },
};
