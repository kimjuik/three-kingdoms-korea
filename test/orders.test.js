import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, validateState, citiesOf, idleOfficers, servingOfficers, getCity, getOfficer, allied, atWar,
  relation, troopCap, roninInCity,
} from '../src/engine/state.js';
import { COMMANDS, runCommand, maxRecruit, applyEffect, beingRecruited, luckText } from '../src/engine/commands.js';
import {
  giveOrder, cancelOrder, resolveOrders, ordersOf, orderOfOfficer, describeOrder, takeResults, ORDER_LUCK_RATE,
} from '../src/engine/orders.js';
import { endTurn, stepTurn } from '../src/engine/turn.js';
import { CITIES } from '../src/data/cities.js';
import { hydrate } from '../src/engine/save.js';

const best = (s, cityId, key) => idleOfficers(s, cityId).slice().sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0))[0];
const plain = (s) => hydrate(JSON.parse(JSON.stringify(s)));

test('한 달 짜리 명령은 접수만 되고, 턴 종료에 비로소 효과가 나타난다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const c = getCity(s, 'saebi');
  const [o1, o2, o3] = idleOfficers(s, 'saebi');
  const before = { agri: c.agri, troops: c.troops, gold: c.gold, training: c.training, exp: o1.exp };

  let r = giveOrder(s, 'farm', { cityId: 'saebi', officerIds: [o1.id] });
  assert.ok(r.ok, r.reason);
  assert.equal(r.data.ordered, true);
  assert.match(r.msgs[0], /턴 종료 때 결과가 나옵니다/);
  assert.equal(c.agri, before.agri, '접수한 때에는 농업치가 그대로다');
  assert.equal(o1.acted, true, '장수의 이번 달 행동은 묶인다');
  assert.equal(o1.exp, before.exp, '경험은 일을 마쳐야 얻는다');
  assert.equal(orderOfOfficer(s, o1.id)?.cmdId, 'farm');
  assert.equal(ordersOf(s, 'saebi').length, 1);
  assert.equal(giveOrder(s, 'train', { cityId: 'saebi', officerIds: [o1.id] }).ok, false, '명령을 받은 장수에게 다시 명할 수 없다');

  r = giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [o2.id], amount: 1000 });
  assert.ok(r.ok, r.reason);
  assert.equal(c.troops, before.troops, '징집한 병사는 턴 종료에 들어온다');
  assert.ok(c.gold < before.gold, '징병비는 접수 때 걷는다');
  assert.deepEqual(describeOrder(s, ordersOf(s, 'saebi')[1]), { name: '징병', detail: '1,000명', officer: o2 });

  r = giveOrder(s, 'train', { cityId: 'saebi', officerIds: [o3.id] });
  assert.ok(r.ok, r.reason);
  assert.equal(c.training, before.training, '훈련 결과도 턴 종료에 반영된다');
  assert.equal(giveOrder(s, 'farm', { cityId: 'saebi', officerIds: [o1.id] }).reason.includes('행동했'), true);
  assert.deepEqual(validateState(s), []);

  const et = endTurn(s);
  assert.ok(et.ok, et.reason);
  assert.ok(c.agri > before.agri, '턴 종료에 농업이 반영된다');
  assert.equal(c.troops, before.troops + 1000, '턴 종료에 병사가 들어온다');
  assert.ok(c.training >= before.training, '턴 종료에 훈련이 반영된다');
  assert.equal(s.pending.orders.length, 0);
  assert.deepEqual(s.pending.results.map((x) => x.cmdId), ['farm', 'levy', 'train'], '접수한 차례로 결과가 남는다');
  assert.ok(s.pending.results.every((x) => x.cityId === 'saebi' && x.year === 645 && x.month === 4 && x.msgs.length >= 1 && x.luck === null || x.luck?.title));
  assert.ok(s.pending.results.every((x) => !x.msgs.some((m) => m.includes('턴 종료 때 결과'))), '결과에는 접수 말이 섞이지 않는다');
  // 결과는 사기에도 남는다
  assert.ok(s.log.some((l) => l.text.includes('농업치가') && l.faction === 'baekje'));
  assert.deepEqual(takeResults(s).length, 3);
  assert.equal(takeResults(s).length, 0, '보여 준 결과는 비운다');
  assert.deepEqual(validateState(s), []);
});

