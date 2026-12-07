// 공용 모달: 역사 사건/턴 리포트, 외교 결정, 포로 처리, 저장/불러오기, 장수 상세, 엔딩, 도움말
import { FACTIONS } from '../data/factions.js';
import { CITIES } from '../data/cities.js';
import { getOfficer, stat, rankOf } from '../engine/state.js';
import { resolvePrisoner, VICTORY_TIERS } from '../engine/war.js';
import { resolveDecision } from '../engine/turn.js';
import { CHOICES, choiceOptions, resolveChoice } from '../engine/events.js';
import { objectiveList, objectiveState, objectiveProgress, objectiveDetail, rewardText } from '../engine/objectives.js';
import { SCENARIOS } from '../data/scenarios.js';
import { SPY_COST, INTEL_MONTHS } from '../engine/intel.js';
import { listSlots, saveToSlot, loadFromSlot, deleteSlot, exportJson, importJson, AUTOSAVE_SLOT } from '../engine/save.js';
import { BATTLE_DAYS, TRAITS, STAT_KEYS, STAT_NAMES } from '../data/constants.js';
import { ITEMS } from '../data/items.js';
import { GEAR } from '../data/gear.js';
import { resolveGrowth, TRAIT_APTITUDE } from '../engine/growth.js';
import { esc, fmtNum } from '../core/util.js';
import { renderPortrait } from './portrait.js';
import { renderOfficerDetail } from './panels.js';
import { cardHtml } from './popups.js';
import { deltaList, lostCity } from './deltas.js';
import { citiesOf } from '../engine/state.js';
import { voiceOf, quoteOf } from './voices.js';

function mountModal(modalRoot, html, onClose, allowBgClose = true) {
  modalRoot.innerHTML = `<div class="modal-backdrop" data-bg>${html}</div>`;
  modalRoot.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', onClose));
  if (allowBgClose) {
    modalRoot.querySelector('[data-bg]').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) onClose();
    });
  }
}

export function openOfficerModal(modalRoot, state, officerId, onClose) {
  const o = getOfficer(state, officerId);
  if (!o) return;
  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head">
      <h3 class="modal-title">장수 열전 — ${esc(o.name)}</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">${renderOfficerDetail(state, officerId)}</div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>닫기</button></div>
  </div>`, onClose);
}

/** 지난달 전투 보고와 역사 사건 알림 */
export function openTurnReportModal(modalRoot, state, report, news, onClose, hooks = {}) {
  const newsHtml = (news || []).map((n) => {
    const portraits = (n.officers || []).slice(0, 3).map((id) => {
      const o = getOfficer(state, id);
      return o ? `<div class="officer-portrait">${renderPortrait(state, o, { size: 48 })}</div>` : '';
    }).join('');
    return `<div class="card" style="margin-bottom:8px;border-color:var(--gold);background:rgba(212,175,100,0.09)">
      <div style="display:flex;gap:10px;align-items:flex-start">
        ${portraits ? `<div style="display:flex;gap:4px">${portraits}</div>` : ''}
        <div>
          <strong class="serif" style="font-size:15px">${esc(n.title)}</strong>
          <p style="margin:4px 0 0;font-size:13px;line-height:1.5">${esc(n.text)}</p>
        </div>
      </div>
    </div>`;
  }).join('');

  // 천하 전보: 이긴 나라를 대신해 말하는 이의 얼굴과 한마디를 곁들인다 (ui/voices.js). 내 땅과 관련된 일은 밝게 적는다
  const repHtml = (report || []).length ? `
    <div style="font-size:12px;font-weight:700;margin:8px 0 5px">천하 전보 (${report.length}건)</div>
    <div class="card" style="max-height:320px;overflow-y:auto">
      ${report.map((r) => {
        const mine = !!state.player && (r.attacker === state.player || r.defender === state.player || state.cities[r.from]?.owner === state.player || state.cities[r.to]?.owner === state.player);
        let winner = null;
        let key = null;
        if (r.type === 'battle') {
          winner = r.winner === 'attacker' ? r.attacker : r.defender;
          key = r.winner === 'attacker' ? (r.captured && r.kind === 'siege' ? 'siege' : null) : 'defense';
        } else if (r.type === 'field' && r.captured) {
          winner = r.attacker;
          key = 'siege';
        }
        const who = winner && key ? voiceOf(state, winner) : null;
        const quote = who ? quoteOf(who, key) : '';
        const city = r.to && CITIES[r.to] ? CITIES[r.to].def.name : '';
        return `<div class="news-line${mine ? ' mine' : ''}">
          ${who ? `<div class="officer-portrait">${renderPortrait(state, who, { size: 38 })}</div>` : '<div class="news-line-dot"></div>'}
          <div class="news-line-main">
            <div>${r.captured || r.type === 'march' ? `<b>${esc(r.text)}</b>` : esc(r.text)}</div>
            ${quote ? `<div class="news-quote">${esc(who.name)} “${esc(quote)}”</div>` : ''}
            ${city && hooks.onGoto ? `<button type="button" class="btn-sm btn-ghost news-goto" data-goto="${r.to}">${esc(city)} 보기</button>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>
  ` : '';

  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head">
      <h3 class="modal-title">${state.turn.year}년 ${state.turn.month}월 천하 소식</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      ${newsHtml}
      ${repHtml}
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
  </div>`, onClose);
  modalRoot.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => hooks.onGoto(b.getAttribute('data-goto'))));
}

/** 지난달에 움직인 숫자를 좁은 표로 */
function deltaChips(d) {
  const list = deltaList(d);
  return list.length ? `<span class="delta-strip">${list.map(([name, v]) => `<span class="delta-chip ${v > 0 ? 'up' : 'down'}">${esc(name)} <b>${v > 0 ? '+' : '−'}${fmtNum(Math.abs(v))}</b></span>`).join('')}</span>` : '<span class="muted" style="font-size:12px">변화 없음</span>';
}

/**
 * 지난달 결산: 내 명령의 결과(성별)와 성의 변화를 한자리에서 다시 본다.
 * 결과 장은 지나가지만 이 창은 다음 달이 끝날 때까지 상단의 "결산"에 남는다
 * @param {{ year: number, month: number, results: any[], report: any[], deltas: Record<string, Record<string, number>> }} rep
 */
