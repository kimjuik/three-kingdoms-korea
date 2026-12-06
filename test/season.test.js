import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, citiesOf, getCity, getOfficer, idleOfficers, servingOfficers } from '../src/engine/state.js';
import { CITIES } from '../src/data/cities.js';
import {
  seasonNotes, seaCrossing, winterPenalty, isWinter, isMonsoon, archerSeasonMul, MONSOON_MONTHS, TYPHOON_MONTHS,
} from '../src/engine/season.js';
import { supplyOf, supplyDist, supplyOrigin, supplyMul, supplyMorale, supplyLabel } from '../src/engine/supply.js';
import { choosePolicies, activePolicies } from '../src/engine/policy.js';
import { postTurn, CUT_OFF_DESERT } from '../src/engine/turn.js';
import { runCommand } from '../src/engine/commands.js';
import { planFaction } from '../src/engine/ai.js';

/** 달을 바꾼다. 국책은 그 달의 계절에 세워야 효력이 있으니 국책보다 먼저 부른다 */
const setMonth = (s, month) => { s.turn.month = month; return s; };

test('계절의 사정: 7월은 수확월이자 장마, 10~12월은 겨울, 8~9월은 태풍, 4월은 평범하다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 1 });
  const ids = (m) => seasonNotes({ ...s, turn: { ...s.turn, month: m } }).map((n) => n.id);
  assert.deepEqual(ids(4), []);
  assert.deepEqual(ids(7), ['harvest', 'monsoon']);
  assert.deepEqual(ids(6), ['monsoon']);
  assert.deepEqual(ids(8), ['typhoon']);
  assert.deepEqual(ids(11), ['winter']);
  assert.equal(isWinter(10), true);
  assert.equal(isWinter(9), false);
  assert.deepEqual(MONSOON_MONTHS, [6, 7]);
  assert.deepEqual(TYPHOON_MONTHS, [8, 9]);
  assert.equal(isMonsoon(6), true);
  for (const n of seasonNotes({ ...s, turn: { ...s.turn, month: 7 } })) assert.ok(n.text && n.desc && n.tone);
  assert.equal(archerSeasonMul(6), 0.8, '장마에는 활 시위가 늘어난다');
  assert.equal(archerSeasonMul(5), 1);
});

test('해로: 장마철에는 수군 없이 뜨지 못하고, 태풍철에는 풍랑이 크고, 수군·왜·수군 국책은 무사하다', () => {
  const s = setMonth(createGame({ scenarioId: 's645', faction: 'baekje', seed: 2 }), 7);
  assert.equal(seaCrossing(s, 'baekje', 6, false).ok, false);
  assert.match(seaCrossing(s, 'baekje', 6, false).reason, /장마/);
  assert.deepEqual(seaCrossing(s, 'baekje', 6, true), { ok: true, loss: 0, safe: true });
  assert.equal(seaCrossing(s, 'wa', 6, false).ok, true, '왜는 바다에 익숙하다');
  assert.equal(seaCrossing(s, 'baekje', 9, false).loss, 0.25, '태풍철 풍랑');
  assert.equal(seaCrossing(s, 'baekje', 4, false).loss, 0.1, '평소 풍랑');
  choosePolicies(s, 'baekje', ['sugun']);
  assert.equal(seaCrossing(s, 'baekje', 7, false).safe, true, '수군 국책');
});

test('해로 침공은 장마철에는 수군 장수가 없으면 명령 자체가 거절된다', () => {
  // 무진(백제 항구) → 탐라(재야 항구)는 해로다. 무진의 장수 목겸단·진사균·도침은 수군 특기가 없다
  const s = setMonth(createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 }), 6);
  assert.ok(CITIES.mujin.sea.includes('tamra'));
  const c = getCity(s, 'mujin');
  const noNavy = idleOfficers(s, 'mujin').find((o) => !o.traits.includes('navy'));
  assert.ok(noNavy, '무진에는 수군이 아닌 장수가 있다');
  assert.equal(idleOfficers(s, 'mujin').some((o) => o.traits.includes('navy')), false, '무진에는 수군 장수가 없다');
  const ctx = { cityId: 'mujin', officerIds: [noNavy.id], targetCityId: 'tamra', units: [{ officerId: noNavy.id, type: 'infantry', troops: 5000 }], provisions: 1000 };
  const r = runCommand(s, 'attack', ctx);
  assert.equal(r.ok, false);
  assert.match(r.reason, /장마/);
  assert.equal(c.troops, 8000, '병력은 그대로다');
  assert.equal(s.pending.battles.length, 0);
  // 수군 장수가 이끌면 뜰 수 있다: 가림의 수군 장수가 탐라로 간다
  const navy = idleOfficers(s, 'garim').find((o) => o.traits.includes('navy'));
  assert.ok(navy, '가림에는 수군 장수가 있다');
  const r2 = runCommand(s, 'attack', { cityId: 'garim', officerIds: [navy.id], targetCityId: 'tamra', units: [{ officerId: navy.id, type: 'infantry', troops: 5000 }], provisions: 1000 });
  assert.ok(r2.ok, r2.reason);
  assert.equal(s.pending.battles.length, 1);
  assert.equal(s.pending.battles[0].bySea, true);
});

