import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createGame, validateState, citiesOf, getCity, idleOfficers } from '../src/engine/state.js';
import { POLICIES, POLICY_MAP, POLICY_SLOTS } from '../src/data/policies.js';
import { FACTION_IDS } from '../src/data/factions.js';
import {
  seasonKey, seasonName, activePolicies, policyBonus, policyMul, policyFlag, availablePolicies,
  canChoosePolicies, choosePolicies, policyOf, startSeason, planPolicy,
} from '../src/engine/policy.js';
import { runCommand, levyCostOf } from '../src/engine/commands.js';
import { postTurn } from '../src/engine/turn.js';
import { takeReport, knownPolicies } from '../src/engine/intel.js';
import { hydrate } from '../src/engine/save.js';

const sum = (s, fid, key) => citiesOf(s, fid).reduce((a, c) => a + c[key], 0);

test('국책 데이터: 모두 제각각이고 저마다 얻는 것과 잃는 것이 있다', () => {
  const ids = POLICIES.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, '국책 id는 유일하다');
  for (const p of POLICIES) {
    assert.ok(p.name && p.hanja && p.good && p.bad && p.desc, `${p.id}의 글이 비어 있다`);
    // 비용류(levyCost·upkeep·provUse)는 숫자가 클수록 손해다
    const benefit = ([k, v]) => (['levyCost', 'upkeep', 'provUse'].includes(k) ? -v : v);
    const gains = Object.entries(p.mod).filter((e) => benefit(e) > 0).length;
    const losses = Object.entries(p.mod).filter((e) => benefit(e) < 0).length;
    assert.ok(gains >= 1 && losses >= 1, `${p.name}: 얻는 것과 잃는 것이 모두 있어야 한다 (${JSON.stringify(p.mod)})`);
    if (p.faction) assert.ok(FACTION_IDS.includes(p.faction), `${p.id}: 잘못된 세력`);
    for (const c of p.conflict || []) assert.ok((POLICY_MAP[c].conflict || []).includes(p.id), `${p.id}의 충돌은 서로 맞아야 한다`);
  }
  assert.equal(POLICY_SLOTS, 2);
  // 세력마다 고유 국책이 있다
  for (const fid of FACTION_IDS) assert.ok(availablePolicies(fid).some((p) => p.faction === fid), `${fid} 고유 국책이 없다`);
});

test('국책은 계절마다 두 가지까지, 어긋나는 것은 함께 세우지 못하고 남의 고유 국책은 고르지 못한다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 1 });
  assert.equal(seasonName(s), '여름', '시나리오는 4월에 시작하므로 여름');
  assert.equal(seasonKey(s), 645 * 4 + 1);
  assert.deepEqual(activePolicies(s, 'baekje'), [], '아직 고르지 않았다');
  assert.equal(policyOf(s, 'baekje').open, true, '첫 계절에는 고르라고 알린다');
  assert.equal(canChoosePolicies(s, 'baekje', ['nongbon', 'sangup', 'gunbi']).ok, false, '세 가지는 안 된다');
  assert.equal(canChoosePolicies(s, 'baekje', ['nongbon', 'sangup']).ok, false, '농본과 상업은 함께 세우지 못한다');
  assert.match(canChoosePolicies(s, 'baekje', ['nongbon', 'sangup']).reason, /농본.*상업/);
  assert.equal(canChoosePolicies(s, 'baekje', ['sansen']).ok, false, '고구려 고유 국책은 백제가 못 세운다');
  assert.equal(canChoosePolicies(s, 'baekje', ['nope']).ok, false);
  assert.equal(choosePolicies(s, 'baekje', ['haesang', 'gunbi']).ok, true, '백제는 서해 상권과 군비를 함께 세운다');
  assert.deepEqual(activePolicies(s, 'baekje').map((p) => p.id), ['haesang', 'gunbi']);
  assert.equal(policyOf(s, 'baekje').open, false, '고르면 더 알리지 않는다');
  assert.ok(policyBonus(s, 'baekje', 'trainGain') > 0 && policyBonus(s, 'baekje', 'navalAtk') > 0);
  assert.ok(policyBonus(s, 'baekje', 'tax') < 0 && policyBonus(s, 'baekje', 'farmGain') < 0);
  assert.equal(choosePolicies(s, 'neutral', ['nongbon']).ok, false, '재야는 국책을 세우지 않는다');
  assert.equal(policyMul(s, 'goguryeo', 'trainGain'), 1, '국책이 없으면 배율은 1');
  assert.ok(s.log.some((l) => l.text.includes('국책으로 서해 상권, 군비') && l.faction === 'baekje'), '사기에 남는다');
  assert.deepEqual(validateState(s), []);
});

