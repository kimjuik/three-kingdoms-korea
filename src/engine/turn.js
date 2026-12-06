// 턴 진행과 경제. 플레이어 차례가 끝나면 사람에게 접수된 명령을 실행하고, 컴퓨터들이 차례로 움직이며,
// 달이 바뀌고 수입과 사건이 처리된다.
// 진행 상태는 모두 state.pending에 있어서 컴퓨터의 공격을 사람이 지휘하다가 저장해도 그대로 이어진다.
import {
  rnd, rndInt, rndChance, rndPick, log, getCity, getOfficer, stat, officersComingOfAge,
  citiesOf, FACTIONS, FACTION_IDS, difficultyOf, adjustRelation, makePeace, makeAlliance, setRelation, syncRuler, CITIES, declareWar,
} from './state.js';
import { runCommand } from './commands.js';
import { resolveOrders } from './orders.js';
import { runDelegates } from './delegate.js';
import { policyMul, policyBonus, startSeason, isSeasonStart } from './policy.js';
import { supplyOf, supplyMul } from './supply.js';
import { planFaction } from './ai.js';
import { autoResolve, finishBattle, checkVictory } from './war.js';
import { BATTLE_KINDS } from './battlekit.js';
import { runAiFieldArmies, postTurnFieldArmies, allArmies, disbandFieldArmy } from './field.js';
import { runEvents, onOfficerDied, deferDeath } from './events.js';
import { checkObjectives } from './objectives.js';
import { flushGrowth } from './growth.js';
import { tieMonthly, tieRestless, onTieDeath } from './ties.js';
import { houseMonthly, houseRestless } from './houses.js';
import { pruneIntel } from './intel.js';
import { FOOD_PER_TROOP, TAX_FACTOR, HARVEST_MONTH, HARVEST_FACTOR } from '../data/constants.js';
import { clamp } from '../core/util.js';

const cityName = (id) => CITIES[id].def.name;
/** 보급이 끊긴 성에서 매달 흩어지는 병사의 비율 */
export const CUT_OFF_DESERT = 0.05;
const ko = (n) => Math.round(n).toLocaleString('ko-KR');

/** 플레이어의 차례를 끝내고 컴퓨터 차례를 준비한다 */
export function endTurn(state) {
  const p = state.pending;
  if (p.stage !== 'idle') return { ok: false, reason: '이미 턴을 진행하고 있습니다.' };
  if (p.battles.some((b) => b.phase === 'active')) return { ok: false, reason: '진행 중인 전투를 먼저 끝내야 합니다.' };
  if (p.decisions.length) return { ok: false, reason: '결정해야 할 일이 남아 있습니다.' };
  // 사람의 명령을 먼저 실행한다. 컴퓨터는 그 결과(늘어난 병력·훈련, 맺어진 동맹)를 보고 판단한다
  // 위임된 성은 그 다음에 태수가 방침대로 움직인다. 컴퓨터는 이 결과까지 보고 판단한다
  p.results = [...resolveOrders(state), ...runDelegates(state)];
  const queue = [];
  for (const fid of [...FACTION_IDS, 'neutral']) {
    if (fid === state.player) continue;
    queue.push(...planFaction(state, fid));
  }
  p.queue = queue;
  p.stage = 'ai';
  p.report = [];
  p.fieldDone = false;
  return { ok: true, count: queue.length };
}

function newsOf(state, battle) {
  const captured = battle.result.winner === 'attacker';
  const kind = battle.kind || 'siege';
  const field = kind !== 'siege';
  const name = BATTLE_KINDS[kind].name;
  return {
    type: 'battle', from: battle.from, to: battle.to, attacker: battle.attacker, defender: battle.defender,
    winner: battle.result.winner, how: battle.result.how, day: battle.day, captured, kind,
    // 야전·해전은 성의 주인이 바뀌지 않는다. captured는 "원정군이 이겼다"의 뜻으로만 쓰인다
    text: !field && captured
      ? `${FACTIONS[battle.attacker].name}군이 ${cityName(battle.to)}을(를) 함락했다.`
      : captured
        ? `${FACTIONS[battle.attacker].name}군이 ${cityName(battle.to)} 앞 ${name}에서 이겼다.`
        : `${FACTIONS[battle.defender].name}군이 ${cityName(battle.to)} 앞 ${name}에서 원정군을 물리쳤다.${field ? '' : ` ${cityName(battle.to)}을(를) 지켜냈다.`}`,
  };
}

