// 컴퓨터 세력의 판단. 플레이어와 같은 명령 함수를 쓰며, 한 턴에 할 일을 미리 목록으로 만든다.
import {
  rnd, rndChance, rndPick, log, getCity, getOfficer, stat, hasTrait, servingOfficers,
  idleOfficers, roninInCity, officersOfFaction, citiesOf, neighborsOf, enemyNeighbors,
  atWar, allied, relation, makePeace, makeAlliance, declareWar, adjustRelation,
  cityPower, factionPower, troopCap, commandCap, canFormType, canAppoint, rankOf,
  FACTIONS, FACTION_IDS, difficultyOf,
} from './state.js';
import { runCommand, maxRecruit } from './commands.js';
import { allArmies, nodeDistance, isFieldEnemy } from './field.js';
import { clamp } from '../core/util.js';
import { PROVISIONS_PER_TROOP_PER_DAY, BATTLE_DAYS, TROOP_TYPES } from '../data/constants.js';
import { rankList } from '../data/ranks.js';

const sum = (state, o, keys) => keys.reduce((s, k) => s + stat(state, o, k), 0);
const best = (state, list, keys) => list.slice().sort((a, b) => sum(state, b, keys) - sum(state, a, keys))[0];
const talent = (o) => o.lead + o.war + o.int + o.pol + o.cha;

/** 두 세력이 국경을 맞대고 있는가 */
export function sharesBorder(state, a, b) {
  return citiesOf(state, a).some((c) => neighborsOf(state, c.id).some((id) => state.cities[id].owner === b));
}

function diplomacy(state, fid, ai) {
  const others = FACTION_IDS.filter((x) => x !== fid && state.factions[x].alive);
  const myPow = factionPower(state, fid);
  for (const you of others) {
    const war = atWar(state, fid, you);
    const rel = relation(state, fid, you);
    const yourPow = factionPower(state, you);
    if (war) {
      // 크게 밀리고 있으면 화친을 모색한다. 우세한 쪽은 쉽게 응하지 않는다
      if (myPow < yourPow * 0.45 && rndChance(state, 0.2)) {
        if (you === state.player) state.pending.decisions.push({ type: 'peaceOffer', from: fid });
        else if (rndChance(state, 0.2)) makePeace(state, fid, you);
      }
      continue;
    }
    if (allied(state, fid, you)) continue;
    if (you !== state.player && rel >= 65 && rndChance(state, 0.08)) makeAlliance(state, fid, you, 60);
    if ((rel < 25 || (rel < 45 && ai.aggression >= 0.55)) && myPow > yourPow * 1.3 && sharesBorder(state, fid, you) && rndChance(state, 0.06 + ai.aggression * 0.1)) {
      declareWar(state, fid, you);
    }
  }
}

/** 도시의 군사력. 병력에 훈련·사기와 그 도시에서 가장 잘 싸우는 장수의 그릇을 곱한다 */
export function cityStrength(state, c) {
  const os = servingOfficers(state, c.id).filter((x) => x.injury <= 0);
  const best = os.length ? Math.max(...os.map((x) => (stat(state, x, 'lead') + stat(state, x, 'war')) / 2)) : 30;
  return c.troops * (0.5 + c.training / 100) * (0.5 + c.morale / 100) * (0.7 + best / 200);
}

