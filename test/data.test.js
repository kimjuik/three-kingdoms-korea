import test from 'node:test';
import assert from 'node:assert/strict';
import { CITY_DEFS, CITY_IDS, CITIES, project, MAP_W, MAP_H } from '../src/data/cities.js';
import { ROUTES, SEA_ROUTES } from '../src/data/routes.js';
import { OFFICER_DEFS, OFFICER_TAGS, SUCCESSION, HIDDEN_OFFICERS } from '../src/data/officers.js';
import { FACTIONS, FACTION_IDS } from '../src/data/factions.js';
import { RANKS, DYE, DRESS_LORE, BONES } from '../src/data/ranks.js';
import { ITEMS, INITIAL_ITEMS } from '../src/data/items.js';
import { TROOP_TYPES, TYPE_MATCHUP, TRAITS, TERRAIN } from '../src/data/constants.js';
import { isLand, LAND } from '../src/data/geo.js';
import { SCENARIOS } from '../src/data/scenarios.js';
import { buildSettlements, SETTLEMENT_KINDS, landAt, nearestCity } from '../src/data/settlements.js';

test('도시 id가 유일하고 모두 육지 위에 있다', () => {
  const ids = CITY_DEFS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, '도시 id 중복');
  assert.ok(ids.length >= 34);
  for (const def of CITY_DEFS) {
    assert.ok(FACTIONS[def.owner], `${def.id} 소속 세력`);
    assert.ok(isLand(def.lon, def.lat), `${def.id}(${def.name}) 실제 위치가 육지`);
    const { x, y } = CITIES[def.id];
    const lon = x / 62.5 + 115.5;
    const lat = 45 - y / (1000 / 12.2);
    assert.ok(isLand(lon, lat), `${def.id}(${def.name}) 표시 위치가 육지`);
    assert.ok(x >= 0 && x <= MAP_W && y >= 0 && y <= MAP_H, `${def.id} 지도 범위 안`);
    for (const k of ['pop', 'troops', 'agri', 'trade', 'defense', 'order', 'training', 'morale', 'gold', 'food']) {
      assert.ok(Number.isFinite(def.base[k]) && def.base[k] >= 0, `${def.id}.base.${k}`);
    }
  }
});

test('국경과 해로가 서로 대칭이고 항구 조건을 지킨다', () => {
  for (const [a, b] of ROUTES) {
    assert.ok(CITIES[a].adjacent.includes(b) && CITIES[b].adjacent.includes(a), `${a}-${b} 대칭`);
    assert.notEqual(a, b);
  }
  for (const [a, b] of SEA_ROUTES) {
    assert.ok(CITIES[a].def.port && CITIES[b].def.port, `해로 ${a}-${b} 양쪽이 항구`);
    assert.ok(CITIES[a].sea.includes(b) && CITIES[b].sea.includes(a));
  }
});

test('모든 도시가 국경·해로망으로 이어져 있다', () => {
  const start = CITY_DEFS[0].id;
  const seen = new Set([start]);
  const q = [start];
  while (q.length) {
    const cur = q.shift();
    for (const n of [...CITIES[cur].adjacent, ...CITIES[cur].sea]) if (!seen.has(n)) { seen.add(n); q.push(n); }
  }
  assert.equal(seen.size, CITY_DEFS.length);
});

test('요구된 지명이 모두 들어 있다: 울릉도·독도, 대가야, 왜의 도시', () => {
  const names = Object.values(CITIES).map((c) => c.def.name).join(' ');
  assert.match(names, /우산/);
  assert.ok(LAND.some((l) => l.id === 'dokdo' && l.name === '독도'));
  assert.match(names, /대가야/);
  for (const n of ['아스카', '나니와', '기이', '쓰쿠시']) assert.match(names, new RegExp(n));
  assert.equal(CITIES.usan.def.owner, 'silla');
  assert.equal(CITIES.daegaya.def.owner, 'silla');
  for (const id of ['asuka', 'naniwa', 'kii', 'tsukushi']) assert.equal(CITIES[id].def.owner, 'wa');
});