/**
 * 대기 중인 전투 하나를 처리한다. 사람이 끼어 있으면 화면에 넘기고, 아니면 컴퓨터끼리 끝까지 싸운다.
 * 야전·해전에서 원정군이 이기면 곧바로 이어지는 공성전도 여기서 잇는다
 */
function runBattleChain(state, p, battle) {
  for (;;) {
    if (battle.attacker === state.player || battle.defender === state.player) return { type: 'battle', battle };
    autoResolve(state, battle);
    finishBattle(state, battle);
    p.report.push(newsOf(state, battle));
    if (state.ending) break;
    const next = p.battles.find((x) => x.phase === 'active' && !x.finished);
    if (!next) break;
    battle = next;
  }
  return { type: 'news', battle, report: p.report };
}

/** 다음 한 걸을 진행한다. 사람의 지휘를 기다리는 전투가 있으면 battle을 돌려준다. */
export function stepTurn(state) {
  const p = state.pending;
  if (p.stage === 'idle') return { type: 'idle' };
  if (p.decisions.length) return { type: 'decision', decision: p.decisions[0] };
  if (p.stage !== 'ai') return { type: 'idle' };
  // 앞선 전투에서 이어져 대기 중인 공성전 (사람의 전투가 끝난 뒤에도 여기서 다시 이어진다)
  const waiting = p.battles.find((x) => x.phase === 'active' && !x.finished);
  if (waiting) {
    const out = runBattleChain(state, p, waiting);
    if (out.type === 'battle') return out;
  }
  while (p.queue.length) {
    const a = p.queue.shift();
    const res = runCommand(state, a.cmdId, a.ctx);
    if (!res.ok) continue;
    if (a.kind !== 'attack') continue;
    if (res.data?.onMap) {
      const deployed = res.data.armies || [];
      if (deployed.length && (a.ctx.targetCityId && state.cities[a.ctx.targetCityId]?.owner === state.player)) {
        p.report.push({
          type: 'march',
          from: a.ctx.cityId,
          to: a.ctx.targetCityId,
          text: `${FACTIONS[state.cities[a.ctx.cityId].owner].name}군이 ${cityName(a.ctx.targetCityId)} 방면으로 출진했다.`,
        });
      }
      continue;
    }
    return runBattleChain(state, p, res.data.battle);
  }
  if (state.settings?.onMapBattle || allArmies(state).length) {
    // 플레이어의 포로 결정으로 잠시 멈췄다 돌아오면 같은 달의 야전 행동을 두 번 돌리지 않는다
    if (!p.fieldDone) {
      p.fieldDone = true;
      for (const ev of runAiFieldArmies(state)) {
        if (ev.kind === 'return' || ev.kind === 'retreat') continue;
        p.report.push({ type: 'field', ...ev });
      }
      if (state.ending) {
        p.stage = 'post';
        postTurn(state);
        p.stage = 'idle';
        return { type: 'done', report: p.report, news: p.news };
      }
    }
    if (p.decisions.length) return { type: 'decision', decision: p.decisions[0] };
  }
  p.stage = 'post';
  postTurn(state);
  p.stage = 'idle';
  // 달이 바뀌며 생긴 결정(선택형 사건)은 턴을 끝낸 뒤에 사람 앞에 놓인다. 그래야 그달의 전과와 명령 결과가 먼저 전해진다
  // (화면은 턴 종료 창을 닫은 뒤 checkPendingHooks로 결정 창을 연다)
  return { type: 'done', report: p.report, news: p.news, pending: p.decisions.length > 0 };
}

