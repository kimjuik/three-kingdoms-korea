import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, getCity, getOfficer, validateState } from '../src/engine/state.js';
import { launchAttack, autoResolve, finishBattle } from '../src/engine/war.js';
import { ITEMS } from '../src/data/items.js';

const army = (ids, troops) => ids.map((id) => ({ officerId: id, type: 'infantry', troops }));
/** 출진: 전쟁 명령처럼 출발 성에서 병력·군량을 빼고 전투를 만든다 */
function launch(s, opts) {
  const from = getCity(s, opts.from);
  from.troops -= opts.units.reduce((n, u) => n + u.troops, 0);
  from.food -= opts.provisions || 0;
  const b = launchAttack(s, opts);
  s.pending.battles.push(b);
  return b;
}
/** 사람(당)이 안시성으로 쳐들어가는 판. attackers는 부대 하나의 병력 */
function assault(attackers) {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 5 });
  const ansi = getCity(s, 'ansi');
  ansi.troops = 30000;
  // 보물은 세상에 하나뿐이다. 수색으로 나올 보물 두 개를 꺼내 안시성 창고에 둔다
  const free = [];
  while (free.length < 2 && s.flags.itemPool?.length) free.push(s.flags.itemPool.pop());
  assert.equal(free.length, 2, '창고에 둘 보물');
  ansi.items = free;
  getCity(s, 'yeongju').troops += 200000;
  getCity(s, 'yeongju').food += 200000;
  const b = launch(s, { from: 'yeongju', to: 'ansi', provisions: 60000, units: army(['taizong', 'li_shiji', 'xue_rengui'], attackers) });
  if (b.kind !== 'siege') { b.kind = 'siege'; b.sortie = 'no'; b.messages = []; }
  return { s, b, ansi, free };
}

test('성을 함락하면 창고의 금·식량(90%), 보물, 포로가 전리품으로 적히고 모두 그 성에 남는다', () => {
  const { s, b, ansi, free } = assault(30000);
  const gold = ansi.gold;
  const food = ansi.food;
  autoResolve(s, b);
  assert.equal(b.result.winner, 'attacker');
  finishBattle(s, b);
  const sp = b.spoils;
  assert.ok(sp, '전리품이 기록된다');
  assert.equal(sp.city, 'ansi');
  assert.equal(sp.from, 'goguryeo');
  // 성의 창고에 그대로 있다 (10%는 약탈로 사라진다)
  assert.equal(sp.gold, Math.round(gold * 0.9));
  assert.equal(sp.food, Math.round(food * 0.9));
  assert.equal(ansi.gold, sp.gold);
  assert.equal(ansi.food, sp.food);
  assert.equal(sp.lostGold, gold - sp.gold);
  assert.deepEqual(sp.items, free, '성의 보물');
  assert.ok(sp.prisoners.length > 0, '붙잡은 수비군 장수');
  for (const id of sp.prisoners) assert.equal(getOfficer(s, id).status, 'captured');
  for (const id of sp.fled) {
    const o = getOfficer(s, id);
    assert.equal(o.status, 'active');
    assert.equal(o.faction, 'goguryeo');
    assert.notEqual(o.city, 'ansi');
  }
  assert.equal(ansi.owner, 'tang');
  assert.ok(s.log.some((l) => l.text.includes('안시성의 창고를 확보했다') && l.faction === 'tang'), '사기에 남는다 (당만 아는 일)');
  assert.deepEqual(validateState(s), []);
});

test('성을 지켜내면 전리품은 없다', () => {
  const { s, b, ansi } = assault(100);
  const before = s.log.length;
  autoResolve(s, b);
  finishBattle(s, b);
  assert.equal(b.result.winner, 'defender');
  assert.equal(b.spoils, undefined);
  assert.equal(ansi.owner, 'goguryeo');
  assert.ok(!s.log.slice(before).some((l) => l.text.includes('창고를 확보했다')));
});

test('지키던 성을 빼앗기면 넘어간 창고와 붙잡힌 장수가 성을 잃은 기록으로 남는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 5 });
  const ansi = getCity(s, 'ansi');
  ansi.troops = 300;
  getCity(s, 'yeongju').troops += 200000;
  getCity(s, 'yeongju').food += 200000;
  const gold = ansi.gold;
  const food = ansi.food;
  const b = launch(s, { from: 'yeongju', to: 'ansi', provisions: 60000, units: army(['taizong', 'li_shiji', 'xue_rengui'], 30000) });
  if (b.kind !== 'siege') { b.kind = 'siege'; b.sortie = 'no'; b.messages = []; }
  autoResolve(s, b);
  assert.equal(b.result.winner, 'attacker');
  finishBattle(s, b);
  const sp = b.spoils;
  assert.ok(sp, '성을 잃은 기록이 남는다');
  assert.equal(sp.city, 'ansi');
  assert.equal(sp.from, 'goguryeo', '지키던 나라');
  assert.equal(sp.by, 'tang', '빼앗은 나라');
  assert.equal(sp.gold, Math.round(gold * 0.9));
  assert.equal(sp.food, Math.round(food * 0.9));
  // 붙잡힌 내 장수의 처우는 이긴 쪽 컴퓨터가 이미 정했다: 처형되었거나 풀려났거나 적에게 귀부했다
  assert.ok(sp.prisoners.length > 0, '붙잡힌 수비군 장수');
  for (const id of sp.prisoners) {
    const o = getOfficer(s, id);
    assert.notEqual(o.status, 'captured');
    assert.ok(o.status === 'dead' || (o.status === 'active' && ['goguryeo', 'tang'].includes(o.faction)), `${o.name}의 행방`);
  }
  assert.equal(ansi.owner, 'tang');
  assert.ok(s.log.some((l) => l.text.includes('안시성의 창고를 빼앗겼다') && l.faction === 'goguryeo'), '사기에 남는다 (고구려만 아는 일)');
  assert.ok(!s.log.some((l) => l.text.includes('창고를 확보했다')), '이긴 쪽은 컴퓨터라 전리품 사기는 없다');
  assert.deepEqual(validateState(s), []);
});