/** 도시 하나의 공격 판단 */
function planAttack(state, c, fid, idle, o) {
  const isNeutral = o.isNeutral;
  const border = enemyNeighbors(state, c.id).length > 0;
  const onMap = !!state.settings?.onMapBattle;
  // 원맵 원정은 부대가 성을 떠나 몇 달씩 돌아다니므로, 성에는 방비군을 충분히 남기고 우위가 분명할 때만 일으킨다
  let keep = border ? 2500 : 0;
  if (onMap && border) keep = Math.max(keep, Math.round(c.troops * 0.35));
  const usable = c.troops - keep;
  if (usable < 5000 || !idle.length) return null;
  // 이미 내보낸 원정 부대가 많으면 새 원정을 보내지 않는다 (요격 부대는 세지 않는다)
  if (onMap) {
    const campaigning = allArmies(state).filter((a) => a.faction === fid && a.stance !== 'defend').length;
    if (campaigning >= 2 + Math.floor(citiesOf(state, fid).length / 3)) return null;
  }
  // 재야는 누구나 칠 수 있고, 나라는 전쟁 중인 이웃만 친다. 동맹은 치지 않는다
  const targets = enemyNeighbors(state, c.id)
    .map((id) => state.cities[id])
    .filter((t) => (t.owner === 'neutral' ? !isNeutral : isNeutral || atWar(state, fid, t.owner)))
    .filter((t) => !allied(state, fid, t.owner));
  if (!targets.length) return null;
  const lead = best(state, idle, ['lead', 'war']);
  const myPower = usable * (0.5 + c.training / 100) * (0.5 + c.morale / 100) * (0.7 + (stat(state, lead, 'lead') + stat(state, lead, 'war')) / 400);
  const f = state.factions[fid];
  for (const t of targets.slice().sort((a, b) => cityStrength(state, a) - cityStrength(state, b))) {
    // 우위가 충분할 때만 친다. 성벽은 방어치만큼 수비를 돕는다
    let need = 0.95 / o.aggression + 0.35;
    if (t.owner === 'neutral') need *= 1.2;
    // 원맵에서는 성벽과 수비군의 출격을 뚫어야 하므로 더 분명한 우위를 요구한다
    if (onMap) need *= 1.4;
    if (f.aidRequest && f.aidRequest.target === t.id) need *= 0.7;
    if (state.flags.tangAggroMonths > 0 && fid === 'tang' && t.owner === 'goguryeo') need *= 0.75;
    if (state.flags.waAidBaekje > 0 && fid === 'wa' && t.owner === 'silla') need *= 0.7;
    const targetPower = cityStrength(state, t) * (1 + t.defense / 2500);
    if (myPower < targetPower * need) continue;
    if (c.food < usable * PROVISIONS_PER_TROOP_PER_DAY * 8) continue;
    const troopsFor = usable;
    const n = clamp(Math.floor(troopsFor / 7000), 1, Math.min(5, idle.length));
    const pick = idle.slice().sort((a, b) => sum(state, b, ['lead', 'war']) - sum(state, a, ['lead', 'war'])).slice(0, n);
    const units = makeUnits(state, c, pick, troopsFor);
    const total = units.reduce((s, u) => s + u.troops, 0);
    const provisions = Math.min(Math.max(0, c.food - 1500), Math.round(total * PROVISIONS_PER_TROOP_PER_DAY * (BATTLE_DAYS + 2)));
    return {
      fid, cityId: c.id, kind: 'attack', cmdId: 'attack',
      ctx: { cityId: c.id, officerIds: pick.map((x) => x.id), targetCityId: t.id, units, provisions, breakAlliance: false },
      officers: pick,
    };
  }
  return null;
}

/** 잘 싸우는 장수들로 부대를 편성한다. 정예 병과를 먼저, 그 밖에는 특기에 맞는 병종을 준다 */
function makeUnits(state, c, officers, troopsFor) {
  const share = Math.floor(troopsFor / Math.max(1, officers.length));
  return officers.map((off) => {
    const troops = Math.max(500, Math.min(commandCap(state, off), share));
    let type = 'infantry';
    for (const e of Object.keys(TROOP_TYPES)) if (TROOP_TYPES[e].elite && canFormType(state, off, e, c.id).ok) type = e;
    if (type === 'infantry') {
      if (hasTrait(state, off, 'cavalry')) type = 'cavalry';
      else if (hasTrait(state, off, 'archer')) type = 'archer';
      else if (hasTrait(state, off, 'spear')) type = 'spear';
    }
    return { officerId: off.id, type, troops };
  });
}

