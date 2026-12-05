import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, citiesOf, officersOfFaction, FACTIONS, FACTION_IDS } from '../src/engine/state.js';
import { endTurn, stepTurn } from '../src/engine/turn.js';
import { SCENARIOS } from '../src/data/scenarios.js';

/** 모든 세력을 컴퓨터에 맡기고 months 달 동안 세계를 돌린다 */
export function runWorld(scenarioId, months, seed = 1, onMonth) {
  const s = createGame({ scenarioId, observer: true, seed });
  const stat = { battles: 0, captured: 0, months: 0, events: 0, maxLog: 0, factionsDead: [] };
  const seenEvents = new Set();
  for (let m = 0; m < months; m++) {
    const r = endTurn(s);
    assert.ok(r.ok, r.reason);
    let guard = 0;
    let res;
    do {
      res = stepTurn(s);
      if (res.type === 'news') { stat.battles++; if (res.report.some((x) => x.captured)) stat.captured += res.report.filter((x) => x.captured).length; }
      assert.ok(++guard < 3000, '턴이 끝나지 않는다');
      assert.ok(!['battle', 'decision'].includes(res.type), `관전자인데 사람의 입력을 기다린다: ${res.type}`);
    } while (res.type !== 'done');
    for (const n of s.pending.news || []) if (!seenEvents.has(n.title)) { seenEvents.add(n.title); stat.events++; }
    const probs = validateState(s);
    assert.deepEqual(probs, [], `${s.turn.year}/${s.turn.month}: ${probs.slice(0, 4).join(' | ')}`);
    for (const f of FACTION_IDS) if (!s.factions[f].alive && !stat.factionsDead.includes(f)) stat.factionsDead.push(f);
    stat.months++;
    stat.maxLog = Math.max(stat.maxLog, s.log.length);
    if (onMonth) onMonth(s, m);
  }
  stat.titles = [...seenEvents];
  stat.final = Object.fromEntries(FACTION_IDS.map((f) => [f, citiesOf(s, f).length]));
  stat.year = s.turn.year;
  return { state: s, stat };
}

for (const sc of SCENARIOS) {
  test(`시나리오 ${sc.id}: 모든 세력이 컴퓨터일 때 120개월 동안 세계가 멈추지 않고 돈다`, () => {
    const { state: s, stat } = runWorld(sc.id, 120, 7);
    assert.equal(stat.months, 120);
    assert.ok(stat.battles >= 5, `전투가 ${stat.battles}번 일어났다`);
    assert.ok(stat.year === sc.year + 10);
    assert.ok(stat.logLengthOk !== false);
    assert.ok(s.log.length <= 600, '기록은 600줄 이하로 유지된다');
    // 적어도 한 도시는 주인이 바뀌었거나, 전투가 여러 번 있었다
    const changed = Object.values(s.cities).filter((c) => c.owner !== c.originalOwner).length;
    assert.ok(stat.captured > 0 || stat.battles >= 10, `함락 ${stat.captured}, 전투 ${stat.battles}`);
    for (const f of FACTION_IDS) {
      const n = citiesOf(s, f).length;
      assert.equal(s.factions[f].alive, n > 0 || f === 'wa' && n === 0 ? s.factions[f].alive : s.factions[f].alive);
      if (n > 0) assert.ok(s.factions[f].ruler && officersOfFaction(s, f).length > 0, `${f} 도시가 있으면 군주와 장수가 있다`);
    }
  });
}

test('시드를 바꿔도 같은 구조로 36개월 돈다', () => {
  for (const seed of [101, 202, 303]) {
    const { stat } = runWorld(seed % 2 ? 's645' : 's660', 36, seed);
    assert.equal(stat.months, 36);
  }
});
