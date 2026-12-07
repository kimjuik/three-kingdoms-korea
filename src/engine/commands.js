// 내정·군사·외교 명령. 컴퓨터는 run으로 바로 실행하고, 사람은 한 달이 걸리는 명령을 접수해 두었다가
// 턴 종료에 실행한다 (engine/orders.js). 사람의 명령은 가끔 행운을 만나 대성공한다.
import {
  rnd, rndInt, rndRange, rndChance, rndPick, log,
  getCity, getOfficer, stat, hasTrait,
  idleOfficers, servingOfficers, roninInCity, hiddenInCity,
  canReach, friendlyNeighbors, neighborsOf, citiesOf, officersOfFaction, commandCap, canFormType, canAppoint, rankOf,
  atWar, allied, relation, adjustRelation, setRelation, makeAlliance, makePeace, breakAlliance, declareWar,
  troopCap, factionPower, cityPower, FACTIONS, CITIES, ITEMS,
} from './state.js';
import { launchAttack } from './war.js';
import { deployFieldArmies } from './field.js';
import { INTEL_MONTHS, SPY_COST, spyChance, takeReport } from './intel.js';
import { policyMul, policyBonus } from './policy.js';
import { oweGrowth, autoGrowth, learnableTraits } from './growth.js';
import { tieWork } from './ties.js';
import { houseWork, onAppointed, onGovernor } from './houses.js';
import { seaCrossing } from './season.js';
import { supplyOf, supplyMul } from './supply.js';
import { GEAR, GEAR_IDS, GEAR_STOCK_MAX } from '../data/gear.js';
import {
  GOLD_PER_RECRUIT, MAX_UNITS_PER_SIDE, MAX_TROOPS_PER_UNIT, MAX_MOVE_OFFICERS, TROOP_TYPE_IDS,
  STAT_NAMES,
} from '../data/constants.js';
import { clamp, withJosa } from '../core/util.js';
import { rankList, rankMinBone, boneById } from '../data/ranks.js';

/**
 * @typedef {Object} CmdCtx
 * @property {string} cityId
 * @property {string[]} officerIds
 * @property {string} [targetCityId]
 * @property {string} [targetOfficerId]
 * @property {string} [targetFactionId]
 * @property {number} [amount]
 * @property {number} [amount2]
 * @property {number} [amount3]
 * @property {string} [sub]
 * @property {Array<{officerId:string,troops:number,type:string}>} [units]
 * @property {number} [provisions]
 * @property {boolean} [breakAlliance]
 * @property {string} [itemId]
 * @property {string} [sourceOfficerId]
 * @property {string[]} [gear] 실고 가는 공성 병기
 *
 * @typedef {{ok: boolean, reason?: string, msgs?: string[], tone?: 'good'|'bad'|'neutral', data?: any}} CmdResult
 */

export const CMD_CATEGORIES = [
  { id: 'develop', name: '내정', hanja: '內政', desc: '도시를 발전시킵니다' },
  { id: 'military', name: '군사', hanja: '軍事', desc: '병사를 모으고 전쟁을 준비합니다' },
  { id: 'personnel', name: '인사', hanja: '人事', desc: '인재를 발탁하고 다스립니다' },
  { id: 'scheme', name: '계략', hanja: '計略', desc: '적을 살피고 혼란에 빠뜨립니다' },
  { id: 'diplomacy', name: '외교', hanja: '外交', desc: '다른 세력과 관계를 맺습니다' },
  { id: 'misc', name: '기타', hanja: '他', desc: '거래·포상·회의' },
];

const STAT_KEYS = ['lead', 'war', 'int', 'pol', 'cha'];
/** 특산물이 도우는 개발 분야 */
const SPEC_BONUS = { farm: 'rice', trade: 'salt', repair: 'iron' };
const cityName = (id) => CITIES[id].def.name;
const ko = (n) => Math.round(n).toLocaleString('ko-KR');

/**
 * 경험치를 주고 100이 될 때마다 한 번씩 성장한다. 사람의 장수는 무엇을 닦을지 직접 고르고(engine/growth.js),
 * 컴퓨터의 장수는 저마다 알아서 닦는다
 */
export function gainExp(state, o, amount, statKey) {
  if (!o) return;
  o.exp = (o.exp || 0) + Math.round(amount * policyMul(state, o.faction, 'exp'));
  while (o.exp >= 100) {
    o.exp -= 100;
    if (!STAT_KEYS.some((k) => o[k] < 100) && !learnableTraits(o).length) {
      o.exp = 0;
      break;
    }
    if (o.faction && o.faction === state.player && o.status === 'active') {
      // 사람의 장수는 달이 바뀔 때 무엇을 닦을지 고른다 (flushGrowth)
      oweGrowth(o);
      continue;
    }
    const text = autoGrowth(state, o, statKey);
    if (!text) {
      o.exp = 0;
      break;
    }
    log(state, text, 'info', o.faction);
  }
}

function consume(state, officerIds) {
  for (const id of officerIds) {
    const o = getOfficer(state, id);
    if (o) {
      o.acted = true;
      gainExp(state, o, 3);
    }
  }
}

/**
 * 한 달이 걸리는 명령. 사람은 접수만 해 두고 턴 종료에 결과를 받는다(engine/orders.js).
 *   pay     비용을 걷는다 — 접수 시점. 걷은 양을 돌려주어 취소하거나 못 하게 됐을 때 되돌린다
 *   effect  효과와 결과 메시지 — 실행 시점. ctx.luck이면 행운이 따라 대성공한다
 * 컴퓨터는 run으로 둘을 바로 이어 한다.
 */
function deferred(def) {
  return {
    ...def,
    deferred: true,
    run(state, ctx) {
      const err = this.can(state, ctx);
      if (err) return err;
      this.pay(state, ctx);
      return applyEffect(state, this, ctx);
    },
  };
}
const FREE = () => ({ gold: 0, food: 0 });

/** 명령의 실행 부분: 장수의 행동을 묶은 뒤 효과를 낸다 */
export function applyEffect(state, cmd, ctx) {
  for (const id of ctx.officerIds || []) {
    const o = getOfficer(state, id);
    if (o) o.acted = true;
  }
  consume(state, ctx.officerIds || []);
  return cmd.effect(state, ctx);
}

/** 행운이 따랐을 때 붙는 말 { title, text }. 고정된 말이거나 상황에 따라 고르는 함수 */
export function luckText(cmd, state, ctx) {
  return typeof cmd.luck === 'function' ? cmd.luck(state, ctx) : cmd.luck;
}

export function fail(reason, data) {
  return { ok: false, reason, data };
}
export function ok(msgs, tone = 'neutral', data) {
  return { ok: true, msgs: Array.isArray(msgs) ? msgs : [msgs], tone, data };
}

function needOfficers(state, ctx, min = 1, max = 1) {
  const ids = ctx.officerIds || [];
  if (ids.length < min) return fail('장수를 선택해 주십시오.');
  if (ids.length > max) return fail(`장수는 최대 ${max}명까지입니다.`);
  const idle = idleOfficers(state, ctx.cityId).map((o) => o.id);
  for (const id of ids) {
    if (!idle.includes(id)) {
      const o = getOfficer(state, id);
      return fail(`${o ? o.name : id}: 이미 행동했거나 부상 중입니다.`);
    }
  }
  return null;
}

const factionBonus = (state, fid, key, d = 0) => FACTIONS[fid]?.bonus?.[key] ?? d;

