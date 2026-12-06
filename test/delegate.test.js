import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, citiesOf, idleOfficers, servingOfficers, getCity, getOfficer, officersOfFaction, CITIES } from '../src/engine/state.js';
import { giveOrder, ordersOf } from '../src/engine/orders.js';
import { DELEGATE_POLICIES, DELEGATE_IDS, setDelegate, delegatePolicy, ensureGovernor, runDelegates } from '../src/engine/delegate.js';
import { COMMANDS } from '../src/engine/commands.js';
import { endTurn, stepTurn } from '../src/engine/turn.js';
import { autoResolve, finishBattle } from '../src/engine/war.js';

const ko = (n) => Math.round(n).toLocaleString('ko-KR');
const borderCityOf = (s, fid) => citiesOf(s, fid).find((c) => CITIES[c.id].adjacent.some((id) => s.cities[id].owner !== fid));

test('위임 방침은 아군 성에만 정할 수 있고, 직접 지휘로 되돌린다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  assert.deepEqual(DELEGATE_IDS, ['off', 'develop', 'military', 'balanced']);
  assert.equal(delegatePolicy(s, 'saebi').id, 'off', '처음에는 모든 성을 직접 지휘한다');
  assert.equal(setDelegate(s, 'saebi', 'military').ok, true);
  assert.equal(getCity(s, 'saebi').delegate, 'military');
  assert.equal(delegatePolicy(s, 'saebi').name, '군사 우선');
  assert.match(setDelegate(s, 'saebi', 'military').msgs[0], /사비.*군사 우선/);
  assert.equal(setDelegate(s, 'saebi', 'nope').ok, false);
  assert.equal(setDelegate(s, 'nowhere', 'balanced').ok, false);
  assert.equal(setDelegate(s, 'geumseong', 'balanced').ok, false, '남의 성은 맡길 수 없다');
  assert.equal(setDelegate(s, 'saebi', 'off').ok, true);
  assert.equal(getCity(s, 'saebi').delegate, undefined);
  assert.equal(delegatePolicy(s, 'saebi').id, 'off');
  assert.deepEqual(DELEGATE_POLICIES.develop.name, '내정 우선');
});

test('위임된 성의 태수는 남는 장수로 일을 마치고, 전쟁을 일으키거나 병력을 내보내지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 11 });
  for (const c of citiesOf(s, 'baekje')) setDelegate(s, c.id, 'balanced');
  const border = borderCityOf(s, 'baekje');
  const troops = border.troops;
  const before = idleOfficers(s, 'saebi').length;
  assert.ok(before >= 2);
  const results = runDelegates(s);
  assert.equal(results.length, 1, '위임 보고는 한 장이다');
  assert.equal(results[0].cmdId, 'delegate');
  assert.equal(results[0].luck, null, '위임된 일에는 행운이 따르지 않는다');
  assert.match(results[0].msgs[0], /위임한 7개 성의 태수가 \d+건의 일을 마쳤습니다/);
  assert.ok(results[0].msgs.slice(1).every((m) => m.startsWith('(')), '부연은 괄호로 시작한다');
  const names = Object.values(COMMANDS).map((c) => c.name).join('|');
  assert.match(results[0].msgs[1], new RegExp(`^\\((${names}) \\d+( · (${names}) \\d+)*\\)$`), results[0].msgs[1]);
  assert.ok(Object.values(results[0].counts).reduce((a, b) => a + b, 0) >= 5, '적어도 다섯 건은 한다');
  // 성 안의 일만 한다
  assert.equal(s.pending.battles.length, 0, '태수는 전쟁을 일으키지 않는다');
  assert.ok(border.troops >= troops, '태수는 병력을 내보내지 않는다');
  assert.equal(s.pending.orders.length, 0, '위임은 접수 목록을 쓰지 않는다');
  for (const c of citiesOf(s, 'baekje')) {
    assert.equal(idleOfficers(s, c.id).length, 0, `${c.id}: 남는 장수를 모두 썼다`);
  }
  assert.ok(s.log.some((l) => l.text.includes('위임한 7개 성의 태수가') && l.faction === 'baekje'), '보고는 사기에 남는다');
  assert.deepEqual(validateState(s), []);
});

test('사람이 직접 내린 명령의 장수는 태수가 건드리지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 12 });
  setDelegate(s, 'saebi', 'balanced');
  const [a, b] = idleOfficers(s, 'saebi');
  assert.ok(giveOrder(s, 'farm', { cityId: 'saebi', officerIds: [a.id] }).ok);
  const results = runDelegates(s);
  assert.ok(results.length === 1);
  assert.equal(ordersOf(s, 'saebi').length, 1, '접수된 명령은 그대로 남는다');
  assert.equal(ordersOf(s, 'saebi')[0].ctx.officerIds[0], a.id);
  assert.equal(getOfficer(s, b.id).acted, true, '나머지 장수는 태수가 썼다');
  assert.equal(getCity(s, 'saebi').agri >= 0, true);
});

test('직접 지휘인 성에서는 태수가 움직이지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 13 });
  const n = s.log.length;
  assert.deepEqual(runDelegates(s), []);
  assert.equal(s.log.length, n);
  setDelegate(s, 'saebi', 'off');
  assert.deepEqual(runDelegates(s), []);
});

