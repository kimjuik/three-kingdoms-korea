import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, getCity, getOfficer, citiesOf, rankHolders } from '../src/engine/state.js';
import { rankList } from '../src/data/ranks.js';
import { postTurn, endTurn, stepTurn } from '../src/engine/turn.js';
import { CHOICES, pushChoice, choiceOptions, resolveChoice, onCityCaptured, deferDeath } from '../src/engine/events.js';
import { checkVictory, continueCampaign, VICTORY_TIERS, autoResolve, finishBattle } from '../src/engine/war.js';
import { CITIES } from '../src/data/cities.js';

/** 달을 넘기며 끼어드는 결정을 첫 선택지로 정리한다. 찾는 선택형 사건이 놓이면 그 자리에서 멈춘다 */
function advanceUntil(s, id, steps) {
  for (let i = 0; i < steps; i++) {
    const d = s.pending.decisions[0];
    if (d) {
      if (d.type === 'choice' && d.id === id) return true;
      if (d.type === 'choice') assert.ok(resolveChoice(s, choiceOptions(s, d).find((o) => !o.disabled).id).ok);
      else s.pending.decisions.shift();
      continue;
    }
    postTurn(s);
  }
  return false;
}

// ───────────────────────── 사건의 갖춤 ─────────────────────────
test('선택형 사건 11개: 제목·글·선택지가 갖춰져 있고 모든 선택지가 결과 말을 돌려준다', () => {
  const setup = {
    isshi: ['wa', null], ansi_honor: ['goguryeo', null], yeon_brothers: ['goguryeo', null], gyebaek_vow: ['baekje', null],
    seongchung_will: ['baekje', null], taizong_legacy: ['tang', null], loot: ['goguryeo', 'hanju'], yusin_pact: ['silla', 'geumseong'],
    famine_relief: ['goguryeo', 'pyongyang'], refugees: ['goguryeo', 'pyongyang'], bandits: ['goguryeo', 'pyongyang'],
  };
  assert.deepEqual(Object.keys(CHOICES).sort(), Object.keys(setup).sort());
  for (const [id, [faction, cityId]] of Object.entries(setup)) {
    const def = CHOICES[id];
    assert.ok(def.title && def.text, id);
    assert.ok(def.options.length >= 2 && def.options.length <= 3, `${id} 선택지는 둘에서 셋`);
    for (const o of def.options) assert.ok(o.id && o.label && o.detail, `${id}/${o.id}`);
    for (const oid of def.options.map((o) => o.id)) {
      const s = createGame({ scenarioId: 's645', faction, seed: 9 });
      if (cityId) { getCity(s, cityId).gold += 5000; getCity(s, cityId).food += 8000; }
      assert.equal(pushChoice(s, id, cityId ? { city: cityId } : {}), true, `${id}이(가) 놓인다`);
      const d = s.pending.decisions[0];
      assert.equal(d.type, 'choice');
      assert.equal(d.title, def.title);
      for (const o of def.officers || []) assert.ok(getOfficer(s, o), `${id}의 인물 ${o}은(는) 실존 장수`);
      const opts = choiceOptions(s, d);
      assert.equal(opts.length, def.options.length);
      const target = opts.find((o) => o.id === oid);
      assert.ok(!target.disabled, `${id}/${oid}은(는) 자원이 있으면 고를 수 있다: ${target.reason}`);
      const r = resolveChoice(s, oid);
      assert.ok(r.ok, `${id}/${oid}: ${r.reason}`);
      assert.equal(r.msgs.length, 1);
      assert.ok(r.msgs[0].length >= 20, `${id}/${oid}의 결과 말`);
      assert.equal(r.choice, target.label);
      assert.equal(s.pending.decisions.length, 0, '고르면 결정이 빠진다');
      assert.ok(s.log.some((l) => l.text.startsWith(`[${def.title}]`)), '기록에 남는다');
      assert.deepEqual(validateState(s), [], `${id}/${oid} 뒤에 상태가 올바르다`);
    }
  }
});

