// 인물 관계의 효과. 인연의 데이터는 data/ties.js에 있고, 사람의 선택으로 새로 맺은 인연은 state.ties에 쌓인다.
//   맺은 인연(맹약·사돈·의형·은인) — 같은 성에서 함께 일하면 성과 +10%, 달이 갈수록 충성이 닳지 않고,
//                                전장에서 곁에 있으면 공격 +10%. 인연이 끊기면 남은 이의 충성이 크게 떨어진다
//   틀어진 인연(라이벌·원수)  — 같은 성에 있으면 성과 −8%, 충성이 달이 갈수록 떨어지고 떠나기 쉽다. 전장에서 마주치면 +15% 세게 친다
import { TIES, TIE_KINDS } from '../data/ties.js';
import { rndChance, log, getOfficer } from './state.js';
import { josa, withJosa } from '../core/util.js';

/** 함께 일할 때 붙는 배율 */
export const TIE_WORK = { friend: 0.1, foe: -0.08 };
/** 전장에서 곁에 있을 때 · 마주쳤을 때 붙는 공격 배율 */
export const TIE_BATTLE = { friend: 0.1, foe: 0.15 };

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** 장수 id → 그 장수가 들어 있는 인연 (데이터에 정해진 것) */
const STATIC = new Map();
for (const t of TIES) {
  for (const id of [t.a, t.b]) STATIC.set(id, [...(STATIC.get(id) || []), t]);
}

/** 인연이 지금 있는가: 시작 해가 지났고, 깨지지 않았고, 두 사람이 세상에 태어났다. 죽은 이와의 인연도 남는다 (효과는 살아 있는끼리만) */
function active(state, t) {
  if (t.from && state.turn.year < t.from) return false;
  if (state.flags?.tiesBroken?.includes(pairKey(t.a, t.b))) return false;
  const a = state.officers[t.a];
  const b = state.officers[t.b];
  return !!a && !!b && a.status !== 'unborn' && b.status !== 'unborn';
}

/**
 * 이 장수의 인연. other는 상대편 장수다 (죽었을 수도 있다 — 죽음의 여파를 정할 때는 그래야 한다)
 * @returns {Array<{a:string, b:string, from?:number, text?:string, key:string, id:string, name:string, hanja:string, sign:number, other:any}>}
 */
export function tiesOf(state, o) {
  const out = [];
  const seen = new Set();
  const see = (t) => {
    if (!active(state, t) || (t.a !== o.id && t.b !== o.id)) return;
    const key = pairKey(t.a, t.b);
    // 사람이 맺은 인연이 데이터의 인연을 덮는다 (김춘추·김유신처럼 사건으로 먼저 맺을 수 있는 인연)
    if (seen.has(key)) return;
    const other = getOfficer(state, t.a === o.id ? t.b : t.a);
    if (!other) return;
    seen.add(key);
    out.push({ ...t, key, ...TIE_KINDS[t.kind], other });
  };
  for (const t of state.ties || []) see(t);
  for (const t of STATIC.get(o.id) || []) see(t);
  return out;
}

/** 두 사람 사이의 인연 (없으면 null) */
export function tieBetween(state, aId, bId) {
  return tiesOf(state, { id: aId }).find((t) => (t.a === bId || t.b === bId)) || null;
}

/** 새로 맺은 인연을 적는다. 깨졌던 인연이면 다시 살린다. text는 열전에 적힐 사연 */
export function addTie(state, a, b, kind, text = '') {
  state.ties = state.ties || [];
  state.ties = state.ties.filter((t) => pairKey(t.a, t.b) !== pairKey(a, b));
  state.ties.push({ a, b, kind, since: state.turn.year, text });
  state.flags.tiesBroken = (state.flags.tiesBroken || []).filter((k) => k !== pairKey(a, b));
}

/** 인연을 끊는다. 데이터에 정해진 인연도 이 뒤로는 해당하지 않는다 */
export function breakTie(state, a, b) {
  const key = pairKey(a, b);
  state.ties = (state.ties || []).filter((t) => pairKey(t.a, t.b) !== key);
  state.flags.tiesBroken = [...new Set([...(state.flags.tiesBroken || []), key])];
}

/** 같은 나라에서 서로 알게 된 인연 (살아 있는끼리) */
function liveTies(state, o) {
  return tiesOf(state, o).filter(({ other }) => other.status === 'active' && other.faction && other.faction === o.faction);
}