/** 원맵 방어: 성 바로 밖에 적 야전 부대가 붙어 있으면 병력이 밀리지 않을 때 출격해 막는다 (위험이 지나가면 성으로 돌아온다) */
function planSortie(state, c, fid, idle) {
  if (!idle.length) return null;
  const homeNode = `city:${c.id}`;
  const threats = allArmies(state).filter((a) => isFieldEnemy(state, fid, a) && nodeDistance(a.node, homeNode) <= 1);
  if (!threats.length) return null;
  const threatTroops = threats.reduce((s, a) => s + a.troops, 0);
  const keep = 1200;
  const usable = c.troops - keep;
  // 적이 너무 강하면 성벽 뒤에서 버티는 편이 낫다
  if (usable < 3000 || c.morale < 40) return null;
  const lead = best(state, idle, ['lead', 'war']);
  const myPower = usable * (0.5 + c.training / 100) * (0.5 + c.morale / 100) * (0.7 + (stat(state, lead, 'lead') + stat(state, lead, 'war')) / 400);
  if (myPower < threatTroops * 0.52 || usable < threatTroops * 0.7) return null;
  const n = clamp(Math.ceil(usable / 7000), 1, Math.min(5, idle.length));
  const pick = idle.slice().sort((a, b) => sum(state, b, ['lead', 'war']) - sum(state, a, ['lead', 'war'])).slice(0, n);
  const units = makeUnits(state, c, pick, usable);
  const total = units.reduce((s, u) => s + u.troops, 0);
  const provisions = Math.min(Math.max(0, c.food - 1500), Math.round(total * PROVISIONS_PER_TROOP_PER_DAY * (BATTLE_DAYS + 2)));
  return {
    fid, cityId: c.id, kind: 'attack', cmdId: 'attack',
    ctx: { cityId: c.id, officerIds: pick.map((x) => x.id), targetCityId: null, units, provisions, breakAlliance: false, stance: 'defend' },
    officers: pick,
  };
}

function planCity(state, c, fid, o) {
  const acts = [];
  let idle = idleOfficers(state, c.id);
  if (!idle.length) return acts;
  const isNeutral = o.isNeutral;
  const border = enemyNeighbors(state, c.id).length > 0;

  // 0) 방어: 성 밖에 적 부대가 붙어 있으면 우세할 때 출격해 막는다
  if (!isNeutral || rndChance(state, 0.6)) {
    const def = planSortie(state, c, fid, idle);
    if (def) {
      acts.push(def);
      idle = idle.filter((x) => !def.officers.includes(x));
    }
  }

  // 1) 공격: 가장 잘 싸우는 장수들이 나간다
  if (!isNeutral || rndChance(state, 0.3)) {
    const atk = planAttack(state, c, fid, idle, o);
    if (atk) {
      acts.push(atk);
      idle = idle.filter((x) => !atk.officers.includes(x));
    }
  }

  // 2) 증원: 안쪽 도시는 병력이 부족한 변경 도시로 병력과 물자를 보낸다
  if (!border && c.troops > 5500 && idle.length) {
    const toward = neighborsOf(state, c.id)
      .map((id) => state.cities[id])
      .filter((t) => t.owner === fid && enemyNeighbors(state, t.id).length > 0 && t.troops < 32000)
      .sort((a, b) => a.troops - b.troops)[0];
    if (toward) {
      const porter = idle.slice().sort((a, b) => talent(a) - talent(b))[0];
      const sendTroops = Math.min(Math.max(0, c.troops - 3000), Math.max(0, 35000 - toward.troops));
      acts.push({ fid, cityId: c.id, kind: 'cmd', cmdId: 'move', ctx: {
        cityId: c.id, officerIds: [porter.id], targetCityId: toward.id,
        amount: sendTroops, amount2: Math.floor(c.gold * 0.35), amount3: Math.floor(c.food * 0.3),
      } });
      idle = idle.filter((x) => x !== porter);
    }
  }

  // 3) 내정: 급한 것부터 가장 맞는 장수에게 맡긴다
  let guard = 0;
  while (idle.length && guard++ < 12) {
    const ronin = roninInCity(state, c.id).sort((a, b) => talent(b) - talent(a));
    const maxLevy = idle.reduce((m, x) => Math.max(m, maxRecruit(state, c.id, x)), 0);
    const foodLow = c.food < c.troops * 0.02 * 5 + 800;
    let task = null;
    if (ronin.length && rndChance(state, 0.7)) {
      const off = best(state, idle, ['cha', 'pol']);
      task = { cmdId: 'recruit', officerIds: [off.id], targetOfficerId: ronin[0].id };
    } else if (foodLow && c.gold >= 300) {
      const off = best(state, idle, ['pol', 'cha']);
      task = { cmdId: 'market', officerIds: [off.id], sub: 'buy', amount: Math.min(Math.floor(c.gold * 0.5), 2500) };
    } else if (c.troops < Math.min(troopCap(state, c) * (border ? 0.6 : 0.35), border ? 30000 : 12000) && c.gold >= 500 && maxLevy >= 600) {
      const off = best(state, idle, ['cha', 'war']);
      const n = Math.floor(maxRecruit(state, c.id, off) * 0.9 * o.diff.aiRecruit);
      if (n >= 300) task = { cmdId: 'levy', officerIds: [off.id], amount: n };
    } else if (c.troops > 0 && c.training < (isNeutral ? 55 : 70) && rndChance(state, 0.75)) {
      const off = best(state, idle, ['war', 'lead']);
      task = { cmdId: 'train', officerIds: [off.id] };
    } else if (c.order < 55) {
      const off = best(state, idle, ['war', 'cha']);
      task = { cmdId: 'patrol', officerIds: [off.id] };
    } else if (!isNeutral && c.defense < 600 && rndChance(state, 0.5)) {
      const off = best(state, idle, ['lead', 'int']);
      task = { cmdId: 'repair', officerIds: [off.id] };
    } else if (!isNeutral && rndChance(state, 0.12 * (o.ai.develop + 0.3))) {
      const off = best(state, idle, ['cha']);
      task = { cmdId: 'search', officerIds: [off.id] };
    } else if (isNeutral || (c.agri >= 700 && c.trade >= 500)) {
      const off = best(state, idle, ['war', 'lead']);
      task = c.troops > 0 && c.training < 90 ? { cmdId: 'train', officerIds: [off.id] } : { cmdId: 'patrol', officerIds: [off.id] };
    } else {
      const off = best(state, idle, ['pol', 'int']);
      task = { cmdId: c.agri < c.trade * 1.2 || c.agri < 650 ? 'farm' : 'trade', officerIds: [off.id] };
    }
    if (!task) break;
    const used = idle.find((x) => x.id === task.officerIds[0]);
    if (!used) break;
    idle = idle.filter((x) => x !== used);
    acts.push({ fid, cityId: c.id, kind: 'cmd', cmdId: task.cmdId, ctx: { cityId: c.id, ...task } });
  }

  // 4) 임명과 포상: 장수의 행동을 쓰지 않는다
  const staff = officersOfFaction(state, fid).filter((x) => x.city === c.id);
  let rewards = 0;
  for (const x of staff) {
    if (x.loyalty < 72 && c.gold >= 500 && rewards < 2) {
      const r = runCommand(state, 'reward', { cityId: c.id, targetOfficerId: x.id });
      if (r.ok) rewards++;
    }
  }
  return acts;
}