test('같은 달에 같은 사건은 두 번 놓이지 않는다. 고른 뒤에도 그렇다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 9 });
  assert.equal(pushChoice(s, 'famine_relief', { city: 'pyongyang' }), true);
  assert.equal(pushChoice(s, 'famine_relief', { city: 'pyongyang' }), false);
  assert.equal(resolveChoice(s, 'ignore').ok, true);
  assert.equal(pushChoice(s, 'famine_relief', { city: 'pyongyang' }), false);
  assert.equal(pushChoice(s, 'bandits', { city: 'pyongyang' }), true, '다른 사건은 또 놓인다');
});

test('금이 부족하면 금을 내는 선택지가 막히고 이유가 붙는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 9 });
  for (const c of citiesOf(s, 'goguryeo')) c.gold = 0;
  pushChoice(s, 'ansi_honor');
  const opts = choiceOptions(s, s.pending.decisions[0]);
  assert.equal(opts.find((o) => o.id === 'honor').disabled, false);
  const reward = opts.find((o) => o.id === 'reward');
  assert.equal(reward.disabled, true);
  assert.match(reward.reason, /금/);
  assert.equal(resolveChoice(s, 'reward').ok, false, '막힌 선택지는 강제로 고를 수 없다');
  assert.equal(s.pending.decisions.length, 1, '사건은 그대로 남는다');
  const d = s.pending.decisions[0];
  assert.ok(d.options.every((o) => o.id && o.label && o.detail), '결정에는 보여 줄 선택지가 함께 저장된다');
});

// ───────────────────────── 사건이 찾아오는 때 ─────────────────────────
test('이사이의 변: 왜를 맡으면 645년 6월이 끝나며 세 갈래 중에서 고른다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'wa', seed: 2 });
  assert.equal(advanceUntil(s, 'isshi', 5), true);
  assert.equal(`${s.turn.year}/${s.turn.month}`, '645/7');
  const d = s.pending.decisions[0];
  assert.equal(d.officers.length, 3);
  assert.deepEqual(choiceOptions(s, d).map((o) => o.id), ['back', 'soga', 'mercy']);
  const gold0 = citiesOf(s, 'wa').reduce((n, c) => n + c.gold, 0);
  const r = resolveChoice(s, 'back');
  assert.ok(r.ok);
  assert.equal(getOfficer(s, 'soga_iruka').status, 'dead');
  assert.equal(getOfficer(s, 'soga_emishi').status, 'dead');
  assert.equal(getOfficer(s, 'nakanooe').loyalty, 100);
  assert.ok(citiesOf(s, 'wa').reduce((n, c) => n + c.gold, 0) > gold0);
  assert.deepEqual(validateState(s), []);
  // 소가씨의 손을 들어주면 반대편이 쓰러진다
  const t = createGame({ scenarioId: 's645', faction: 'wa', seed: 2 });
  advanceUntil(t, 'isshi', 5);
  assert.ok(resolveChoice(t, 'soga').ok);
  assert.equal(getOfficer(t, 'fujiwara_kamatari').status, 'dead');
  assert.equal(getOfficer(t, 'soga_iruka').status, 'active');
});

test('함락된 고을: 사람이 큰 고을을 빼앗으면 절반가량은 약탈을 어떻게 할지 묻는다. 작은 고을은 묻지 않는다', () => {
  let asked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed });
    getCity(s, 'hanju').pop = 90000;
    if (onCityCaptured(s, { to: 'hanju', attacker: 'goguryeo' })) {
      asked++;
      const d = s.pending.decisions[0];
      assert.equal(d.type, 'choice');
      assert.equal(d.id, 'loot');
      assert.equal(d.city, 'hanju');
      assert.ok(d.text.includes(CITIES.hanju.def.name), '고을 이름이 글에 박혀 있다');
    }
  }
  assert.ok(asked >= 3 && asked <= 9, `12번 가운데 ${asked}번 묻는다`);
  const small = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 1 });
  getCity(small, 'hanju').pop = 20000;
  assert.equal(onCityCaptured(small, { to: 'hanju', attacker: 'goguryeo' }), false);
});

