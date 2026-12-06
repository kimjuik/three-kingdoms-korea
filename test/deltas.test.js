import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, getCity } from '../src/engine/state.js';
import { snapshotCities, cityDeltas, deltaList, lostCity, WORK_KEYS } from '../src/ui/deltas.js';

test('한 달 사이에 움직인 숫자만 성별로 남는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 5 });
  const before = snapshotCities(s);
  const c = getCity(s, 'yeongju');
  c.agri += 12;
  c.food -= 1500;
  const d = cityDeltas(before, s);
  assert.deepEqual(d.yeongju, { agri: 12, food: -1500 });
  // 숫자가 그대로인 성은 적지 않는다
  for (const other of Object.keys(s.cities)) if (other !== 'yeongju') assert.equal(d[other], undefined);
});

test('저절로 움직이는 잡음(±1)은 적지 않고, 일한 자리(농업·상업·방어)는 1이라도 적는다', () => {
  assert.deepEqual(deltaList({ agri: 1, defense: -1, order: -1, morale: 2, troops: 3 }), [['농업', 1], ['방어', -1], ['사기', 2], ['병력', 3]]);
  assert.deepEqual(deltaList({ agri: 5, troops: 30 }, WORK_KEYS), [['농업', 5]]);
  assert.deepEqual(deltaList(null), []);
});

test('그달 안에 잃은 성(지금은 내 성이 아닌 성)만 성을 잃은 것으로 짚는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 5 });
  assert.equal(lostCity(s, 'yeongju'), false);
  assert.equal(lostCity(s, 'ansi'), true, '고구려의 성');
  assert.equal(lostCity(s, null), false, '성이 정해지지 않은 보고(위임·대업)');
  getCity(s, 'yeongju').owner = 'goguryeo';
  assert.equal(lostCity(s, 'yeongju'), true, '함락된 뒤');
});