test('태수 자리가 비었으면 정치가 가장 높은 장수를 앉힌다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 14 });
  const c = getCity(s, 'saebi');
  c.governor = 'uija_officer';
  const gov = ensureGovernor(s, c);
  const top = servingOfficers(s, 'saebi').slice().sort((a, b) => b.pol - a.pol)[0];
  assert.equal(gov?.id, top.id);
  assert.equal(c.governor, top.id);
  // 성을 떠난 태수도 새로 고른다
  const away = servingOfficers(s, 'saebi')[0];
  away.city = 'ungjin';
  const gov2 = ensureGovernor(s, c);
  assert.notEqual(gov2?.id, away.id);
  assert.equal(getOfficer(s, c.governor).city, 'saebi');
});

test('방침에 따라 성의 모습이 달라진다: 군사 우선은 병력·훈련, 내정 우선은 농업·상업·치안', () => {
  // 여러 시드로 한 달씩 여러 번 돌려 평균을 본다 (난수 소모 순서가 방침마다 다르다)
  const run = (policy, seed) => {
    const s = createGame({ scenarioId: 's645', faction: 'baekje', seed });
    for (const c of citiesOf(s, 'baekje')) setDelegate(s, c.id, policy);
    const cs = citiesOf(s, 'baekje');
    const t0 = cs.reduce((a, c) => a + c.troops, 0);
    for (let m = 0; m < 6; m++) {
      for (const c of cs) c.gold = Math.max(c.gold, 2500);
      runDelegates(s);
      for (const o of officersOfFaction(s, 'baekje')) o.acted = false;
    }
    return {
      troops: cs.reduce((a, c) => a + c.troops, 0) - t0,
      training: cs.reduce((a, c) => a + c.training, 0) / cs.length,
      develop: cs.reduce((a, c) => a + c.agri + c.trade, 0) / 2,
      order: cs.reduce((a, c) => a + c.order, 0) / cs.length,
    };
  };
  const avg = (policy) => {
    const rs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => run(policy, seed));
    const m = {};
    for (const k of Object.keys(rs[0])) m[k] = rs.reduce((a, r) => a + r[k], 0) / rs.length;
    return m;
  };
  const mil = avg('military');
  const dev = avg('develop');
  assert.ok(mil.troops > dev.troops + 1500, `군사 우선이 병력을 더 모은다: ${ko(mil.troops)} > ${ko(dev.troops)}`);
  assert.ok(mil.training > dev.training, `군사 우선이 훈련이 높다: ${mil.training.toFixed(1)} > ${dev.training.toFixed(1)}`);
  // 군사 우선인 성에서는 남는 장수가 농업·상업을 하지 않는다
  const s2 = createGame({ scenarioId: 's645', faction: 'baekje', seed: 21 });
  for (const c of citiesOf(s2, 'baekje')) setDelegate(s2, c.id, 'military');
  for (let m = 0; m < 3; m++) {
    runDelegates(s2);
    for (const o of officersOfFaction(s2, 'baekje')) o.acted = false;
  }
  const farmLog = s2.log.filter((l) => l.faction === 'baekje' && /농업|상업을\(를\) 개발/.test(l.text));
  assert.equal(farmLog.length, 0, `군사 우선인데 내정 개발을 했다: ${farmLog.map((l) => l.text).join(' / ')}`);
  assert.ok(dev.develop > mil.develop + 40, `내정 우선이 농업·상업이 높다: ${dev.develop.toFixed(0)} > ${mil.develop.toFixed(0)}`);
  assert.ok(dev.order >= mil.order, `내정 우선이 치안이 낮지 않다: ${dev.order.toFixed(1)} >= ${mil.order.toFixed(1)}`);
});

test('턴 종료에 접수된 명령 다음에 위임 보고가 결과로 남는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 15 });
  setDelegate(s, 'ungjin', 'develop');
  const a = idleOfficers(s, 'saebi')[0];
  assert.ok(giveOrder(s, 'patrol', { cityId: 'saebi', officerIds: [a.id] }).ok);
  const et = endTurn(s);
  assert.ok(et.ok, et.reason);
  assert.deepEqual(s.pending.results.map((r) => r.cmdId), ['patrol', 'delegate'], '사람의 명령이 먼저, 위임 보고가 뒤');
  assert.equal(s.pending.stage, 'ai');
  let guard = 0;
  let res;
  do {
    res = stepTurn(s);
    // 사람 앞에 놓인 전투와 결정은 이 테스트가 보는 것이 아니니 기계적으로 치운다
    if (res.type === 'battle') {
      autoResolve(s, res.battle);
      finishBattle(s, res.battle);
      continue;
    }
    if (res.type === 'decision') { s.pending.decisions.shift(); continue; }
    assert.ok(++guard < 3000, '턴이 끝나지 않는다');
  } while (res.type !== 'done');
  assert.equal(getCity(s, 'ungjin').delegate, 'develop', '한 달이 지나도 위임은 유지된다');
  assert.equal(delegatePolicy(s, 'ungjin').id, 'develop');
  assert.deepEqual(validateState(s), []);
});