/** 사람에게 맡긴 결정(화친 제안, 참전 요청)을 처리한다 */
export function resolveDecision(state, accept) {
  const d = state.pending.decisions[0];
  if (!d || d.type === 'prisoners' || d.type === 'choice' || d.type === 'growth') return false;
  state.pending.decisions.shift();
  const me = state.player;
  if (d.type === 'peaceOffer') {
    if (accept) makePeace(state, d.from, me);
    else adjustRelation(state, d.from, me, -5);
  } else if (d.type === 'proposeWar') {
    if (accept) {
      makeAlliance(state, d.from, me, 120);
      declareWar(state, me, d.target, '동맹 참전');
    } else {
      adjustRelation(state, d.from, me, -10);
    }
  } else if (d.type === 'callToArms') {
    if (accept) {
      declareWar(state, me, d.aggressor, '동맹 참전');
    } else {
      state.factions[me].alliance[d.ally] = 0;
      state.factions[d.ally].alliance[me] = 0;
      adjustRelation(state, me, d.ally, -20);
      // 동맹이 깨진 것은 다른 나라도 아는 일이다 (화친·동맹과 같은 공개 소식)
      log(state, `${FACTIONS[me].name}은(는) ${FACTIONS[d.ally].name}의 참전 요청을 거절했다. 동맹이 깨졌다.`, 'diplomacy', me === state.player || d.ally === state.player ? state.player : null);
    }
  }
  return true;
}

// ───────────────────────── 달이 바뀔 때 ─────────────────────────
function naturalDeath(state, o) {
  const fid = o.faction;
  const wasRuler = fid && state.factions[fid] && state.factions[fid].ruler === o.id;
  const age = state.turn.year - o.birth;
  o.status = 'dead';
  o.deathYear = state.turn.year;
  o.mission = null;
  const home = o.city && state.cities[o.city];
  if (home && fid && home.owner === fid) {
    home.items.push(...o.items);
  } else if (state.flags.itemPool) {
    state.flags.itemPool.push(...o.items);
  }
  onTieDeath(state, o); // 인연이 있던 이에게는 남은 삶의 일이 된다 (engine/ties.js)
  o.items = [];
  o.city = null;
  o.rank = null;
  log(state, `${o.name}(${o.hanja})이(가) ${age}세로 병상에서 눈을 감았다.`, 'event', fid === state.player ? state.player : null);
  if (fid && wasRuler) {
    syncRuler(state);
    const nr = getOfficer(state, state.factions[fid].ruler);
    if (nr) log(state, `${FACTIONS[fid].name}의 ${nr.name}이(가) 뒤를 이었다.`, 'event', fid === state.player ? state.player : null);
  }
  // 사람의 나라에서 큰 인물이 떠나면 뒷일을 묻는 사건이 있을 수 있다 (engine/events.js)
  if (fid && fid === state.player) onOfficerDied(state, o);
}

