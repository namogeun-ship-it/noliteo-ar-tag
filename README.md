# 놀이터 AR 태그

폰으로 여는 웹게임. https://namogeun-ship-it.github.io/noliteo-ar-tag/

- `index.html`, `who.js`, `gun3d.js`, `vision-worker.js`: 총게임
- `zombie/`: 좀비 탈출. 원본은 `ar_tag2` 저장소에 있다. 여기서 바로 고치지 않고 원본을 고친 뒤 옮긴다
- `gps/`: 폰 두 대의 GPS 오차 재기. 원본은 `ar_tag2`
- `assets/`: 그림, 소리, 3D 모형. 출처는 `assets/출처.md`
- `tests/`: 총게임 시험. `node tests/basic.test.js`처럼 실행한다(Playwright와 Chromium 필요)

`main`에 올리면 게임 사이트에 바로 반영된다.
