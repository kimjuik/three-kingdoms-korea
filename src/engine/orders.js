// 사람의 명령 접수. 한 달이 걸리는 명령(농업·훈련·징병·수색·등용·계략·밀정·외교·거래·이동·수송)은 내린 때에
// 비용과 장수의 행동만 묶어 두었다가 턴 종료에 차례로 실행하고 결과를 알려 준다.
// 전쟁·임명·포상·하사처럼 지금 당장 보여야 하는 명령은 바로 실행한다. 컴퓨터는 접수 없이 바로 실행한다.
import { rndChance, getCity, getOfficer, FACTIONS, CITIES } from './state.js';
import { COMMANDS, runCommand, applyEffect, luckText, logResult, fail, ok } from './commands.js';

/** 명령 하나가 행운을 만나 대성공할 확률 */
export const ORDER_LUCK_RATE = 0.08;

const ko = (n) => Math.round(n).toLocaleString('ko-KR');

/** 저장할 수 있는 명령 내용만 남긴다 */
function copyCtx(ctx) {
  return {
    cityId: ctx.cityId,
    officerIds: [...(ctx.officerIds || [])],
    targetCityId: ctx.targetCityId || null,
    targetOfficerId: ctx.targetOfficerId || null,
    targetFactionId: ctx.targetFactionId || null,
    amount: Number(ctx.amount) || 0,
    amount2: Number(ctx.amount2) || 0,
    amount3: Number(ctx.amount3) || 0,
    sub: ctx.sub || null,
  };
}

/** 걷어 둔 비용(이동·수송이라면 싣아 둔 병력도)을 되돌린다. 성을 잃었으면 돌려주지 못한다 */
function refund(state, order) {
  const c = getCity(state, order.cityId);
  if (c && c.owner === order.faction) {
    c.gold += order.paid.gold;
    c.food += order.paid.food;
    if (order.paid.troops) c.troops += order.paid.troops;
  }
}

/** 묶어 둔 장수의 행동을 푼다 */
function release(state, order) {
  for (const id of order.ctx.officerIds) {
    const o = getOfficer(state, id);
    if (o && o.status === 'active' && o.city === order.cityId && o.faction === order.faction) o.acted = false;
  }
}

/**
 * 명령을 접수한다 (UI 진입점). 한 달이 걸리는 명령은 조건을 확인하고 비용과 장수의 행동만 묶는다.
 * 효과는 endTurn이 resolveOrders로 낸다. 그 밖의 명령은 바로 실행한다.
 */
export function giveOrder(state, cmdId, ctx) {
  const cmd = COMMANDS[cmdId];
  if (!cmd) return fail('알 수 없는 명령입니다.');
  if (!cmd.deferred) return runCommand(state, cmdId, ctx);
  const err = cmd.can(state, ctx);
  if (err) return err;
  const order = {
    id: (state.orderSeq = (state.orderSeq || 0) + 1),
    cmdId,
    cityId: ctx.cityId,
    faction: getCity(state, ctx.cityId).owner,
    turn: state.turn.no,
    ctx: copyCtx(ctx),
    paid: cmd.pay(state, ctx),
  };
  for (const id of order.ctx.officerIds) {
    const o = getOfficer(state, id);
    if (o) o.acted = true;
  }
  state.pending.orders = state.pending.orders || [];
  state.pending.orders.push(order);
  const o = getOfficer(state, order.ctx.officerIds[0]);
  return ok([`${o ? `${o.name}: ` : ''}${cmd.name}을(를) 명했습니다. 턴 종료 때 결과가 나옵니다.`], 'neutral', { ordered: true, orderId: order.id });
}

/** 턴 종료 전에 명령을 거둔다. 비용과 장수의 행동이 돌아온다 */
export function cancelOrder(state, orderId) {
  const list = state.pending.orders || [];
  const i = list.findIndex((o) => o.id === orderId);
  if (i < 0) return fail('이미 실행된 명령입니다.');
  const order = list[i];
  list.splice(i, 1);
  refund(state, order);
  release(state, order);
  const d = describeOrder(state, order);
  return ok([`${d.name}${d.detail ? `(${d.detail})` : ''} 명령을 거두었습니다.`], 'neutral', { cancelled: true });
}

/** 이 도시에 접수된 명령 */
export const ordersOf = (state, cityId) => (state.pending.orders || []).filter((o) => o.cityId === cityId);

/** 이 장수가 맡은 접수 명령 */
export const orderOfOfficer = (state, officerId) => (state.pending.orders || []).find((o) => o.ctx.officerIds.includes(officerId)) || null;

