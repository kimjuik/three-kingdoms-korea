// 저장과 불러오기. 상태 전체를 JSON으로 localStorage 슬롯에 넣는다.
import { GAME_VERSION, SAVE_KEY_PREFIX } from '../data/constants.js';
import { recallAllFieldArmies } from './field.js';
import { wallTier } from './battlekit.js';

export const SLOTS = [1, 2, 3, 4];
export const AUTOSAVE_SLOT = 0;
const key = (slot) => `${SAVE_KEY_PREFIX}${slot}`;

function storage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch (e) {
    /* 사생활 보호 모드처럼 쓸 수 없는 경우 */
  }
  return null;
}

/** 저장 슬롯에 들어가는 요약 정보 */
export function describe(state) {
  const mine = Object.values(state.cities).filter((c) => c.owner === state.player);
  return {
    year: state.turn.year,
    month: state.turn.month,
    player: state.player,
    playerName: state.player,
    scenarioId: state.scenarioId,
    difficulty: state.difficulty,
    cities: mine.length,
    turn: state.turn.no,
    ruler: state.factions[state.player]?.ruler || null,
  };
}

export function saveToSlot(slot, state) {
  const store = storage();
  if (!store) return { ok: false, reason: '이 브라우저에서는 저장을 쓸 수 없습니다.' };
  try {
    const payload = { v: GAME_VERSION, savedAt: Date.now(), meta: describe(state), state };
    store.setItem(key(slot), JSON.stringify(payload));
    return { ok: true, meta: payload.meta };
  } catch (e) {
    return { ok: false, reason: `저장에 실패했습니다. ${e.message}` };
  }
}

export function loadFromSlot(slot) {
  const store = storage();
  if (!store) return { ok: false, reason: '저장 공간을 쓸 수 없습니다.' };
  const raw = store.getItem(key(slot));
  if (!raw) return { ok: false, reason: '빈 슬롯입니다.' };
  try {
    const payload = JSON.parse(raw);
    if (payload.v !== GAME_VERSION) return { ok: false, reason: '저장 버전이 달라 불러올 수 없습니다.' };
    return { ok: true, state: hydrate(payload.state), meta: payload.meta, savedAt: payload.savedAt };
  } catch (e) {
    return { ok: false, reason: `저장 파일이 손상되었습니다. ${e.message}` };
  }
}

export function listSlots() {
  const store = storage();
  const out = [];
  for (const slot of SLOTS) {
    const raw = store ? store.getItem(key(slot)) : null;
    if (!raw) {
      out.push({ slot, empty: true });
      continue;
    }
    try {
      const p = JSON.parse(raw);
      out.push({ slot, empty: false, meta: p.meta, savedAt: p.savedAt, outdated: p.v !== GAME_VERSION });
    } catch (e) {
      out.push({ slot, empty: false, broken: true });
    }
  }
  const auto = store ? store.getItem(key(AUTOSAVE_SLOT)) : null;
  let autoInfo = { slot: AUTOSAVE_SLOT, empty: true };
  if (auto) {
    try {
      const p = JSON.parse(auto);
      autoInfo = { slot: AUTOSAVE_SLOT, empty: false, meta: p.meta, savedAt: p.savedAt, outdated: p.v !== GAME_VERSION };
    } catch (e) {
      autoInfo = { slot: AUTOSAVE_SLOT, empty: false, broken: true };
    }
  }
  return [...out, autoInfo];
}

export function deleteSlot(slot) {
  storage()?.removeItem(key(slot));
}

/** 불러온 상태가 빠진 필드 없이 온전한지 점검한다 */
export function hydrate(state) {
  state.objectives = state.objectives || { stage: 0, done: [] }; // 시나리오의 대업 진행 (engine/objectives.js)
  state.ties = state.ties || []; // 사람의 선택으로 맺은 인물 관계 (engine/ties.js)
  state.houses = state.houses || {}; // 가문의 신뢰 (engine/houses.js). 없는 가문은 50으로 시작한다
  state.pending = state.pending || {};
  state.pending.battles = state.pending.battles || [];
  state.pending.decisions = state.pending.decisions || [];
  state.pending.queue = state.pending.queue || [];
  state.pending.report = state.pending.report || [];
  state.pending.news = state.pending.news || [];
  // 명령 접수가 없던 저장본: 접수된 명령도 지난달 결과도 없는 상태로 이어간다
  state.pending.orders = state.pending.orders || [];
  state.pending.results = state.pending.results || [];
  if (!state.pending.stage) state.pending.stage = state.pending.battles.some((b) => b.phase === 'active') || state.pending.queue.length ? 'ai' : 'idle';
  state.flags = state.flags || {};
  state.stats = state.stats || {};
  state.armies = state.armies || {};
  state.armySeq = state.armySeq || 0;
  state.settings = state.settings || { events: true, autosave: true, onMapBattle: false };
  // 첩보가 없던 저장본: 아무 보고도 없는 상태로 시작한다
  state.intel = state.intel || {};
  // 국책이 없던 저장본: 아무 국책도 세우지 않은 상태로 이번 계절부터 고른다
  state.policy = state.policy || {};
  // 병기고가 없던 저장본: 빈 병기고에서 시작한다
  for (const c of Object.values(state.cities || {})) c.gear = { chukcha: 0, unje: 0, poseok: 0, ...(c.gear || {}) };
  // 전투의 종류·진형·성벽 등급·원정 조건이 없던 저장본의 진행 중인 전투는 공방전으로 이어간다
  for (const b of state.pending.battles) {
    if (!b.kind) b.kind = 'siege';
    if (b.sortie == null) b.sortie = 'none';
    if (!b.form) b.form = { attacker: 'hakik', defender: 'hakik' };
    if (!b.wallTier) b.wallTier = wallTier(b.city?.defense || 200);
    if (!b.campaign) b.campaign = { morale: 0, move: 0, prov: 1, winter: false, supply: 0 };
    for (const u of b.units || []) {
      if (!u.buff) u.buff = { atk: 0, def: 0, move: 0, days: 0 };
      if (!u.gear) u.gear = [];
      if (!u.gearUses) u.gearUses = {};
    }
  }
  // 전투 방식이 기록되지 않은 저장본은 전용 전장(격자 전투)이 기본이다
  if (typeof state.settings.onMapBattle !== 'boolean') state.settings.onMapBattle = false;
  // 지도 위 직접 전투로 진행되던 저장본: 지도 위 부대를 본국으로 돌려보내고 전용 전장으로 이어간다
  if (state.settings.onMapBattle) {
    recallAllFieldArmies(state);
    state.settings.onMapBattle = false;
  }
  for (const o of Object.values(state.officers || {})) {
    o.items = o.items || [];
    o.injury = o.injury || 0;
    o.exp = o.exp || 0;
  }
  return state;
}

export function exportJson(state) {
  return JSON.stringify({ v: GAME_VERSION, savedAt: Date.now(), meta: describe(state), state }, null, 1);
}

export function importJson(text) {
  try {
    const payload = JSON.parse(text);
    if (!payload.state || !payload.state.cities) return { ok: false, reason: '저장 파일 형식이 아닙니다.' };
    if (payload.v !== GAME_VERSION) return { ok: false, reason: '저장 버전이 달라 불러올 수 없습니다.' };
    return { ok: true, state: hydrate(payload.state) };
  } catch (e) {
    return { ok: false, reason: `읽을 수 없는 파일입니다. ${e.message}` };
  }
}