export function openMonthReportModal(modalRoot, state, rep, hooks = {}) {
  const groups = new Map();
  for (const r of rep.results || []) {
    const key = r.cityId || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const sec = (t, n = 0) => `<div class="rep-sec">${esc(t)}${n ? ` <span class="muted" style="font-weight:400">${n}건</span>` : ''}</div>`;
  const jump = (cid) => (CITIES[cid] ? `<button type="button" class="btn-sm" data-jump="${cid}">${esc(CITIES[cid].def.name)}</button>` : '<span class="muted">여러 성</span>');
  const resultHtml = groups.size ? [...groups].map(([cid, list]) => {
    // 그달 안에 잃은 성이다: 숫자의 변화는 의미가 없으니 성을 잃은 일만 적는다
    const lost = lostCity(state, cid);
    return `
    <div class="rep-city">
      <div class="rep-city-head">${jump(cid)}${lost ? '<span class="tag bad">성을 잃음</span>' : ''}${!lost && rep.deltas?.[cid] ? deltaChips(rep.deltas[cid]) : ''}</div>
      ${list.map((r) => {
        const o = r.officerIds ? getOfficer(state, r.officerIds[0]) : null;
        return `<div class="result-pop static ${r.tone === 'bad' ? 'bad' : r.tone === 'good' ? 'good' : ''}${r.luck ? ' luck' : ''}">${o ? `<div class="officer-portrait">${renderPortrait(state, o, { size: 40 })}</div>` : ''}<div class="result-pop-main">${cardHtml(state, r)}</div></div>`;
      }).join('')}
    </div>`;
  }).join('') : '<p class="muted" style="margin:2px 0 8px;font-size:12.5px">지난달에 접수한 명령이 없습니다.</p>';
  const moved = citiesOf(state, state.player).filter((c) => rep.deltas?.[c.id]);
  const deltaHtml = moved.length
    ? `<div class="rep-deltas">${moved.map((c) => `<div class="rep-delta-row">${jump(c.id)}${deltaChips(rep.deltas[c.id])}</div>`).join('')}</div>`
    : '<p class="muted" style="margin:2px 0 8px;font-size:12.5px">움직인 숫자가 없습니다.</p>';
  const lines = (rep.report || []).map((r) => `<div>${esc(r.text)}</div>`).join('');
  mountModal(modalRoot, `<div class="modal-box paper-panel wide">
    <div class="modal-head">
      <div><span class="modal-eyebrow">지난달 결산</span><h3 class="modal-title">${rep.year}년 ${rep.month}월</h3></div>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      ${sec('명령 결과', (rep.results || []).length)}
      ${resultHtml}
      ${sec('성의 변화')}
      ${deltaHtml}
      ${lines ? sec('천하 소식') + `<div class="card rep-lines">${lines}</div>` : ''}
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>닫기</button></div>
  </div>`, hooks.onClose || (() => {}));
  modalRoot.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => hooks.onJump?.(b.getAttribute('data-jump'))));
}

/** 전리품·성을 잃음 창의 한 줄: 이름 · 값 · 작은 설명 */
const spoilRow = (k, v, sub = '') => `<div class="spoil"><span class="spoil-k">${esc(k)}</span><b class="spoil-v">${esc(v)}</b>${sub ? `<span class="spoil-s">${esc(sub)}</span>` : ''}</div>`;

/**
 * 전리품: 성을 함락했을 때 얻은 것 — 창고의 금·식량(약탈로 10%를 잃고 남은 것), 보물, 병기, 포로.
 * 전리품은 함락한 성의 창고에 그대로 남는다 (이 게임에서 금·식량은 나라가 아니라 성의 창고에 있다)
 */
export function openSpoilsModal(modalRoot, state, spoils, hooks = {}) {
  const city = CITIES[spoils.city];
  const close = hooks.onClose || (() => {});
  if (!city) { close(); return; }
  const f = FACTIONS[state.player] || FACTIONS.goguryeo;
  const prev = FACTIONS[spoils.from] || FACTIONS.neutral;
  const prisoners = (spoils.prisoners || []).map((id) => getOfficer(state, id)).filter(Boolean);
  const fled = (spoils.fled || []).map((id) => getOfficer(state, id)).filter(Boolean);
  const items = (spoils.items || []).map((id) => ITEMS[id]?.name || id);
  const gear = Object.entries(spoils.gear || {}).filter(([, n]) => n > 0).map(([id, n]) => `${GEAR[id]?.name || id} ${n}`);
  const foodSub = [spoils.lostFood ? `창고의 90% · 전투로 ${fmtNum(spoils.lostFood)} 소실` : '', spoils.loot ? `들판의 곡식 +${fmtNum(spoils.loot)}` : ''].filter(Boolean).join(' · ');
  const row = spoilRow;
  mountModal(modalRoot, `<div class="modal-box paper-panel spoils-box">
    <div class="modal-head">
      <div><span class="modal-eyebrow">전리품</span><h3 class="modal-title">${esc(city.def.name)} 함락</h3></div>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      <div class="spoils-turn"><span class="faction-dot" style="background:${prev.color}"></span>${esc(prev.name)}<span class="spoils-arrow">→</span><span class="faction-dot" style="background:${f.color}"></span><b>${esc(f.name)}</b><span class="muted">성의 주인이 바뀌었습니다</span></div>
      <div class="spoils-grid">
        ${row('금', `+${fmtNum(spoils.gold)}`, spoils.lostGold ? `창고의 90% · 전투로 ${fmtNum(spoils.lostGold)} 소실` : '')}
        ${row('식량', `+${fmtNum(spoils.food)}`, foodSub)}
        ${items.length ? row('보물', items.join(' · '), '성의 창고에 보관') : ''}
        ${gear.length ? row('병기', gear.join(' · '), '성의 병기고로 옮김') : ''}
        ${prisoners.length ? row('포로', `${prisoners.length}명`, prisoners.map((o) => o.name).join(' · ')) : ''}
      </div>
      ${fled.length ? `<div class="muted" style="font-size:12px;margin-top:8px">도망친 장수 — ${esc(fled.map((o) => o.name).join(' · '))}</div>` : ''}
      <p class="spoils-note">전리품은 <b>${esc(city.def.name)}</b>의 창고에 있습니다. 금·식량은 성마다 따로 쌓이니, 다른 성으로 옮기려면 <b>이동</b>으로 함께 보내십시오.</p>
    </div>
    <div class="modal-foot">
      <button type="button" class="btn-dark" data-view>${esc(city.def.name)} 보기</button>
      <button type="button" class="btn-primary" data-close>확인</button>
    </div>
  </div>`, close);
  modalRoot.querySelector('[data-view]')?.addEventListener('click', () => {
    if (hooks.onViewCity) hooks.onViewCity(spoils.city);
    close();
  });
}

/**
 * 성을 잃음: 지키던 성이 함락됐을 때 적의 손에 넘어간 것 — 창고의 금·식량, 보물, 붙잡힌 장수의 처우.
 * 전리품 창의 반대편이다 (같은 기록을 쓴다). 포로의 처우는 이긴 쪽 컴퓨터가 이미 정했다
 */
