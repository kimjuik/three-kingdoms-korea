// 첩보: 아군이 아닌 나라의 사정은 밀정이 가져온 보고서로만 안다.
// 보고서는 "그때 그곳의 상황"이라 시간이 지나면 묵고, INTEL_MONTHS이 지나면 더는 쓰지 않는다.
// 동맹국은 정보를 주고받는 것으로 보아 그대로 보인다. 컴퓨터는 따로 첩보하지 않고 처음부터 전부 안다.
import { getCity, stat, allied, servingOfficers, roninInCity, hasTrait, rndRange, citiesOf, neighborsOf, idleOfficers } from './state.js';
import { clamp } from '../core/util.js';

/** 밀정 보고를 쓸 수 있는 개월 수 */
export const INTEL_MONTHS = 6;
/** 밀정을 보내는 데 드는 금 */
export const SPY_COST = 150;

/** 이 도시의 밀정 보고서. 기한이 지났거나 없으면 null */
export function reportOn(state, cityId, viewer = state.player) {
  if (!viewer || !state.intel) return null;
  const r = state.intel[viewer]?.[cityId];
  if (!r) return null;
  return state.turn.no - r.no < INTEL_MONTHS ? r : null;
}

/** 보고서가 몇 개월 전 것인가 (0이면 이번 달). 보고가 없으면 null */
export function reportAge(state, cityId, viewer = state.player) {
  const r = reportOn(state, cityId, viewer);
  return r ? state.turn.no - r.no : null;
}

/** 이 도시를 아는 정도: own 직접 다스림 · ally 동맹 · report 밀정 보고 · unknown 모름 */
export function intelState(state, cityId, viewer = state.player) {
  const c = getCity(state, cityId);
  if (!c) return 'unknown';
  if (!viewer) return 'own'; // 관전자는 모든 것을 본다
  if (c.owner === viewer) return 'own';
  if (c.owner !== 'neutral' && allied(state, viewer, c.owner)) return 'ally';
  return reportOn(state, cityId, viewer) ? 'report' : 'unknown';
}

/**
 * 화면에 보여 줄 도시 정보.
 *  own·ally   살아 있는 도시의 현재 값
 *  report     밀정이 적어 온 그때의 값 (소속만은 지금 그대로 — 성이 누구 손에 있는지는 바깥에서도 보인다)
 *  unknown    숫자가 모두 null인 껍데기. 보이는 것은 이름·소속뿐이다
 * officers·ronin은 그 성에 있던 장수의 id 목록 (모르면 null)
 */
export function cityIntel(state, cityId, viewer = state.player) {
  const c = getCity(state, cityId);
  if (!c) return null;
  const s = intelState(state, cityId, viewer);
  const officers = (list) => list.map((o) => o.id);
  if (s === 'own' || s === 'ally') {
    return { ...c, officers: officers(servingOfficers(state, cityId)), ronin: officers(roninInCity(state, cityId)), intel: s, age: 0 };
  }
  if (s === 'report') {
    const r = reportOn(state, cityId, viewer);
    return { ...r.city, owner: c.owner, intel: 'report', age: state.turn.no - r.no, by: r.by };
  }
  return {
    id: c.id, owner: c.owner, originalOwner: c.originalOwner,
    troops: null, pop: null, gold: null, food: null, training: null, morale: null, order: null, agri: null, trade: null, defense: null,
    governor: null, officers: null, ronin: null, intel: 'unknown', age: null,
  };
}

/** cityIntel이 적어 둔 장수 목록 중 아직 활동 중인 사람 */
export function intelOfficers(state, k, key = 'officers') {
  return (k && k[key] ? k[key] : []).map((id) => state.officers[id]).filter((o) => o && o.status === 'active');
}

/** 다른 나라 장수가 어디 있는지 아는가. 아군·동맹 영토, 또는 밀정 보고에 이름이 올라 있는 성이면 안다 */
export function officerSiteKnown(state, o, viewer = state.player) {
  if (!viewer || !o.faction || o.faction === viewer) return true;
  if (!o.city) return true;
  const s = intelState(state, o.city, viewer);
  if (s === 'own' || s === 'ally') return true;
  const r = reportOn(state, o.city, viewer);
  return !!r && (r.city.officers.includes(o.id) || r.city.ronin.includes(o.id));
}

/** 장수의 충성도는 아군 장수의 것만 보인다 */
export function loyaltyKnown(state, o, viewer = state.player) {
  return !viewer || !o.faction || o.faction === viewer;
}

/** 밀정의 지력에 따른 보고서 숫자의 오차 (비율). 지력 30이면 약 15%, 70이면 약 7%, 100이면 약 2% */
export const reportError = (int) => Math.max(0.02, 0.2 - int / 550);

/**
 * 밀정 성공률. 적 성 장수의 지력이 높을수록 붙잡히기 쉽고, 계략·정찰 특기가 있으면 유리하다.
 * guardInt는 적 성 장수 가운데 가장 높은 지력 (모르면 기본값)
 */
export function spyChance(state, officer, guardInt = 45) {
  const p = 0.5 + (stat(state, officer, 'int') - guardInt) / 160 + (hasTrait(state, officer, 'scheme') ? 0.2 : 0) + (hasTrait(state, officer, 'scout') ? 0.2 : 0);
  return clamp(p, 0.15, 0.95);
}

/** 도시의 현재 상황을 보고서로 적는다. 숫자는 밀정의 지력만큼만 정확하다 */
export function takeReport(state, cityId, officer, viewer) {
  const c = getCity(state, cityId);
  const err = reportError(stat(state, officer, 'int'));
  const roughly = (v) => Math.max(0, Math.round(v * (1 + rndRange(state, -err, err))));
  const report = {
    no: state.turn.no,
    by: officer.id,
    city: {
      id: c.id,
      troops: roughly(c.troops), pop: roughly(c.pop), gold: roughly(c.gold), food: roughly(c.food),
      training: c.training, morale: c.morale, order: c.order, agri: c.agri, trade: c.trade, defense: c.defense,
      governor: c.governor,
      officers: servingOfficers(state, cityId).map((o) => o.id),
      ronin: roninInCity(state, cityId).map((o) => o.id),
    },
  };
  state.intel = state.intel || {};
  state.intel[viewer] = state.intel[viewer] || {};
  state.intel[viewer][cityId] = report;
  return report;
}

/** 기한이 지난 보고서를 치운다. 매달 한 번 부른다 */
export function pruneIntel(state) {
  if (!state.intel) return;
  for (const book of Object.values(state.intel)) {
    for (const [id, r] of Object.entries(book)) {
      if (state.turn.no - r.no >= INTEL_MONTHS) delete book[id];
    }
  }
}

/**
 * 목표 성에 밀정을 보낼 아군 성을 고른다: 목표와 이웃한 아군 성, 없으면 행동할 장수가 가장 많은 아군 성.
 * 금과 행동할 장수를 갖춘 아군 성이 없으면 null
 */
export function spyOriginFor(state, targetId, viewer = state.player) {
  const ready = citiesOf(state, viewer).filter((c) => c.gold >= SPY_COST && idleOfficers(state, c.id).length > 0);
  if (!ready.length) return null;
  const near = neighborsOf(state, targetId);
  return ready.find((c) => near.includes(c.id))
    || ready.sort((a, b) => idleOfficers(state, b.id).length - idleOfficers(state, a.id).length)[0];
}
