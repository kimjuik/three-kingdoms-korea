import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, idleOfficers, servingOfficers } from '../src/engine/state.js';
import { COMMANDS, COMMAND_LIST } from '../src/engine/commands.js';
import { orderableCommands, orderableFor } from '../src/ui/officerOrder.js';
import { renderCourtTab } from '../src/ui/court.js';

const allIds = (groups) => groups.flatMap((g) => g.list.map((c) => c.id));

test('조정의 명령 메뉴: 장수가 직접 하는 일만 갈래별로 늘어놓는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const ruler = s.factions.baekje.ruler;
  const o = idleOfficers(s, 'saebi').find((x) => x.id !== ruler);
  const groups = orderableCommands(s, o.id);
  const all = allIds(groups);
  for (const id of ['farm', 'train', 'move', 'attack', 'spy', 'diplomacy', 'market']) assert.ok(all.includes(id), id);
  // 임명·태수 임명·포상·하사처럼 장수를 대상으로 하는 일은 "이 장수에게 내리는 명령"이 아니다
  for (const id of ['appoint', 'govern', 'reward', 'give']) assert.ok(!all.includes(id), id);
  assert.equal(new Set(all).size, all.length, '한 명령은 한 번만');
  assert.deepEqual(all, COMMAND_LIST.filter((c) => c.officers[1] > 0).map((c) => c.id));
  // 갈래는 비어 있지 않고 이름이 있다
  for (const g of groups) assert.ok(g.list.length && g.cat.name && g.cat.hanja);
  // 회의는 군주만 할 수 있다 — 다른 장수에게는 이유와 함께 꺼져 있다
  const council = groups.flatMap((g) => g.list).find((c) => c.id === 'council');
  assert.equal(council.ok, false);
  assert.match(council.reason, /군주만/);
  assert.equal(orderableFor(s, ruler, COMMANDS.council).ok, true);
});

test('조정의 명령 메뉴: 성에 행동할 장수가 없으면 모든 명령이 꺼진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const o = idleOfficers(s, 'saebi')[0];
  for (const x of servingOfficers(s, 'saebi')) x.acted = true;
  assert.equal(idleOfficers(s, 'saebi').length, 0);
  const list = orderableCommands(s, o.id).flatMap((g) => g.list);
  assert.ok(list.length > 0);
  assert.ok(list.every((c) => !c.ok && c.reason === '행동할 장수가 없습니다'));
});

test('조정 탭: 행동 가능한 장수만 명령으로 가고, 그 밖의 장수는 열전으로 간다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const busy = idleOfficers(s, 'saebi')[0];
  busy.acted = true;
  const html = renderCourtTab(s);
  const orderIds = [...html.matchAll(/data-court-order="([a-z0-9_]+)"/g)].map((m) => m[1]);
  const detailIds = [...html.matchAll(/\bdata-officer="([a-z0-9_]+)"/g)].map((m) => m[1]);
  // 명령으로 가는 장수는 "행동 가능" 표시가 붙은 장수와 정확히 같다
  assert.ok(orderIds.length > 0);
  assert.equal(orderIds.length, (html.match(/<span class="tag good">행동 가능<\/span>/g) || []).length);
  for (const id of orderIds) {
    const o = s.officers[id];
    assert.ok(!o.acted && !o.mission && o.status === 'active', `${o.name}은(는) 행동 가능하다`);
  }
  // 행동을 마친 장수는 열전으로 간다
  assert.ok(detailIds.includes(busy.id));
  for (const id of detailIds) assert.ok(!orderIds.includes(id), id);
  assert.match(html, /— 명령 내리기"/);
  assert.match(html, /행동 가능한 장수를 누르면 그 자리에서 명령을 내리고/);
});