test('턴을 끝까지 돌리면 새 달에 장수의 행동이 돌아온다', () => {
  const s = createGame({ scenarioId: 's645', observer: true, seed: 5 });
  const c = citiesOf(s, 'baekje')[0];
  const o = idleOfficers(s, c.id)[0];
  const trade = c.trade;
  assert.ok(giveOrder(s, 'trade', { cityId: c.id, officerIds: [o.id] }).ok);
  const r = endTurn(s);
  assert.ok(r.ok, r.reason);
  assert.ok(c.trade > trade, '컴퓨터가 움직이기 전에 사람의 명령이 먼저 실행된다');
  let guard = 0;
  let res;
  do {
    res = stepTurn(s);
    assert.ok(++guard < 3000, '턴이 끝나지 않는다');
    assert.ok(!['battle', 'decision'].includes(res.type), `관전자인데 사람의 입력을 기다린다: ${res.type}`);
    assert.deepEqual(validateState(s), []);
  } while (res.type !== 'done');
  assert.equal(s.pending.orders.length, 0);
  assert.equal(s.pending.results.length, 1);
  assert.equal(s.pending.results[0].month, 4, '결과에는 명령을 수행한 달이 적힌다');
  assert.equal(s.turn.month, 5);
  assert.equal(o.acted, false, '새 달에는 다시 명령을 받을 수 있다');
});

test('전쟁·임명·포상·하사는 접수하지 않고 바로 실행된다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  for (const id of ['attack', 'govern', 'reward', 'give', 'appoint', 'council']) {
    assert.equal(COMMANDS[id].deferred, undefined, `${id}은(는) 바로 실행된다`);
  }
  for (const id of ['farm', 'trade', 'repair', 'patrol', 'levy', 'train', 'search', 'recruit', 'scheme', 'spy', 'diplomacy', 'market', 'move']) {
    assert.equal(COMMANDS[id].deferred, true, `${id}은(는) 한 달 짜리 명령이다`);
    assert.ok(COMMANDS[id].luck, `${id}에는 행운의 말이 있다`);
  }
  // 컴퓨터와 테스트가 쓰는 즉시 경로는 그대로 바로 실행된다 — 이동·수송도 접수 없이 바로 옮긴다
  const c = getCity(s, 'saebi');
  const u = getCity(s, 'ungjin');
  const fresh = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const o = idleOfficers(s, 'saebi')[0];
  assert.ok(runCommand(s, 'move', { cityId: 'saebi', officerIds: [o.id], targetCityId: 'ungjin', amount: 500 }).ok);
  assert.equal(u.troops, getCity(fresh, 'ungjin').troops + 500);
  assert.equal(c.troops, getCity(fresh, 'saebi').troops - 500);
  assert.equal(o.city, 'ungjin');
  const o2 = idleOfficers(s, 'saebi')[0];
  const agri = c.agri;
  assert.ok(runCommand(s, 'farm', { cityId: 'saebi', officerIds: [o2.id] }).ok);
  assert.ok(c.agri > agri);
  assert.equal(s.pending.orders.length, 0);
});

test('이동·수송은 접수되고 턴 종료에 도착한다 — 접수한 때에는 출발 성에서만 빠지고 목적지는 그대로다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const c = getCity(s, 'saebi');
  const u = getCity(s, 'ungjin');
  const o = idleOfficers(s, 'saebi')[0];
  const from = { troops: c.troops, gold: c.gold, food: c.food };
  const to = { troops: u.troops, gold: u.gold, food: u.food, training: u.training };
  const ctx = { cityId: 'saebi', officerIds: [o.id], targetCityId: 'ungjin', amount: 500, amount2: 100, amount3: 300 };
  const r = giveOrder(s, 'move', ctx);
  assert.ok(r.ok, r.reason);
  assert.equal(r.data.ordered, true);
  assert.equal(c.troops, from.troops - 500, '병력은 접수한 때에 출발 성에서 싣는다');
  assert.equal(c.gold, from.gold - 100);
  assert.equal(c.food, from.food - 300);
  assert.deepEqual({ troops: u.troops, gold: u.gold, food: u.food, training: u.training }, to, '목적지는 턴 종료까지 그대로다');
  assert.equal(o.city, 'saebi', '장수도 턴 종료까지 출발 성에 있다');
  assert.equal(o.acted, true);
  assert.equal(idleOfficers(s, 'saebi').some((x) => x.id === o.id), false);
  const d = describeOrder(s, ordersOf(s, 'saebi')[0]);
  assert.equal(d.name, '이동·수송');
  assert.equal(d.detail, `병사 500 · 금 100 · 식량 300 → ${CITIES.ungjin.def.name}`);

  // 거두면 싣았던 병력·물자와 장수의 행동이 모두 돌아온다
  const x = cancelOrder(s, r.data.orderId);
  assert.ok(x.ok, x.reason);
  assert.deepEqual({ troops: c.troops, gold: c.gold, food: c.food }, from);
  assert.equal(o.acted, false);

  // 다시 내리고 턴을 끝내면 비로소 목적지에 쌓인다
  const r2 = giveOrder(s, 'move', ctx);
  assert.ok(r2.ok, r2.reason);
  const res = resolveOrders(s);
  assert.equal(res.length, 1);
  assert.equal(res[0].cmdId, 'move');
  assert.equal(res[0].tone, 'neutral');
  assert.equal(u.troops, to.troops + 500);
  assert.equal(u.gold, to.gold + 100);
  assert.equal(u.food, to.food + 300);
  assert.equal(c.troops, from.troops - 500);
  assert.equal(c.gold, from.gold - 100);
  assert.equal(c.food, from.food - 300);
  assert.equal(o.city, 'ungjin');
  assert.ok(res[0].msgs.join(' ').includes(`${CITIES.ungjin.def.name}(으)로 이동했습니다`), res[0].msgs.join(' '));
  assert.equal(s.pending.orders.length, 0);
});