test('성충의 유언: 성충이 숨을 거두는 달에 백제를 맡으면 유언을 받들지, 풀어줄지 고른다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  assert.equal(advanceUntil(s, 'seongchung_will', 400), true);
  assert.equal(s.turn.year, 655);
  assert.equal(getOfficer(s, 'seongchung').status, 'active', '사건을 고르기 전에는 죽지 않는다');
  getCity(s, 'saebi').gold += 1000;
  assert.deepEqual(choiceOptions(s, s.pending.decisions[0]).map((o) => o.id), ['heed', 'free', 'scorn']);
  assert.ok(resolveChoice(s, 'free').ok);
  const c = getOfficer(s, 'seongchung');
  assert.equal(c.status, 'active');
  assert.equal(c.loyalty, 100);
  for (let i = 0; i < 24; i++) { s.pending.decisions = []; postTurn(s); }
  assert.equal(getOfficer(s, 'seongchung').status, 'active', '풀어준 성충은 그해에 죽지 않는다');

  const t = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  advanceUntil(t, 'seongchung_will', 400);
  assert.ok(resolveChoice(t, 'heed').ok);
  assert.equal(getOfficer(t, 'seongchung').status, 'dead');
  assert.equal(t.flags.seongchungHeeded, true);
  // 다른 나라를 맡으면 사건 없이 자연사한다
  const g = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 3 });
  const o = getOfficer(g, 'seongchung');
  assert.equal(deferDeath(g, o), false);
});

test('계백의 결사대: 신라와 싸우는 백제를 맡으면 660년 7월에 결사대를 보낼지 고른다', () => {
  const s = createGame({ scenarioId: 's660', faction: 'baekje', seed: 3 });
  assert.equal(advanceUntil(s, 'gyebaek_vow', 12), true);
  const silla0 = citiesOf(s, 'silla').reduce((n, c) => n + c.troops, 0);
  const gyebaek = getOfficer(s, 'gyebaek');
  assert.equal(gyebaek.status, 'active');
  // 살아 돌아오라 명하면 계백은 다치지만 살아 있고 신라의 병력은 줄어든다
  assert.ok(resolveChoice(s, 'limit').ok);
  assert.equal(gyebaek.status, 'active');
  assert.ok(gyebaek.injury > 0);
  assert.ok(citiesOf(s, 'silla').reduce((n, c) => n + c.troops, 0) < silla0);
});

test('장수가 세상을 떠나면 뒷일을 묻는 사건: 고구려의 연씨 형제, 당의 태종 유조', () => {
  // 660년의 고구려. 연개소문이 세상을 떠나면 두 아들 가운데 누구를 세울지 묻는다
  const g = createGame({ scenarioId: 's660', faction: 'goguryeo', seed: 4 });
  for (const id of ['yeon_namsaeng', 'yeon_namgeon']) {
    const o = getOfficer(g, id);
    if (o.status !== 'active') { o.status = 'active'; o.faction = 'goguryeo'; o.city = 'pyongyang'; o.birth = Math.min(o.birth, g.turn.year - 20); }
  }
  getOfficer(g, 'yeon_gaesomun').death = g.turn.year;
  getOfficer(g, 'yeon_gaesomun').deathMonth = g.turn.month;
  postTurn(g);
  assert.equal(getOfficer(g, 'yeon_gaesomun').status, 'dead');
  assert.equal(g.pending.decisions[0]?.id, 'yeon_brothers');
  const before = getOfficer(g, 'yeon_namsaeng').rank;
  assert.ok(resolveChoice(g, 'first').ok);
  assert.equal(getOfficer(g, 'yeon_namsaeng').loyalty, 100);
  assert.ok(getOfficer(g, 'yeon_namsaeng').rank < before, '후계로 삼은 이의 관등이 오른다');
  assert.ok(getOfficer(g, 'yeon_namgeon').loyalty < 100);
  assert.equal(rankHolders(g, 'goguryeo', getOfficer(g, 'yeon_namsaeng').rank).length <= rankList('goguryeo')[getOfficer(g, 'yeon_namsaeng').rank].slots, true, '정원은 넘지 않는다');

  const t = createGame({ scenarioId: 's645', faction: 'tang', seed: 4 });
  getOfficer(t, 'taizong').death = t.turn.year;
  getOfficer(t, 'taizong').deathMonth = t.turn.month;
  const troops0 = getCity(t, 'yeongju').troops;
  postTurn(t);
  assert.equal(t.pending.decisions[0]?.id, 'taizong_legacy');
  assert.ok(resolveChoice(t, 'continue').ok);
  assert.equal(getCity(t, 'yeongju').troops, troops0 + 8000);
});

