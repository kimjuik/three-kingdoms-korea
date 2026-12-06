import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, getOfficer, idleOfficers, officersOfFaction } from '../src/engine/state.js';
import { gainExp } from '../src/engine/commands.js';
import { giveOrder } from '../src/engine/orders.js';
import { endTurn, stepTurn, resolveDecision } from '../src/engine/turn.js';
import { learnableTraits, pushGrowth, flushGrowth, resolveGrowth, autoGrowth, TRAIT_APTITUDE } from '../src/engine/growth.js';
import { TRAITS, TRAIT_IDS, STAT_KEYS } from '../src/data/constants.js';
import { ITEMS } from '../src/data/items.js';
import { exportJson, importJson } from '../src/engine/save.js';

/** 턴을 끝까지 돌린다. 사람 앞에 놓이는 결정은 성장 선택뿐이어야 한다 */
function runToDone(s) {
  for (let i = 0; i < 400; i++) {
    const r = stepTurn(s);
    if (r.type === 'done' || r.type === 'idle') return r;
    if (r.type === 'decision') {
      assert.equal(r.decision.type, 'growth', '다른 결정이 끼어들지 않는다');
      return r;
    }
    assert.notEqual(r.type, 'battle', '사람이 지휘할 전투가 끼어들지 않는다');
  }
  throw new Error('턴이 끝나지 않는다');
}
const pick = (s, pred) => s.pending.decisions[0].choices.findIndex(pred);

// ───────────────────────── 재능과 배울 수 있는 특기 ─────────────────────────
test('특기마다 재능을 보는 능력치가 있고, 물건으로 얻은 특기도 이미 지닌 것으로 친다', () => {
  assert.deepEqual(Object.keys(TRAIT_APTITUDE).sort(), [...TRAIT_IDS].sort(), '모든 특기에 재능이 있다');
  for (const t of TRAIT_IDS) assert.ok(STAT_KEYS.some((k) => k === TRAIT_APTITUDE[t]), `${t}의 재능은 능력치다`);
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 1 });
  const o = idleOfficers(s, 'geumseong')[0];
  const horse = Object.keys(ITEMS).find((id) => ITEMS[id].effect?.trait);
  o.traits = ['cavalry'];
  o.items = [horse];
  const pool = learnableTraits(o);
  assert.ok(!pool.includes('cavalry'));
  assert.ok(!pool.includes(ITEMS[horse].effect.trait), '물건의 특기');
  assert.equal(pool.length, TRAIT_IDS.length - 2);
});