// ───────────────────────── 내정 ─────────────────────────
/** 개발이 대성공했을 때 붙는 말 */
const DEVELOP_LUCK = {
  farm: { title: '풍년', text: '비와 해가 알맞아 들이 황금빛으로 물들었다. 풍년입니다.' },
  trade: { title: '대상(大商)의 내왕', text: '먼 나라의 상선이 항구에 몰려들어 장이 크게 활기를 띠었다.' },
  repair: { title: '합심(合心)', text: '백성들이 자진하여 돌과 흙을 나르며 성벽을 보수했다.' },
};
function developCmd(key, id, label, weights, trait) {
  return deferred({
    id, cat: 'develop', name: label, officers: [1, 1], stat: weights[0],
    desc: { agri: '농업치를 올려 7월 수확을 늘린다.', trade: '상업치를 올려 매달 세수를 늘린다.', defense: '방어치를 올려 성문과 성벽을 튼튼히 한다.' }[key],
    can: (state, ctx) => needOfficers(state, ctx),
    pay: FREE,
    luck: DEVELOP_LUCK[id],
    effect(state, ctx) {
      const o = getOfficer(state, ctx.officerIds[0]);
      const c = getCity(state, ctx.cityId);
      const base = stat(state, o, weights[0]) * weights[2] + stat(state, o, weights[1]) * weights[3];
      let gain = base * 0.36 * rndRange(state, 0.8, 1.2) * (0.5 + c.order / 200) * Math.max(0, 1 - c[key] / 1100);
      if (hasTrait(state, o, trait)) gain *= 1.5;
      gain *= tieWork(state, o) * houseWork(state, o); // 같은 성에 벗이 있으면 일이 잘 풀리고(engine/ties.js), 가문의 신뢰도 일에 스민다(engine/houses.js)
      if (SPEC_BONUS[id] && state.cities[c.id] && CITIES[c.id].def.spec === SPEC_BONUS[id]) gain *= 1.3;
      if (key === 'agri') gain *= policyMul(state, c.owner, 'farmGain', 0.2);
      else if (key === 'trade') gain *= policyMul(state, c.owner, 'tradeGain', 0.2);
      else gain *= policyMul(state, c.owner, 'repairGain', 0.2);
      if (ctx.luck) gain *= 2;
      gain = Math.round(gain);
      if (gain < 1) {
        return ok([c[key] >= 990 ? `${o.name}: ${cityName(c.id)}의 ${label}은(는) 더 이상 발전할 여지가 없습니다.` : `${o.name}: ${label} 개발을 시도했으나 성과가 없었습니다.`], 'neutral', { gain: 0 });
      }
      c[key] = Math.min(999, c[key] + gain);
      gainExp(state, o, 4, weights[0]);
      // 행운: 풍년에는 곡식이, 큰장이 서면 금이 당장 굴러들어 온다
      let extra = '';
      if (ctx.luck && key === 'agri') {
        const food = Math.round(200 + c.agri * 1.5);
        c.food += food;
        extra = ` 곡식 ${ko(food)}이(가) 창고에 쌓였습니다.`;
      } else if (ctx.luck && key === 'trade') {
        const gold = Math.round(150 + c.trade * 0.6);
        c.gold += gold;
        extra = ` 금 ${ko(gold)}이(가) 들어왔습니다.`;
      }
      return ok([`${o.name}: ${cityName(c.id)}의 ${label}을(를) 개발해 ${label}치가 ${gain} 올랐습니다. (현재 ${Math.round(c[key])})${extra}`], 'good', { gain });
    },
  });
}
const farm = developCmd('agri', 'farm', '농업', ['pol', 'int', 0.6, 0.4], 'farm');
const tradeDev = developCmd('trade', 'trade', '상업', ['pol', 'cha', 0.4, 0.6], 'trade');
const repair = developCmd('defense', 'repair', '보수', ['lead', 'int', 0.5, 0.5], 'build');

const patrol = deferred({
  id: 'patrol', cat: 'develop', name: '순찰', officers: [1, 1], stat: 'war', desc: '치안을 높여 세수와 수확을 늘린다.',
  can: (state, ctx) => needOfficers(state, ctx),
  pay: FREE,
  luck: { title: '태평(太平)', text: '백성들이 스스로 질서를 지키니 도성이 태평하다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    let gain = (stat(state, o, 'war') * 0.4 + stat(state, o, 'cha') * 0.6) * 0.2 * (1.25 - c.order / 100) * rndRange(state, 0.8, 1.2);
    if (hasTrait(state, o, 'charm')) gain *= 1.3;
    gain *= tieWork(state, o) * houseWork(state, o);
    gain *= policyMul(state, c.owner, 'patrolGain', 0.2);
    if (ctx.luck) gain *= 2;
    gain = c.order >= 100 ? 0 : Math.round(gain);
    c.order = clamp(c.order + gain, 0, 100);
    return ok([gain > 0 ? `${o.name}: 도성을 순찰해 ${cityName(c.id)}의 치안이 ${gain} 올랐습니다. (현재 ${Math.round(c.order)})` : `${o.name}: 이 도시는 이미 태평합니다.`], gain > 0 ? 'good' : 'neutral', { gain });
  },
});

// ───────────────────────── 군사 ─────────────────────────
/** 이번 달에 징병을 명했지만 아직 병사가 되지 않은 수. 턴 종료에 들어오지만 병력 상한과 인구 자리를 이미 차지한다 */
export function reservedLevy(state, cityId) {
  return (state.pending?.orders || []).reduce((sum, o) => (o.cmdId === 'levy' && o.cityId === cityId ? sum + Math.floor(o.ctx?.amount || 0) : sum), 0);
}

/** 징병 가능량 (금·인구·상한·장수 능력 반영) */
export function maxRecruit(state, cityId, officer) {
  const c = getCity(state, cityId);
  const costMult = factionBonus(state, c.owner, 'recruitCost', 1);
  const byGold = Math.floor(c.gold / (GOLD_PER_RECRUIT * costMult));
  const reserved = reservedLevy(state, cityId);
  const byCap = Math.max(0, troopCap(state, c) - c.troops - reserved);
  const byPop = Math.max(0, Math.floor(c.pop - reserved - 5000));
  let n = Math.min(byGold, byCap, byPop);
  if (officer) {
    const eff = 0.55 + (stat(state, officer, 'cha') * 0.5 + stat(state, officer, 'war') * 0.5) / 200;
    n = Math.floor(n * eff);
    if (hasTrait(state, officer, 'recruit')) n = Math.floor(n * 1.1);
  }
  return Math.max(0, Math.floor(n * policyMul(state, c.owner, 'levyAmount')));
}

export const levyCostOf = (state, c, n) => Math.ceil(n * GOLD_PER_RECRUIT * factionBonus(state, c.owner, 'recruitCost', 1) * policyMul(state, c.owner, 'levyCost', 0.2));