test('세력 id가 유일하고 색이 서로 다르다', () => {
  const colors = new Set();
  for (const f of FACTION_IDS) {
    assert.ok(FACTIONS[f].capital && CITIES[FACTIONS[f].capital], `${f} 수도`);
    assert.ok(FACTIONS[f].trait && FACTIONS[f].trait.desc, `${f} 특성`);
    assert.ok(FACTIONS[f].bonus && Object.keys(FACTIONS[f].bonus).length, `${f} 보너스`);
    colors.add(FACTIONS[f].color.toLowerCase());
  }
  assert.equal(colors.size, FACTION_IDS.length, '세력 색이 겹치지 않는다');
});

test('장수 id가 유일하고 태그·계승 순서가 실제 장수를 가리킨다', () => {
  const ids = OFFICER_DEFS.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 140);
  for (const o of OFFICER_DEFS) {
    assert.ok(CITIES[o.city], `${o.id} 도시`);
    assert.ok(o.birth < o.death, `${o.id} 생몰`);
    for (const k of ['lead', 'war', 'int', 'pol', 'cha']) assert.ok(o[k] >= 1 && o[k] <= 100, `${o.id}.${k}`);
    for (const t of o.traits) assert.ok(TRAITS[t], `${o.id} 특기 ${t}`);
  }
  for (const [id, tag] of Object.entries(OFFICER_TAGS)) {
    assert.ok(OFFICER_DEFS.some((o) => o.id === id), `태그 ${id}`);
    if (tag.rank != null) assert.ok(RANKS[OFFICER_DEFS.find((o) => o.id === id).faction]?.[tag.rank], `${id} 관등 ${tag.rank}`);
    if (tag.bone) assert.ok(BONES[tag.bone], `${id} 골품`);
  }
  for (const [fid, list] of Object.entries(SUCCESSION)) {
    assert.ok(list.length >= 2, `${fid} 계승 순서`);
    for (const id of list) assert.ok(ids.includes(id) && OFFICER_DEFS.find((o) => o.id === id).faction === fid, `${fid} 계승 ${id}`);
  }
  for (const id of HIDDEN_OFFICERS) assert.ok(ids.includes(id));
});

test('실존 인물과 가공 인물이 구분되고, 왜의 주요 인물이 들어 있다', () => {
  const real = OFFICER_DEFS.filter((o) => !o.fiction);
  assert.ok(real.length >= 80, `실존 인물 ${real.length}명`);
  assert.ok(OFFICER_DEFS.some((o) => o.fiction), '가공 인물은 fiction으로 표시');
  assert.ok(OFFICER_DEFS.filter((o) => o.fiction).every((o) => o.lore), '가공 인물에게도 설명이 있다');
  for (const id of ['kogyoku', 'nakanooe', 'fujiwara_kamatari', 'abe_hirabu', 'kamitsukenu_wakako', 'echi_takitsu']) {
    const o = OFFICER_DEFS.find((x) => x.id === id);
    assert.ok(o && o.faction === 'wa' && !o.fiction, id);
  }
  for (const id of ['kim_yusin', 'kim_seohyeon']) assert.equal(OFFICER_TAGS[id].origin, '대가야 왕실 후예');
});