test('굶주린 백성·유민·도적: 달마다 드물게 찾아와고 고르면 그 성에 효과가 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 3 });
  const ids = [];
  for (let i = 0; i < 60; i++) {
    postTurn(s);
    for (const d of s.pending.decisions) {
      if (d.type !== 'choice') continue;
      if (!['famine_relief', 'bandits', 'refugees'].includes(d.id)) {
        // 안시성 대전(645년) 같은 역사 사건도 사람 앞에는 선택으로 놓인다
        assert.ok(['ansi_honor'].includes(d.id), `뜻밖의 사건 ${d.id}`);
        s.pending.decisions.shift();
        continue;
      }
      ids.push(d.id);
      assert.ok(d.city, '재해·민심 사건은 어느 성에서 일어났는지가 있다');
      const city = getCity(s, d.city);
      assert.equal(city.owner, 'goguryeo', '내 성에서 일어난다');
      city.gold += 1000;
      city.food += 3000;
      assert.ok(resolveChoice(s, choiceOptions(s, d)[0].id).ok);
    }
  }
  assert.ok(ids.length >= 2 && ids.length <= 10, `60개월에 ${ids.length}번`);
});

test('남아 있는 선택형 사건은 턴을 끝내지 못하게 하고, 고르면 다시 끝낼 수 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 5 });
  pushChoice(s, 'famine_relief', { city: 'pyongyang' });
  assert.equal(endTurn(s).ok, false, '결정이 남아 있으면 턴을 끝낼 수 없다');
  assert.ok(resolveChoice(s, 'ignore').ok);
  assert.equal(endTurn(s).ok, true);
  const kinds = new Set();
  for (let i = 0; i < 200; i++) {
    const r = stepTurn(s);
    kinds.add(r.type);
    if (r.type === 'battle') { const b = r.battle; autoResolve(s, b); finishBattle(s, b); }
    else if (r.type === 'decision') { s.pending.decisions.shift(); }
    else if (r.type === 'done') break;
  }
  assert.ok(kinds.has('done'), '고르고 나면 턴이 끝난다');
});

// ───────────────────────── 단계별 승리 ─────────────────────────
test('단계별 승리: 삼한 통일 → 동방 평정 → 천하 통일. 마지막이 아니면 대업을 이어간다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 6 });
  const take = (ids) => { for (const id of ids) { const c = s.cities[id]; if (c.owner !== 'goguryeo') { c.owner = 'goguryeo'; c.governor = null; } } };
  take(VICTORY_TIERS[0].cities);
  checkVictory(s);
  assert.equal(s.ending.type, 'victory');
  assert.equal(s.ending.tier, 1);
  assert.equal(s.ending.final, false);
  assert.equal(s.ending.name, '삼한 통일');
  assert.equal(continueCampaign(s), true);
  assert.equal(s.ending, null);
  assert.equal(s.flags.victoryTier, 1);
  checkVictory(s);
  assert.equal(s.ending, null, '이미 이룬 단계는 다시 열리지 않는다');
  take(VICTORY_TIERS[1].cities);
  checkVictory(s);
  assert.equal(s.ending.tier, 2);
  assert.equal(continueCampaign(s), true);
  take(VICTORY_TIERS[2].cities);
  checkVictory(s);
  assert.equal(s.ending.tier, 3);
  assert.equal(s.ending.final, true);
  assert.equal(continueCampaign(s), false, '마지막 대업 뒤에는 이어갈 것이 없다');
  assert.equal(s.ending.type, 'victory');
  assert.ok(s.log.some((l) => l.text.includes('다음 대업은 동방 평정')), '다음 대업이 기록에 남는다');
});

test('컴퓨터끼리의 세계에서는 승리 판정을 하지 않는다', () => {
  const s = createGame({ scenarioId: 's645', observer: true, seed: 6 });
  for (const c of Object.values(s.cities)) c.owner = 'goguryeo';
  checkVictory(s);
  assert.equal(s.ending, null);
});