export function openCityLostModal(modalRoot, state, spoils, hooks = {}) {
  const city = CITIES[spoils.city];
  const close = hooks.onClose || (() => {});
  if (!city) { close(); return; }
  const mine = FACTIONS[spoils.from] || FACTIONS[state.player] || FACTIONS.goguryeo;
  const foe = FACTIONS[spoils.by] || FACTIONS.neutral;
  const officers = (list) => (list || []).map((id) => getOfficer(state, id)).filter(Boolean);
  const names = (os) => os.map((o) => o.name).join(' · ');
  const caught = officers(spoils.prisoners);
  const executed = caught.filter((o) => o.status === 'dead');
  const joined = caught.filter((o) => o.status === 'active' && o.faction === spoils.by);
  const freed = caught.filter((o) => !executed.includes(o) && !joined.includes(o));
  const fled = officers(spoils.fled);
  const items = (spoils.items || []).map((id) => ITEMS[id]?.name || id);
  const taken = (lost) => (lost ? `전투로 ${fmtNum(lost)} 소실` : '');
  mountModal(modalRoot, `<div class="modal-box paper-panel spoils-box lost">
    <div class="modal-head">
      <div><span class="modal-eyebrow">성을 잃음</span><h3 class="modal-title">${esc(city.def.name)} 함락</h3></div>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      <div class="spoils-turn"><span class="faction-dot" style="background:${mine.color}"></span><b>${esc(mine.name)}</b><span class="spoils-arrow">→</span><span class="faction-dot" style="background:${foe.color}"></span>${esc(foe.name)}<span class="muted">성이 적의 손에 넘어갔습니다</span></div>
      <div class="spoils-grid">
        ${spoilRow('금', `−${fmtNum(spoils.gold)}`, [taken(spoils.lostGold), '나머지는 적의 창고로'].filter(Boolean).join(' · '))}
        ${spoilRow('식량', `−${fmtNum(spoils.food)}`, [taken(spoils.lostFood), '나머지는 적의 창고로'].filter(Boolean).join(' · '))}
        ${items.length ? spoilRow('보물', items.join(' · '), '성과 함께 적의 손에') : ''}
        ${executed.length ? spoilRow('처형된 장수', `${executed.length}명`, names(executed)) : ''}
        ${joined.length ? spoilRow('귀부한 장수', `${joined.length}명`, names(joined)) : ''}
        ${freed.length ? spoilRow('풀려난 장수', `${freed.length}명`, names(freed)) : ''}
      </div>
      ${fled.length ? `<div class="muted" style="font-size:12px;margin-top:8px">도망친 장수 — ${esc(names(fled))}</div>` : ''}
      <p class="spoils-note">창고의 금·식량과 보물은 <b>${esc(city.def.name)}</b>에 그대로 있지만 이제 <b>${esc(foe.name)}</b>의 것입니다. 성을 되찾으면 남은 창고를 되찾습니다.</p>
    </div>
    <div class="modal-foot">
      <button type="button" class="btn-dark" data-view>${esc(city.def.name)} 보기</button>
      <button type="button" class="btn-primary" data-close>확인</button>
    </div>
  </div>`, close);
  modalRoot.querySelector('[data-view]')?.addEventListener('click', () => {
    if (hooks.onViewCity) hooks.onViewCity(spoils.city);
    close();
  });
}

/**
 * 대업 창: 시나리오에서 나라에 주어진 세 단계의 목표. 이룬 것은 그해와 달이 적히고,
 * 하는 중인 것은 진척과 보상이 보이고, 다음 것은 제목과 사연만 흐릿하게 보인다
 */