const levy = deferred({
  id: 'levy', cat: 'military', name: '징병', officers: [1, 1], stat: 'cha', desc: '인구를 병사로 모은다. 금이 들고 치안이 조금 내려간다.',
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    const max = maxRecruit(state, ctx.cityId, getOfficer(state, ctx.officerIds[0]));
    if (max <= 0) return fail('징병할 수 없습니다. (금·인구 부족 또는 병력 상한)');
    if (!(ctx.amount > 0)) return fail('병력을 입력해 주십시오.');
    if (ctx.amount > max) return fail(`최대 ${ko(max)}명까지 모을 수 있습니다.`);
    return null;
  },
  pay(state, ctx) {
    const c = getCity(state, ctx.cityId);
    const cost = levyCostOf(state, c, Math.floor(ctx.amount));
    c.gold -= cost;
    return { gold: cost, food: 0 };
  },
  luck: { title: '종군(從軍)', text: '장정들이 다투어 군문에 모여들었다. 이미 길러진 병사들이었다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    const n = Math.floor(ctx.amount);
    const cost = levyCostOf(state, c, n);
    c.pop -= n;
    // 행운: 이미 길러진 장정들이라 훈련도가 떨어지지 않고 치안도 흔들리지 않는다
    if (!ctx.luck) c.training = Math.round((c.training * c.troops + 15 * n) / (c.troops + n));
    c.troops += n;
    const orderLoss = ctx.luck ? 0 : (2 + n / 4000) * (hasTrait(state, o, 'recruit') ? 0.5 : 1);
    c.order = clamp(c.order - orderLoss, 0, 100);
    const done = ctx.luck
      ? `백성 ${ko(n)}명을 징집해 병사로 삼았습니다. 이미 길러진 장정들이라 훈련도가 떨어지지 않았습니다. (금 ${ko(cost)} 소비)`
      : `백성 ${ko(n)}명을 징집해 병사로 삼았습니다. (금 ${ko(cost)} 소비, 치안 ${orderLoss.toFixed(1)} 하락)`;
    return ok([`${o.name}: ${done}`], 'good', { troops: n });
  },
});
const train = deferred({
  id: 'train', cat: 'military', name: '훈련', officers: [1, 1], stat: 'war', desc: '훈련도와 사기를 올린다.',
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    if (getCity(state, ctx.cityId).troops <= 0) return fail('훈련시킬 병사가 없습니다.');
    return null;
  },
  pay: FREE,
  luck: { title: '독기(毒氣)', text: '병사들이 독기를 품어 훈련 성과가 크게 좋아졌습니다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    let gain = (stat(state, o, 'war') * 0.5 + stat(state, o, 'lead') * 0.5) * 0.24 * (1.1 - c.training / 110) * rndRange(state, 0.85, 1.15);
    if (hasTrait(state, o, 'drill')) gain *= 1.5;
    gain *= tieWork(state, o) * houseWork(state, o);
    if (CITIES[c.id].def.spec === 'horse') gain *= 1.3;
    gain *= 1 + factionBonus(state, c.owner, 'trainBonus', 0);
    gain *= policyMul(state, c.owner, 'trainGain', 0.2) * supplyMul(supplyOf(state, c.id));
    if (ctx.luck) gain *= 2;
    gain = c.training >= 100 ? 0 : Math.round(gain);
    c.training = clamp(c.training + gain, 0, 100);
    c.morale = clamp(c.morale + (ctx.luck ? 6 : 2), 0, 100);
    gainExp(state, o, 3, 'war');
    return ok([`${o.name}: 군대를 훈련해 훈련도가 ${gain} 올랐습니다. (현재 ${Math.round(c.training)})`], 'good', { gain });
  },
});
// 이동·수송도 한 달 짜리 명령이다: 접수할 때 싣을 병력·물자를 출발 성에서 빼 두고(다른 명령이 쓰지 못하게)
// 턴 종료에 목적지에 내린다. 컴퓨터와 테스트가 쓰는 run은 pay와 effect를 바로 이어 한다
const moveCargo = (ctx) => ({
  troops: Math.max(0, Math.floor(ctx.amount || 0)),
  gold: Math.max(0, Math.floor(ctx.amount2 || 0)),
  food: Math.max(0, Math.floor(ctx.amount3 || 0)),
});
const move = deferred({
  id: 'move', cat: 'military', name: '이동·수송', officers: [1, MAX_MOVE_OFFICERS], stat: 'lead', target: 'friendlyCity',
  desc: '장수와 병력·금·식량을 이웃한 아군 도시로 보낸다. 싣은 것은 접수할 때 출발 성에서 빠지고, 그 달이 끝날 때 도착한다.',
  can(state, ctx) {
    const e = needOfficers(state, ctx, 1, MAX_MOVE_OFFICERS);
    if (e) return e;
    const c = getCity(state, ctx.cityId);
    const t = ctx.targetCityId ? getCity(state, ctx.targetCityId) : null;
    if (!t) return fail('목적지 도시를 선택해 주십시오.');
    if (t.owner !== c.owner) return fail('아군 도시만 목적지로 삼을 수 있습니다.');
    if (!friendlyNeighbors(state, ctx.cityId).includes(t.id)) return fail('육로·해로로 연결된 이웃 도시만 가능합니다.');
    if ((ctx.amount || 0) > c.troops) return fail('병력이 부족합니다.');
    if ((ctx.amount2 || 0) > c.gold) return fail('금이 부족합니다.');
    if ((ctx.amount3 || 0) > c.food) return fail('식량이 부족합니다.');
    return null;
  },
  /** 싣고 갈 병력·금·식량을 미리 성에서 뺀다. 명령이 거두어지거나 못 이루어지면 orders.js가 되돌린다 */
  pay(state, ctx) {
    const c = getCity(state, ctx.cityId);
    const { troops, gold, food } = moveCargo(ctx);
    c.troops -= troops;
    c.gold -= gold;
    c.food -= food;
    return { gold, food, troops };
  },
  luck: { title: '순풍(順風)', text: '길이 막히지 않아 수송대가 힘들이지 않고 이르렀다. 병사들의 사기가 올랐다.' },
  effect(state, ctx) {
    const c = getCity(state, ctx.cityId);
    const t = getCity(state, ctx.targetCityId);
    const { troops, gold, food } = moveCargo(ctx);
    if (troops > 0) {
      t.training = Math.round((t.training * t.troops + c.training * troops) / (t.troops + troops));
      t.morale = Math.round((t.morale * t.troops + c.morale * troops) / (t.troops + troops));
      if (ctx.luck) t.morale = clamp(t.morale + 8, 0, 100);
      t.troops += troops;
    }
    t.gold += gold;
    t.food += food;
    const names = ctx.officerIds.map((id) => getOfficer(state, id).name);
    for (const id of ctx.officerIds) getOfficer(state, id).city = t.id;
    const parts = [];
    if (troops) parts.push(`병사 ${ko(troops)}`);
    if (gold) parts.push(`금 ${ko(gold)}`);
    if (food) parts.push(`식량 ${ko(food)}`);
    const arrived = `${withJosa(names.join(', '), '이가')} ${parts.length ? `${parts.join(', ')}과(와) ` : ''}${cityName(t.id)}(으)로 이동했습니다.`;
    return ok(ctx.luck && troops ? [arrived, '(순풍을 타고 가 병사들의 사기가 8 올랐다)'] : [arrived], 'neutral', { to: t.id });
  },
});

const attack = {
  id: 'attack', cat: 'military', name: '전쟁', officers: [1, MAX_UNITS_PER_SIDE], stat: 'lead', target: 'enemyCity',
  desc: '부대를 편성해 적 성을 공략한다. 전투는 별도의 전술 지도에서 직접 지휘한다.',
  can(state, ctx) {
    const e = needOfficers(state, ctx, 1, MAX_UNITS_PER_SIDE);
    if (e) return e;
    const c = getCity(state, ctx.cityId);
    const onMap = !!ctx.onMap || !!state.settings?.onMapBattle;
    const t = ctx.targetCityId ? getCity(state, ctx.targetCityId) : null;
    if (!t) {
      // 원맵 전투에서는 목표를 정하지 않고 먼저 지도에 내보낸 뒤 직접 지휘할 수 있다
      if (!onMap) return fail('공격 대상 도시를 선택해 주십시오.');
    } else {
      if (t.owner === c.owner) return fail('아군 도시는 공격할 수 없습니다.');
      if (t.owner === 'neutral' && c.owner === 'neutral') return fail('재야 세력끼리는 칠 수 없습니다.');
      const reach = canReach(state, c.id, t.id);
      if (!reach.ok) return fail(reach.reason);
      // 해로는 계절에 따라 떠날 수 없거나 풍랑이 크다 (engine/season.js)
      if (reach.sea) {
        const cross = seaCrossing(state, c.owner, state.turn.month, ctx.officerIds.some((id) => hasTrait(state, getOfficer(state, id), 'navy')));
        if (!cross.ok) return fail(cross.reason);
      }
      if (allied(state, c.owner, t.owner) && !ctx.breakAlliance) return fail('동맹 세력입니다. 동맹을 깨야 공격할 수 있습니다.');
    }
    if (!ctx.units || !ctx.units.length) return fail('출전 부대를 편성해 주십시오.');
    let total = 0;
    const seen = new Set();
    for (const u of ctx.units) {
      if (seen.has(u.officerId)) return fail('같은 장수를 두 번 편성할 수 없습니다.');
      seen.add(u.officerId);
      if (!ctx.officerIds.includes(u.officerId)) return fail('편성되지 않은 장수가 있습니다.');
      if (!TROOP_TYPE_IDS.includes(u.type)) return fail('잘못된 병종입니다.');
      if (!(u.troops > 0)) return fail('병력이 0인 부대가 있습니다.');
      if (u.troops > MAX_TROOPS_PER_UNIT) return fail(`부대당 병력은 ${ko(MAX_TROOPS_PER_UNIT)}명까지입니다.`);
      const cap = commandCap(state, getOfficer(state, u.officerId));
      if (u.troops > cap) return fail(`${getOfficer(state, u.officerId).name}의 지휘 한도(${ko(cap)}명)를 넘었습니다.`);
      const tf = canFormType(state, getOfficer(state, u.officerId), u.type, c.id);
      if (!tf.ok) return fail(`${getOfficer(state, u.officerId).name}: ${tf.reason}`);
      total += u.troops;
    }
    if (total > c.troops) return fail('보유 병력보다 많이 출전시킬 수 없습니다.');
    if ((ctx.provisions || 0) > c.food) return fail('군량이 부족합니다.');
    if (total < 500) return fail('병력이 너무 적습니다. (최소 500)');
    // 병기: 성에 쌓아 둔 것만 한 번씩 실고 간다 (src/data/gear.js)
    const gear = ctx.gear || [];
    if (new Set(gear).size !== gear.length) return fail('같은 병기를 두 번 싣을 수 없습니다.');
    for (const id of gear) {
      if (!GEAR[id]) return fail('없는 병기입니다.');
      if (!((c.gear?.[id] || 0) > 0) && !(state.pending?.orders || []).some((o) => o.cmdId === 'gear' && o.cityId === c.id && o.ctx?.sub === id)) return fail(`${GEAR[id].name}이(가) 없습니다. [병기]로 먼저 만드십시오.`);
    }
    return null;
  },
  run(state, ctx) {
    const err = this.can(state, ctx);
    if (err) return err;
    const c = getCity(state, ctx.cityId);
    const t = ctx.targetCityId ? getCity(state, ctx.targetCityId) : null;
    if (t && c.owner !== 'neutral' && t.owner !== 'neutral' && !atWar(state, c.owner, t.owner)) declareWar(state, c.owner, t.owner, '침공');
    if (t && allied(state, c.owner, t.owner)) breakAlliance(state, c.owner, t.owner);
    const reach = t ? canReach(state, c.id, t.id) : { ok: true, sea: false };
    const total = ctx.units.reduce((s, u) => s + u.troops, 0);
    const hasNavy = ctx.officerIds.some((id) => hasTrait(state, getOfficer(state, id), 'navy'));
    // 해로를 건너는데 수군 특기가 없으면 풍랑으로 병력을 잃는다 (장마철에는 아예 뜨지 못한다)
    let lost = 0;
    if (reach.sea && !hasNavy) {
      const cross = seaCrossing(state, c.owner, state.turn.month, hasNavy);
      if (!cross.ok) return fail(cross.reason);
      lost = Math.round(total * cross.loss);
      let remain = lost;
      for (const u of ctx.units) {
        const cut = Math.min(Math.max(0, u.troops - 1), remain);
        u.troops -= cut;
        remain -= cut;
      }
    }
    const unitList = ctx.units.filter((u) => u.troops > 0);
    const sailed = [`${FACTIONS[c.owner].name}군이 ${t ? `${cityName(t.id)}(으)로 ` : ''}${unitList.length}개 부대 ${ko(unitList.reduce((s, u) => s + u.troops, 0))}명을 이끌고 출진했습니다.`];
    if (lost) sailed.push(`해로의 풍랑으로 ${ko(lost)}명을 잃었습니다.`);

    // 원맵 모드: 병력·군량은 deployFieldArmies가 도시에서 가져가고, 부대는 지도 위 야전군으로 출진한다
    if (ctx.onMap || state.settings?.onMapBattle) {
      if (!unitList.length) return fail('해로의 풍랑으로 원정군이 궤멸했습니다.');
      const dep = deployFieldArmies(state, {
        fromCityId: c.id,
        targetCityId: t ? t.id : null,
        units: unitList,
        provisions: ctx.provisions || 0,
        breakAlliance: true,
        stance: ctx.stance === 'defend' ? 'defend' : 'attack',
      });
      if (!dep.ok) return fail(dep.reason);
      return ok(sailed, 'good', { armies: dep.armies, onMap: true });
    }
    c.troops -= total;
    c.food -= ctx.provisions || 0;
    // 실고 간 병기는 병기고에서 뺀다. 쓰고 남은 것은 돌아오지 않는다
    for (const id of ctx.gear || []) c.gear[id] = Math.max(0, (c.gear[id] || 0) - 1);
    for (const id of ctx.officerIds) {
      const o = getOfficer(state, id);
      o.acted = true;
      o.mission = { type: 'attack', target: t.id, from: c.id };
    }
    if (!unitList.length) return fail('해로의 풍랑으로 원정군이 궤멸했습니다.');
    const ctxBattle = launchAttack(state, {
      from: c.id, to: t.id, units: unitList, provisions: ctx.provisions || 0, bySea: !!reach.sea, gear: ctx.gear || [],
    });
    state.pending.battles.push(ctxBattle);
    return ok(sailed, 'neutral', { battle: ctxBattle });
  },
};