test('겨울 원정: 10~12월에 남의 땅을 치는 원정군은 사기·이동·군량에서 불리하고, 산성 방비를 세운 고구려는 받지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 4 });
  assert.equal(winterPenalty(s, 5), null);
  assert.deepEqual(winterPenalty(setMonth(s, 11), 'tang', 11), { morale: -12, move: -1, prov: 1.3 });
  assert.deepEqual(winterPenalty(setMonth(s, 12), 'tang', 12), { morale: -12, move: -1, prov: 1.3 });
  const g = setMonth(createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 4 }), 11);
  assert.ok(winterPenalty(g, 'goguryeo', 11), '국책 없으면 고구려도 겨울 원정은 힘들다');
  choosePolicies(g, 'goguryeo', ['sansen']);
  assert.equal(winterPenalty(g, 'goguryeo', 11), null);
});

test('보급선: 수도 100, 멀수록 낮아 바닥 35, 해로는 육로보다 비싸다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 5 });
  assert.equal(supplyOrigin(s, 'tang'), 'yuju');
  const d = supplyDist(s, 'tang');
  assert.equal(d.yuju, 0);
  assert.equal(d.pyeongju, 1);
  assert.equal(d.yeongju, 2);
  assert.equal(supplyOf(s, 'yuju').level, 100);
  assert.equal(supplyOf(s, 'pyeongju').level, 100, '수도의 이웃은 100');
  assert.equal(supplyOf(s, 'yeongju').level, 88, '두 칸은 88');
  assert.equal(supplyOf(s, 'deungju').dist, 2, '등주는 유주→평주→… 가 아니라 제주→등주');
  assert.equal(supplyOf(s, 'yuju').cut, false);
  // 수도를 잃으면 군주가 있는 성이 보급원이 된다
  getCity(s, 'yuju').owner = 'goguryeo';
  const ruler = getOfficer(s, s.factions.tang.ruler);
  ruler.city = 'yeongju';
  assert.equal(supplyOrigin(s, 'tang'), 'yeongju');
  // 해로 보급: 왜는 바다가 곧 길이고 다른 나라는 두 배
  const w = createGame({ scenarioId: 's645', faction: 'wa', seed: 5 });
  const dw = supplyDist(w, 'wa');
  assert.equal(dw.tsukushi, 2, '왜: 아스카→나니와(육로)→쓰쿠시(해로 1)');
  const b = createGame({ scenarioId: 's645', faction: 'baekje', seed: 5 });
  const db = supplyDist(b, 'baekje');
  assert.equal(db.garim, 1, '사비→가림은 육로');
  // 백제가 탐라(바다로만 이어지는 섬)를 얻으면 보급은 가림에서 바다를 건넌다
  getCity(b, 'tamra').owner = 'baekje';
  assert.equal(supplyDist(b, 'baekje').tamra, 3, '가림(1) + 해로(2)');
  choosePolicies(b, 'baekje', ['sugun']); // 4월(여름)에 세운 국책은 같은 계절 안에서 바로 효력이 있다
  assert.equal(supplyDist(b, 'baekje').tamra, 2, '수군 국책을 세우면 해로 보급이 육로만큼 빨라진다');
  // 재야는 제 자리가 보급원
  const n = createGame({ scenarioId: 's645', faction: 'baekje', seed: 5 });
  assert.equal(supplyOf(n, 'malgal').cut, false);
  assert.equal(supplyOf(n, 'malgal').level, 100);
});