// ───────────────────────── 사람의 장수 ─────────────────────────
test('사람의 장수가 경험 100을 채우면 저절로 크지 않고, 달이 바뀔 때 고를 선택지가 놓인다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const o = idleOfficers(s, 'saebi')[0];
  o.exp = 95; // 훈련은 일을 마친 경험 3과 훈련 경험 3을 준다
  const before = Object.fromEntries(STAT_KEYS.map((k) => [k, o[k]]));
  const traits0 = [...o.traits];
  assert.ok(giveOrder(s, 'train', { cityId: 'saebi', officerIds: [o.id] }).ok);
  assert.ok(endTurn(s).ok);
  assert.equal(o.exp, 1, '경험 95 + 훈련 6 — 100을 넘긴 몫은 성장으로 간다');
  assert.equal(o.growth, 1);
  assert.deepEqual(Object.fromEntries(STAT_KEYS.map((k) => [k, o[k]])), before, '일을 마친 때에는 아직 자라지 않는다');
  assert.equal(s.pending.decisions.length, 0, '선택지는 달이 바뀔 때 놓인다');

  const r = runToDone(s);
  assert.equal(r.type, 'done');
  assert.equal(r.pending, true, '턴을 끝낸 뒤 결정이 남아 있다');
  assert.equal(s.pending.stage, 'idle');
  const d = s.pending.decisions[0];
  assert.equal(d.type, 'growth');
  assert.equal(d.officerId, o.id);
  // 능력치는 다섯 모두, 특기는 재능 있는 것 하나와 그 밖에서 하나
  const stats = d.choices.filter((c) => c.kind === 'stat');
  const traits = d.choices.filter((c) => c.kind === 'trait');
  assert.deepEqual(stats.map((c) => c.stat), [...STAT_KEYS]);
  const learnable = learnableTraits(o);
  assert.ok(traits.length >= 1 && traits.length <= 2);
  for (const t of traits) assert.ok(learnable.includes(t.trait), '아직 배우지 않은 특기다');
  const gifted = traits.filter((t) => t.gifted);
  const hasGift = learnable.some((t) => o[TRAIT_APTITUDE[t]] >= 70);
  assert.ok(gifted.length >= (hasGift ? 1 : 0), '재능이 보이는 특기가 있으면 하나는 재능 있는 것이다');
  assert.ok(traits.length - gifted.length <= 1, '재능이 보이지 않는 특기는 많아야 하나');
  assert.equal(gifted.length, hasGift ? gifted.length : 0);
  for (const t of traits) assert.equal(o[TRAIT_APTITUDE[t]] >= 70, t.gifted, '재능 표시는 밑천 70을 따른다');
  // 성장 선택은 화칼 제안 등을 처리하는 함수로 넘어가지 않는다
  assert.equal(resolveDecision(s, true), false);
  assert.equal(s.pending.decisions.length, 1);
  assert.equal(endTurn(s).ok, false, '고르기 전에는 턴을 끝낼 수 없다');

  const idx = pick(s, (c) => c.kind === 'stat' && c.stat === 'lead');
  const res = resolveGrowth(s, idx);
  assert.ok(res.ok, res.reason);
  assert.equal(o.lead, before.lead + 1);
  assert.match(res.text, new RegExp(`^${o.name}의 통솔이 ${before.lead}에서 ${before.lead + 1}로 올랐다.$`));
  assert.ok(s.log.some((l) => l.text === res.text && l.faction === 'baekje'), '사기에 남는다');
  assert.equal(o.growth, 0);
  assert.equal(s.pending.decisions.length, 0, '남은 성장이 없으면 선택지가 더 놓이지 않는다');
  assert.deepEqual(validateState(s), []);
});

test('능력치 선택지에는 그 능력치를 밑천으로 쓰는 지닌 특기가 적힌다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const o = idleOfficers(s, 'geumseong')[0];
  o.traits = ['cavalry', 'valor', 'farm'];
  assert.ok(pushGrowth(s, o));
  const d = s.pending.decisions[0];
  const withTrait = d.choices.filter((c) => c.kind === 'trait').map((c) => c.trait);
  assert.ok(!withTrait.includes('cavalry') && !withTrait.includes('valor') && !withTrait.includes('farm'));
  // 기병·결사의 밑천은 무력, 농업의 밑천은 정치 — 재능 있는 특기는 무력이 70을 넘을 때만 하나
  const gifted = d.choices.filter((c) => c.gifted);
  for (const g of gifted) assert.ok(o[TRAIT_APTITUDE[g.trait]] >= 70);
  // 고루 뛰어난 장수(능력치가 모두 70을 넘는)에게도 특기는 둘 놓인다
  for (const k of STAT_KEYS) o[k] = 90;
  s.pending.decisions.length = 0; // 앞서 놓인 선택을 치우고 다시 놓는다
  assert.ok(pushGrowth(s, o));
  const both = s.pending.decisions[0].choices.filter((c) => c.kind === 'trait');
  assert.equal(both.length, 2);
  assert.ok(both.every((c) => c.gifted));
  assert.notEqual(both[0].trait, both[1].trait);
  s.pending.decisions.length = 0;
});