/** 성에 둘 수 있는 병기의 수 */
export { GEAR_STOCK_MAX };
/** 병기 제작: 한 달 걸려 공성 병기를 하나 만든다. 전쟁을 일으킬 때 실고 간다 */
const gearCmd = deferred({
  id: 'gear', cat: 'military', name: '병기', officers: [1, 1], stat: 'int', desc: '공성 병기를 만든다. 전쟁을 일으킬 때 실고 간다.',
  subs: GEAR_IDS.map((id) => ({ id, name: GEAR[id].name, cost: GEAR[id].cost, desc: GEAR[id].desc })),
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    const def = GEAR[ctx.sub];
    if (!def) return fail('만들 병기를 선택해 주십시오.');
    const c = getCity(state, ctx.cityId);
    const o = getOfficer(state, ctx.officerIds[0]);
    if (c.gold < def.cost) return fail('금이 부족합니다.');
    if ((c.gear?.[def.id] || 0) >= GEAR_STOCK_MAX) return fail(`${def.name}은(는) ${GEAR_STOCK_MAX}개까지 둘 수 있습니다.`);
    // 포석은 정교한 기계라 공성에 밝은 장수가 만들어야 한다
    if (def.id === 'poseok' && !hasTrait(state, o, 'siege') && stat(state, o, 'int') < 70) return fail('포석은 공성 특기가 있거나 지력 70 이상인 장수가 만들 수 있습니다.');
    return null;
  },
  pay(state, ctx) {
    const c = getCity(state, ctx.cityId);
    const cost = GEAR[ctx.sub].cost;
    c.gold -= cost;
    return { gold: cost, food: 0 };
  },
  luck: { title: '명장(名匠)', text: '장인이 손이 풀려 하나를 더 만들었다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    const def = GEAR[ctx.sub];
    c.gear = c.gear || {};
    const n = ctx.luck ? 2 : 1;
    c.gear[def.id] = Math.min(GEAR_STOCK_MAX, (c.gear[def.id] || 0) + n);
    return ok([`${o.name}: ${def.name}을(를) ${n > 1 ? '둘' : '하나'} 만들었습니다. (${cityName(c.id)} 보유 ${c.gear[def.id]})`], 'good', { gear: def.id, n });
  },
});

const market = deferred({
  id: 'market', cat: 'misc', name: '거래', officers: [1, 1], stat: 'pol', desc: '상인과 식량을 사고판다. 계절에 따라 가격이 다르다.',
  subs: [
    { id: 'buy', name: '식량 구매', desc: '금으로 식량을 산다.' },
    { id: 'sell', name: '식량 판매', desc: '식량을 팔아 금을 얻는다.' },
  ],
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    if (!ctx.sub || !['buy', 'sell'].includes(ctx.sub)) return fail('거래 종류를 선택해 주십시오.');
    const c = getCity(state, ctx.cityId);
    if (!(ctx.amount > 0)) return fail('수량을 입력해 주십시오.');
    if (ctx.sub === 'buy' && ctx.amount > c.gold) return fail('금이 부족합니다.');
    if (ctx.sub === 'sell' && ctx.amount > c.food) return fail('식량이 부족합니다.');
    return null;
  },
  pay(state, ctx) {
    const c = getCity(state, ctx.cityId);
    if (ctx.sub === 'buy') {
      const gold = Math.floor(ctx.amount);
      c.gold -= gold;
      return { gold, food: 0 };
    }
    const food = Math.floor(ctx.amount);
    c.food -= food;
    return { gold: 0, food };
  },
  luck: { title: '흥정', text: '상인이 급한 사정에 좋은 값을 맞추었다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    const rate = marketRate(state, ctx.cityId, o);
    // 행운: 살 때는 더 많이, 팔 때는 더 비싸게
    if (ctx.luck) {
      rate.buy = Math.round(rate.buy * 13) / 10;
      rate.sell = Math.max(1, Math.round(rate.sell / 1.3));
    }
    if (ctx.sub === 'buy') {
      const gold = Math.floor(ctx.amount);
      const food = Math.floor(gold * rate.buy);
      c.food += food;
      return ok([`${o.name}: 금 ${ko(gold)}으로 식량 ${ko(food)}을(를) 샀습니다.`], 'good', { food, gold });
    }
    const food = Math.floor(ctx.amount);
    const gold = Math.floor(food / rate.sell);
    c.gold += gold;
    return ok([`${o.name}: 식량 ${ko(food)}을(를) 팔아 금 ${ko(gold)}을(를) 얻었습니다.`], 'good', { food, gold });
  },
});

/** 식량 가격: buy = 금 1당 식량, sell = 금 1을 얻는 데 필요한 식량 */
export function marketRate(state, cityId, officer) {
  const m = state.turn.month;
  let buy = 8;
  if (m >= 8 && m <= 10) buy = 10;
  else if (m >= 3 && m <= 5) buy = 6;
  if (officer && hasTrait(state, officer, 'trade')) buy *= 1.1;
  buy *= policyMul(state, getCity(state, cityId)?.owner, 'marketBuy');
  return { buy: Math.round(buy * 10) / 10, sell: officer && hasTrait(state, officer, 'trade') ? 18 : 20 };
}