/** 함께 성에 있는 인연이 일에 스미는 배율. 여러 겹이어도 0.85 ~ 1.2 안에서 움직인다 */
export function tieWork(state, o) {
  if (!o || o.status !== 'active' || !o.city || !o.faction) return 1;
  let m = 1;
  for (const { sign, other } of liveTies(state, o)) {
    if (other.city !== o.city) continue;
    m += sign > 0 ? TIE_WORK.friend : TIE_WORK.foe;
  }
  return Math.max(0.85, Math.min(1.2, m));
}

/** 일에 스미는 인연의 표시 (명령 창의 장수 칸에 붙는다). 없으면 빈 칸 */
export function tieWorkLabel(state, o) {
  const m = tieWork(state, o);
  if (m === 1) return '';
  const pct = Math.round((m - 1) * 100);
  return pct === 0 ? '' : `인연 ${pct > 0 ? `+${pct}` : `−${-pct}`}%`;
}

/**
 * 전장에서 인연이 공격에 스미는 배율. 맺은 인연의 장수가 이끄는 아군 부대가 곁에 있으면 세게 치고,
 * 치르는 부대를 틀어진 인연의 장수가 이끌고 있으면 더 세게 친다
 */
export function tieAttackMul(state, b, a, d) {
  const o = getOfficer(state, a.officerId);
  if (!o) return 1;
  let m = 1;
  for (const { sign, other } of tiesOf(state, o)) {
    if (sign < 0 && d && other.id === d.officerId) m *= 1 + TIE_BATTLE.foe;
    else if (sign > 0 && other.faction === o.faction) {
      const mate = b.units.find((u) => u !== a && u.side === a.side && u.officerId === other.id && u.troops > 0 && !u.gone);
      if (mate && Math.max(Math.abs(mate.x - a.x), Math.abs(mate.y - a.y)) <= 1) m *= 1 + TIE_BATTLE.friend;
    }
  }
  return m;
}

/** 떠나고 싶은 마음. 같은 나라에 원수·라이벌이 많을수록 크다 */
export function tieRestless(state, o) {
  let n = 0;
  for (const { sign } of liveTies(state, o)) if (sign < 0) n++;
  return 1 + 0.6 * n;
}

/** 달이 바뀔 때: 맺은 인연은 붙들고, 같은 성에 있는 틀어진 인연은 충성을 깎는다 */
export function tieMonthly(state) {
  for (const o of Object.values(state.officers)) {
    if (o.status !== 'active' || !o.faction) continue;
    for (const { sign, other } of liveTies(state, o)) {
      if (sign > 0) {
        if (o.loyalty < 100 && rndChance(state, 0.5)) o.loyalty += 1;
      } else if (other.city === o.city && o.loyalty > 40 && rndChance(state, 0.5)) {
        o.loyalty -= 1;
        if (o.loyalty === 40 && o.faction === state.player) {
          log(state, `${withJosa(o.name, '이가')} ${withJosa(other.name, '과와')} 사이가 나빠 뜻을 의심하기 시작했다.`, 'bad', state.player);
        }
      }
    }
  }
}

/**
 * 인연이 있던 사람이 세상을 떠났다. 맺은 인연의 상대는 슬퍼하며 충성이 크게 떨어지고 같은 성의 사기도 상한다.
 * 틀어진 인연의 상대는 도리어 마음이 풀린다. 죽은 사람의 성이 지워지기 전에 불러야 한다
 */
export function onTieDeath(state, dead) {
  const home = dead.city;
  for (const { sign, other } of tiesOf(state, dead)) {
    if (other.status !== 'active' || !other.faction || other.faction !== dead.faction) continue;
    if (sign > 0) {
      other.loyalty = Math.max(0, other.loyalty - 8);
      const c = home ? state.cities[home] : null;
      if (c && other.city === home) c.morale = Math.max(0, c.morale - 4);
      log(state, `${withJosa(other.name, '이가')} ${withJosa(dead.name, '과와')}의 인연을 생각하며 통곡했다. 충성이 8 떨어졌다.`, 'event', other.faction === state.player ? state.player : null);
    } else {
      other.loyalty = Math.min(100, other.loyalty + 4);
      log(state, `${other.name}${josa(other.name, '은는')} ${dead.name}의 죽음을 듣고도 눈물을 보이지 않았다.`, 'event', other.faction === state.player ? state.player : null);
    }
  }
}