export function postTurn(state) {
  const month = state.turn.month;
  const diff = difficultyOf(state);
  // 오래된 밀정 보고는 더는 쓰지 않는다
  pruneIntel(state);
  // ── 도시 경제 (국책과 보급선이 수입·수확·소모에 스민다)
  /** @type {Record<string, Record<string, number>>} */
  const supCache = {};
  for (const c of Object.values(state.cities)) {
    const owner = c.owner;
    const gov = c.governor ? getOfficer(state, c.governor) : null;
    const govOk = gov && gov.status === 'active' && gov.city === c.id && gov.faction === owner;
    const pol = govOk ? stat(state, gov, 'pol') : 30;
    const fb = FACTIONS[owner]?.bonus || {};
    const isAI = owner !== state.player;
    const port = !!CITIES[c.id].def.port;
    const tradeF = 1 + (fb.income || 0) + (port && fb.portIncome ? fb.portIncome : 0) + (port ? policyBonus(state, owner, 'portIncome') : 0);
    const sup = supplyOf(state, c.id, supCache);
    const income = Math.round(c.trade * TAX_FACTOR * (c.order / 100) * (1 + pol / 250) * tradeF * (owner === 'neutral' ? 0.4 : isAI ? diff.aiIncome : 1) * policyMul(state, owner, 'tax') * supplyMul(sup));
    c.gold += income;
    c.food -= Math.round(c.troops * FOOD_PER_TROOP * policyMul(state, owner, 'upkeep'));
    if (month === HARVEST_MONTH) {
      const weather = state.flags.famineYear === state.turn.year ? 0.6 : state.flags.bumperYear === state.turn.year ? 1.3 : 1;
      c.food += Math.round(c.agri * HARVEST_FACTOR * (c.order / 100) * (1 + pol / 250) * weather * policyMul(state, owner, 'harvest'));
    }
    // 보급선이 끊긴 성은 병사가 흩어지고 민심이 동요한다
    if (sup.cut && c.troops > 0) {
      const lost = Math.round(c.troops * CUT_OFF_DESERT);
      c.troops -= lost;
      c.morale = clamp(c.morale - 8, 0, 100);
      c.order = clamp(c.order - 6, 0, 100);
      log(state, `${cityName(c.id)}의 보급이 끊겨 병사 ${ko(lost)}명이 흩어졌다.`, 'bad', owner);
    }
    if (c.food < 0) {
      c.food = 0;
      const desert = Math.round(c.troops * 0.08);
      c.troops = Math.max(0, c.troops - desert);
      c.morale = clamp(c.morale - 12, 0, 100);
      c.order = clamp(c.order - 8, 0, 100);
      log(state, `${cityName(c.id)}의 식량이 떨어져 병사 ${ko(desert)}명이 흩어졌다.`, 'bad', owner);
    }
    c.pop += Math.max(1, Math.round(c.pop * 0.003 * (c.order / 100)));
    if (c.training > 40) c.training = clamp(c.training - 1, 0, 100);
    c.morale = clamp(c.morale + (c.morale < 60 ? 1 : c.morale > 70 ? -1 : 0), 0, 100);
    c.order = clamp(c.order + (c.order < 65 ? 1 : c.order > 85 ? -1 : 0), 0, 100);
    if (c.order < 30 && rndChance(state, 0.1)) {
      const lost = Math.round(c.troops * 0.15);
      c.troops -= lost;
      c.gold = Math.round(c.gold * 0.8);
      c.order = clamp(c.order + 12, 0, 100);
      log(state, `${cityName(c.id)}에서 농민들이 봉기해 병사 ${ko(lost)}명을 잃었다.`, 'bad', owner);
    }
    c.gold = Math.max(0, Math.round(c.gold));
    c.food = Math.max(0, Math.round(c.food));
    c.agri = clamp(c.agri, 0, 999);
    c.trade = clamp(c.trade, 0, 999);
    c.defense = clamp(c.defense, 0, 999);
  }

  // ── 세력
  for (const fid of FACTION_IDS) {
    const f = state.factions[fid];
    if (!f.alive) continue;
    for (const other of FACTION_IDS) {
      if (other === fid || !state.factions[other].alive) continue;
      if (f.alliance[other] > 0) {
        f.alliance[other]--;
        if (f.alliance[other] === 0) {
          log(state, `${FACTIONS[fid].name}과(와) ${FACTIONS[other].name}의 동맹 기간이 끝났다.`, 'diplomacy', fid === state.player || other === state.player ? state.player : null);
          adjustRelation(state, fid, other, -8);
        }
      }
      const r = f.relations[other];
      if (r != null && !f.war[other] && fid < other && month % 3 === 0) setRelation(state, fid, other, r + (r > 38 ? -1 : r < 38 ? 1 : 0));
    }
    if (f.aggressionMod > 0) f.aggressionMod--;
    if (f.aidRequest) {
      f.aidRequest.months--;
      if (f.aidRequest.months <= 0) f.aidRequest = null;
    }
    if (f.overlord && state.factions[f.overlord]?.alive) {
      const cap = FACTIONS[fid].capital;
      const ocap = FACTIONS[f.overlord]?.capital;
      const from = state.cities[cap];
      const to = ocap ? state.cities[ocap] : null;
      if (from && from.owner === fid && to && to.owner === f.overlord && from.gold >= 120) {
        from.gold -= 120;
        to.gold += 120;
      }
    }
  }
  if (state.flags.tangAggroMonths > 0) state.flags.tangAggroMonths--;
  if (state.flags.waAidBaekje > 0) state.flags.waAidBaekje--;

  // ── 사건 (장수의 죽음보다 먼저: 사건 속에서 죽는 인물이 자연사로 처리되지 않게)
  runEvents(state);

  // ── 장수
  for (const o of Object.values(state.officers)) {
    if (o.status !== 'active') continue;
    o.acted = o.mission?.type === 'field';
    o.injury = Math.max(0, o.injury - 1);
    if (o.death <= state.turn.year && o.deathMonth <= state.turn.month) {
      // 마지막 순간이 선택형 사건이 된 인물은 그 사건이 죽음을 정할 때까지 기다린다 (engine/events.js)
      if (deferDeath(state, o)) continue;
      // 출전 중인 장수가 죽으면 이끌던 부대의 병력은 본국으로 흩어진다
      if (o.mission?.type === 'field' && state.armies?.[o.mission.armyId]) disbandFieldArmy(state, state.armies[o.mission.armyId]);
      naturalDeath(state, o);
      continue;
    }
    if (!o.faction || !state.factions[o.faction]?.alive) continue;
    const f = state.factions[o.faction];
    const ruler = getOfficer(state, f.ruler);
    if (f.ruler !== o.id) {
      if (o.loyalty < 80 && rndChance(state, 0.3)) o.loyalty = Math.min(100, o.loyalty + 1 + Math.floor((ruler ? stat(state, ruler, 'cha') : 50) / 50));
      // 출전 중인 장수는 진중에서 벼슬을 버리고 떠나지 않는다
      // 같은 나라에 원수·라이벌이 많을수록 떠나고 싶은 마음이 크다 (engine/ties.js)
      if (o.loyalty < 30 && o.mission?.type !== 'field' && rndChance(state, Math.min(0.5, 0.12 * tieRestless(state, o) * houseRestless(state, o)))) {
        o.faction = null;
        o.rank = null;
        log(state, `${o.name}이(가) ${FACTIONS[f.id].name}을(를) 떠나 재야로 내려갔다.`, 'bad', f.id === state.player ? state.player : null);
      }
    }
  }
  // 인연: 맺은 이와 함께 있는 장수는 붙들리고, 틀어진 이와 같은 성에 있는 장수는 뜻을 의심한다 (engine/ties.js)
  tieMonthly(state);
  // 가문: 제 몫을 못 차지한 가문의 신뢰가 떨어지고, 신뢰가 장수의 충성에 스민다 (engine/houses.js)
  houseMonthly(state);
  officersComingOfAge(state);
  // 일을 하며 경험을 쌓은 장수는 달이 바뀔 때 무엇을 닦을지 고른다 (engine/growth.js)
  flushGrowth(state);

  // ── 야전 부대 월말 처리 (주인 잃은 부대 정리·군량·사기·행동력 회복)
  if (state.armies && Object.keys(state.armies).length) {
    postTurnFieldArmies(state);
  }

  // ── 달 진행
  state.turn.month++;
  if (state.turn.month > 12) {
    state.turn.month = 1;
    state.turn.year++;
  }
  state.turn.no++;
  state.stats.months++;
  state.pending.news = state.pending.news || [];
  // 새 계절: 지난 계절의 국책은 끝나고 사람은 새로 고른다
  if (isSeasonStart(state.turn.month)) startSeason(state);
  // 대업의 진척은 달이 바뀔 때 잰다 (동맹·방비·국고처럼 전투 밖에서 이루어지는 것들이 있다)
  checkObjectives(state);
  checkVictory(state);
}

/** 턴 시작 준비: 지난달 사건 소식을 돌려주고 비운다 */
export function takeNews(state) {
  const n = state.pending.news || [];
  state.pending.news = [];
  return n;
}

export { naturalDeath };
