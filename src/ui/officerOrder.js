// 조정에서 장수에게 바로 명령을 내리는 창. 행동 가능한 장수를 고르면 그 장수가 있는 성에서 내릴 수 있는 명령을
// 늘어놓고, 고르면 그 장수가 미리 골라진 명령 창이 열린다 (ui/commandModal.js).
import { CMD_CATEGORIES, COMMAND_LIST, commandAvailable } from '../engine/commands.js';
import { CITIES } from '../data/cities.js';
import { getOfficer, stat } from '../engine/state.js';
import { esc } from '../core/util.js';
import { renderPortrait } from './portrait.js';

/** 이 장수가 지금 이 명령을 맡을 수 있는가. 버튼을 켜고 끄는 기준은 도시 탭의 명령 목록과 같다 */
export function orderableFor(state, officerId, cmd) {
  const o = getOfficer(state, officerId);
  if (!o || !o.city) return { ok: false, reason: '장수가 성에 있지 않습니다' };
  const base = commandAvailable(state, o.city, cmd.id);
  if (!base.ok) return base;
  // 회의는 군주만 할 수 있다
  if (cmd.rulerOnly && state.factions[o.faction]?.ruler !== officerId) return { ok: false, reason: '군주만 할 수 있는 일입니다' };
  return { ok: true };
}

/**
 * 이 장수에게 내릴 수 있는 명령을 갈래별로. 장수가 직접 하는 일(실행 장수가 있는 명령)만 들어가고,
 * 임명·태수 임명·포상·하사처럼 장수를 대상으로 하는 일은 들어가지 않는다
 * @returns {Array<{cat: {id: string, name: string, hanja: string}, list: Array<{id: string, name: string, desc: string, ok: boolean, reason?: string}>}>}
 */
export function orderableCommands(state, officerId) {
  const groups = [];
  for (const cat of CMD_CATEGORIES) {
    const cmds = COMMAND_LIST.filter((cmd) => cmd.cat === cat.id && cmd.officers[1] > 0);
    if (!cmds.length) continue;
    groups.push({ cat, list: cmds.map((cmd) => ({ id: cmd.id, name: cmd.name, desc: cmd.desc, ...orderableFor(state, officerId, cmd) })) });
  }
  return groups;
}

/**
 * "○○에게 명령" 창을 연다
 * @param {HTMLElement} modalRoot
 * @param {any} state
 * @param {string} officerId 행동 가능한 내 장수
 * @param {{onClose: () => void, onCommand: (cmdId: string) => void, onViewDetail: () => void}} hooks
 */
export function openOfficerOrderModal(modalRoot, state, officerId, hooks) {
  const o = getOfficer(state, officerId);
  if (!o || !o.city) return;
  const groups = orderableCommands(state, officerId);
  const stats = [['lead', '통'], ['war', '무'], ['int', '지'], ['pol', '정'], ['cha', '매']].map(([key, label]) => `${label}${stat(state, o, key)}`).join(' ');
  modalRoot.innerHTML = `<div class="modal-backdrop" data-close-bg>
    <div class="modal-box paper-panel officer-order">
      <div class="modal-head">
        <h3 class="modal-title">명령 — ${esc(CITIES[o.city].def.name)}</h3>
        <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
      </div>
      <div class="modal-body">
        <div class="officer-order-head">
          <div class="officer-portrait" style="width:56px;height:56px">${renderPortrait(state, o, { size: 56 })}</div>
          <div class="officer-order-who">
            <div class="officer-order-name"><strong class="serif">${esc(o.name)}</strong> <span class="muted">${esc(o.hanja || '')}</span> <span class="tag good">행동 가능</span></div>
            <div class="officer-stats-mini">${stats}</div>
          </div>
          <button type="button" class="btn-sm" data-view-detail>열전</button>
        </div>
        <p class="muted" style="margin:0 0 4px;font-size:12px">이 장수에게 내릴 명령을 고르십시오. 내정·훈련·징병·수송·계략·외교는 턴 종료 때 실행되고, 전쟁은 바로 시작됩니다.</p>
        ${groups.map(({ cat, list }) => `
          <div class="officer-order-cat">${esc(cat.name)} <span class="muted">${esc(cat.hanja)}</span></div>
          <div class="officer-order-list">
            ${list.map((c) => `<button type="button" class="cmd-btn" data-order-cmd="${c.id}" ${c.ok ? '' : `disabled title="${esc(c.reason || '')}"`}>
              <span class="cmd-btn-name">${esc(c.name)}</span>
              <span class="cmd-btn-desc">${esc(c.ok ? c.desc : (c.reason || c.desc))}</span>
            </button>`).join('')}
          </div>`).join('')}
      </div>
    </div>
  </div>`;

  modalRoot.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', hooks.onClose));
  modalRoot.querySelector('[data-close-bg]').addEventListener('click', (e) => { if (e.target === e.currentTarget) hooks.onClose(); });
  modalRoot.querySelector('[data-view-detail]')?.addEventListener('click', hooks.onViewDetail);
  modalRoot.querySelectorAll('[data-order-cmd]').forEach((el) => el.addEventListener('click', () => hooks.onCommand(el.getAttribute('data-order-cmd'))));
}