/** 임명: 그릇에 비해 관등이 낮고 충성이 떨어진 장수를 올린다 */
function planAppointments(state, fid) {
  let count = 0;
  const list = rankList(fid);
  const staff = officersOfFaction(state, fid).filter((x) => x.status === 'active').sort((a, b) => talent(b) - talent(a));
  for (const o of staff) {
    if (count >= 2 || o.loyalty >= 85) continue;
    for (let r = 1; r < o.rank; r++) {
      if (list[r].slots > 0 && canAppoint(state, o, r).ok) {
        runCommand(state, 'appoint', { cityId: o.city, targetOfficerId: o.id, amount: r });
        count++;
        break;
      }
    }
  }
}
/** 한 세력이 이번 달에 할 일을 만든다 */
export function planFaction(state, fid) {
  const f = state.factions[fid];
  if (!f || !f.alive || fid === state.player) return [];
  const ai = FACTIONS[fid].ai || { aggression: 0.2, develop: 0.5, diplomacy: 0.3 };
  const diff = difficultyOf(state);
  const cities = citiesOf(state, fid);
  if (!cities.length) return [];
  const isNeutral = fid === 'neutral';
  const aggression = clamp((ai.aggression + (f.aggressionMod > 0 ? 0.35 : 0)) * diff.aiAggro, 0.05, 1.6);
  const pending = new Set(state.pending.battles.filter((b) => b.phase === 'active').flatMap((b) => [b.from, b.to]));
  if (!isNeutral) diplomacy(state, fid, ai);
  const acts = [];
  for (const c of cities) {
    if (pending.has(c.id)) continue;
    acts.push(...planCity(state, c, fid, { aggression, diff, isNeutral, ai }));
  }
  if (!isNeutral) planAppointments(state, fid);
  return acts;
}