test('국책의 득과 실이 실제 수치에 나타난다: 상업은 세수, 농본은 수확, 군비는 훈련, 징병은 비용과 순찰, 근검은 식량 소모', () => {
  const incomeOf = (s) => {
    const c = getCity(s, 'saebi');
    const before = c.gold;
    postTurn(s);
    return c.gold - before;
  };
  const incomeWith = (ids) => {
    const t = createGame({ scenarioId: 's645', faction: 'baekje', seed: 31 });
    choosePolicies(t, 'baekje', ids);
    return incomeOf(t);
  };
  const base = incomeWith([]);
  const trade = incomeWith(['sangup']);
  const nongbon = incomeWith(['nongbon']);
  assert.ok(trade > base * 1.2, `상업: 세수가 오른다 ${trade} > ${base}`);
  assert.ok(nongbon < base * 0.9, `농본: 세수가 내려간다 ${nongbon} < ${base}`);

  // 7월 수확: 농본을 세운 나라의 수확이 더 많다
  const harvest = (ids) => {
    const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 32 });
    s.turn.month = 7;
    // 수확은 가을(7월) 끝에 들어온다. 농본은 가을이 시작될 때 세워야 그 해 수확에 걸린다
    choosePolicies(s, 'baekje', ids);
    const before = sum(s, 'baekje', 'food');
    postTurn(s);
    return sum(s, 'baekje', 'food') - before;
  };
  assert.ok(harvest(['nongbon']) > harvest([]) * 1.15, '농본: 수확이 25% 오른다');

  const trainOnce = (s) => {
    const o = idleOfficers(s, 'saebi')[0];
    const c = getCity(s, 'saebi');
    const before = c.training;
    const r = runCommand(s, 'train', { cityId: 'saebi', officerIds: [o.id] });
    assert.ok(r.ok, r.reason);
    return c.training - before;
  };
  const avg = (ids, fn, seeds = [3, 4, 5, 6, 7, 8]) => {
    const rs = seeds.map((seed) => {
      const s = createGame({ scenarioId: 's645', faction: 'baekje', seed });
      choosePolicies(s, 'baekje', ids);
      return fn(s);
    });
    return rs.reduce((a, b) => a + b, 0) / rs.length;
  };
  assert.ok(avg(['gunbi'], trainOnce) > avg([], trainOnce) * 1.3, '군비: 훈련 효과가 50% 오른다');
  assert.ok(avg(['gujae'], trainOnce) < avg([], trainOnce), '구재: 훈련 효과가 내려간다');

  const patrolOnce = (s) => {
    const o = idleOfficers(s, 'saebi')[0];
    const c = getCity(s, 'saebi');
    c.order = 40;
    const r = runCommand(s, 'patrol', { cityId: 'saebi', officerIds: [o.id] });
    assert.ok(r.ok, r.reason);
    return c.order - 40;
  };
  assert.ok(avg(['jingbyeong'], patrolOnce) < avg([], patrolOnce), '징병: 순찰 효과가 내려간다');

  // 징병 비용: 징병 국책은 30% 싼다
  const sA = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const cost0 = levyCostOf(sA, getCity(sA, 'saebi'), 1000);
  choosePolicies(sA, 'baekje', ['jingbyeong']);
  const cost1 = levyCostOf(sA, getCity(sA, 'saebi'), 1000);
  assert.equal(cost0, Math.ceil(1000 * 0.1 * 0.75), '백제는 원래 징병비 25% 할인');
  assert.equal(cost1, Math.ceil(1000 * 0.1 * 0.75 * 0.7), '징병 국책으로 30% 더 싸다');

  // 근검: 병사가 먹는 식량이 30% 줄어든다
  const eaten = (ids) => {
    const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 33 });
    choosePolicies(s, 'baekje', ids);
    s.turn.month = 4;
    const troops = sum(s, 'baekje', 'troops');
    const before = sum(s, 'baekje', 'food');
    postTurn(s);
    return before - sum(s, 'baekje', 'food') - (troops - sum(s, 'baekje', 'troops')) * 0;
  };
  assert.ok(eaten(['geungeom']) < eaten([]) * 0.75, `근검: 식량 소모가 줄어든다 ${eaten(['geungeom'])} < ${eaten([])}`);
});

test('계절이 지나면 국책은 끝나고 새 계절에 다시 고른다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 2 });
  choosePolicies(s, 'baekje', ['nongbon']);
  s.turn.month = 6;
  assert.equal(activePolicies(s, 'baekje').length, 1, '여름이 끝날 때까지 유효');
  s.turn.month = 7;
  assert.deepEqual(activePolicies(s, 'baekje'), [], '가을이 되면 지난 계절 국책은 끝난다');
  startSeason(s);
  assert.equal(policyOf(s, 'baekje').open, true, '새 계절에는 다시 고르라고 알린다');
  assert.equal(policyOf(s, 'goguryeo').open, false, '컴퓨터에게는 알리지 않는다');
  // 해가 바뀌어도 계절 번호는 겹치지 않는다
  const a = createGame({ scenarioId: 's645', faction: 'baekje', seed: 2 });
  a.turn.year = 645; a.turn.month = 1;
  const k1 = seasonKey(a);
  a.turn.year = 646; a.turn.month = 1;
  assert.notEqual(seasonKey(a), k1);
});