test('특기를 고르면 특기가 생기고, 같은 특기는 다시 선택지에 오르지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const o = idleOfficers(s, 'geumseong')[0];
  assert.ok(pushGrowth(s, o));
  const idx = pick(s, (c) => c.kind === 'trait');
  const t = s.pending.decisions[0].choices[idx].trait;
  const res = resolveGrowth(s, idx);
  assert.ok(res.ok);
  assert.ok(o.traits.includes(t));
  const batchim = (o.name.charCodeAt(o.name.length - 1) - 0xac00) % 28 > 0;
  const traitName = TRAITS[t].name;
  const traitBatchim = (traitName.charCodeAt(traitName.length - 1) - 0xac00) % 28 > 0;
  assert.equal(res.text, `${o.name}${batchim ? '이' : '가'} 특기「${traitName}」${traitBatchim ? '을' : '를'} 익혔다. ${TRAITS[t].desc}`, '조사는 이미 맞춰져 있다 (기록 탭에는 원문이 보인다)');
  assert.ok(res.text.startsWith(o.name) && res.text.includes(`특기「${TRAITS[t].name}」`) && res.text.endsWith(TRAITS[t].desc));
  assert.ok(!learnableTraits(o).includes(t));
  assert.equal(s.pending.decisions.length, 0, '쌓인 성장이 없으면 다시 놓이지 않는다');
  // 쌓인 성장이 있을 때 같은 장수가 다시 고른다
  const o2 = idleOfficers(s, 'geumseong')[1] || idleOfficers(s, 'geumseong')[0];
  o2.growth = 1;
  flushGrowth(s);
  assert.ok(resolveGrowth(s, 0).ok);
  assert.equal(o2.growth, 0);
  assert.equal(s.pending.decisions.length, 0);
  o.growth = 2;
  flushGrowth(s);
  assert.ok(resolveGrowth(s, pick(s, (c) => c.kind === 'stat')));
  assert.equal(o.growth, 1);
  assert.equal(s.pending.decisions.length, 1, '쌓아 둔 성장이 있으면 곧바로 다음 선택지가 놓인다');
  assert.ok(!s.pending.decisions[0].choices.some((c) => c.trait === t), '이미 익힌 특기는 다시 오르지 않는다');
  assert.ok(resolveGrowth(s, 0).ok);
  assert.equal(s.pending.decisions.length, 0);
  assert.deepEqual(validateState(s), []);
});

test('성장이 여러 번 쌓이면 한 번에 하나씩 그 수만큼 고른다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const o = idleOfficers(s, 'geumseong')[0];
  o.exp = 350;
  gainExp(s, o, 0);
  assert.equal(o.exp, 50);
  assert.equal(o.growth, 3);
  flushGrowth(s);
  assert.equal(s.pending.decisions.filter((d) => d.type === 'growth' && d.officerId === o.id).length, 1, '한 사람 앞에 한 번에 하나');
  for (let n = 3; n > 0; n--) {
    assert.equal(s.pending.decisions.length, 1);
    assert.ok(resolveGrowth(s, 0).ok);
    assert.equal(o.growth, n - 1);
  }
  assert.equal(s.pending.decisions.length, 0);
  flushGrowth(s);
  assert.equal(s.pending.decisions.length, 0);
});

test('능력치와 특기가 모두 꽉 찬 장수는 더 자라지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const o = idleOfficers(s, 'geumseong')[0];
  for (const k of STAT_KEYS) o[k] = 100;
  o.traits = [...TRAIT_IDS];
  o.exp = 120;
  gainExp(s, o, 10);
  assert.equal(o.exp, 0);
  assert.equal(o.growth || 0, 0, '성장할 것이 없으면 성장도 쌓이지 않는다');
  assert.equal(pushGrowth(s, o), false);
  assert.equal(s.pending.decisions.length, 0);
});

test('죽었거나 떠난 장수의 성장 선택은 없던 일이 된다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const o = idleOfficers(s, 'geumseong')[0];
  assert.ok(pushGrowth(s, o));
  o.status = 'dead';
  const res = resolveGrowth(s, 0);
  assert.ok(res.ok);
  assert.equal(res.text, '');
  assert.equal(s.pending.decisions.length, 0);
  assert.equal(pushGrowth(s, o), false);
  o.status = 'active';
  o.faction = 'baekje';
  assert.equal(pushGrowth(s, o), false, '다른 나라의 장수는 사람이 고르지 않는다');
});