test('보급선이 끊긴 성은 매달 병사가 흩어지고 사기·치안이 떨어지며, 멀면 수입이 줄어든다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 6 });
  // 신라가 금성·우산만 남고 나머지는 백제 손에 있다 → 우산은 하슬라(바다길)를 잃고 고립된다
  for (const c of citiesOf(s, 'silla')) if (!['geumseong', 'usan'].includes(c.id)) c.owner = 'baekje';
  for (const o of Object.values(s.officers)) {
    if (o.status === 'active' && o.faction === 'silla' && o.city !== 'geumseong' && o.city !== 'usan') o.city = 'geumseong';
  }
  assert.equal(supplyOf(s, 'usan').cut, true);
  assert.equal(supplyOf(s, 'geumseong').cut, false);
  const u = getCity(s, 'usan');
  const troops = u.troops;
  const morale = u.morale;
  const order = u.order;
  const before = s.log.length;
  postTurn(s);
  assert.equal(u.troops, troops - Math.round(troops * CUT_OFF_DESERT), '병사 5%가 흩어진다');
  assert.equal(u.morale, morale - 8);
  // 치안은 매달 65 아래에서 1씩 저절로 회복한다
  assert.equal(u.order, order - 6 + 1);
  assert.ok(s.log.slice(before).some((l) => l.text.includes('우산') && l.text.includes('보급이 끊겨')), '사기에 남는다');
  assert.ok(s.log.slice(before).filter((l) => l.text.includes('보급이 끊겨')).every((l) => l.faction === 'silla'), '그 나라 안의 일이다');

  // 멀면 수입이 줄어든다: 당의 요동 원정은 깊이 들어갈수록 힘들다
  const t = createGame({ scenarioId: 's645', faction: 'tang', seed: 7 });
  getCity(t, 'yoosung').owner = 'tang';
  getCity(t, 'ansi').owner = 'tang';
  getCity(t, 'pyongyang').owner = 'tang';
  const far = supplyOf(t, 'pyongyang');
  // 평양까지는 등주에서 바다로 건너는 길(해로 두 칸)이 가장 짧다 — 645년 당 수군이 노린 바닷길이다
  assert.equal(far.dist, 4);
  assert.equal(far.level, 64, '수도에서 네 칸이면 수준 64');
  assert.ok(supplyMul(far) < 1, '수입과 훈련 효과가 줄어든다');
  assert.equal(supplyMorale(far), -9, '원정군 사기 -9');
  assert.equal(supplyMorale(supplyOf(t, 'yuju')), 0);
  assert.equal(supplyLabel({ cut: true }).name, '보급 끊김');
  assert.equal(supplyLabel(supplyOf(t, 'yuju')).name, '보급 원활');
  assert.equal(supplyLabel(far).name, '보급 느림');
  // 육로로만 깊이 들어가면 더 멀어진다: 국내성까지 가면 일곱 칸 넘게 걸린다
  getCity(t, 'gungnae').owner = 'tang';
  const deep = supplyOf(t, 'gungnae');
  assert.ok(deep.level <= 52 && deep.level >= 35, `국내성의 보급 수준 ${deep.level}`);
  assert.ok(['보급 느림', '보급 멀다'].includes(supplyLabel(deep).name));
});

test('컴퓨터는 보급이 끊긴 성에서 원정을 일으키지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 8 });
  // 신라가 금성·우산만 남긴다
  for (const c of citiesOf(s, 'silla')) if (!['geumseong', 'usan'].includes(c.id)) c.owner = 'baekje';
  for (const o of Object.values(s.officers)) {
    if (o.status === 'active' && o.faction === 'silla' && o.city !== 'geumseong' && o.city !== 'usan') o.city = 'geumseong';
  }
  const u = getCity(s, 'usan');
  u.troops = 90000;
  u.training = 100;
  u.morale = 100;
  const from = planFaction(s, 'silla').filter((a) => a.cityId === 'usan' && a.cmdId === 'attack');
  assert.equal(from.length, 0, '고립된 성은 원정을 일으키지 않는다');
});

test('훈련과 징병은 보급이 원활한 성에서 더 효과가 크다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 9 });
  getCity(s, 'yoosung').owner = 'tang';
  getCity(s, 'ansi').owner = 'tang';
  const home = getCity(s, 'yeongju');
  const far = getCity(s, 'ansi');
  const oh = servingOfficers(s, 'yeongju').find((o) => !o.acted);
  // 같은 장수가 두 성에서 훈련한다고 치고 비교한다
  const train = (cityId, o) => {
    const c = getCity(s, cityId);
    const before = c.training;
    const r = runCommand(s, 'train', { cityId, officerIds: [o.id] });
    assert.ok(r.ok, r.reason);
    return c.training - before;
  };
  const g1 = train('yeongju', oh);
  oh.acted = false;
  oh.city = 'ansi';
  const g2 = train('ansi', oh);
  assert.ok(g2 < g1, `보급이 먼 성의 훈련 효과가 작다 ${g2} < ${g1}`);
});

test('턴이 지나 새 계절이 되면 지난 계절 국책이 끝난다 (계절과 국책의 연결)', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 10 });
  s.turn.month = 6;
  choosePolicies(s, 'baekje', ['nongbon']);
  assert.equal(activePolicies(s, 'baekje').length, 1);
  // 다른 나라의 움직임 없이 달만 넘긴다
  for (const o of Object.values(s.officers)) o.acted = false;
  s.pending.stage = 'idle';
  postTurn(s);
  assert.equal(s.turn.month, 7);
  assert.deepEqual(activePolicies(s, 'baekje'), []);
  assert.equal(s.policy.baekje.open, true, '가을이 시작되었으니 국책을 고르라고 알린다');
});
