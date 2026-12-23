#!/usr/bin/env python3
"""과거 당첨 통계(data/stats.json) 생성기.

종료 후 전체 결과표가 공개된 세트만 사용합니다. 판매 중인 세트의 결과는 읽지도 저장하지도 않습니다.
사용법: pip install numpy scikit-learn && python3 tools/build_stats.py [--cache 폴더]
"""
import argparse, collections, concurrent.futures as cf, datetime, hashlib, json, os, pathlib, urllib.request
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

SITE = 'https://legendkuji.com'
OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'stats.json'
CELLS, MIN_N, PICK = 100, 50, .05


def get(path):
    q = urllib.request.Request(SITE + path, headers={'Accept': 'application/json', 'User-Agent': 'kuji-stats/1.0'})
    return json.load(urllib.request.urlopen(q, timeout=30))


def load(cache):
    ids = [s['id'] for s in get('/online-kuji/sets') if s['status'] in ('sold', 'ended')]

    def one(i):
        f = cache and os.path.join(cache, i + '.json')
        if f and os.path.exists(f):
            d = json.load(open(f))
            if d.get('revealed'):
                return d
        try:
            return get(f'/online-kuji/sets/{i}/seal')
        except Exception as e:
            print('skip', i, e)
    with cf.ThreadPoolExecutor(3) as ex:
        raw = [d for d in ex.map(one, ids) if d and d.get('revealed') and len(d.get('reveal') or []) >= MIN_N]
    raw.sort(key=lambda d: (d['revealedAt'], d['setId']))
    return [(d['revealedAt'], d['setId'], [p['rank'] for p in sorted(d['reveal'], key=lambda p: p['idx'])]) for d in raw]


def label(sid, ranks, q):
    """가장 희귀한 등급부터 전체의 q까지 상위상. 동률은 칸 위치와 무관한 해시 순서로 자른다."""
    top, k = set(), 0
    for r, n in sorted(collections.Counter(ranks).items(),
                       key=lambda x: (x[1], hashlib.md5((sid + '|' + x[0]).encode()).hexdigest())):
        if k + n > max(q * len(ranks), 1):
            break
        top.add(r); k += n
    return np.array([r in top for r in ranks], float)


def feats(n):
    i = np.arange(n)
    return np.c_[i + 1, i / n, (i + 1) % 10, (i + 1) % 7, (i + 1) % 100, i // 10, np.minimum(i, n - 1 - i) / n, np.full(n, n)]


def band(ps):
    """독립 베르누이 합의 정확한 95% 범위와 범위를 벗어날 확률."""
    d = np.array([1.])
    for p in ps:
        d = np.convolve(d, [1 - p, p])
    c = np.cumsum(d)
    lo, hi = int(np.searchsorted(c, .025)), int(np.searchsorted(c, .975))
    return lo, hi, float(1 - d[lo:hi + 1].sum())


def tally(groups):
    out, miss = [], 0.
    for obs, ps, sets in groups:
        lo, hi, tail = band(ps); miss += tail; e = sum(ps)
        out.append([int(obs), round(e, 2), lo, hi, sets])
    return out, round(miss, 1)


def backtest(Y, rng):
    start = len(Y) * 2 // 5
    half = start + (len(Y) - start) // 2
    acc = {k: np.zeros(3) for k in ('hot', 'gbm', 'logit')}
    late = {k: np.zeros(3) for k in acc}  # 검증 세트 중 최근 절반: 효과가 유지되는지 확인용
    hist = np.zeros((2, max(map(len, Y))))
    folds = {f[0]: f for f in np.array_split(np.arange(start, len(Y)), 4)}
    g = l = None
    for t, y in enumerate(Y):
        n = len(y)
        if t in folds:  # 항상 과거 세트만으로 다시 학습
            X = np.vstack([feats(len(s)) for s in Y[:t]]); Z = np.concatenate(Y[:t])
            w = np.concatenate([np.full(len(s), 1 / len(s)) for s in Y[:t]]); w /= w.mean()
            g = HistGradientBoostingClassifier(max_iter=120, learning_rate=.05, max_leaf_nodes=15, random_state=0).fit(X, Z, sample_weight=w)
            l = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500)).fit(X, Z)
        if t >= start:
            k, m, x = max(5, int(n * PICK)), y.mean(), feats(n)
            for name, p in (('hot', (hist[0][:n] + 3) / (hist[1][:n] + 3)), ('gbm', g.predict_proba(x)[:, 1]), ('logit', l.predict_proba(x)[:, 1])):
                pick = np.argsort(-p + rng.random(n) * 1e-9)[:k]
                v = np.array([y[pick].sum(), k * m, k * m * (1 - m) * (n - k) / (n - 1)])
                acc[name] += v
                if t >= half:
                    late[name] += v
        hist[0][:n] += y; hist[1][:n] += y.mean()
    def pack(a):
        h, e, v = map(float, a); w = 1.96 * v ** .5 / e
        return dict(hit=int(h), exp=round(e, 1), lo=round(1 - w, 3), hi=round(1 + w, 3))
    return len(Y) - start, [dict(id=k, **pack(acc[k]), late=pack(late[k])) for k in acc]


def repeat_p(Y, rng, n=400):
    """같은 칸이 세트를 넘어 반복 당첨되는지 보는 순열검정 p값 (작을수록 반복 경향)."""
    def stat(Z):
        d = np.zeros(CELLS)
        for y in Z:
            k = min(len(y), CELLS); d[:k] += y[:k] - y.mean()
        return (d ** 2).sum()
    o = stat(Y)
    return round((1 + sum(stat([rng.permutation(y) for y in Y]) >= o for _ in range(n))) / (n + 1), 3)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--cache'); a = ap.parse_args()
    R = load(a.cache); rng = np.random.default_rng(1)
    res = dict(generatedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
               sets=len(R), cells=sum(len(r) for *_, r in R), **{'from': R[0][0], 'to': R[-1][0]}, defs={})
    for q in (.05, .1, .2):
        Y = [y for y in (label(s, r, q) for _, s, r in R) if y.sum()]
        cell, cm = tally([(sum(y[j] for y in Y if len(y) > j), [y.mean() for y in Y if len(y) > j], sum(len(y) > j for y in Y)) for j in range(CELLS)])
        dig = []
        for d in range(10):
            idx = [np.arange(len(y))[(np.arange(len(y)) + 1) % 10 == d] for y in Y]
            dig.append((sum(y[i].sum() for y, i in zip(Y, idx)), [y.mean() for y, i in zip(Y, idx) for _ in i], len(Y)))
        digits, dm = tally(dig)
        n, bt = backtest(Y, rng)
        res['defs'][str(int(q * 100))] = dict(tops=int(sum(y.sum() for y in Y)), sets=len(Y), cells=cell, cellsOutExp=cm, digits=digits, digitsOutExp=dm, testSets=n, backtest=bt, repeatP=repeat_p(Y, rng))
        print(q, bt, '칸 이탈', sum(not c[2] <= c[0] <= c[3] for c in cell), '기대', cm, '끝자리 이탈', sum(not c[2] <= c[0] <= c[3] for c in digits), dm, 'p', res['defs'][str(int(q * 100))]['repeatP'])
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(',', ':')))
    print(OUT, OUT.stat().st_size, 'bytes', res['sets'], 'sets', res['cells'], 'cells')


if __name__ == '__main__':
    main()