// ───────────────────────── 인사 ─────────────────────────
const search = deferred({
  id: 'search', cat: 'personnel', name: '수색', officers: [1, 1], stat: 'cha', desc: '도시 주변을 수색해 금·식량·인재·보물을 찾는다.',
  can: (state, ctx) => needOfficers(state, ctx),
  pay: FREE,
  luck: { title: '발견(發見)', text: '뜻밖의 곳에서 귀한 것을 찾아냈다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    const cha = stat(state, o, 'cha');
    // 낮은 판이 좋은 것이다. 학문 특기와 구재 국책은 판을 낮춰 좋은 것을 찾기 쉽게 한다
    const roll = (rnd(state) * (hasTrait(state, o, 'lore') ? 1 : 1.25)) / policyMul(state, c.owner, 'search', 0.2);
    const hidden = hiddenInCity(state, c.id);
    // 행운이면 그 도시에서 가장 귀한 것(인재 → 보물 → 재물)을 찾는다
    if (hidden.length && (ctx.luck || rndChance(state, 0.4 + cha / 300))) {
      const t = rndPick(state, hidden);
      t.status = 'active';
      t.faction = null;
      t.city = c.id;
      c.order = clamp(c.order + 1, 0, 100);
      log(state, `${o.name}이(가) ${cityName(c.id)}에서 재야의 인재 ${t.name}을(를) 발견했습니다.`, 'good', c.owner);
      return ok([`${o.name}: 재야의 인재 ${t.name}(${t.hanja})을(를) 발견했습니다! 등용해 보십시오.`], 'good', { found: t.id });
    }
    if ((ctx.luck || roll < 0.07) && state.flags.itemPool.length) {
      const itemId = rndPick(state, state.flags.itemPool);
      state.flags.itemPool = state.flags.itemPool.filter((x) => x !== itemId);
      const item = ITEMS[itemId];
      const cur = o.items.find((id) => ITEMS[id].type === item.type);
      if (cur) {
        c.items.push(cur);
        o.items = o.items.filter((id) => id !== cur);
      }
      o.items.push(itemId);
      log(state, `${o.name}이(가) 보물 ${item.name}을(를) 찾았습니다.`, 'good', c.owner);
      return ok([`${o.name}: 보물 ${item.name}(${item.hanja})을(를) 찾아 손에 넣었습니다! ${item.desc}`], 'good', { item: itemId });
    }
    if (roll < 0.3 || ctx.luck) {
      const gold = Math.round((40 + cha * 4) * rndRange(state, 0.6, 1.4) * (ctx.luck ? 2 : 1));
      c.gold += gold;
      return ok([`${o.name}: 땅속에 묻힌 재물을 발견해 금 ${ko(gold)}을(를) 얻었습니다.`], 'good', { gold });
    }
    if (roll < 0.55) {
      const food = Math.round((300 + cha * 18) * rndRange(state, 0.6, 1.4));
      c.food += food;
      return ok([`${o.name}: 숨겨진 곡식을 찾아 식량 ${ko(food)}을(를) 얻었습니다.`], 'good', { food });
    }
    c.order = clamp(c.order + 2, 0, 100);
    return ok([`${o.name}: 특별한 것은 찾지 못했지만 백성을 살피어 치안이 2 올랐습니다.`], 'neutral');
  },
});
/** 이 재야 인재를 설득하러 간 장수가 이미 있는가 (접수된 등용 명령) */
export const beingRecruited = (state, officerId) =>
  (state.pending?.orders || []).some((o) => o.cmdId === 'recruit' && o.ctx?.targetOfficerId === officerId);

const recruit = deferred({
  id: 'recruit', cat: 'personnel', name: '등용', officers: [1, 1], stat: 'cha', target: 'ronin', desc: '이 도시에 있는 재야 인재를 등용한다.',
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    const t = ctx.targetOfficerId ? getOfficer(state, ctx.targetOfficerId) : null;
    if (!t) return fail('등용할 인재를 선택해 주십시오.');
    if (t.status !== 'active' || t.faction !== null) return fail('재야 인재만 등용할 수 있습니다.');
    if (t.city !== ctx.cityId) return fail('같은 도시에 있는 인재만 등용할 수 있습니다.');
    if (beingRecruited(state, t.id)) return fail(`${t.name}을(를) 설득하러 간 장수가 있습니다. 턴 종료에 결과가 납니다.`);
    return null;
  },
  pay: FREE,
  luck: { title: '지현(知賢)', text: '인재는 이미 벼슬에 뜻을 두고 있었다. 기꺼이 응했다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const t = getOfficer(state, ctx.targetOfficerId);
    const c = getCity(state, ctx.cityId);
    const talent = (t.lead + t.war + t.int + t.pol + t.cha) / 5;
    let p = 0.3 + stat(state, o, 'cha') / 300 + stat(state, o, 'pol') / 500 + factionBonus(state, c.owner, 'recruitChance', 0) + (100 - t.loyalty) / 600;
    if (hasTrait(state, o, 'charm')) p += 0.2;
    p += policyBonus(state, c.owner, 'recruitChance');
    p -= Math.max(0, talent - 70) / 180;
    p = clamp(p, 0.05, 0.95);
    if (!ctx.luck && !rndChance(state, p)) {
      return ok([`${t.name}: "관직에는 뜻이 없습니다." — ${o.name}의 등용을 거절당했습니다. (성공률 ${Math.round(p * 100)}%)`], 'bad', { success: false, chance: p });
    }
    t.faction = c.owner;
    t.rank = rankList(c.owner).length - 1;
    t.loyalty = Math.min(100, Math.round(72 + stat(state, o, 'cha') / 10));
    t.joined = state.turn.year;
    if (c.owner === state.player) state.stats.officersRecruited++;
    log(state, `${t.name}이(가) ${FACTIONS[c.owner].name}에 등용되었습니다.`, 'good', c.owner === state.player ? state.player : null);
    return ok([`${t.name}: "어리석은 몸이나 힘을 다하겠습니다." — 등용에 성공했습니다!`], 'good', { success: true, chance: p });
  },
});
const govern = {
  id: 'govern', cat: 'personnel', name: '태수 임명', officers: [0, 0], free: true, target: 'ownOfficer', desc: '도시의 태수를 정한다. 정치가 높을수록 수입이, 통솔이 높을수록 방어가 오른다. 앉아 있던 태수를 다른 가문이 대신하면 가문의 신뢰가 움직인다.',
  can(state, ctx) {
    const t = ctx.targetOfficerId ? getOfficer(state, ctx.targetOfficerId) : null;
    if (!t) return fail('태수로 임명할 장수를 선택해 주십시오.');
    const c = getCity(state, ctx.cityId);
    if (t.status !== 'active' || t.city !== ctx.cityId || t.faction !== c.owner) return fail('이 도시에 있는 아군 장수만 임명할 수 있습니다.');
    // 이미 태수인 사람을 다시 임명하는 일은 아무것도 바꾸지 않는다 (가문의 신뢰를 거저 쌓는 길도 막는다)
    if (c.governor === t.id) return fail('이미 이 성의 태수입니다.');
    return null;
  },
  run(state, ctx) {
    const err = this.can(state, ctx);
    if (err) return err;
    const t = getOfficer(state, ctx.targetOfficerId);
    const c = getCity(state, ctx.cityId);
    const houseNote = onGovernor(state, t, c.governor);
    c.governor = t.id;
    return ok([`${t.name}을(를) ${cityName(c.id)}의 태수로 임명했습니다.${houseNote ? ` (${houseNote})` : ''}`], 'neutral', { governor: t.id });
  },
};

const reward = {
  id: 'reward', cat: 'personnel', name: '포상', officers: [0, 0], free: true, target: 'ownOfficer', desc: '금 100을 주어 장수의 충성도를 올린다. (장수 행동을 소모하지 않는다)',
  can(state, ctx) {
    const t = ctx.targetOfficerId ? getOfficer(state, ctx.targetOfficerId) : null;
    const c = getCity(state, ctx.cityId);
    if (!t) return fail('포상할 장수를 선택해 주십시오.');
    if (t.status !== 'active' || t.city !== ctx.cityId || t.faction !== c.owner) return fail('이 도시의 아군 장수만 가능합니다.');
    if (state.factions[c.owner]?.ruler === t.id) return fail('군주는 포상할 필요가 없습니다.');
    if (t.loyalty >= 100) return fail('이미 충성도가 최고입니다.');
    if (c.gold < 100) return fail('금이 부족합니다. (100 필요)');
    if (t.rewardedTurn === state.turn.no) return fail('이번 달에는 이미 포상했습니다.');
    return null;
  },
  run(state, ctx) {
    const err = this.can(state, ctx);
    if (err) return err;
    const t = getOfficer(state, ctx.targetOfficerId);
    const c = getCity(state, ctx.cityId);
    const ruler = getOfficer(state, state.factions[c.owner].ruler);
    c.gold -= 100;
    const gain = 8 + Math.round((ruler ? stat(state, ruler, 'cha') : 50) / 20);
    t.loyalty = clamp(t.loyalty + gain, 0, 100);
    t.rewardedTurn = state.turn.no;
    return ok([`${t.name}에게 금 100을 내려 충성도가 ${gain} 올랐습니다. (현재 ${t.loyalty})`], 'good', { loyalty: t.loyalty });
  },
};