test('쌓인 성장과 선택지는 저장본에 남는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const o = idleOfficers(s, 'geumseong')[0];
  o.growth = 2;
  flushGrowth(s);
  const back = importJson(exportJson(s)).state;
  assert.equal(getOfficer(back, o.id).growth, 2);
  assert.equal(back.pending.decisions.length, 1);
  assert.equal(back.pending.decisions[0].type, 'growth');
  assert.equal(back.pending.decisions[0].officerId, o.id);
  assert.ok(resolveGrowth(back, 0).ok);
  assert.equal(getOfficer(back, o.id).growth, 1);
  assert.equal(back.pending.decisions.length, 1, '남은 성장이 이어서 놓인다');
});

// ───────────────────────── 컴퓨터의 장수 ─────────────────────────
test('컴퓨터의 장수는 저마다 알아서 닦는다: 하던 일의 능력치, 넉넉히 닦인 뒤에는 특기', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 3 });
  const other = officersOfFaction(s, 'baekje')[0];
  const war0 = other.war;
  other.exp = 99;
  other.war = 40;
  gainExp(s, other, 3, 'war');
  assert.equal(other.war, 41, '하던 일의 능력치(무력)가 1 오른다');
  assert.ok(s.log.some((l) => l.text.includes(`${other.name}의 무력이 40에서 41로`) && l.faction === 'baekje'), '그 나라만 읽는 기록에 남는다');
  assert.equal(other.exp, 2);
  assert.equal(other.growth, undefined, '사람이 고를 성장이 쌓이지 않는다');
  assert.equal(s.pending.decisions.length, 0);
  const mine = idleOfficers(s, 'geumseong')[0];
  mine.exp = 99;
  gainExp(s, mine, 3);
  assert.equal(mine.growth, 1, '같은 세계에서 사람의 장수는 고른다');
});

test('관전 세계의 장수도 저마다 자라고, 능력치를 다 닦은 장수는 특기를 익힌다', () => {
  const o = createGame({ scenarioId: 's645', observer: true, seed: 3 });
  const [x, y] = Object.values(o.officers).filter((f) => f.status === 'active');
  const sum0 = STAT_KEYS.reduce((n, k) => n + x[k], 0);
  x.exp = 99;
  gainExp(o, x, 3);
  assert.equal(x.exp, 2);
  assert.equal(STAT_KEYS.reduce((n, k) => n + x[k], 0), sum0 + 1);
  assert.equal(o.pending.decisions.length, 0);
  assert.equal(x.growth, undefined);
  for (const k of STAT_KEYS) y[k] = 100;
  const n0 = y.traits.length;
  y.exp = 100;
  gainExp(o, y, 0, 'war');
  assert.equal(y.exp, 0);
  assert.equal(y.traits.length, n0 + 1, '닦을 능력치가 없으면 특기를 익힌다');
  assert.equal(o.pending.decisions.length, 0);
});

test('넉넉히 닦인 능력치(75 이상)의 장수는 넉넉히 닦인 뒤 특기를 익히기도 한다', () => {
  let learned = 0;
  const runs = 80;
  for (let seed = 1; seed <= runs; seed++) {
    const s = createGame({ scenarioId: 's645', observer: true, seed });
    const y = Object.values(s.officers).find((f) => f.status === 'active');
    for (const k of STAT_KEYS) y[k] = 50;
    y.war = 90;
    const n0 = y.traits.length;
    y.exp = 100;
    gainExp(s, y, 0, 'war');
    if (y.traits.length > n0) learned++;
    else assert.equal(y.war, 91);
  }
  assert.ok(learned / runs > 0.08 && learned / runs < 0.45, `특기를 익힌 비율 ${learned / runs}`);
});
