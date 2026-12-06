# 사보타주

땅굴을 파는 난쟁이들 사이에 사보타주가 섞여 있다. 누가 누구인지는 아무도 모른다 —
역할 카드를 인원보다 한 장 많게 섞어 나누고 한 장은 덮어 두기 때문이다. 3~10인, 빈 자리는 봇이 채운다.

[saboteur.41ways.workers.dev](https://saboteur.41ways.workers.dev/) 에 올라가 있다. 로컬에서는 `node server.js` 로 띄워 본다.

**설명 영상** — https://www.youtube.com/watch?v=p8A7CzrGg1U (규칙 창 맨 위에 영상 카드가 있다)

## 규칙

- 시작 카드에서 오른쪽으로 일곱 칸 떨어진 곳에 목표 카드 셋이 덮여 있다. 하나만 보물(십자)이고 둘은 돌(꺾임)이다.
- 차례가 오면 반드시 한 장을 낸다 — 길 카드를 놓거나, 행동 카드를 누군가 앞에 놓거나, 한 장 덮어서 버린다. 그리고 한 장 뽑는다.
- 길 카드는 시작까지 끊기지 않고 이어지게. 맞닿은 변은 둘 다 열려 있거나 둘 다 막혀 있어야 한다(덮인 목표 옆은 자유). 180° 돌릴 수는 있어도 눕힐 수는 없다.
- 막힌 길은 변엔 구멍이 있어도 지나갈 수 없다. 사보타주가 앞머리를 덮는 수다.
- 앞에 부서진 도구(곡괭이 · 램프 · 수레)가 하나라도 있으면 길을 못 놓는다. 고치기 카드는 맞는 도구가 있을 때만.
- 낙석은 판에서 길 카드 하나를 뺀다. 지도는 목표 카드 하나를 혼자 들춰 본다.
- 보물에 길이 닿으면 난쟁이 승. 더미가 비고 손패가 다 떨어지면 사보타주 승.
- 난쟁이가 이기면 난쟁이 수만큼 금 카드를 뽑아 보물에 닿은 사람부터 반시계로 한 장씩 고른다.
  사보타주가 이기면 혼자 4금 · 둘셋이면 3금 · 넷이면 2금씩. 3판 합산해서 금이 가장 많은 사람이 이긴다.

전체 규칙과 카드 구성, 구현에서 정한 것들은 [RULES.md](RULES.md) 에 적어 두었다.
공식 규칙서 두 판(AMIGO 20주년판 · Z-Man 2004)을 대조했고, 다르면 현행(AMIGO)을 따랐다.

## 짜임

```
public/rules.js   카드 · 판 · 놓기 판정 · 길 잇기 · 봇 (서버와 화면이 같이 씀)
game.js           권위 서버 — 방 · 역할 · 손패 · 판 · 행동 카드 · 봇 · 채팅 · 재접속 · 관전
worker.js         Cloudflare Worker + Durable Object 하나(main)
server.js         Node 로컬 서버 (8821)
public/           index.html · style.css · app.js · cards.html(카드 모양 보기)
tools/            build_art.py(그림 자르기) · build_tiles.py(굴) · build_ui.py(틀 · 카드 · 로고) · clip.sh(클립보드 → art/raw)
test/             rules.js(판정) · sim.js(봇끼리 끝까지) · e2e.js(소켓)
```

판은 17칸 × 13칸. 시작 카드는 (4, 6), 목표는 (12, 4) · (12, 6) · (12, 8).
길이 이어졌는지는 `rules.js` 의 `reach()` 하나로 판정하고, 서버와 화면이 같은 답을 본다.
화면은 "지금 놓을 수 있는 자리"를 미리 비춰 주는 데만 쓰고, 맞고 틀리고는 서버가 정한다.

봇은 수를 하나씩 두어 보고 판이 어떻게 바뀌는지로 고른다 (`survey()` — 목표까지 몇 장 더 놓아야 하나,
앞머리가 몇 칸 남았나). 난쟁이는 그 수를 줄이려 하고 사보타주는 늘리려 한다.
봇끼리 붙이면 난쟁이가 열에 여섯 번쯤 이긴다.

## 그림

장면 · 얼굴 · 도구 · 질감은 Gemini 로 새로 그렸다. 원본 PNG 는 `art/raw/`(깃에 안 올림), 게임용은 `public/art/*.webp`.
`python3 tools/build_art.py` 가 자르고 바탕을 뺀다. 그림을 바꾸면 `app.js` · `index.html` · `cards.html` · `style.css` 의 `?v=` 를 올린다.
굴 조각(`tiles.webp`)은 `tools/build_tiles.py` 가 열린 변 조합마다 굽는다. 바깥은 투명하고 바위는 판 전체에 한 장으로 깔린다.
나무 틀 · 명패 · 카드 앞뒤 · 로고 · 갱도 배경 · 공유 썸네일은 `tools/build_ui.py` 가 굽는다 (build_art → build_tiles · build_ui 차례, numpy · scipy · Pillow · fontTools).
역할 카드는 난쟁이 일곱 · 사보타주 다섯 그림을 자리 번호로 나눠 쓴다 (`roleArt()`). 덮여 있는 동안은 같은 뒷면이라 새지 않는다.
얼굴은 `art/faces.webp` 한 장(다섯 칸 두 줄)이고 차례는 `game.js` 의 `FACES` 와 같다.

## 소리

합성음을 쓰지 않는다. `public/sound` 의 녹음([Kenney RPG Audio](https://kenney.nl/assets/rpg-audio), CC0)을 빠르기·세기를 흔들어 겹치고 굴속처럼 울린다.

## 시험

```bash
npm test
```

```bash
SABOTEUR_FAST=1 PORT=8899 node server.js &  PORT=8899 node test/e2e.js
```

```bash
node server.js
```

띄운 뒤 <http://localhost:8821/cards.html> 에서 카드 모양을 한눈에 볼 수 있다.

---

사보타주(Saboteur)는 Frederic Moyersoen 이 만들고 AMIGO 가 2004년에 펴낸 카드 게임이다.
이 저장소는 비상업 개인 프로젝트이고 수익이 없다.
