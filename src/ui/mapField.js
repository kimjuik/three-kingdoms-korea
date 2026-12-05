// 전략 지도 위 야전 부대(원맵 직접 전투) 레이어. 설정(onMapBattle)을 켠 진행본에서만 그려진다.
// 부대 토큰은 병과 미니어처이고, 선택한 부대가 갈 수 있는 길목과 모드에 따른 공격·공성 표적을 함께 돌려준다.
import { CITIES } from '../data/cities.js';
import { FACTIONS } from '../data/factions.js';
import { TROOP_TYPES } from '../data/constants.js';
import { clamp, esc, fmtMan } from '../core/util.js';
import { atWar } from '../engine/state.js';
import { MAP_GRAPH, allArmies, fieldReachable, armyAttackRange, nodeDistance } from '../engine/field.js';
import { unitArt } from './assets.js';

const TARGET_LABEL = { duel: '對 일기토', confuse: '計 혼란', charge: '突 돌격', volley: '矢 사격' };

/** 한 노드에 여러 부대가 모일 때 겹치지 않게 펼치는 오프셋 */
function stackOffset(index, total, isCity) {
  if (total === 1 && !isCity) return { dx: 0, dy: 0 };
  const radius = isCity ? 36 : 22;
  const angle = -Math.PI * 0.35 + (index / Math.max(1, total)) * Math.PI * 2;
  return { dx: Math.cos(angle) * radius, dy: Math.sin(angle) * radius };
}

/**
 * @param {any} state
 * @param {{selectedArmyId?: string|null, fieldMode?: string|null}} fieldUi
 * @returns {{waypoints: string, armies: string, targetCityIds: Set<string>}}}
 */