const give = {
  id: 'give', cat: 'personnel', name: '하사', officers: [0, 0], free: true, target: 'ownOfficer', desc: '도시 보물고나 다른 장수가 가진 보물을 장수에게 준다.',
  can(state, ctx) {
    const c = getCity(state, ctx.cityId);
    const item = ctx.itemId ? ITEMS[ctx.itemId] : null;
    if (!item) return fail('줄 보물을 선택해 주십시오.');
    const src = ctx.sourceOfficerId ? getOfficer(state, ctx.sourceOfficerId) : null;
    const inCity = c.items.includes(ctx.itemId);
    if (!inCity && !(src && src.status === 'active' && src.city === c.id && src.items.includes(ctx.itemId))) return fail('이 도시에서 찾을 수 없는 보물입니다.');
    const t = ctx.targetOfficerId ? getOfficer(state, ctx.targetOfficerId) : null;
    if (!t) return fail('받을 장수를 선택해 주십시오.');
    if (t.status !== 'active' || t.city !== c.id || t.faction !== c.owner) return fail('이 도시의 아군 장수에게만 줄 수 있습니다.');
    if (t.id === ctx.sourceOfficerId) return fail('같은 장수입니다.');
    if (t.items.some((id) => ITEMS[id].type === item.type)) return fail('받을 장수가 같은 종류의 보물을 이미 가지고 있습니다.');
    return null;
  },
  run(state, ctx) {
    const err = this.can(state, ctx);
    if (err) return err;
    const t = getOfficer(state, ctx.targetOfficerId);
    const c = getCity(state, ctx.cityId);
    const item = ITEMS[ctx.itemId];
    if (c.items.includes(ctx.itemId)) c.items = c.items.filter((x) => x !== ctx.itemId);
    else {
      const src = getOfficer(state, ctx.sourceOfficerId);
      src.items = src.items.filter((x) => x !== ctx.itemId);
    }
    t.items.push(ctx.itemId);
    t.loyalty = clamp(t.loyalty + 3, 0, 100);
    return ok([`${t.name}에게 ${item.name}(${item.hanja})을(를) 주었습니다. ${item.desc}`], 'good');
  },
};

const council = {
  id: 'council', cat: 'personnel', name: '회의', officers: [1, 1], rulerOnly: true, desc: '군주가 신하들의 의견을 듣는다. (군주가 있는 도시, 군주만 가능)',
  can(state, ctx) {
    const c = getCity(state, ctx.cityId);
    const ruler = state.factions[c.owner]?.ruler;
    if (!ruler || getOfficer(state, ruler).city !== ctx.cityId) return fail('군주가 있는 도시에서만 회의를 열 수 있습니다.');
    return needOfficers(state, { ...ctx, officerIds: [ruler] });
  },
  run(state, ctx) {
    const err = this.can(state, ctx);
    if (err) return err;
    const c = getCity(state, ctx.cityId);
    const ruler = state.factions[c.owner].ruler;
    consume(state, [ruler]);
    const advice = councilAdvice(state, ctx.cityId);
    for (const o of servingOfficers(state, ctx.cityId)) if (o.id !== ruler) o.loyalty = clamp(o.loyalty + 1, 0, 100);
    return ok(advice, 'neutral', { advice });
  },
};

/** 회의에서 나오는 조언 */
export function councilAdvice(state, cityId) {
  const fid = getCity(state, cityId).owner;
  const out = [];
  const cs = citiesOf(state, fid);
  const foodPoor = cs.filter((c) => c.food < c.troops * 0.02 * 6 + 500);
  if (foodPoor.length) out.push(`"${foodPoor.map((c) => cityName(c.id)).join(', ')}의 식량이 바닥나갑니다. 농업을 개간하거나 거래로 사들이십시오."`);
  const troopPoor = cs.filter((c) => c.troops < 6000 && neighborsOf(state, c.id).some((n) => getCity(state, n).owner !== fid));
  if (troopPoor.length) out.push(`"${troopPoor.map((c) => cityName(c.id)).join(', ')}의 병력이 부족합니다. 징병과 수송으로 방비를 굳히십시오."`);
  const ronin = cs.filter((c) => roninInCity(state, c.id).length);
  if (ronin.length) out.push(`"${ronin.map((c) => cityName(c.id)).join(', ')}에 재야 인재가 있으니 등용해 보십시오."`);
  const lowTrain = cs.filter((c) => c.training < 50 && c.troops > 3000);
  if (lowTrain.length) out.push(`"${lowTrain.map((c) => cityName(c.id)).join(', ')}의 훈련도가 낮습니다. 출전 전에 훈련을 시키십시오."`);
  const threat = cs.filter((c) => neighborsOf(state, c.id).some((n) => getCity(state, n).owner !== fid && atWar(state, fid, getCity(state, n).owner) && cityPower(state, n) > cityPower(state, c.id) * 1.3));
  if (threat.length) out.push(`"${threat.map((c) => cityName(c.id)).join(', ')}이(가) 적에게 위협받고 있습니다. 증원을 보내십시오."`);
  const enemies = ['goguryeo', 'baekje', 'silla', 'tang'].filter((f) => f !== fid && citiesOf(state, f).length && atWar(state, fid, f));
  if (enemies.length) {
    const e = enemies[0];
    out.push(`"지금 ${FACTIONS[e].name}과(와) 전쟁 중입니다. 국력 비교는 ${factionPower(state, fid) >= factionPower(state, e) ? '우세' : '열세'}입니다."`);
  } else {
    out.push('"지금은 전쟁이 없으니 내정을 다질 좋은 때입니다."');
  }
  const lowLoyalty = officersOfFaction(state, fid).filter((o) => o.loyalty < 50);
  if (lowLoyalty.length) out.push(`"${lowLoyalty[0].name}의 충성도가 낮습니다. 포상을 고려하십시오."`);
  if (!out.length) out.push('"나라가 태평합니다. 백성이 평안하니 이보다 좋을 수 없습니다."');
  return out.slice(0, 4);
}

// ───────────────────────── 계략 ─────────────────────────
const scheme = deferred({
  id: 'scheme', cat: 'scheme', name: '계략', officers: [1, 1], stat: 'int', target: 'enemyCity',
  desc: '이웃한 적 도시에 계략을 쓴다. 성공률은 양쪽 지력에 따라 다르다.',
  subs: [
    { id: 'fire', name: '화계', desc: '적 도시의 식량을 태운다.', cost: 150 },
    { id: 'riot', name: '선동', desc: '백성을 선동해 치안을 어지럽힌다.', cost: 150 },
    { id: 'betray', name: '내응', desc: '성벽을 훼손해 다음 전투에서 성문을 약하게 만든다.', cost: 300 },
    { id: 'bribe', name: '매수', desc: '적 장수의 충성을 흔들어 아군으로 만든다.', cost: 250, needOfficer: true },
  ],
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    const sub = this.subs.find((s) => s.id === ctx.sub);
    if (!sub) return fail('계략을 선택해 주십시오.');
    const c = getCity(state, ctx.cityId);
    if (c.gold < sub.cost) return fail(`금이 부족합니다. (${sub.cost} 필요)`);
    const t = ctx.targetCityId ? getCity(state, ctx.targetCityId) : null;
    if (!t) return fail('대상 도시를 선택해 주십시오.');
    if (t.owner === c.owner) return fail('적 도시를 선택해 주십시오.');
    if (!neighborsOf(state, c.id).includes(t.id)) return fail('이웃한 적 도시만 대상으로 할 수 있습니다.');
    if (t.owner !== 'neutral' && !atWar(state, c.owner, t.owner)) return fail('전쟁 중인 세력의 도시만 계략을 쓸 수 있습니다.');
    if (sub.needOfficer) {
      const to = ctx.targetOfficerId ? getOfficer(state, ctx.targetOfficerId) : null;
      if (!to || to.status !== 'active' || to.city !== t.id || to.faction !== t.owner) return fail('대상 도시에 있는 적 장수를 선택해 주십시오.');
      if (state.factions[t.owner]?.ruler === to.id) return fail('군주는 매수할 수 없습니다.');
    }
    return null;
  },
  pay(state, ctx) {
    const sub = this.subs.find((s) => s.id === ctx.sub);
    const c = getCity(state, ctx.cityId);
    c.gold -= sub.cost;
    return { gold: sub.cost, food: 0 };
  },
  luck: { title: '협력자(協力者)', text: '적성 안에 협력자가 나타나 밀문을 보내 계략을 도왔다.' },
  effect(state, ctx) {
    const sub = this.subs.find((s) => s.id === ctx.sub);
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    const t = getCity(state, ctx.targetCityId);
    const defenders = servingOfficers(state, t.id);
    const defInt = defenders.length ? Math.max(...defenders.map((d) => stat(state, d, 'int'))) : 40;
    const hasScout = defenders.some((d) => hasTrait(state, d, 'scout'));
    let p = 0.34 + (stat(state, o, 'int') - defInt) / 220 + (hasTrait(state, o, 'scheme') ? 0.25 : 0) - (hasScout ? 0.15 : 0);
    p = clamp(p, 0.05, 0.92);
    if (!ctx.luck && !rndChance(state, p)) {
      log(state, `${o.name}의 ${sub.name}이(가) ${FACTIONS[t.owner].name}에 들통났습니다.`, 'bad', c.owner);
      return ok([`${o.name}의 ${sub.name}은(는) 들통나 실패했습니다. (성공률 ${Math.round(p * 100)}%)`], 'bad', { success: false, chance: p });
    }
    let msg = '';
    if (sub.id === 'fire') {
      const burnt = Math.round(t.food * rndRange(state, 0.15, 0.3));
      t.food = Math.max(0, t.food - burnt);
      msg = `화계를 써서 ${cityName(t.id)}의 식량 ${ko(burnt)}을(를) 태웠습니다.`;
    } else if (sub.id === 'riot') {
      const drop = rndInt(state, 12, 24);
      t.order = clamp(t.order - drop, 0, 100);
      msg = `백성을 선동해 ${cityName(t.id)}의 치안을 ${drop} 떨어뜨렸습니다.`;
    } else if (sub.id === 'betray') {
      t.gateBroken = true;
      t.defense = Math.max(0, t.defense - 40);
      msg = `내응자가 ${cityName(t.id)}의 성문을 훼손했습니다. 다음 전투에서 성문이 약해집니다.`;
    } else {
      const to = getOfficer(state, ctx.targetOfficerId);
      const drop = rndInt(state, 15, 30);
      to.loyalty = clamp(to.loyalty - drop, 0, 100);
      if (to.loyalty < 25) {
        to.faction = c.owner;
        to.city = c.id;
        to.rank = rankList(c.owner).length - 1;
        to.loyalty = 60;
        to.acted = true;
        if (c.owner === state.player) state.stats.officersRecruited++;
        msg = `${to.name}을(를) 매수하는 데 성공했습니다! 아군이 되었습니다.`;
        log(state, `${to.name}이(가) ${FACTIONS[c.owner].name}에 귀부했습니다.`, 'diplomacy');
      } else {
        msg = `${to.name}의 충성도를 ${drop} 떨어뜨렸습니다.`;
      }
    }
    log(state, `${o.name}의 ${sub.name}이(가) ${FACTIONS[t.owner].name}의 ${cityName(t.id)}에서 성공했습니다.`, 'good', c.owner);
    gainExp(state, o, 6, 'int');
    return ok([`${o.name}: ${msg}`, `(성공률 ${Math.round(p * 100)}%)`], 'good', { success: true, chance: p });
  },
});