export function openObjectivesModal(modalRoot, state, onClose) {
  const list = objectiveList(state);
  const o = objectiveState(state);
  const f = FACTIONS[state.player] || FACTIONS.goguryeo;
  const sc = SCENARIOS.find((x) => x.id === state.scenarioId);
  const NUM = ['一', '二', '三'];
  const rows = list.map((def, i) => {
    const done = o.done.find((d) => d.id === def.id);
    const current = !done && i === o.stage;
    const [cur, max, unit] = objectiveProgress(state, def.cond);
    const pct = max ? Math.min(100, Math.round((cur / max) * 100)) : 100;
    const tag = done ? `<span class="tag good">이룸 · ${done.year}년 ${done.month}월</span>` : current ? '<span class="tag gold">하는 중</span>' : '<span class="muted">다음 대업</span>';
    return `<div class="obj-row ${done ? 'done' : current ? 'current' : 'next'}">
      <div class="obj-no serif">${NUM[i] || i + 1}</div>
      <div class="obj-main">
        <div class="obj-head"><b class="serif">${esc(def.title)}</b>${def.hanja ? ` <span class="muted hanja serif">${esc(def.hanja)}</span>` : ''} ${tag}</div>
        <p class="obj-text">${esc(def.text)}</p>
        ${current || done ? `<div class="obj-bar"><div class="stat-bar"><div class="stat-fill ${done ? '' : 'good'}" style="width:${pct}%"></div></div><span>${max ? `${cur} / ${max}${esc(unit)}` : ''}</span></div>
        <div class="obj-detail">${objectiveDetail(state, def.cond).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
        <div class="obj-reward">보상 — ${esc(rewardText(def.reward))}</div>` : ''}
      </div>
    </div>`;
  }).join('');
  mountModal(modalRoot, `<div class="modal-box paper-panel obj-box">
    <div class="modal-head">
      <span class="modal-eyebrow">${esc(sc?.name || state.scenarioId)} · ${esc(f.name)}</span>
      <h3 class="modal-title">세 대업 (大業)</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      <p class="muted" style="font-size:12.5px;line-height:1.55;margin:0 0 10px">시나리오마다 세 단계의 대업이 주어집니다. 한 단계를 이루면 보상을 받고 다음이 열립니다. 세 대업 뒤에는 승리 — 삼한 통일, 동방 평정, 천하 통일 — 이 남습니다.</p>
      ${rows || '<p class="muted">이 시나리오에는 대업이 없습니다.</p>'}
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
  </div>`, onClose);
}

/** 플레이어의 외교/참전 결정 모달 */
export function openDecisionModal(modalRoot, state, decision, onResolved) {
  let title = decision.title || '외교 사신 도착';
  let text = decision.text || '';
  if (decision.type === 'peaceOffer') {
    const f = FACTIONS[decision.from];
    title = `${f.name}의 화친 제안`;
    text = `${f.name}에서 사신을 보내 전쟁을 멈추고 화친하자고 청해 왔습니다. 수락하시겠습니까?`;
  } else if (decision.type === 'callToArms') {
    const ally = FACTIONS[decision.ally];
    const agg = FACTIONS[decision.aggressor];
    title = `${ally.name}의 동맹 참전 요청`;
    text = `동맹국 ${ally.name}이(가) ${agg.name}의 공격을 받아 참전을 요청했습니다. 거절하면 동맹이 파기됩니다.`;
  }

  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head"><h3 class="modal-title">${esc(title)}</h3></div>
    <div class="modal-body">
      <p style="font-size:14px;line-height:1.6;margin:4px 0">${esc(text)}</p>
    </div>
    <div class="modal-foot">
      <button type="button" data-dec="no">거절</button>
      <button type="button" class="btn-primary" data-dec="yes">수락</button>
    </div>
  </div>`, () => {}, false);

  modalRoot.querySelectorAll('[data-dec]').forEach((el) => {
    el.addEventListener('click', () => {
      const accept = el.getAttribute('data-dec') === 'yes';
      resolveDecision(state, accept);
      onResolved(accept);
    });
  });
}

/** 포로 처우 모달 */
export function openPrisonersModal(modalRoot, state, battleId, onDone, onToast) {
  function render() {
    const battle = (state.pending.battles || []).find((b) => b.id === battleId);
    const list = battle ? (battle.prisoners || []).filter((p) => !p.done && p.by === state.player) : [];
    if (!battle || !list.length) {
      onDone();
      return;
    }
    const cards = list.map((p) => {
      const o = getOfficer(state, p.id);
      if (!o) return '';
      const r = rankOf(state, o);
      return `<div class="card" style="margin-bottom:8px">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <div class="officer-portrait">${renderPortrait(state, o, { size: 48 })}</div>
          <div style="flex:1;min-width:150px">
            <strong>${esc(o.name)}</strong> <span class="muted">${esc(o.hanja)}</span>
            ${r ? `<span class="tag gold">${esc(r.name)}</span>` : ''}
            <div class="officer-stats-mini">통${stat(state, o, 'lead')} 무${stat(state, o, 'war')} 지${stat(state, o, 'int')} 정${stat(state, o, 'pol')} 매${stat(state, o, 'cha')} · 충성 ${o.loyalty}</div>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <button type="button" class="btn-sm btn-primary" data-pris="${o.id}:recruit" ${p.tried ? 'disabled' : ''}>${p.tried ? '등용 거절됨' : '등용'}</button>
            <button type="button" class="btn-sm" data-pris="${o.id}:release">석방</button>
            <button type="button" class="btn-sm btn-dark" data-pris="${o.id}:execute">처형</button>
          </div>
        </div>
      </div>`;
    }).join('');

    mountModal(modalRoot, `<div class="modal-box paper-panel">
      <div class="modal-head"><h3 class="modal-title">포로 처우 결정 (${list.length}명)</h3></div>
      <div class="modal-body">
        <p class="muted" style="margin-top:0;font-size:12px">사로잡은 적장의 처우를 결정하십시오. 등용은 한 번만 설 수 있으며, 거절당하면 석방하거나 처형해야 합니다.</p>
        ${cards}
      </div>
    </div>`, () => {}, false);

    modalRoot.querySelectorAll('[data-pris]').forEach((el) => {
      el.addEventListener('click', () => {
        const [oid, choice] = el.getAttribute('data-pris').split(':');
        const res = resolvePrisoner(state, battleId, oid, choice);
        if (!res.ok) onToast(res.reason || '처우를 정하지 못했습니다.', 'bad');
        else if (res.joined) onToast(`${getOfficer(state, oid).name}이(가) 우리 편이 되었습니다!`, 'good');
        else if (choice === 'recruit') onToast(`${getOfficer(state, oid).name}은(는) 등용을 거절했습니다.`, 'bad');
        else if (choice === 'execute') onToast(`${getOfficer(state, oid)?.name || ''}을(를) 처형했습니다.`, 'bad');
        render();
      });
    });
  }
  render();
}

/** 저장 / 불러오기 모달 */
export function openSaveModal(modalRoot, state, hooks) {
  function render() {
    const slots = listSlots();
    const rows = slots.map((s) => {
      const label = s.slot === AUTOSAVE_SLOT ? '자동 저장' : `슬롯 ${s.slot}`;
      const info = s.empty ? '<span class="muted">비어 있음</span>'
        : s.broken ? '<span class="text-bad">손상된 데이터</span>'
        : s.outdated ? '<span class="text-warn">구버전 데이터</span>'
        : `<strong>${esc(FACTIONS[s.meta.player]?.name || s.meta.player)}</strong> · ${s.meta.year}년 ${s.meta.month}월 · 성 ${s.meta.cities}개 · ${new Date(s.savedAt).toLocaleString('ko-KR')}`;
      return `<div class="card" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div>
          <div style="font-weight:700;font-size:13px">${label}</div>
          <div style="font-size:12px;margin-top:2px">${info}</div>
        </div>
        <div style="display:flex;gap:5px">
          ${state && s.slot !== AUTOSAVE_SLOT ? `<button type="button" class="btn-sm btn-primary" data-save="${s.slot}">저장</button>` : ''}
          ${!s.empty && !s.broken && !s.outdated ? `<button type="button" class="btn-sm" data-load="${s.slot}">불러오기</button>` : ''}
          ${!s.empty ? `<button type="button" class="btn-sm btn-ghost" data-del="${s.slot}">삭제</button>` : ''}
        </div>
      </div>`;
    }).join('');

    mountModal(modalRoot, `<div class="modal-box paper-panel">
      <div class="modal-head">
        <h3 class="modal-title">저장 및 불러오기</h3>
        <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
      </div>
      <div class="modal-body">
        ${rows}
        <div class="divider"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${state ? `<button type="button" class="btn-sm" data-export>파일로 내보내기 (.json)</button>` : ''}
          <label class="btn-sm" style="display:inline-flex;align-items:center;cursor:pointer;border:1px solid var(--border-strong);border-radius:6px;padding:4px 10px;background:var(--paper-card)">
            파일 불러오기 (.json)
            <input type="file" accept=".json" data-import style="display:none"/>
          </label>
        </div>
      </div>
      <div class="modal-foot"><button type="button" data-close>닫기</button></div>
    </div>`, hooks.onClose);

    modalRoot.querySelectorAll('[data-save]').forEach((el) => {
      el.addEventListener('click', () => {
        const res = saveToSlot(Number(el.getAttribute('data-save')), state);
        hooks.onToast(res.ok ? '저장했습니다.' : res.reason, res.ok ? 'good' : 'bad');
        render();
      });
    });
    modalRoot.querySelectorAll('[data-load]').forEach((el) => {
      el.addEventListener('click', () => {
        const res = loadFromSlot(Number(el.getAttribute('data-load')));
        if (res.ok) hooks.onLoaded(res.state);
        else hooks.onToast(res.reason, 'bad');
      });
    });
    modalRoot.querySelectorAll('[data-del]').forEach((el) => {
      el.addEventListener('click', () => {
        deleteSlot(Number(el.getAttribute('data-del')));
        render();
      });
    });
    const exp = modalRoot.querySelector('[data-export]');
    if (exp && state) {
      exp.addEventListener('click', () => {
        const blob = new Blob([exportJson(state)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `samguksido_${state.player}_${state.turn.year}_${state.turn.month}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      });
    }
    const imp = modalRoot.querySelector('[data-import]');
    if (imp) {
      imp.addEventListener('change', async (e) => {
        const file = /** @type {HTMLInputElement} */ (e.target).files?.[0];
        if (!file) return;
        const text = await file.text();
        const res = importJson(text);
        if (res.ok) hooks.onLoaded(res.state);
        else hooks.onToast(res.reason, 'bad');
      });
    }
  }
  render();
}