test('컴퓨터도 계절마다 사정에 맞게 국책을 고르고, 판단은 같은 시드면 같다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 5 });
  const rng = s.rngState;
  for (const fid of FACTION_IDS) {
    if (fid === 'baekje') continue;
    const ids = planPolicy(s, fid);
    assert.ok(ids.length >= 1 && ids.length <= POLICY_SLOTS, `${fid}: ${ids}`);
    for (const id of ids) assert.ok(availablePolicies(fid).includes(POLICY_MAP[id]), `${fid}가 남의 국책을 골랐다: ${id}`);
    if (ids.length === 2) assert.equal(canChoosePolicies(s, fid, ids).ok, true);
    assert.deepEqual(planPolicy(s, fid), ids, '이미 고른 계절에는 다시 고르지 않는다');
  }
  assert.equal(s.rngState, rng, '국책 추첨은 공용 난수를 쓰지 않는다');
  const again = createGame({ scenarioId: 's645', faction: 'baekje', seed: 5 });
  for (const fid of FACTION_IDS) if (fid !== 'baekje') assert.deepEqual(planPolicy(again, fid), s.policy[fid].ids);
  // 식량이 바닥난 나라는 농본을 세운다
  const hungry = createGame({ scenarioId: 's645', faction: 'baekje', seed: 6 });
  for (const c of citiesOf(hungry, 'silla')) c.food = 0;
  let nong = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const t = createGame({ scenarioId: 's645', faction: 'baekje', seed });
    for (const c of citiesOf(t, 'silla')) c.food = 0;
    if (planPolicy(t, 'silla').includes('nongbon')) nong++;
  }
  assert.ok(nong >= 26, `식량이 없는 신라가 농본을 세울 확률 ${nong}/40`);
  // 고유 국책은 그 나라의 성격이 드러나도록 자주 고른다
  let uniq = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const t = createGame({ scenarioId: 's645', faction: 'baekje', seed });
    if (planPolicy(t, 'tang').includes('wonjeong')) uniq++;
  }
  assert.ok(uniq >= 10, `당이 원정을 세울 확률 ${uniq}/40`);
});

test('국책 플래그: 수군은 해로 손실이 없고 산성 방비는 겨울 원정의 불이익이 없다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 7 });
  assert.equal(policyFlag(s, 'goguryeo', 'noWinter'), false);
  choosePolicies(s, 'goguryeo', ['sansen']);
  assert.equal(policyFlag(s, 'goguryeo', 'noWinter'), true);
  const b = createGame({ scenarioId: 's645', faction: 'baekje', seed: 7 });
  choosePolicies(b, 'baekje', ['sugun']);
  assert.equal(policyFlag(b, 'baekje', 'noSeaLoss'), true);
  assert.equal(policyFlag(b, 'baekje', 'seaSupply'), true);
  assert.equal(policyFlag(b, 'silla', 'noSeaLoss'), false);
});

test('다른 나라의 국책은 밀정 보고로만 알 수 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 8 });
  choosePolicies(s, 'baekje', ['gunbi']);
  planPolicy(s, 'silla');
  assert.equal(knownPolicies(s, 'goguryeo'), null, '밀정을 보내기 전에는 모른다');
  const sillaPolicies = activePolicies(s, 'silla').map((p) => p.name);
  assert.ok(sillaPolicies.length >= 1);
  const o = idleOfficers(s, 'daeya')[0];
  takeReport(s, 'geumseong', o, 'baekje', true);
  assert.deepEqual(knownPolicies(s, 'silla'), sillaPolicies, '보고서에 그 나라의 국책이 적힌다');
  assert.deepEqual(knownPolicies(s, 'baekje'), ['군비'], '아군의 국책은 그대로 안다');
  const plain = hydrate(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(knownPolicies(plain, 'silla'), sillaPolicies, '저장해도 보고서의 국책은 남는다');
});

test('모든 국책의 효과가 엔진에 연결되어 있다 (적혀 있는데 작동하지 않는 효과가 없어야 한다)', () => {
  // policyMul·policyBonus·policyFlag를 부르는 곳마다 그 인자를 끝까지 읽어 인용된 이름을 모은다
  const dir = new URL('../src/engine/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => `src/engine/${f}`);
  const used = new Set();
  for (const f of files) {
    const code = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const re = /policy(?:Mul|Bonus|Flag)\(/g;
    let m;
    while ((m = re.exec(code))) {
      let depth = 0;
      let end = m.index + m[0].length;
      for (; end < code.length; end++) {
        if (code[end] === '(') depth++;
        else if (code[end] === ')' && depth-- === 0) break;
      }
      const args = code.slice(m.index, end);
      for (const q of args.matchAll(/'([a-zA-Z]+)'/g)) used.add(q[1]);
    }
  }
  for (const p of POLICIES) {
    for (const key of Object.keys(p.mod)) assert.ok(used.has(key), `국책 ${p.name}의 '${key}' 효과를 읽는 곳이 없다`);
    for (const flag of p.flags || []) assert.ok(used.has(flag), `국책 ${p.name}의 플래그 '${flag}'을(를) 읽는 곳이 없다`);
  }
});