test('접수한 이동·수송을 턴 종료에 이루지 못하면 싣았던 병력과 물자가 출발 성으로 돌아온다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const c = getCity(s, 'saebi');
  const u = getCity(s, 'ungjin');
  const o = idleOfficers(s, 'saebi')[0];
  const from = { troops: c.troops, gold: c.gold, food: c.food };
  assert.ok(giveOrder(s, 'move', { cityId: 'saebi', officerIds: [o.id], targetCityId: 'ungjin', amount: 500, amount3: 300 }).ok);
  // 접수 뒤에 목적지가 더 이상 아군의 성이 아니게 되었다
  u.owner = 'silla';
  const res = resolveOrders(s);
  assert.equal(res.length, 1);
  assert.equal(res[0].tone, 'bad');
  const text = res[0].msgs.join(' ');
  assert.match(text, /아군 도시만 목적지로 삼을 수 있습니다/);
  assert.match(text, /돌려받았습니다/);
  assert.deepEqual({ troops: c.troops, gold: c.gold, food: c.food }, from);
  assert.equal(o.city, 'saebi');
  u.owner = 'baekje';
});

test('이동·수송에 행운이 따르면 순풍을 타고 도착한 병사들의 사기가 8 오른다', () => {
  const arrive = (luck) => {
    const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
    const o = idleOfficers(s, 'saebi')[0];
    const ctx = { cityId: 'saebi', officerIds: [o.id], targetCityId: 'ungjin', amount: 1000 };
    assert.equal(COMMANDS.move.can(s, ctx), null);
    COMMANDS.move.pay(s, ctx);
    const res = applyEffect(s, COMMANDS.move, { ...ctx, luck });
    assert.ok(res.ok);
    return { morale: getCity(s, 'ungjin').morale, msgs: res.msgs };
  };
  const plain = arrive(false);
  const lucky = arrive(true);
  assert.equal(lucky.morale, Math.min(100, plain.morale + 8));
  assert.deepEqual(plain.msgs.length, 1);
  assert.match(lucky.msgs[1], /사기가 8 올랐다/);
  assert.equal(luckText(COMMANDS.move, null, null).title, '순풍(順風)');
});

test('턴 종료 전에 명령을 거두면 비용과 장수의 행동이 돌아온다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const c = getCity(s, 'saebi');
  c.gold = 5000;
  const o = idleOfficers(s, 'saebi')[0];
  const r = giveOrder(s, 'spy', { cityId: 'saebi', officerIds: [o.id], targetCityId: 'pyongyang' });
  assert.ok(r.ok, r.reason);
  assert.equal(c.gold, 5000 - 150);
  assert.equal(idleOfficers(s, 'saebi').some((x) => x.id === o.id), false);
  const d = describeOrder(s, ordersOf(s, 'saebi')[0]);
  assert.deepEqual({ name: d.name, detail: d.detail }, { name: '밀정', detail: ' → 평양' });
  const x = cancelOrder(s, r.data.orderId);
  assert.ok(x.ok, x.reason);
  assert.equal(c.gold, 5000, '밀정비를 돌려받는다');
  assert.equal(o.acted, false);
  assert.equal(o.exp, 0, '명령을 거둔다고 경험을 얻지는 않는다');
  assert.equal(ordersOf(s, 'saebi').length, 0);
  assert.equal(cancelOrder(s, r.data.orderId).ok, false, '두 번는 거둘 수 없다');
  // 거두고 다시 내리고를 반복해도 경험치를 올릴 수 없다
  for (let i = 0; i < 5; i++) {
    const rr = giveOrder(s, 'train', { cityId: 'saebi', officerIds: [o.id] });
    assert.ok(cancelOrder(s, rr.data.orderId).ok);
  }
  assert.equal(o.exp, 0);
  assert.equal(s.pending.orders.length, 0);
  assert.deepEqual(validateState(s), []);
});