// ───────────────────────── 밀정 ─────────────────────────
// 아군이 아닌 도시의 정황은 이 보고서로만 알 수 있다 (engine/intel.js).
const spy = deferred({
  id: 'spy', cat: 'scheme', name: '밀정', officers: [1, 1], stat: 'int', target: 'otherCity',
  desc: `밀정을 보내 아군이 아닌 도시의 병력·방어·식량·장수를 알아온다. 보고는 ${INTEL_MONTHS}개월 동안 쓸 수 있고, 지력이 높을수록 성공하기 쉽고 숫자가 정확하다.`,
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    const c = getCity(state, ctx.cityId);
    if (c.gold < SPY_COST) return fail(`금이 부족합니다. (${SPY_COST} 필요)`);
    const t = ctx.targetCityId ? getCity(state, ctx.targetCityId) : null;
    if (!t) return fail('정찰할 도시를 선택해 주십시오.');
    if (t.owner === c.owner) return fail('아군 도시는 정찰할 필요가 없습니다.');
    return null;
  },
  pay(state, ctx) {
    const c = getCity(state, ctx.cityId);
    c.gold -= SPY_COST;
    return { gold: SPY_COST, food: 0 };
  },
  luck: { title: '향도(嚮導)', text: '성 안의 백성이 길을 인도해 군영까지 훔쳐보고 왔다.' },
  effect(state, ctx) {
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    const t = getCity(state, ctx.targetCityId);
    // 적 성 장수가 영리할수록 밀정은 붙잡히기 쉽다
    const guards = servingOfficers(state, t.id);
    const guardInt = guards.length ? Math.max(...guards.map((d) => stat(state, d, 'int'))) : 35;
    const p = spyChance(state, o, guardInt);
    if (!ctx.luck && !rndChance(state, p)) {
      if (t.owner !== 'neutral') adjustRelation(state, c.owner, t.owner, -4);
      return ok([`${o.name}이(가) ${FACTIONS[t.owner].name}의 ${cityName(t.id)}에 들여보낸 밀정이 들통났습니다.`, `(성공률 ${Math.round(p * 100)}%)`], 'bad', { success: false, chance: p });
    }
    const report = takeReport(state, t.id, o, c.owner, ctx.luck);
    gainExp(state, o, 6, 'int');
    const k = report.city;
    return ok([
      `${o.name}의 밀정이 ${cityName(t.id)}를 살리고 돌아왔습니다. 병력 ${ko(k.troops)} · 방어 ${k.defense} · 식량 ${ko(k.food)} · 주둔 장수 ${k.officers.length}명`,
      ctx.luck
        ? `(향도가 군영까지 인도한 빈틈없는 보고 · ${INTEL_MONTHS}개월 동안 쓸 수 있습니다)`
        : `(성공률 ${Math.round(p * 100)}% · 보고는 ${INTEL_MONTHS}개월 동안 쓸 수 있습니다)`,
    ], 'good', { success: true, chance: p, report });
  },
});

// ───────────────────────── 외교 ─────────────────────────
const diplomacy = deferred({
  id: 'diplomacy', cat: 'diplomacy', name: '외교', officers: [1, 1], stat: 'cha', target: 'faction',
  desc: '사신을 보내 다른 세력과 관계를 맺는다.',
  subs: [
    { id: 'gift', name: '선물', desc: '금을 보내 우호를 다진다. (금액 선택)', cost: 0 },
    { id: 'alliance', name: '동맹 제안', desc: '동맹을 맺아 공격을 막고 원군을 청한다.', cost: 300 },
    { id: 'peace', name: '강화 제안', desc: '전쟁을 멈춘다.', cost: 200 },
    { id: 'aid', name: '원군 요청', desc: '동맹국에 공통의 적을 치러 나서 달라고 요청한다.', cost: 200 },
    { id: 'demand', name: '항복 권고', desc: '압도적으로 약한 세력에게 복속을 요구한다.', cost: 0 },
  ],
  can(state, ctx) {
    const e = needOfficers(state, ctx);
    if (e) return e;
    const sub = this.subs.find((s) => s.id === ctx.sub);
    if (!sub) return fail('외교 내용을 선택해 주십시오.');
    const c = getCity(state, ctx.cityId);
    const you = ctx.targetFactionId;
    if (!you || you === c.owner || you === 'neutral') return fail('상대 세력을 선택해 주십시오.');
    if (!citiesOf(state, you).length) return fail('멸망한 세력입니다.');
    if (sub.cost && c.gold < sub.cost) return fail(`금이 부족합니다. (${sub.cost} 필요)`);
    if (sub.id === 'gift' && (!(ctx.amount > 0) || ctx.amount > c.gold)) return fail('선물할 금액을 확인해 주십시오.');
    if (sub.id === 'alliance' && allied(state, c.owner, you)) return fail('이미 동맹입니다.');
    if (sub.id === 'alliance' && atWar(state, c.owner, you)) return fail('전쟁 중에는 동맹을 맺을 수 없습니다. 먼저 강화하십시오.');
    if (sub.id === 'peace' && !atWar(state, c.owner, you)) return fail('전쟁 중이 아닙니다.');
    if (sub.id === 'aid') {
      if (!allied(state, c.owner, you)) return fail('동맹국에만 요청할 수 있습니다.');
      const tc = ctx.targetCityId ? getCity(state, ctx.targetCityId) : null;
      if (!tc || tc.owner === 'neutral' || !atWar(state, c.owner, tc.owner) || !atWar(state, you, tc.owner)) return fail('양쪽 모두와 전쟁 중인 세력의 도시를 선택해 주십시오.');
    }
    if (sub.id === 'demand' && state.factions[you].overlord === c.owner) return fail('이미 복속된 세력입니다.');
    return null;
  },
  pay(state, ctx) {
    const sub = this.subs.find((s) => s.id === ctx.sub);
    const c = getCity(state, ctx.cityId);
    const gold = (sub.cost || 0) + (sub.id === 'gift' ? Math.floor(ctx.amount) : 0);
    c.gold -= gold;
    return { gold, food: 0 };
  },
  luck(state, ctx) {
    const words = {
      gift: { title: '밀의(密意)', text: '사신의 말이 상대 군주의 마음을 크게 움직였다.' },
      alliance: { title: '동주(同舟)', text: '그 나라에도 우리가 급히 필요했던 모양이다. 뜻이 맞아떨어졌다.' },
      peace: { title: '해병(解兵)', text: '상대도 싸움에 지쳐 있었다. 칼을 거두는 일이 순조로웠다.' },
      aid: { title: '약속', text: '동맹군이 주저 없이 군사를 일으키기로 했다.' },
      demand: { title: '항복', text: '상대 군주가 백성을 걱정해 스스로 머리를 숙였다.' },
    };
    return words[ctx.sub] || null;
  },
  effect(state, ctx) {
    const sub = this.subs.find((s) => s.id === ctx.sub);
    const o = getOfficer(state, ctx.officerIds[0]);
    const c = getCity(state, ctx.cityId);
    const me = c.owner;
    const you = ctx.targetFactionId;
    const dip = stat(state, o, 'cha') * 0.5 + stat(state, o, 'pol') * 0.5;
    const bonus = (hasTrait(state, o, 'diplomat') ? 1.3 : 1) * policyMul(state, me, 'diplomacy');
    const isMine = me === state.player;
    if (sub.id === 'gift') {
      const gold = Math.floor(ctx.amount);
      const gain = Math.min(ctx.luck ? 45 : 25, Math.round((gold / 25) * bonus * (ctx.luck ? 2 : 1)));
      adjustRelation(state, me, you, gain);
      log(state, `${o.name}이(가) ${FACTIONS[you].name}에 금 ${ko(gold)}을(를) 보냈습니다.`, 'diplomacy', isMine ? me : you === state.player ? you : null);
      return ok([`${o.name}: ${FACTIONS[you].name}에 선물을 전해 우호가 ${gain} 올랐습니다. (관계 ${relation(state, me, you)})`], 'good', { relation: relation(state, me, you) });
    }
    if (sub.id === 'alliance') {
      const p = clamp(0.2 + relation(state, me, you) / 130 + (dip / 300) * bonus - FACTIONS[you].ai.aggression * 0.25, 0.05, 0.95);
      if (!ctx.luck && !rndChance(state, p)) {
        adjustRelation(state, me, you, -5);
        return ok([`${FACTIONS[you].name}: "동맹이라… 아직 때가 아닙니다." — 거절당했습니다. (성공률 ${Math.round(p * 100)}%)`], 'bad', { success: false, chance: p });
      }
      makeAlliance(state, me, you, 60);
      return ok([`${FACTIONS[you].name}과(와) 동맹이 성립되었습니다! 60개월간 서로 공격하지 않습니다.`], 'good', { success: true, chance: p });
    }
    if (sub.id === 'peace') {
      const p = clamp(0.25 + relation(state, me, you) / 150 + (dip / 350) * bonus + (factionPower(state, you) < factionPower(state, me) * 0.7 ? 0.2 : 0), 0.05, 0.9);
      if (!ctx.luck && !rndChance(state, p)) return ok([`${FACTIONS[you].name}: "검을 뽑은 이상 물러설 수 없습니다." — 거절당했습니다. (성공률 ${Math.round(p * 100)}%)`], 'bad', { success: false, chance: p });
      makePeace(state, me, you);
      adjustRelation(state, me, you, 10);
      return ok([`${FACTIONS[you].name}과(와) 화친이 성립되었습니다.`], 'good', { success: true, chance: p });
    }
    if (sub.id === 'aid') {
      const p = clamp(0.45 + relation(state, me, you) / 250 + (dip / 400) * bonus, 0.1, 0.95);
      if (!ctx.luck && !rndChance(state, p)) return ok([`${FACTIONS[you].name}: "지금은 곤란합니다." — 거절당했습니다.`], 'bad', { success: false, chance: p });
      state.factions[you].aidRequest = { target: ctx.targetCityId, months: 2 };
      return ok([`${FACTIONS[you].name}: "곧 군사를 일으키겠습니다." — 원군 요청을 받아들였습니다.`], 'good', { success: true, chance: p });
    }
    // demand: 항복 권고
    const ratio = factionPower(state, you) / Math.max(1, factionPower(state, me));
    const p = clamp((0.35 - ratio) * 2 + (dip / 400) * bonus, 0.02, 0.9);
    if (ratio < 0.35 && (ctx.luck || rndChance(state, p))) {
      state.factions[you].overlord = me;
      makePeace(state, me, you);
      setRelation(state, me, you, Math.max(40, relation(state, me, you)));
      log(state, `${FACTIONS[you].name}이(가) ${FACTIONS[me].name}에 복속했습니다.`, 'diplomacy');
      return ok([`${FACTIONS[you].name}이(가) ${FACTIONS[me].name}의 속국이 되기를 받아들였습니다! 매달 조공을 바칩니다.`], 'good', { success: true, vassal: true });
    }
    adjustRelation(state, me, you, -15);
    return ok([`${FACTIONS[you].name}: "어리석은 말도 다행이다!" — 분노하며 거절했습니다.`], 'bad', { success: false });
  },
});