test('관등표: 세력마다 군주가 앞에 있고 옷 색이 유효하다', () => {
  for (const [fid, list] of Object.entries(RANKS)) {
    assert.ok(list.length >= 4, fid);
    assert.equal(list[0].slots, 0);
    assert.ok(list[list.length - 1].slots === 0, `${fid} 말단은 정원 없음`);
    assert.ok(DRESS_LORE[fid] && DRESS_LORE[fid].text.length > 60, `${fid} 복식 설명`);
    for (const r of list) {
      assert.ok(r.name && r.hanja && r.dress && r.dress.crown, `${fid} ${r.id}`);
      assert.ok(Object.values(DYE).some((d) => d.hex === r.dress.robe || /^#/.test(r.dress.robe)), `${fid} ${r.id} robe`);
      assert.ok(r.cmd >= 0);
    }
    for (let i = 1; i < list.length; i++) assert.ok(list[i].cmd <= list[i - 1].cmd, `${fid} ${list[i].name} 지휘 한도는 아래로 갈수록 줄어든다`);
  }
  // 사료를 따른 옷 색 검증
  const byName = (fid, name) => RANKS[fid].find((r) => r.name === name);
  assert.equal(byName('baekje', '좌평').dress.robe, DYE.ja.hex, '백제 좌평은 자색');
  assert.equal(byName('baekje', '장덕').dress.robe, DYE.bi.hex, '백제 장덕은 비색');
  assert.equal(byName('baekje', '고덕').dress.robe, DYE.cheong.hex, '백제 고덕은 청색');
  assert.equal(byName('baekje', '좌평').dress.crown, 'eunhwa', '6품 이상은 은화관');
  assert.equal(byName('silla', '대아찬').dress.robe, DYE.ja.hex, '신라 5등까지 자색');
  assert.equal(byName('silla', '아찬').dress.robe, DYE.bi.hex, '신라 6등부터 비색');
  assert.equal(byName('silla', '대사').dress.robe, DYE.cheong.hex, '신라 10등부터 청색');
  assert.equal(byName('silla', '대오').dress.robe, DYE.hwang.hex, '신라 13등부터 황색');
  assert.equal(byName('goguryeo', '왕').dress.crown, 'baengnak', '고구려 왕은 백라관');
  assert.equal(byName('goguryeo', '소형').dress.crown, 'gangra', '고구려 하위 관등은 강라관');
  assert.equal(byName('goguryeo', '소형').dress.feather, 2, '강라관에 조우 둘');
  assert.equal(byName('tang', '상서·대총관').dress.robe, DYE.ja.hex, '당 삼품 이상 자색');
  assert.equal(byName('tang', '시랑·장군').dress.robe, DYE.bi.hex, '당 사~오품 비색');
  assert.equal(byName('tang', '낭중·장사').dress.robe, DYE.nogok.hex, '당 육~칠품 녹색');
  assert.equal(byName('tang', '교위·참군').dress.robe, DYE.cheong.hex, '당 팔~구품 청색');
  assert.equal(byName('wa', '대덕').dress.robe, DYE.ja.hex, '왜 대덕은 자색');
  assert.equal(byName('wa', '대인').dress.robe, DYE.cheong.hex, '왜 대인은 청색');
});

test('특수 병과가 다섯 나라에 하나씩 있고 상성표가 완전하다', () => {
  const elites = Object.values(TROOP_TYPES).filter((t) => t.elite);
  assert.deepEqual(elites.map((t) => t.elite).sort(), [...FACTION_IDS].sort());
  assert.deepEqual(elites.map((t) => t.id).sort(), ['gaema', 'hwarang', 'hyeongab', 'musha', 'saulabi']);
  for (const a of Object.keys(TYPE_MATCHUP)) for (const d of Object.keys(TROOP_TYPES)) {
    const v = TYPE_MATCHUP[a][d];
    assert.ok(Number.isFinite(v) && v > 0 && v < 2, `${a}→${d}`);
  }
  assert.ok(TYPE_MATCHUP.archer.gaema < 0.7, '개마무사는 화살에 강하다');
  assert.ok(TYPE_MATCHUP.spear.cavalry > TYPE_MATCHUP.infantry.cavalry, '창병은 기병에 강하다');
  for (const t of Object.values(TERRAIN)) assert.ok(t.move >= 1 && t.def >= 0.5);
});

test('보물 id가 유일하고 효과가 유효하다', () => {
  const ids = Object.keys(ITEMS);
  assert.equal(new Set(ids).size, ids.length);
  for (const it of Object.values(ITEMS)) {
    for (const [k, v] of Object.entries(it.effect)) {
      if (k === 'trait') assert.ok(TRAITS[v], `${it.id} 특기`);
      else assert.ok(['lead', 'war', 'int', 'pol', 'cha'].includes(k), `${it.id}.${k}`);
    }
  }
  for (const [o, list] of Object.entries(INITIAL_ITEMS)) {
    assert.ok(OFFICER_DEFS.some((x) => x.id === o));
    for (const it of list) assert.ok(ITEMS[it], `${o}의 ${it}`);
  }
});

test('시나리오가 두 개이고 관계·전쟁·동맹이 실제 세력을 가리킨다', () => {
  assert.equal(SCENARIOS.length, 2);
  for (const sc of SCENARIOS) {
    for (const [a, b, v] of sc.relations) assert.ok(FACTIONS[a] && FACTIONS[b] && Number(v) >= 0 && Number(v) <= 100);
    for (const [a, b] of sc.wars) assert.ok(FACTIONS[a] && FACTIONS[b]);
    for (const [a, b] of sc.alliances) assert.ok(FACTIONS[a] && FACTIONS[b]);
    for (const [id, owner] of Object.entries(sc.owners)) assert.ok(CITIES[id] && FACTIONS[owner]);
  }
  const s660 = SCENARIOS.find((s) => s.id === 's660');
  assert.ok(s660.alliances.some(([a, b]) => (a === 'wa' && b === 'baekje') || (a === 'baekje' && b === 'wa')), '660년 왜·백제 동맹');
  assert.equal(s660.year, 660);
});

test('투영 함수가 지도 범위를 벗어나지 않는다', () => {
  const p = project(135.82, 34.48);
  assert.ok(p.x > 1200 && p.x < MAP_W && p.y > 800 && p.y < MAP_H);
});

test('도시 사이의 작은 정거장은 육지 위에 서로 겹치지 않게 정해진 자리에 놓인다', () => {
  const list = buildSettlements();
  assert.deepEqual(buildSettlements(), list, '진행과 무관하게 매번 같은 자리');
  assert.ok(list.length >= 60 && list.length <= 180, `개수가 적당해야 한다: ${list.length}`);
  const kinds = Object.keys(SETTLEMENT_KINDS);
  // 그림 속 둥근 대지의 반지름 (지도 위 크기의 42%)
  const r = (s) => SETTLEMENT_KINDS[/** @type {any} */ (s.kind)].size * 0.42;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    assert.ok(kinds.includes(s.kind), `모르는 종류: ${s.kind}`);
    assert.equal(landAt(s.x, s.y), true, `${s.kind}(${s.x},${s.y})는 육지 위`);
    assert.equal(s.near, nearestCity(s.x, s.y), '가장 가까운 성이 적혀 있다');
    for (const id of CITY_IDS) {
      assert.ok(Math.hypot(CITIES[id].x - s.x, CITIES[id].y - s.y) >= 34 + r(s) - 0.2, `${s.kind}(${s.x},${s.y})가 ${id} 성 미니어처와 겹친다`);
    }
    for (let j = 0; j < i; j++) {
      const o = list[j];
      assert.ok(Math.hypot(o.x - s.x, o.y - s.y) >= r(o) + r(s) + 3 - 0.2, `${o.kind}와 ${s.kind}이(가) 겹친다`);
    }
  }
  for (const k of kinds) assert.ok(list.some((s) => s.kind === k), `${k}이(가) 한 번도 놓이지 않았다`);
  // 가까운 성마다 주변에 사람 사는 틈이 있다 (성이 다닥다닥한 곳은 무리 바깥에라도)
  const served = new Set(list.map((s) => s.near));
  assert.ok(served.size >= 30, `정거장 주변의 성이 너무 적다: ${served.size}`);
  // 피할 곳을 알려 주면 그 주변에는 두지 않는다
  const t = list[0];
  const avoided = buildSettlements({ avoid: [{ x: t.x, y: t.y, r: 300 }] });
  assert.ok(avoided.every((s) => Math.hypot(s.x - t.x, s.y - t.y) > 300), '피할 곳 안에 놓였다');
});