test('같은 달에 징병을 두 번 내려도 병력 상한과 인구를 넘기지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const c = getCity(s, 'saebi');
  c.gold = 50000;
  c.pop = 6000;
  c.troops = 0;
  const [o1, o2, o3] = idleOfficers(s, 'saebi');
  const m1 = maxRecruit(s, 'saebi', o1);
  assert.ok(m1 > 0 && m1 <= 1000, `인구가 허락하는 만큼 (${m1})`);
  assert.ok(giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [o1.id], amount: m1 }).ok);
  const m2 = maxRecruit(s, 'saebi', o2);
  assert.ok(m1 + m2 <= 1000 + 0.001, `접수된 징병 ${m1}이(가) 인구 자리를 차지한다 (${m2})`);
  const tooMuch = giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [o2.id], amount: 1000 - m1 + 100 });
  assert.equal(tooMuch.ok, false);
  assert.match(tooMuch.reason, /최대/);
  assert.ok(giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [o2.id], amount: m2 }).ok);
  assert.equal(giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [o3.id], amount: 100 }).ok, false, '남은 인구가 100명이 안 된다');
  const out = resolveOrders(s);
  assert.deepEqual(out.map((x) => x.tone), ['good', 'good'], '접수한 징병은 턴 종료에 거절되지 않는다');
  assert.equal(c.troops, m1 + m2);
  assert.ok(c.pop >= 5000, '인구 5,000명 밑으로는 징집하지 않는다');
  assert.equal(s.pending.orders.length, 0);
  assert.ok(maxRecruit(s, 'saebi', o1) <= c.pop - 5000, '남은 모집 가능량도 인구 5,000명을 넘지 못한다');
  assert.deepEqual(validateState(s), []);
});

test('병력 상한도 접수된 징병만큼 미리 메워진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const c = getCity(s, 'saebi');
  c.gold = 50000;
  c.pop = 400000;
  c.troops = Math.floor(troopCap(s, c)) - 1200;
  const [o1, o2] = idleOfficers(s, 'saebi');
  const m1 = maxRecruit(s, 'saebi', o1);
  assert.ok(giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [o1.id], amount: m1 }).ok);
  const m2 = maxRecruit(s, 'saebi', o2);
  assert.ok(c.troops + m1 + m2 <= troopCap(s, c) + 0.001, `${c.troops}+${m1}+${m2} ≤ ${troopCap(s, c)}`);
  assert.equal(giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [o2.id], amount: m2 + 500 }).ok, false);
  resolveOrders(s);
  assert.ok(c.troops <= troopCap(s, c) + 0.001);
});

test('같은 재야 인재를 두 장수가 동시에 설득하러 갈 수는 없다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 21 });
  const ronin = s.officers.kimhun;
  ronin.status = 'active';
  ronin.faction = null;
  ronin.city = 'geumseong';
  const [o1, o2] = idleOfficers(s, 'geumseong');
  const r = giveOrder(s, 'recruit', { cityId: 'geumseong', officerIds: [o1.id], targetOfficerId: ronin.id });
  assert.ok(r.ok, r.reason);
  assert.equal(ronin.faction, null, '설득 결과는 턴 종료에 나온다');
  assert.equal(beingRecruited(s, ronin.id), true);
  const dup = giveOrder(s, 'recruit', { cityId: 'geumseong', officerIds: [o2.id], targetOfficerId: ronin.id });
  assert.equal(dup.ok, false);
  assert.match(dup.reason, /설득하러 간 장수/);
  assert.deepEqual(describeOrder(s, ordersOf(s, 'geumseong')[0]).detail, ` → ${ronin.name}`);
  cancelOrder(s, r.data.orderId);
  assert.equal(beingRecruited(s, ronin.id), false);
  assert.ok(giveOrder(s, 'recruit', { cityId: 'geumseong', officerIds: [o2.id], targetOfficerId: ronin.id }).ok);
});

