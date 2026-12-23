# 꿀쿠지 레이더 (비공식)

전설의쿠지샵 온라인쿠지의 **공개 판매 현황**으로 진입 여부·구매 장수·번호를 추천하는 정적 웹앱입니다.

- 주소: `https://dewey-k.github.io/kuji/`
- 데이터 연결: 북마클릿(서버 없음, 추천) · Cloudflare Worker 프록시(`proxy/worker.js`) · JSON 붙여넣기 · 데모 스냅샷(`data/sample.json`)
- 계산: 남은 1판 가격, 상위상 잔여·확률·꿀도(초기 대비), 시세 기반 기대 회수율, 꿀지수, 중복 없는 몬테카를로 시뮬레이션 기반 장수 추천, 균등 층화 난수 번호 추천
- 시세·설정·추이 기록은 브라우저 localStorage에만 저장됩니다.
- 상품 위치를 알 수 있는 비공개 필드(`assignedNums`, `posMap` 등)는 받는 즉시 폐기합니다. `gridOrder`는 이미 열린 칸의 위치 표시에만 씁니다.
- 원본 사이트가 이미지 외부 사용을 막고 있어(CORP) 상품 이미지는 등급 타일로 대신 표시합니다.
- 진입 타이밍 순위: `?rank=1` · 과거 당첨 통계: `?stats=1`
- 통계 갱신: `pip install numpy scikit-learn && python3 kuji/tools/build_stats.py` 실행 후 `kuji/data/stats.json` 커밋 (종료되어 결과표가 공개된 세트만 사용)