/**
 * 관등 한 단계에 오르내리는 충성. 자리가 오른 만큼 오르고 내려간 만큼 내려간다.
 * 임명은 공짜에 횟수 제한이 없는 명령이라, 임명할 때마다 더하면 올렸다 내리는 것만으로 충성을 쌓을 수 있다
 */
export const LOYALTY_PER_RANK = 10;

const appoint = {
  id: 'appoint', cat: 'personnel', name: '임명', officers: [0, 0], free: true, global: true, target: 'ownOfficerAny',
  desc: '장수에게 관등을 준다. 한 단계 오르면 지휘 병력이 늘고 충성이 10 오르며, 내리면 그만큼 내려간다. 정원이 찬 자리와 골품에 맞지 않는 자리는 줄 수 없다.',
  can(state, ctx) {
    const t = ctx.targetOfficerId ? getOfficer(state, ctx.targetOfficerId) : null;
    if (!t || t.status !== 'active' || !t.faction) return fail('장수를 선택해 주십시오.');
    if (t.faction === 'neutral') return fail('재야의 족장에게는 관등을 줄 수 없습니다.');
    const r = Number(ctx.amount);
    if (!Number.isInteger(r)) return fail('관등을 선택해 주십시오.');
    return canAppoint(state, t, r).ok ? null : fail(canAppoint(state, t, r).reason);
  },
  run(state, ctx) {
    const err = this.can(state, ctx);
    if (err) return err;
    const t = getOfficer(state, ctx.targetOfficerId);
    const r = Number(ctx.amount);
    const before = rankOf(state, t);
    const list = rankList(t.faction);
    // 관등이 없던 이는 가장 낮은 자리에서 시작한 것으로 친다 (같은 자리는 can이 이미 막았다)
    const from = Number.isInteger(t.rank) ? t.rank : list.length - 1;
    t.rank = r;
    // 국책 「골품 완화」로 열린 자리에 오른 낮은 골품의 장수는 파격 등용이다. 국책이 끝나도 자리를 지킨다
    const boneNeed = rankMinBone(t.faction, list[r], state.turn.year);
    if (boneNeed > 0 && boneById(t.bone).id > boneNeed) t.boneWaived = true;
    // 충성은 자리가 오르내린 만큼만 움직인다. 올렸다 내리는 것을 되풀이해도 제자리다
    const gain = LOYALTY_PER_RANK * (from - r);
    t.loyalty = clamp(t.loyalty + gain, 0, 100);
    const after = list[r];
    // 가문의 신뢰도 같은 길로 움직인다 (engine/houses.js)
    const houseNote = onAppointed(state, t, r, from);
    return ok([(gain > 0
      ? `${t.name}을(를) ${after.name}(${after.hanja})에 임명했다. 충성도가 ${gain} 올랐다. 지휘 한도 ${ko(commandCap(state, t))}명.`
      : `${t.name}을(를) ${before?.name || '무관'}에서 ${after.name}(${after.hanja})으로 옮겼다. 충성도가 ${-gain} 내려갔다.`) + (houseNote ? ` (${houseNote})` : '')], gain > 0 ? 'good' : 'bad', { gain });
  },
};

/** @type {Record<string, any>} */
export const COMMANDS = { farm, trade: tradeDev, repair, patrol, levy, train, move, attack, gear: gearCmd, search, recruit, appoint, govern, reward, give, council, scheme, spy, diplomacy, market };
export const COMMAND_LIST = Object.values(COMMANDS);
export const COMMAND_IDS = Object.keys(COMMANDS);

/** 명령이 이번 달 실행 가능한 기본 조건(버튼 활성화용) */
export function commandAvailable(state, cityId, cmdId) {
  const cmd = COMMANDS[cmdId];
  const c = getCity(state, cityId);
  if (!cmd || !c) return { ok: false, reason: '알 수 없는 명령' };
  if (cmd.officers[1] > 0 && idleOfficers(state, cityId).length === 0) return { ok: false, reason: '행동할 장수가 없습니다' };
  if (cmd.rulerOnly) {
    const ruler = state.factions[c.owner]?.ruler;
    if (!ruler || getOfficer(state, ruler).city !== cityId) return { ok: false, reason: '군주가 이 도시에 없습니다' };
  }
  return { ok: true };
}

/** 명령을 바로 실행한다 (컴퓨터·즉시 명령 공용). 사람의 한 달 짜리 명령은 giveOrder로 접수한다 */
export function runCommand(state, cmdId, ctx) {
  const cmd = COMMANDS[cmdId];
  if (!cmd) return fail('알 수 없는 명령입니다.');
  const res = cmd.run(state, ctx);
  if (res.ok) logResult(state, res, ctx.cityId);
  return res;
}

/** 성공한 명령의 메시지를 기록에 남긴다. 괄호로 시작하는 부연은 뺀다 */
export function logResult(state, res, cityId) {
  const c = getCity(state, cityId);
  const owner = c ? c.owner : null;
  for (const m of res.msgs || []) {
    if (!m.startsWith('(')) log(state, m, res.tone === 'good' ? 'good' : res.tone === 'bad' ? 'bad' : 'info', owner);
  }
}