test('접수한 뒤 못 하게 된 명령은 비용을 돌려주고 무른다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 17 });
  const c = getCity(s, 'geumseong');
  c.gold = 5000;
  const o = idleOfficers(s, 'geumseong')[0];
  const r = giveOrder(s, 'diplomacy', { cityId: 'geumseong', officerIds: [o.id], targetFactionId: 'tang', sub: 'gift', amount: 500 });
  assert.ok(r.ok, r.reason);
  assert.equal(c.gold, 4500);
  // 같은 달에 당이 멸망했다고 하자
  for (const tc of citiesOf(s, 'tang')) tc.owner = 'goguryeo';
  const out = resolveOrders(s);
  assert.equal(out.length, 1);
  assert.equal(out[0].tone, 'bad');
  assert.match(out[0].msgs.join(' '), /멸망한 세력/);
  assert.match(out[0].msgs.join(' '), /돌려받았습니다/);
  assert.equal(c.gold, 5000, '선물 금을 돌려받는다');
  assert.equal(s.pending.orders.length, 0);
  assert.equal(s.log.filter((l) => l.text.includes('멸망한 세력')).length, 1, '무른 일도 기록에 남는다');
});

test('명령이 없으면 턴 종료 준비는 아무 것도 하지 않는다 (난수도 쓰지 않는다)', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  const rng = s.rngState;
  assert.deepEqual(resolveOrders(s), []);
  assert.equal(s.rngState, rng);
  assert.ok(endTurn(s).ok);
  assert.deepEqual(s.pending.results, []);
});

test('저장·불러오기를 거쳐도 접수된 명령과 지난달 결과가 남는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const o = idleOfficers(s, 'saebi')[0];
  giveOrder(s, 'farm', { cityId: 'saebi', officerIds: [o.id] });
  giveOrder(s, 'levy', { cityId: 'saebi', officerIds: [idleOfficers(s, 'saebi')[0].id], amount: 800 });
  const back = plain(s);
  assert.deepEqual(back.pending.orders.map((x) => [x.cmdId, x.ctx.amount, x.paid.gold]), s.pending.orders.map((x) => [x.cmdId, x.ctx.amount, x.paid.gold]));
  assert.equal(getOfficer(back, o.id).acted, true);
  assert.equal(maxRecruit(back, 'saebi', idleOfficers(back, 'saebi')[0]), maxRecruit(s, 'saebi', idleOfficers(s, 'saebi')[0]));
  endTurn(back);
  const back2 = plain(back);
  assert.equal(back2.pending.results.length, 2);
  assert.equal(back2.pending.orders.length, 0);
  // 명령 접수가 없던 옛 저장본
  const old = plain(s);
  delete old.pending.orders;
  delete old.pending.results;
  assert.deepEqual(hydrate(old).pending.orders, []);
  assert.deepEqual(hydrate(old).pending.results, []);
});

test('행운: 훈련 성과가 배로 좋아지고, 농업에는 풍년이 따른다', () => {
  const mk = () => createGame({ scenarioId: 's645', faction: 'baekje', seed: 31 });
  const a = mk();
  const b = mk();
  const oa = idleOfficers(a, 'saebi')[0];
  const ob = idleOfficers(b, 'saebi')[0];
  const ca = getCity(a, 'saebi');
  const cb = getCity(b, 'saebi');
  const morale = ca.morale;
  const plainRes = applyEffect(a, COMMANDS.train, { cityId: 'saebi', officerIds: [oa.id] });
  const luckyRes = applyEffect(b, COMMANDS.train, { cityId: 'saebi', officerIds: [ob.id], luck: true });
  assert.ok(luckyRes.data.gain >= plainRes.data.gain * 2 - 1, `훈련 성과가 배가 된다: ${luckyRes.data.gain} vs ${plainRes.data.gain}`);
  assert.equal(ca.morale - morale, 2);
  assert.ok(cb.morale - morale >= 6 || cb.morale === 100);
  assert.equal(COMMANDS.train.luck.text, '병사들이 독기를 품어 훈련 성과가 크게 좋아졌습니다.');
  assert.equal(COMMANDS.farm.luck.title, '풍년');
  const c1 = mk();
  const c2 = mk();
  const food = getCity(c2, 'saebi').food;
  applyEffect(c1, COMMANDS.farm, { cityId: 'saebi', officerIds: [idleOfficers(c1, 'saebi')[0].id] });
  const luckyFarm = applyEffect(c2, COMMANDS.farm, { cityId: 'saebi', officerIds: [idleOfficers(c2, 'saebi')[0].id], luck: true });
  assert.ok(getCity(c2, 'saebi').food > food, '풍년에는 곡식이 창고에 쌓인다');
  assert.match(luckyFarm.msgs[0], /곡식 .*창고에 쌓였습니다/);
  assert.ok(getCity(c2, 'saebi').agri - getCity(mk(), 'saebi').agri >= 2 * Math.max(1, getCity(c1, 'saebi').agri - getCity(mk(), 'saebi').agri) - 1);
});

