// 태수 위임. 사람이 직접 명령을 내리지 않은 성은 태수가 정해 둔 방침에 따라 알아서 일한다.
// 판단은 컴퓨터의 도시 운영(ai.js planCity)을 빌리고, 일은 사람과 같은 명령으로 실행된다.
// 위임된 성은 전쟁을 일으키거나 병력을 내보내지 않고 행운도 따르지 않는다 — 직접 지휘할 몫은 남겨 둔다.
import { log, getCity, getOfficer, servingOfficers, stat, CITIES, FACTIONS } from './state.js';
import { fail, ok, runCommand, COMMANDS } from './commands.js';
import { planCity } from './ai.js';

/** 도시에 정할 수 있는 위임 방침. off가 아니면 그 성의 남는 장수를 태수가 움직인다 */
export const DELEGATE_POLICIES = {
  off: { id: 'off', name: '직접 지휘', hanja: '親政', desc: '이 성의 명령을 직접 내립니다. 직접 내린 명령에만 행운이 따릅니다.' },
  develop: { id: 'develop', name: '내정 우선', hanja: '內政', desc: '농업·상업·치안을 먼저 돌립니다. 병력은 지키는 데 필요한 만큼만 모읍니다.' },
  military: { id: 'military', name: '군사 우선', hanja: '武備', desc: '징병·훈련·성 보수를 먼저 합니다. 내정은 뒷전입니다.' },
  balanced: { id: 'balanced', name: '균형', hanja: '均衡', desc: '급한 일부터 컴퓨터의 판단으로 고르게 처리합니다.' },
};
export const DELEGATE_IDS = Object.keys(DELEGATE_POLICIES);

/** 도시의 위임 방침 (없으면 '직접 지휘') */
export function delegatePolicy(state, cityId) {
  const c = getCity(state, cityId);
  return DELEGATE_POLICIES[c?.delegate] || DELEGATE_POLICIES.off;
}

/** 도시의 위임 방침을 정한다 (UI 진입점). 'off'면 직접 지휘로 되돌린다 */
export function setDelegate(state, cityId, policyId) {
  const c = getCity(state, cityId);
  const policy = DELEGATE_POLICIES[policyId];
  if (!c) return fail('없는 도시입니다.');
  if (!policy) return fail('알 수 없는 위임 방침입니다.');
  if (state.player && c.owner !== state.player) return fail('아군 도시만 위임할 수 있습니다.');
  if (policyId === 'off') delete c.delegate;
  else c.delegate = policyId;
  return policyId === 'off'
    ? ok([`${CITIES[cityId].def.name}의 명령을 직접 지휘합니다.`], 'neutral', { policy: 'off' })
    : ok([`${CITIES[cityId].def.name}을(를) 태수에게 맡겼습니다. 방침: ${policy.name}`], 'good', { policy: policyId });
}

/** 태수가 비어 있거나 자리를 떠났으면 그 성의 정치가 가장 높은 장수를 앉힌다 */
export function ensureGovernor(state, c) {
  const cur = c.governor ? getOfficer(state, c.governor) : null;
  if (cur && cur.status === 'active' && cur.city === c.id && cur.faction === c.owner) return cur;
  const os = servingOfficers(state, c.id);
  if (!os.length) {
    c.governor = null;
    return null;
  }
  const gov = os.slice().sort((a, b) => stat(state, b, 'pol') - stat(state, a, 'pol'))[0];
  c.governor = gov.id;
  return gov;
}

/** 한 건의 결과에서 숫자로 남는 것을 짧게 적는다 (팝업의 부연용) */
function gainNote(cmdId, res) {
  const d = res.data || {};
  if (d.gain != null) return `${COMMANDS[cmdId]?.name || ''} +${d.gain}`;
  if (cmdId === 'levy' && d.troops) return `병사 +${d.troops.toLocaleString('ko-KR')}`;
  if (cmdId === 'market' && d.food) return `식량 +${d.food.toLocaleString('ko-KR')}`;
  if (cmdId === 'recruit') return d.success ? '인재 등용 성공' : '인재 등용 실패';
  if (d.found) return '인재 발견';
  if (d.item) return '보물 발견';
  return '';
}

/**
 * 위임된 아군 성의 남는 장수로 태수가 일을 마친다 (endTurn이 접수된 명령 다음, 컴퓨터 차례 전에 부른다).
 * 사람이 직접 내린 명령이 먼저 실행되므로 태수는 아직 행동하지 않은 장수만 쓴다.
 * 성별로 낸 자취는 모두 사기에 남고, 팝업에는 보고 한 장으로 묶어 돌려준다.
 */
export function runDelegates(state) {
  if (!state.player) return [];
  const ai = FACTIONS[state.player]?.ai;
  const cities = Object.values(state.cities).filter((c) => c.owner === state.player && c.delegate);
  if (!cities.length) return [];
  const counts = {};
  const notes = [];
  let jobs = 0;
  let firstGov = null;
  for (const c of cities) {
    const gov = ensureGovernor(state, c);
    // 한 건을 바로 실행하고 다음 일은 바뀐 성의 상태로 다시 정한다 (미리 쌓아 두면 앞선 징병 뒤의 징병이 거절된다)
    const exec = (a) => {
      if (a.cmdId === 'attack' || a.cmdId === 'move') return false;
      const res = runCommand(state, a.cmdId, a.ctx);
      if (!res.ok) return false;
      jobs++;
      counts[a.cmdId] = (counts[a.cmdId] || 0) + 1;
      const note = gainNote(a.cmdId, res);
      // 등용·발견처럼 눈여겨볼 일은 성 이름을 붙여 적는다
      if (note && (a.cmdId === 'recruit' || a.cmdId === 'search')) notes.push(`${CITIES[c.id].def.name}: ${note}`);
      return true;
    };
    planCity(state, c, state.player, { aggression: 0, diff: { aiRecruit: 1 }, isNeutral: false, ai, focus: c.delegate, noWar: true, exec });
    if (gov && !firstGov) firstGov = gov;
  }
  if (!jobs) return [];
  const summary = Object.entries(counts).map(([id, n]) => `${COMMANDS[id]?.name || id} ${n}`).join(' · ');
  // 태수가 한 일 하나하나는 명령이 이미 사기에 남겼다. 여기에는 묶음 줄만 남긴다
  log(state, `위임한 ${cities.length}개 성의 태수가 ${jobs}건의 일을 마쳤습니다. (${summary})`, 'info', state.player);
  const msgs = [`위임한 ${cities.length}개 성의 태수가 ${jobs}건의 일을 마쳤습니다.`, `(${summary})`, ...notes.slice(0, 2).map((n) => `(${n})`)];
  return [{
    id: 0, cmdId: 'delegate', cityId: cities[0].id, officerIds: firstGov ? [firstGov.id] : [],
    year: state.turn.year, month: state.turn.month, tone: 'neutral', msgs, luck: null, counts,
  }];
}