/** 접수된 명령을 사람이 읽을 수 있게 적는다: { name, detail, officer } */
export function describeOrder(state, order) {
  const cmd = COMMANDS[order.cmdId];
  const ctx = order.ctx;
  const sub = cmd.subs?.find((x) => x.id === ctx.sub);
  let detail = '';
  if (order.cmdId === 'levy') detail = `${ko(ctx.amount)}명`;
  else if (order.cmdId === 'move') {
    const parts = [ctx.amount ? `병사 ${ko(ctx.amount)}` : null, ctx.amount2 ? `금 ${ko(ctx.amount2)}` : null, ctx.amount3 ? `식량 ${ko(ctx.amount3)}` : null].filter(Boolean).join(' · ');
    detail = `${parts ? `${parts} ` : ''}→ ${ctx.targetCityId && CITIES[ctx.targetCityId] ? CITIES[ctx.targetCityId].def.name : ''}`;
  }
  else if (order.cmdId === 'market') detail = sub ? `${sub.name} ${ko(ctx.amount)}` : '';
  else if (sub) {
    const to = ctx.targetCityId && CITIES[ctx.targetCityId] ? ` → ${CITIES[ctx.targetCityId].def.name}`
      : ctx.targetFactionId && FACTIONS[ctx.targetFactionId] ? ` → ${FACTIONS[ctx.targetFactionId].name}` : '';
    detail = `${sub.name}${to}${sub.id === 'gift' ? ` (금 ${ko(ctx.amount)})` : ''}`;
  } else if (ctx.targetCityId && CITIES[ctx.targetCityId]) detail = ` → ${CITIES[ctx.targetCityId].def.name}`;
  else if (order.cmdId === 'recruit') {
    const t = getOfficer(state, ctx.targetOfficerId);
    detail = t ? ` → ${t.name}` : '';
  }
  return { name: cmd?.name || order.cmdId, detail, officer: getOfficer(state, ctx.officerIds[0]) };
}

/**
 * 턴 종료: 접수된 명령을 접수한 차례로 실행한다 (endTurn이 컴퓨터 차례 전에 부른다).
 * 접수 뒤 사정이 달라져 할 수 없게 된 명령은 비용을 돌려주고 무른다.
 * 결과는 팝업으로 보여 줄 목록으로 돌려준다. 명령이 없으면 아무 것도 하지 않는다 (난수도 쓰지 않는다).
 */
export function resolveOrders(state) {
  // 목록을 먼저 비운다: 각 명령은 자기보다 앞서 접수된 명령의 효과만이 반영된 상태에서 다시 조건을 본다.
  // 그래야 접수할 때와 같은 조건이다 (뒤의 명령이 차지한다고 세면 먼저 접수한 징병이 거절된다)
  const list = state.pending.orders || [];
  state.pending.orders = [];
  const out = [];
  for (const order of list) {
    const cmd = COMMANDS[order.cmdId];
    const ctx = order.ctx;
    const first = getOfficer(state, ctx.officerIds[0]);
    const base = { id: order.id, cmdId: order.cmdId, cityId: order.cityId, officerIds: ctx.officerIds, year: state.turn.year, month: state.turn.month };
    const c = getCity(state, order.cityId);
    refund(state, order);
    release(state, order);
    const gone = ctx.officerIds.some((id) => {
      const o = getOfficer(state, id);
      return !o || o.status !== 'active' || o.city !== order.cityId || o.faction !== order.faction;
    });
    const err = !cmd || !c || c.owner !== order.faction ? fail('성을 잃어 명령을 이루지 못했습니다.')
      : gone ? fail('장수가 자리를 떠나 명령을 이루지 못했습니다.')
      : cmd.can(state, ctx);
    if (err) {
      const msgs = [err.reason];
      if (order.paid.troops) msgs.push('(싣아 둔 병력과 물자는 돌려받았습니다)');
      else if (order.paid.gold || order.paid.food) msgs.push('(걷어 둔 비용은 돌려받았습니다)');
      logResult(state, { msgs, tone: 'bad' }, order.cityId);
      out.push({ ...base, tone: 'bad', msgs, luck: null });
      continue;
    }
    cmd.pay(state, ctx);
    const luck = rndChance(state, ORDER_LUCK_RATE);
    const res = applyEffect(state, cmd, { ...ctx, luck });
    const luckInfo = luck ? luckText(cmd, state, ctx) : null;
    const msgs = luckInfo ? [luckInfo.text, ...res.msgs] : res.msgs;
    logResult(state, { ...res, msgs }, order.cityId);
    out.push({ ...base, tone: res.tone || 'neutral', msgs, luck: luckInfo });
  }
  return out;
}

/** 지난달 명령 결과를 돌려주고 비운다. 팝업을 보여 주기 전에 부른다 */
export function takeResults(state) {
  const r = state.pending.results || [];
  state.pending.results = [];
  return r;
}