test('행운: 뜻을 두던 인재는 응하고, 사신의 뜻은 이루어지고, 밀정은 빈틈없이 살핀다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 21 });
  const ronin = s.officers.kimhun;
  ronin.status = 'active';
  ronin.faction = null;
  ronin.city = 'geumseong';
  ronin.loyalty = 100;
  let o = idleOfficers(s, 'geumseong')[0];
  applyEffect(s, COMMANDS.recruit, { cityId: 'geumseong', officerIds: [o.id], targetOfficerId: ronin.id, luck: true });
  assert.equal(ronin.faction, 'silla');

  const c = getCity(s, 'geumseong');
  c.gold = 5000;
  o = idleOfficers(s, 'geumseong')[0];
  const res = applyEffect(s, COMMANDS.diplomacy, { cityId: 'geumseong', officerIds: [o.id], targetFactionId: 'tang', sub: 'alliance', luck: true });
  assert.equal(res.data.success, true);
  assert.ok(allied(s, 'silla', 'tang'));
  assert.deepEqual(COMMANDS.diplomacy.luck(s, { sub: 'alliance' }).title, '동주(同舟)');

  const g = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 1 });
  const spy = best(g, 'pyongyang', 'int');
  const target = getCity(g, 'hanju');
  const spyRes = applyEffect(g, COMMANDS.spy, { cityId: 'pyongyang', officerIds: [spy.id], targetCityId: 'hanju', luck: true });
  assert.equal(spyRes.data.success, true, '행운이면 붙잡히지 않는다');
  assert.equal(spyRes.data.report.city.troops, target.troops, '숫자에 오차가 없다');
  assert.equal(spyRes.data.report.city.food, target.food);
  assert.match(spyRes.msgs[1], /빈틈없는 보고/);

  const k = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 4 });
  assert.ok(atWar(k, 'goguryeo', 'silla'));
  getCity(k, 'pyongyang').gold = 5000;
  const weak = idleOfficers(k, 'pyongyang').slice().sort((a, b) => a.int - b.int)[0];
  const fire = applyEffect(k, COMMANDS.scheme, { cityId: 'pyongyang', officerIds: [weak.id], targetCityId: 'hanju', sub: 'fire', luck: true });
  assert.equal(fire.data.success, true, '협력자가 있으면 계략이 성공한다');
});

test('턴 종료마다 명령 몇 개쯤 행운을 만나고, 결과에 그 말이 붙는다', () => {
  let lucky = 0;
  let plainTurns = 0;
  let total = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const s = createGame({ scenarioId: 's645', faction: 'baekje', seed });
    for (const c of citiesOf(s, 'baekje')) {
      for (const o of idleOfficers(s, c.id)) giveOrder(s, 'train', { cityId: c.id, officerIds: [o.id] });
    }
    endTurn(s);
    const res = s.pending.results;
    total += res.length;
    const l = res.filter((x) => x.luck);
    lucky += l.length;
    if (!l.length) plainTurns++;
    for (const x of res) {
      if (x.luck) {
        assert.ok(x.luck.title && x.luck.text);
        assert.equal(x.msgs[0], x.luck.text, '행운의 말이 결과 맨 앞에 온다');
        assert.match(x.msgs[1], /훈련도가 \d+ 올랐습니다/);
      } else {
        assert.equal(x.msgs.some((m) => m === COMMANDS.train.luck.text), false);
      }
    }
  }
  assert.ok(lucky >= 3, `40턴 동안 행운이 ${lucky}번 (${ORDER_LUCK_RATE * 100}% × ${total})`);
  assert.ok(lucky <= total * 0.2, `행운이 너무 잦다: ${lucky}/${total}`);
  assert.ok(plainTurns >= 5, '행운이 없는 달도 있어야 한다');
});
