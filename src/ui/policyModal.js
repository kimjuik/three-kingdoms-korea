// 국책 선택 창. 계절마다 두 가지까지 고른다. 저마다 얻는 것(금빛)과 잃는 것(붉은색)이 함께 적혀 있어
// 한쪽을 고르면 다른 쪽을 포기하게 된다.
import { FACTIONS } from '../data/factions.js';
import {
  availablePolicies, POLICY_MAP, POLICY_SLOTS, activePolicies, choosePolicies, policyOf, seasonName,
} from '../engine/policy.js';
import { seasonNotes } from '../engine/season.js';
import { esc } from '../core/util.js';

/**
 * 국책 창을 연다. 닫을 때 아직 고르지 않았어도 다시 저절로 뜨지 않는다 (상단의 국책 표시로 다시 열 수 있다).
 * @returns {boolean} 열렸는지 (관전자는 열지 않는다)
 */
export function openPolicyModal(modalRoot, state, hooks = {}) {
  const fid = state.player;
  if (!fid || !FACTIONS[fid]) return false;
  const info = policyOf(state, fid);
  // 이미 이번 계절에 정해 둔 것이 있으면 그것부터 보인다
  const picked = activePolicies(state, fid).map((p) => p.id);
  const close = () => {
    info.open = false;
    modalRoot.innerHTML = '';
    hooks.onClose?.();
  };

  function render() {
    const f = FACTIONS[fid];
    const list = availablePolicies(fid);
    const cards = list.map((p) => {
      const on = picked.includes(p.id);
      const blocked = !on && (picked.length >= POLICY_SLOTS
        || picked.some((id) => (POLICY_MAP[id].conflict || []).includes(p.id) || (p.conflict || []).includes(id)));
      return `<button type="button" class="policy-card${on ? ' selected' : ''}${p.faction ? ' unique' : ''}" data-pol="${p.id}" ${blocked ? 'disabled' : ''}>
        <span class="policy-hanja">${esc(p.hanja)}</span>
        <span class="policy-main">
          <span class="policy-name"><b>${esc(p.name)}</b>${p.faction ? `<span class="tag gold">${esc(f.name)} 고유</span>` : ''}</span>
          <span class="policy-good">${esc(p.good)}</span>
          <span class="policy-bad">${esc(p.bad)}</span>
          <span class="policy-desc">${esc(p.desc)}</span>
        </span>
        <span class="policy-mark">${on ? '選' : blocked ? '—' : ''}</span>
      </button>`;
    }).join('');
    const notes = seasonNotes(state);
    const noteHtml = notes.length
      ? `<div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;font-size:12px;margin-bottom:8px">
          <span class="muted">이 계절의 사정</span>
          ${notes.map((n) => `<span class="tag ${n.tone === 'good' ? 'good' : 'bad'}" title="${esc(n.desc)}">${esc(n.text)}</span>`).join('')}
        </div>`
      : '';
    const detail = notes.length ? `<div class="card" style="font-size:12px;margin:0 0 10px;line-height:1.5;color:var(--ink-soft)">${notes.map((n) => `<div><b>${esc(n.text)}</b> — ${esc(n.desc)}</div>`).join('')}</div>` : '';

    modalRoot.innerHTML = `<div class="modal-backdrop" data-close-bg>
      <div class="modal-box paper-panel wide">
        <div class="modal-head">
          <h3 class="modal-title">국책(國策) — ${state.turn.year}년 ${esc(seasonName(state))}</h3>
          <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
        </div>
        <div class="modal-body">
          <p class="muted" style="margin:0 0 8px;font-size:12.5px;line-height:1.55">
            계절마다 <b>${POLICY_SLOTS}가지까지</b> 국책을 세울 수 있습니다. 저마다 얻는 것과 잃는 것이 있고, 계절이 지나면 효력이 끝납니다.
            다른 나라도 사정에 맞춰 각자 고릅니다.
          </p>
          ${noteHtml}
          ${detail}
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:6px">
            <strong class="serif">세울 국책</strong>
            <span class="muted">${picked.length} / ${POLICY_SLOTS} · 남은 달 ${3 - ((state.turn.month - 1) % 3)}</span>
          </div>
          <div class="policy-grid">${cards}</div>
        </div>
        <div class="modal-foot">
          <button type="button" data-pol-none>이번 계절은 국책 없이</button>
          <button type="button" class="btn-primary" data-pol-ok ${picked.length ? '' : 'disabled'}>국책을 정한다</button>
        </div>
      </div>
    </div>`;

    modalRoot.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
    modalRoot.querySelector('[data-close-bg]').addEventListener('click', (e) => { if (e.target === e.currentTarget) close(); });
    modalRoot.querySelectorAll('[data-pol]').forEach((el) => el.addEventListener('click', () => {
      const id = el.getAttribute('data-pol');
      const i = picked.indexOf(id);
      if (i >= 0) picked.splice(i, 1);
      else if (picked.length < POLICY_SLOTS) picked.push(id);
      render();
    }));
    modalRoot.querySelector('[data-pol-none]').addEventListener('click', () => {
      const res = choosePolicies(state, fid, []);
      hooks.onToast?.(res.ok ? '이번 계절은 국책을 세우지 않았습니다.' : res.reason, res.ok ? 'neutral' : 'bad');
      if (res.ok) close();
    });
    const okBtn = modalRoot.querySelector('[data-pol-ok]');
    if (okBtn) okBtn.addEventListener('click', () => {
      const res = choosePolicies(state, fid, picked);
      if (!res.ok) {
        hooks.onToast?.(res.reason || '국책을 정하지 못했습니다.', 'bad');
        return;
      }
      hooks.onToast?.(`${res.msgs[0]} ${picked.map((id) => POLICY_MAP[id].good).join(' / ')}`, 'good');
      close();
    });
  }
  render();
  return true;
}
