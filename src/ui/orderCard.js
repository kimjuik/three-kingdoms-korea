// 명령 접수 알림. "접수되었습니다"라는 글자 몇 줄 대신, 장수가 초상화와 함께 명을 받들이는 말을 한다.
// 누가 무슨 명을 받았는지 한눈에 보이고, 말투에서 장수의 사정이 드러난다 —
// 가문이 불만이거나 같은 성에 원수가 있으면 마불금, 가문의 신뢰가 높거나 벗이 곁에 있거나 그 일에 재능이 있으면 나선다.
// 지도의 성 이름표와 성 패널의 "이번 달 명령"에도 접수된 명령이 남는다.
import { COMMANDS } from '../engine/commands.js';
import { getOfficer, hasTrait } from '../engine/state.js';
import { describeOrder } from '../engine/orders.js';
import { favorOf, FAVOR_LOW, FAVOR_HIGH } from '../engine/houses.js';
import { tieWork } from '../engine/ties.js';
import { ACCEPT_GROUP, ACCEPT_LINES, ACCEPT_TALENT } from '../data/lines.js';
import { esc } from '../core/util.js';
import { renderPortrait } from './portrait.js';

const STAY_MS = 3800;
const OUT_MS = 320;
const MAX_SHOWN = 3;

/** 게임의 난수를 건드리지 않는다 — 말을 고르는 것은 판에 영향을 주지 않는 일이다 */
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** 장수가 이 명을 어떤 마음으로 받는가: 'eager' 나서는 · 'normal' 평소 · 'reluctant' 마불금 */
export function acceptMood(state, o, cmdId) {
  const talent = ACCEPT_TALENT[cmdId];
  const tie = tieWork(state, o);
  const favor = favorOf(state, o);
  if (favor < FAVOR_LOW || tie < 1) return 'reluctant';
  if (favor >= FAVOR_HIGH || tie > 1 || (talent && hasTrait(state, o, talent))) return 'eager';
  return 'normal';
}

/** 장수가 명을 받으며 하는 말 */
export function acceptLine(state, o, cmdId) {
  const group = ACCEPT_LINES[ACCEPT_GROUP[cmdId] || 'develop'];
  const mood = acceptMood(state, o, cmdId);
  return { mood, text: pick(group[mood]) };
}

/**
 * 접수된 명령의 카드를 지도 아래 가운데 띄운다
 * @param {HTMLElement} host 지도 영역 (카드는 이 안에 놓인다)
 */
export function showOrderCard(state, orderId, host) {
  if (!host) return;
  const order = (state.pending.orders || []).find((x) => x.id === orderId);
  if (!order) return;
  const o = getOfficer(state, order.ctx.officerIds[0]);
  if (!o) return;
  let root = host.querySelector('.order-root');
  if (!root) {
    root = document.createElement('div');
    root.className = 'order-root';
    host.appendChild(root);
  }
  // 오래된 카드부터 비켜 낸다
  while (root.children.length >= MAX_SHOWN) root.firstElementChild?.remove();
  const cmd = COMMANDS[order.cmdId];
  const d = describeOrder(state, order);
  const { mood, text } = acceptLine(state, o, order.cmdId);
  const el = document.createElement('div');
  el.className = `order-card ${mood}`;
  el.innerHTML = `
    <div class="officer-portrait">${renderPortrait(state, o, { size: 44 })}</div>
    <div class="order-card-main">
      <div class="order-card-head"><b>${esc(o.name)}</b><span class="tag">${esc(cmd?.name || d.name)}</span>${d.detail ? `<span class="muted">${esc(d.detail)}</span>` : '<span class="muted">턴 종료에 결과를 보고합니다</span>'}</div>
      <p class="order-card-line">“${esc(text)}”</p>
    </div>
    <span class="order-stamp" aria-hidden="true">命</span>
  `;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), OUT_MS);
  }, STAY_MS);
}

/** 카드를 거둔다 — 턴이 넘어가는 동안은 그 자리에서 장수가 결과를 보고한다 */
export function clearOrderCards() {
  document.querySelectorAll('.order-root').forEach((r) => r.replaceChildren());
}