/** 도움말 모달 */
export function openHelpModal(modalRoot, onClose) {
  mountModal(modalRoot, `<div class="modal-box paper-panel wide">
    <div class="modal-head">
      <h3 class="modal-title">게임 안내 (삼국지: 동아쟁패)</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body" style="font-size:13px;line-height:1.6">
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">1. 게임 목표</strong>
        <p style="margin:4px 0 0">고구려·백제·신라·당·왜 중 한 세력을 맡아 645년 또는 660년부터 동아시아 41개 도시(울릉도·독도·대가야·서일본 포함)를 통일하는 1인 턴제 전략 게임입니다.</p>
        <p style="margin:6px 0 0;font-size:12px;color:var(--ink-soft)">시나리오와 나라마다 <b>세 단계의 대업</b>(상단의 대업 표시, 누르면 목표 창)이 주어집니다. 한 단계를 이루면 보상을 받고 다음이 열립니다. 승리도 세 단계 — <b>삼한 통일 → 동방 평정 → 천하 통일</b>. 앞 단계를 이루면 <b>[대업을 이어간다]</b>로 계속할 수 있습니다.</p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">2. 한 턴의 흐름과 전술 전투</strong>
        <p style="margin:4px 0 0">지도에서 아군 도시를 선택해 <b>내정·군사·인사·계략·외교</b> 명령을 내립니다. <b>농업·훈련·징병·수색·등용·계략·밀정·외교·거래</b>와 <b>이동·수송</b>은 그 달에 장수가 일하는 것이니 <b>접수만 되고</b>, <b>[턴 종료]</b>를 누르면 먹이 번지며 새 달의 <b>월력 카드</b>가 열리고, 비로소 실행되어 그 결과가 성마다 카메라를 옮기며 <b>작은 팝업</b>으로 뜹니다. 가끔 <b>행운</b>이 따라 대성공하기도 합니다(풍년, 병사들이 독기를 품은 훈련 등). 접수한 명령은 턴 종료 전까지 도시 탭의 <b>[거두기]</b>로 돌이킬 수 있습니다. <b>[이동·수송]</b>은 싣는 병력·금·식량이 접수할 때 출발 성에서 빠지고 턴 종료에 목적지에 쌓입니다. <b>[전쟁]</b>·임명·포상·하사는 바로 실행됩니다. <b>[전쟁]</b>으로 부대를 편성하면 <b>별도의 전술 지도</b>(15×13)로 넘어가 전투를 직접 지휘합니다. 모든 지시가 끝나면 <b>[턴 종료]</b>를 누르고, 다른 세력이 움직입니다. 매년 <b>7월</b>에는 농업치에 따라 식량이 수확됩니다.</p>
        <p style="margin:6px 0 0;font-size:12px;color:var(--ink-soft)">
          · <b>목표</b>: 공격측은 성문·성벽을 부수고 성 안의 <b>本陣</b>을 점령하면 이깁니다. <b>${BATTLE_DAYS}일</b> 안에 못 넣으면 물러나고, 수비측은 본진을 지켜 내면 이깁니다.<br/>
          · <b>순서</b>: 한 번에 한 부대씩 양쪽이 번갈아 움직입니다. 부대를 누르고 <b>이동·공격·공성·일기토·전법</b>(돌격·일제사격·급습·계략·치료)을 고른 뒤 칸을 누릅니다.<br/>
          · <b>요령</b>: 산·숲 칸은 방어가 오릅니다. 보병·창병이 성문을 잘 부수고 기병은 절반의 위력입니다. 궁병은 멀리서 반격 없이 쏘지만 성문은 잘 못 부숩니다. 군량이 떨어지면 사기가 내려갑니다.<br/>
          · <b>위임</b>: 전투 화면 우측 위 <b>[위임]</b>을 누르면 컴퓨터가 남은 전투를 끝까지 진행합니다.<br/>
          · <b>세 가지 전투</b>: 수비군이 치러 나오면 <b>야전</b>(10일)이 먼저이고, 해로로 치면 <b>해전</b>(10일)입니다. 이기면 곧바로 공방전이 이어지고, 못 이기면 회군합니다. 수비군을 궤멸시키고 성 안에 들어서도 함락입니다.<br/>
          · <b>진형·병기·고유 전법</b>: 전투 전에 진형(학익진 &gt; 봉시진 &gt; 장사진 &gt; 학익진, 방원진은 튼튼하다)을 고릅니다. 도시의 <b>[병기]</b>로 만든 <b>축차·운제·포석</b>을 실고 가고, 이름 있는 장수는 며칠에 한 번 <b>고유 전법</b>(연개소문의 철기 돌진, 김유신의 비호격 등)을 씁니다.
        </p>
        <p style="margin:6px 0 0;font-size:12px;color:var(--ink-soft)">
          · <b>태수 위임</b>: 도시 탭에서 성을 <b>내정 우선 · 군사 우선 · 균형</b>으로 태수에게 맡깁니다. 직접 내리지 않은 장수는 턴 종료에 방침대로 일합니다. 위임된 일에는 행운이 따르지 않습니다.<br/>
          · <b>국책</b>: 계절마다 두 가지까지 고릅니다. 저마다 얻는 것과 잃는 것이 있고 나라마다 고유 국책이 있습니다.<br/>
          · <b>계절·보급</b>: 7월은 수확월, 6~7월은 장마(해로 출진은 수군 장수가 있어야, 궁병 −20%), 8~9월은 태풍(해로 풍랑), 10~12월은 겨울(남의 땅의 원정군이 지침)입니다. 아군 성으로 이어진 길이 끊긴 성은 매달 병사가 흩어집니다.
        </p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">3. 첩보 — 남의 나라는 보내야 안다</strong>
        <p style="margin:4px 0 0">아군 성만 숫자와 장수가 그대로 보입니다. 동맹국이라도 보이지 않습니다. 그 밖의 성은 이름과 소속만 보이고 병력·식량·방어·주둔 장수가 <b>미상</b>입니다. 성 정보 창의 <b>[이 성에 밀정 보내기]</b> 또는 <b>계략 → 밀정</b>으로 장수를 보내면(금 ${SPY_COST}) 보고서가 생기고 <b>${INTEL_MONTHS}개월 동안</b> 그 성의 병력·식량과 주둔 장수를 볼 수 있습니다. 숫자에는 밀정의 <b>지력</b>만큼 오차가 있고, 적 성 장수의 지력이 높으면 붙잡혀 실패하며 그 나라와의 관계가 나빠집니다. <b>매수</b>는 보고서가 있는 성에만 쓸 수 있고, 남의 나라 장수의 소재와 충성도도 보고에 이름이 오른 장수만 압니다. 사기(史記)에는 공개 소식과 아군의 기록만 남습니다.</p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">4. 관등·신라 골품제 (7세기 고증)</strong>
        <p style="margin:4px 0 0">각 나라는 고유의 관등(고구려 12관등과 그 위의 대막리지, 백제 16품, 신라 17관등·골품제, 당·왜의 관위)을 따릅니다. <b>[임명]</b>으로 관등을 올리면 지휘 병력 한도와 충성이 오릅니다. 정원이 찬 자리와 골품에 맞지 않는 자리는 줄 수 없습니다.</p>
        <p style="margin:6px 0 0;font-size:12px;color:var(--ink-soft)">나라마다 <b>가문</b>이 있고(세력 탭 <b>가문 · 파벌</b>) 저마다 관등·태수 자리로 잰 <b>영향력</b>과 <b>신뢰</b>가 있습니다. 자리를 덜 차지한 가문의 신뢰는 달이 갈수록 떨어지고, 관등을 올리면 한 단계에 <b>충성 10</b>과 그 가문의 신뢰 3이 오르며 네 번째 위 자리에 오르면 그 밖의 가문이 시기합니다(내리면 그만큼 돌아갑니다). 앉아 있던 태수를 다른 가문이 대신하면 새 태수의 가문은 신뢰가 오르고 자리를 내준 가문은 내려갑니다. 신뢰가 35 아래로 떨어진 가문의 장수는 일이 더디고 떠나기 쉽습니다. 신라는 국책 <b>골품 완화</b>(한 단계 아래 골품까지 임명 · 낮은 가문의 신뢰 상승, 높은 가문의 신뢰 하락)와 <b>골품 엄수</b>(그 반대)로 골품질서를 다룰 수 있습니다.</p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">5. 국가별 특수 병과</strong>
        <p style="margin:4px 0 0">
          · 고구려 <b>개마무사(鎧)</b> — 중장기병 (기병 특기 또는 통솔 70+)<br/>
          · 백제 <b>사울아비(衛)</b> — 왕경 친위대 (사비·웅진 등 왕경, 충성 80+)<br/>
          · 신라 <b>화랑(花)</b> — 기동·사기 정예 (45세 이하)<br/>
          · 당 <b>현갑기병(玄)</b> — 최속 정예기병 (기병 특기 + 상서·대총관 이상 또는 황제)<br/>
          · 왜 <b>무사(武)</b> — 일기토·결사 정예 (일기토·결사·돌격 특기)
        </p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">6. 장수의 성장과 인물 관계</strong>
        <p style="margin:4px 0 0">일을 하며 경험을 쌓은 장수는 100이 될 때마다 한 단계 자랍니다. 내 장수는 <b>능력치 +1</b>과 <b>새 특기</b> 가운데 무엇을 닦을지 직접 고릅니다.</p>
        <p style="margin:6px 0 0;font-size:12px;color:var(--ink-soft)">실존 인물 사이에는 인연이 있습니다 — 김춘추·김유신의 <b>사돈</b>, 알천이 김춘추에게 왕위를 양보한 <b>은인</b>, 연개소문과 양만춘의 <b>원수</b>, 계백과 흑치상지의 <b>라이벌</b>. 맺은 인연은 같은 성에서 함께 일하면 성과 +10%, 전장에서 곁에 있으면 공격 +10%이고, 인연이 끊기면 남은 이의 충성이 크게 떨어집니다. 틀어진 인연은 같은 성에 두면 일이 더디고 충성이 떨어집니다. 장수 열전의 <b>인물 관계</b>와 명령 창의 <b>인연 +10%</b> 표시로 봅니다.</p>
      </div>
      <div class="card">
        <strong class="serif">7. 턴이 넘어가는 방법과 알림</strong>
        <p style="margin:4px 0 0;font-size:12px;color:var(--ink-soft);line-height:1.65">
          · <b>명령을 내리면</b>: 장수가 초상화와 함께 명을 받들이는 말을 합니다. 말투에 사정이 드러납니다 — 가문이 불만이거나 같은 성에 원수가 있으면 마불금, 가문의 신뢰가 높거나 벗이 곁에 있거나 그 일에 재능이 있으면 나섭니다. 접수된 명령은 지도 성 이름표의 <b>命</b> 표시와 도시 탭의 <b>이번 달 명령</b>에 남습니다.<br/>
          · <b>턴 종료</b>: 먹이 번지며 새 달의 <b>월력 카드</b>(해·달·계절·그달의 사정)가 열리고 모사가 이달의 가장 급한 일 한 가지를 아뢰니다. 이어서 지난달 내 명령의 결과가 성마다 카메라를 옮기며 뜨고, 세상의 움직임(교전·함락·출진)이 지도 위에 지나간 뒤 <b>천하 소식</b> 창이 열립니다. 아무 곳이나 누르면 월력 카드를 건너뜁니다. 지도는 계절과 날씨(장마·태풍·수확·눈)의 빛을 입습니다.<br/>
          · <b>지난달 변화·결산</b>: 턴이 지나면 도시 탭에 지난달 숫자의 변화가 남고, 상단의 <b>[결산]</b>에서 지난달 명령 결과와 성의 변화, 천하 소식을 다시 봅니다.<br/>
          · <b>조정</b>: 사이드 패널의 <b>조정</b> 탭에서 내 장수가 관등 순으로 도열합니다. 누가 어느 자리에 있고 무엇을 하는지 한눈에 보이고, 모사가 이달의 요점을 아뢴 뒤(위협·식량·보급·국경·놀고 있는 장수·충성·대업·계절) 글을 누르면 그 성으로 갑니다.<br/>
          · <b>전리품</b>: 성을 함락하면 <b>전리품</b> 창에 얻은 것이 적힙니다 — 창고의 금·식량(약탈로 10%를 잃은 나머지), 보물, 병기, 포로. 금·식량은 성마다 따로 쌓이니 함락한 성의 창고에 있고, <b>[이동·수송]</b>으로 옮깁니다. 지키던 성을 빼앗기면 <b>성을 잃음</b> 창에 넘어간 창고와 붙잡힌 장수의 처우가 적힙니다.<br/>
          · <b>천하 소식</b>: 이긴 나라를 대신해 임금(고구려는 연개소문)이 얼굴을 내고 한마디를 합니다. <b>[○○ 보기]</b>를 누르면 그 성으로 카메라가 갑니다.
        </p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">8. 조작 (PC / 모바일)</strong>
        <p style="margin:4px 0 0"><b>전략 지도</b> — PC는 마우스 드래그로 지도를 옮기고 휠(또는 왼쪽 아래 <b>＋ · − · 全</b>)으로 확대·축소하며, 도시를 눌러 명령을 내립니다. 많이 확대하면 성채·산·숲이 더 자세히 그려지고 선택한 도시의 자세한 정보가 뜹니다. 처음 화면은 내 성과 이웃 성 주변만 보이는 가까운 뷰라, 먼 땅은 오른쪽 아래의 작은 전도를 눌러 찾아가거나 <b>全</b>으로 지도 전체를 펼칩니다. 성과 성 사이의 농촌·전답·장터·어촌·사찰 같은 작은 마을은 나라의 풍경이다. 모바일은 한 손가락으로 지도를 움직이고 두 손가락으로 확대·축소하며, 두 번 탭으로 확대합니다. 아래 탭 바로 도시·장수·세력·턴 종료를 조작합니다.</p>
        <p style="margin:6px 0 0"><b>전술 지도</b> — 휠·핀치·두 번 탭으로 확대하고 끌어서 판을 돌립니다. 화면은 움직이는 부대를 따라갑니다. 오른쪽 <b>[지휘]</b> 패널에서 부대와 행동을 고른 뒤 칸을 누르고, <b>[기록]</b>에서 지금까지의 전황을 봅니다. 모바일에서는 판 아래 탭으로 <b>지휘</b>와 <b>기록</b>을 바꿔 봅니다. <b>ESC</b>는 열린 창을 닫습니다.</p>
      </div>
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
  </div>`, onClose);
}