export function renderFieldLayers(state, { selectedArmyId = null, fieldMode = null } = {}) {
  const armies = allArmies(state);
  const selArmy = selectedArmyId ? state.armies?.[selectedArmyId] : null;
  const isMySelArmy = !!selArmy && selArmy.faction === state.player && selArmy.troops > 0;
  const canMoveSel = isMySelArmy && !selArmy.acted && !selArmy.moved && selArmy.confused <= 0;
  const canActSel = isMySelArmy && !selArmy.acted && selArmy.confused <= 0;

  const showMoves = canMoveSel && (!fieldMode || fieldMode === 'move');
  const reachableMap = showMoves ? fieldReachable(state, selArmy) : new Map();

  // 공격·공성 표적은 지휘 바에서 모드를 골랐을 때만 표시한다.
  // (부대를 선택한 채로 적 토큰을 누르는 일은 "정보 보기"이므로, 모르고 공격이 나가면 안 된다)
  const wantArmyTarget = ['attack', 'charge', 'volley', 'confuse', 'duel'].includes(fieldMode);
  const wantCityTarget = fieldMode === 'siege' || fieldMode === 'attack';
  const targetArmyIds = new Set();
  const targetCityIds = new Set();
  if (canActSel && wantArmyTarget) {
    const maxRange = fieldMode === 'confuse' || fieldMode === 'volley' ? 2 : 1;
    for (const e of armies) {
      if (e.faction === selArmy.faction) continue;
      if (nodeDistance(selArmy.node, e.node) > maxRange) continue;
      if (fieldMode === 'volley' && !(TROOP_TYPES[selArmy.type]?.range > 1)) continue;
      if (fieldMode === 'duel' && (selArmy.lastDuelTurn === state.turn.no || e.lastDuelTurn === state.turn.no)) continue;
      targetArmyIds.add(e.id);
    }
  }
  if (canActSel && wantCityTarget) {
    for (const c of Object.values(state.cities)) {
      if (c.owner === selArmy.faction) continue;
      if (nodeDistance(selArmy.node, `city:${c.id}`) <= armyAttackRange(selArmy)) targetCityIds.add(c.id);
    }
  }

  // 이동 가능 경유지: 청색 고리. 아군 성은 성 우측 위의 작은 [집결] 칩으로만 이동 목적지가 된다.
  // (성을 누르면 부대가 움직이는 게 아니라 도시 정보를 본다. 병력을 합치는 입성은 지휘 바의 [입성] 버튼이다)
  let waypoints = '';
  if (reachableMap.size > 0 && selArmy) {
    const srcNode = MAP_GRAPH.nodes[selArmy.node];
    for (const [nid] of reachableMap) {
      if (nid === selArmy.node) continue;
      const n = MAP_GRAPH.nodes[nid];
      if (!n) continue;
      if (n.isCity) {
        waypoints += `<g data-move-node="${nid}" transform="translate(${(n.x + 27).toFixed(1)},${(n.y - 27).toFixed(1)})" style="cursor:pointer">
          <rect x="-16" y="-9" width="32" height="18" rx="7" fill="rgba(13,20,30,0.94)" stroke="#57d4ec" stroke-width="1.3"/>
          <text y="3.5" text-anchor="middle" font-size="9.5" font-weight="700" fill="#bcefff">집결</text>
        </g>`;
        continue;
      }
      waypoints += `<g data-move-node="${nid}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})" style="cursor:pointer">
        ${srcNode ? `<line x1="${(srcNode.x - n.x).toFixed(1)}" y1="${(srcNode.y - n.y).toFixed(1)}" x2="0" y2="0" stroke="#57d4ec" stroke-width="1.2" stroke-dasharray="3 4" opacity="0.4" pointer-events="none"/>` : ''}
        <circle r="18" fill="transparent"/>
        <circle r="12" fill="#57d4ec" opacity="0.16"/>
        <circle r="9" fill="none" stroke="#57d4ec" stroke-width="1.6"/>
        <circle r="3.2" fill="#57d4ec"/>
        <text y="20" text-anchor="middle" font-size="9" font-weight="700" fill="#bcefff" stroke="#080a0f" stroke-width="2.6" paint-order="stroke">${n.sea ? '⚓ 해로' : esc(n.label)}</text>
      </g>`;
    }
  }

  const byNode = new Map();
  for (const a of armies) {
    if (!byNode.has(a.node)) byNode.set(a.node, []);
    byNode.get(a.node).push(a);
  }

  let armySvg = '';
  for (const [nid, list] of byNode.entries()) {
    const node = MAP_GRAPH.nodes[nid];
    if (!node) continue;
    list.forEach((a, idx) => {
      const off = stackOffset(idx, list.length, node.isCity);
      const x = node.x + off.dx;
      const y = node.y + off.dy;
      const f = FACTIONS[a.faction] || FACTIONS.neutral;
      const isSel = a.id === selectedArmyId;
      const isTarget = targetArmyIds.has(a.id);
      const isMine = a.faction === state.player;
      const troopStr = a.troops >= 1000 ? fmtMan(a.troops) : `${a.troops}`;
      const moraleW = Math.round((clamp(a.morale, 0, 100) / 100) * 26);
      const dimOpacity = isMine && a.acted ? 0.68 : 1;
      const dataAttr = isTarget ? `data-target-army="${a.id}"` : `data-army="${a.id}"`;

      const targetGlow = isTarget
        ? `<g>
             <circle r="22" fill="rgba(227,101,91,0.22)" stroke="#ff5e52" stroke-width="2" stroke-dasharray="4 3"/>
             <text y="-24" text-anchor="middle" font-size="9.5" font-weight="900" fill="#ff968d" stroke="#080a0f" stroke-width="2.6" paint-order="stroke">${TARGET_LABEL[fieldMode] || '⚔ 공격'}</text>
           </g>` : '';
      const selHalo = isSel
        ? `<circle r="21" fill="rgba(243,219,160,0.14)" stroke="#f3dba0" stroke-width="2"/>` : '';
      const enemyWarTag = !isMine && atWar(state, state.player, a.faction) && !isTarget
        ? `<circle cx="14" cy="-15" r="4" fill="#e35248" stroke="#0b0e14" stroke-width="1"/>` : '';
      const seaMark = node.sea
        ? `<text x="-18" y="-11" font-size="9" fill="#7be0f5" stroke="#080a0f" stroke-width="2.2" paint-order="stroke">⚓</text>` : '';
      const statusFlag = a.confused > 0 ? '혼란' : a.holding ? '방어' : a.auto ? '위임' : '';

      armySvg += `<g ${dataAttr} transform="translate(${x.toFixed(1)},${y.toFixed(1)})" style="cursor:pointer" opacity="${dimOpacity}">
        <circle r="21" fill="transparent"/>
        ${targetGlow}${selHalo}
        <ellipse cy="8" rx="17" ry="5.5" fill="${f.color}" opacity="0.3"/>
        <ellipse cy="8" rx="17" ry="5.5" fill="none" stroke="${f.color}" stroke-width="1.1"/>
        <image href="${unitArt(a.type)}" x="-21" y="-22" width="42" height="42" preserveAspectRatio="xMidYMid meet"/>
        ${enemyWarTag}${seaMark}
        <g transform="translate(0,15)">
          <rect x="-24" y="-1" width="48" height="16" rx="3" fill="rgba(10,13,20,0.92)" stroke="${isSel ? '#f3dba0' : f.color}" stroke-width="0.9"/>
          <text y="7.5" text-anchor="middle" font-size="8" font-weight="700" fill="#f5eedc">${esc(a.name.slice(0, 3))} ${esc(troopStr)}</text>
          <rect x="-14" y="10.5" width="28" height="2.6" rx="1" fill="rgba(255,255,255,0.16)"/>
          <rect x="-14" y="10.5" width="${moraleW}" height="2.6" rx="1" fill="${a.morale >= 60 ? '#52c48c' : a.morale >= 35 ? '#e6a945' : '#e3655b'}"/>
        </g>
        ${statusFlag ? `<text y="-17" text-anchor="middle" font-size="8" font-weight="700" fill="#f3dba0" stroke="#080a0f" stroke-width="2.2" paint-order="stroke">${statusFlag}</text>` : ''}
      </g>`;
    });
  }

  return { waypoints, armies: armySvg, targetCityIds };
}