/** 야전(원맵) 일기토 컷인 모달 — 원맵 전투 설정을 켠 저장본에서만 쓰인다 */
export function openDuelModal(modalRoot, state, duel, msg, onClose) {
  const oa = getOfficer(state, duel.aId);
  const od = getOfficer(state, duel.dId);
  const last = duel.rounds[duel.rounds.length - 1] || { hpA: 100, hpB: 100 };
  const roundsHtml = duel.rounds.map((r) => `
    <div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px dashed rgba(212,175,100,0.18);font-size:12px">
      <span><b>${r.round}합</b></span>
      <span>${esc(duel.aName)} 체력 ${Math.max(0, Math.round(r.hpA))} (-${Math.round(r.hitA)})</span>
      <span>${esc(duel.dName)} 체력 ${Math.max(0, Math.round(r.hpB))} (-${Math.round(r.hitB)})</span>
    </div>
  `).join('');

  const outcome = duel.winner === 'a' ? `${duel.aName} 승리!`
    : duel.winner === 'd' ? `${duel.dName} 승리!` : '무승부!';

  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head">
      <h3 class="modal-title">일기토(一騎討) — ${esc(outcome)}</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      <div class="duel-stage">
        <div class="duel-fighter">
          <div class="officer-portrait lg">${oa ? renderPortrait(state, oa, { size: 88 }) : ''}</div>
          <strong class="serif" style="font-size:15px">${esc(duel.aName)}</strong>
          <div class="stat-bar" style="width:100%"><div class="stat-fill good" style="width:${Math.max(0, Math.round(last.hpA))}%"></div></div>
          <span class="muted" style="font-size:11px">무력 ${oa ? stat(state, oa, 'war') : '-'} · 잔여 ${Math.max(0, Math.round(last.hpA))}</span>
        </div>
        <div class="duel-vs">對</div>
        <div class="duel-fighter">
          <div class="officer-portrait lg">${od ? renderPortrait(state, od, { size: 88 }) : ''}</div>
          <strong class="serif" style="font-size:15px">${esc(duel.dName)}</strong>
          <div class="stat-bar" style="width:100%"><div class="stat-fill high" style="width:${Math.max(0, Math.round(last.hpB))}%"></div></div>
          <span class="muted" style="font-size:11px">무력 ${od ? stat(state, od, 'war') : '-'} · 잔여 ${Math.max(0, Math.round(last.hpB))}</span>
        </div>
      </div>
      <div class="card" style="margin-bottom:8px;border-color:var(--gold);background:rgba(212,175,100,0.09);font-size:13px">${esc(msg)}</div>
      <div class="card" style="max-height:170px;overflow-y:auto">${roundsHtml}</div>
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
  </div>`, onClose);
}

/** 승리 / 패배 엔딩 모달 */
/** 선택형 사건 창: 벌어진 일을 읽고 답을 고른다. 고른 뒤에는 같은 자리에 결과가 이어서 뜬다 */
export function openChoiceModal(modalRoot, state, decision, onResolved) {
  const def = CHOICES[decision.id];
  const officers = (decision.officers || []).map((id) => getOfficer(state, id)).filter(Boolean);
  const render = (/** @type {any} */ result) => {
    const options = result ? [] : choiceOptions(state, decision);
    const chosen = result ? def?.options.find((o) => o.id === result.choice) : null;
    mountModal(modalRoot, `<div class="modal-box paper-panel choice-box">
      <div class="modal-head">
        <span class="modal-eyebrow">사건 · ${state.turn.year}년 ${state.turn.month}월${decision.city ? ` · ${esc(CITIES[decision.city]?.def.name || '')}` : ''}</span>
        <h3 class="modal-title">${esc(decision.title)}</h3>
      </div>
      <div class="modal-body">
        ${officers.length ? `<div class="choice-cast">${officers.map((o) => `<div class="choice-officer"><div class="officer-portrait lg">${renderPortrait(state, o, { size: 88 })}</div><span>${esc(o.name)} <span class="muted" style="font-weight:400">${esc(o.hanja)}</span></span></div>`).join('')}</div>` : ''}
        <p class="choice-text">${esc(decision.text)}</p>
        ${result ? `<div class="choice-result"><div class="muted" style="font-size:12px;margin-bottom:4px">고른 길 — ${esc(result.choice)}</div><p>${esc(result.msgs.join(' '))}</p></div>`
          : `<div class="choice-options">${options.map((o) => `<button type="button" class="choice-opt" data-choice="${o.id}" ${o.disabled ? 'disabled' : ''}><b>${esc(o.label)}</b><small>${esc(o.detail)}</small>${o.disabled ? `<em>${esc(o.reason)}</em>` : ''}</button>`).join('')}</div>`}
      </div>
      ${result ? `<div class="modal-foot"><button type="button" class="btn-primary" data-choice-done>확인</button></div>` : ''}
    </div>`, () => {}, false);
    if (result) {
      modalRoot.querySelector('[data-choice-done]')?.addEventListener('click', () => onResolved());
      return;
    }
    modalRoot.querySelectorAll('[data-choice]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-choice');
        const r = resolveChoice(state, id);
        if (!r.ok) { el.disabled = true; return; }
        render({ choice: def?.options.find((o) => o.id === id)?.label || id, msgs: r.msgs });
      });
    });
  };
  render(null);
}

// ───────────────────────── 성장 창 ─────────────────────────
/** 성장 창. 경험을 쌓은 장수가 능력치를 닦을지 새 특기를 익힐지 고른다 (engine/growth.js) */
export function openGrowthModal(modalRoot, state, decision, onResolved) {
  const o = getOfficer(state, decision.officerId);
  if (!o) return;
  const rank = rankOf(state, o);
  // 능력치 칸에는 그 능력치를 밑천으로 쓰는 지닌 특기를 적는다 (무력 → 기병·결사)
  const basedOn = (/** @type {string} */ k) => o.traits.filter((t) => TRAIT_APTITUDE[t] === k).map((t) => TRAITS[t].name);
  const render = (/** @type {any} */ result) => {
    const stats = decision.choices.map((/** @type {any} */ c, /** @type {number} */ i) => ({ c, i })).filter((x) => x.c.kind === 'stat');
    const traits = decision.choices.map((/** @type {any} */ c, /** @type {number} */ i) => ({ c, i })).filter((x) => x.c.kind === 'trait');
    mountModal(modalRoot, `<div class="modal-box paper-panel choice-box growth-box">
      <div class="modal-head">
        <span class="modal-eyebrow">성장 · ${state.turn.year}년 ${state.turn.month}월</span>
        <h3 class="modal-title">무엇을 닦을까</h3>
      </div>
      <div class="modal-body">
        <div class="growth-cast">
          <div class="officer-portrait lg">${renderPortrait(state, o, { size: 88 })}</div>
          <div>
            <div class="growth-name">${esc(o.name)} <span class="muted">${esc(o.hanja)}</span></div>
            <div class="muted" style="font-size:12px;margin-top:2px">${esc([rank?.name, o.origin].filter(Boolean).join(' · '))}</div>
            <div class="growth-stats">${STAT_KEYS.map((k) => `<span class="growth-stat"><small>${STAT_NAMES[k]}</small><b>${o[k]}</b></span>`).join('')}</div>
          </div>
        </div>
        ${result ? `<div class="choice-result"><p>${esc(result.text)}</p></div>` : `
        <p class="choice-text">여러 날 공들인 일이 몸에 배어 한 단계 자랄 때가 되었다. 능력치를 닦거나 새 특기를 익히게 할 수 있다. 하나를 고르시오.</p>
        ${stats.length ? `<div class="choice-options growth-pick">${stats.map(({ c, i }) => {
          const own = basedOn(c.stat);
          return `<button type="button" class="choice-opt growth-opt" data-growth="${i}"><b>${STAT_NAMES[c.stat]} <span class="growth-delta">${o[c.stat]} → ${Math.min(100, o[c.stat] + 1)}</span></b>${own.length ? `<small>지닌 특기 「${own.map(esc).join('」「')}」의 밑천</small>` : ''}</button>`;
        }).join('')}</div>` : ''}
        ${traits.length ? `<div class="choice-options" style="margin-top:8px">${traits.map(({ c, i }) => `<button type="button" class="choice-opt growth-opt" data-growth="${i}"><b>특기 「${esc(TRAITS[c.trait].name)}」 <span class="muted" style="font-weight:400">${esc(TRAITS[c.trait].hanja)}</span>${c.gifted ? '<span class="tag gold">재능</span>' : ''}</b><small>${esc(TRAITS[c.trait].desc)}</small></button>`).join('')}</div>
        ${traits.some((x) => x.c.gifted) ? '<p class="muted" style="font-size:12px;margin-top:8px">재능 — 그 특기의 밑천이 되는 능력치가 70을 넘어 배우기 쉽다</p>' : ''}` : ''}`}
      </div>
      ${result ? `<div class="modal-foot"><button type="button" class="btn-primary" data-growth-done>확인</button></div>` : ''}
    </div>`, () => {}, false);
    if (result) {
      modalRoot.querySelector('[data-growth-done]')?.addEventListener('click', () => onResolved());
      return;
    }
    modalRoot.querySelectorAll('[data-growth]').forEach((el) => {
      el.addEventListener('click', () => {
        const r = resolveGrowth(state, Number(el.getAttribute('data-growth')));
        if (!r.ok) return;
        render({ text: r.text });
      });
    });
  };
  render(null);
}

// ───────────────────────── 엔딩 창 ─────────────────────────
/** 엔딩 창. 승리는 세 단계(삼한 통일 → 동방 평정 → 천하 통일)라서 마지막이 아니면 대업을 이어갈 수 있다 */
export function openEndingModal(modalRoot, state, onRestart, onContinue) {
  const won = state.ending?.type === 'victory';
  const f = FACTIONS[state.player] || FACTIONS.goguryeo;
  const st = state.stats || {};
  const tier = won ? VICTORY_TIERS[(state.ending.tier || 1) - 1] : null;
  const final = !!(won && state.ending.final);
  const next = won && !final ? VICTORY_TIERS[state.ending.tier] : null;
  const winText = !tier ? '' : [
    `${esc(f.name)}의 깃발 아래 대동강에서 낙동강, 탐라까지 삼한의 땅이 하나로 모였습니다. 그러나 요동에는 당군이, 바다 건너에는 왜가 남아 있습니다.`,
    `당군을 바다 건너로 물리치고 한반도와 서일본, 울릉도·독도까지 동쪽의 모든 땅이 손안에 들어왔습니다. 천하의 끝이 보입니다.`,
    `${esc(f.name)}의 깃발이 요동에서 한반도, 서일본과 울릉도·독도에 이르기까지 동아시아 천하를 하나로 아울렀습니다.`,
  ][tier.tier - 1];
  mountModal(modalRoot, `<div class="modal-box paper-panel ending-box">
    <div class="modal-head">
      <span class="modal-eyebrow">${won ? `대업 ${tier.tier} / ${VICTORY_TIERS.length}` : '패전'}</span>
      <h3 class="modal-title">${won ? `${esc(tier.name)} <span class="muted">${esc(tier.hanja)}</span>` : '사직이 무너지다'}</h3>
    </div>
    <div class="modal-body" style="text-align:center">
      <div class="seal-badge" style="font-size:20px;padding:6px 14px;margin-bottom:10px">${won ? (final ? '大業成就' : '功成名遂') : '國破山河'}</div>
      <h2 class="serif" style="margin:6px 0">${esc(f.name)}, ${state.turn.year}년 ${state.turn.month}월</h2>
      <p style="font-size:14px;line-height:1.6">${won ? winText
        : `마지막 성마저 함락되어 ${esc(f.name)}의 명맥이 끊어졌습니다. 역사는 다시 쓰이기를 기다립니다.`}</p>
      ${next ? `<p class="ending-next">다음 대업 <b>${esc(next.name)}</b> <span class="muted">${esc(next.hanja)}</span> — ${next.cities.length}성을 모두 손에 넣는다</p>` : ''}
      <div class="metric-grid" style="text-align:left;margin-top:12px">
        <div class="metric-box"><span class="muted">재위 기간</span><strong>${st.months || 0}개월</strong></div>
        <div class="metric-box"><span class="muted">전투 승/패</span><strong>${st.battlesWon || 0} / ${st.battlesLost || 0}</strong></div>
        <div class="metric-box"><span class="muted">점령 / 상실 성</span><strong>${st.citiesTaken || 0} / ${st.citiesLost || 0}</strong></div>
        <div class="metric-box"><span class="muted">등용 장수</span><strong>${st.officersRecruited || 0}명</strong></div>
      </div>
    </div>
    <div class="modal-foot">
      ${next && onContinue ? `<button type="button" class="btn-primary" data-continue>대업을 이어간다</button>` : ''}
      <button type="button" class="${next ? '' : 'btn-primary'}" data-restart>타이틀로 돌아가기</button>
    </div>
  </div>`, () => {}, false);
  modalRoot.querySelector('[data-restart]').addEventListener('click', onRestart);
  modalRoot.querySelector('[data-continue]')?.addEventListener('click', onContinue);
}
