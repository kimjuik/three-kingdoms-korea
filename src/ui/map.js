// 방향 A(수묵·금박) 회화 전략 지도.
// 바다·육지는 통째로 그린 회화 텍스처이고, 도시·산·숲은 검은 바탕 위에 빛난 미니어처이다.
// 카메라는 "지도 1단위 = 몇 px"로 확대율을 다루고(0.5~8배), 도시 이름표·상세 카드는 화면 크기가
// 유지되는 HTML 레이어에 그린다. 확대할수록 산·숲 장식과 상세 정보가 차례로 드러난다.
// PC는 드래그·휠(커서 중심)·더블클릭, 모바일은 한 손가락 끌기·두 손가락 핀치·두 번 탭으로 조작한다.
// 기본 화면은 내 성을 가운데 두고 이웃 성까지 보이는 가까운 뷰다. 먼 나라는 작은 전도(미니맵)로 찾아간다.
// 도시와 도시 사이에는 농촌·전답·어촌·사찰·봉수대·관문 같은 작은 정거장들이 놓여 있다.
import { CITIES, CITY_IDS, MAP_W, MAP_H, project } from '../data/cities.js';
import { ROUTES, SEA_ROUTES } from '../data/routes.js';
import { LAND, LAKES, RIVERS, MOUNTAINS, SEA_LABELS, ISLAND_LABELS, pointInRing } from '../data/geo.js';
import { buildSettlements, SETTLEMENT_KINDS } from '../data/settlements.js';
import { FACTIONS, FACTION_IDS } from '../data/factions.js';
import { TROOP_TYPES, ELITE_TYPES } from '../data/constants.js';
import { clamp, esc, fmtMan } from '../core/util.js';
import { mulberry32 } from '../core/rng.js';
import { idleOfficers, enemyNeighbors, servingOfficers, hasTrait, canFormType } from '../engine/state.js';
import { MAP_GRAPH } from '../engine/field.js';
import { SPRITE, cityArt, VILLAGE_ART, SEA_TEXTURE, LAND_TEXTURE, unitArt } from './assets.js';
import { cityIntel, intelOfficers } from '../engine/intel.js';
import { portraitImageFor } from './portrait.js';
import { renderFieldLayers } from './mapField.js';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;
/** 지도 가장자리 밖으로 더 보여 주는 여백 */
const MARGIN = 50;
/** 화면 크기의 이 비율만큼 가장자리 밖까지 미리 그려 둔다. 조작 중에 그림을 통째로 옮겨도 가장자리가 빈 채로 드러나지 않는다 */
const BLEED = 0.2;
/** 휠·버튼·두 번 탭으로 확대할 때 그림이 부드럽게 따라오는 시간 */
const ZOOM_MS = 240;
/** 바다 그림: 나침반(그림 중심)이 동해에 오도록 한 장으로 깐다 */
const SEA_IMG = { x: -580, y: -1370, size: 3400 };
/** 육지 산수도: 지도 전체 폭에 맞춘 한 장을 육지 모양으로만 보이게 한다 */
const LAND_IMG = { x: 0, y: (MAP_H - MAP_W) / 2, size: MAP_W };

const SPRITE_SIZE = { capital: 66, fortress: 61, port: 59, town: 51 };
const KIND_LABEL = { capital: '수도', fortress: '산성', port: '항구', town: '성읍' };
/** 지도 가장자리를 흐릴 안개의 색 (바다 텍스처 가장자리의 평균색) */
const SEA_EDGE = '#101923';

function ringToPath(ring) {
  return ring.map(([lon, lat], i) => {
    const { x, y } = project(lon, lat);
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ') + ' Z';
}

function lineToPath(pts) {
  return pts.map(([lon, lat], i) => {
    const { x, y } = project(lon, lat);
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

const onLand = (lon, lat) => LAND.some((l) => l.rings.some((r) => pointInRing(lon, lat, r)));

/** 숲 장식을 뿌릴 산림 지대: [경도, 위도, 가로 반경(도), 세로 반경(도), 개수] */
const FOREST_ZONES = [
  [128.75, 37.2, 0.75, 1.35, 5], // 태백산맥
  [128.5, 38.5, 0.6, 0.8, 3], // 태백 북부
  [127.5, 36.1, 0.9, 0.7, 4], // 소백산맥
  [126.7, 40.3, 1.0, 0.9, 4], // 낭림산맥·부전고원
  [127.6, 41.5, 1.1, 0.7, 3], // 장백·할린
  [123.6, 41.4, 1.2, 0.8, 4], // 요동 구릉지
  [117.7, 36.2, 1.1, 0.7, 3], // 산둥 구릉지
  [136.6, 36.2, 0.7, 1.1, 3], // 일본 알프스
  [135.7, 34.5, 0.8, 0.6, 3], // 기이 산지
  [133.5, 33.85, 0.7, 0.35, 2], // 시고쿠 산지
  [130.9, 32.75, 0.6, 0.45, 2], // 규슈 산지
  [126.2, 37.3, 0.5, 0.5, 2], // 경기·강화 산지
];

/** 산림 지대 안의 빈 땅에 숲 미니어처를 정해진 난수로 흩어 놓는다 (그림이 매번 같다) */
const FOREST_PATCHES = (() => {
  const rand = mulberry32(20261204);
  const mtnPts = MOUNTAINS.map((m) => project(m.lon, m.lat));
  const cityPts = CITY_IDS.map((id) => CITIES[id]);
  const out = [];
  for (const [lon, lat, rx, ry, count] of FOREST_ZONES) {
    let placed = 0;
    for (let tryNo = 0; tryNo < 60 && placed < count; tryNo++) {
      const lon2 = lon + (rand() * 2 - 1) * rx * 1.15;
      const lat2 = lat + (rand() * 2 - 1) * ry;
      if (lon2 < 115.6 || lon2 > 137.2 || lat2 < 31.5 || lat2 > 44.9) continue;
      if (!onLand(lon2, lat2)) continue;
      const p = project(lon2, lat2);
      if (cityPts.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 34)) continue;
      if (mtnPts.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < 48)) continue;
      if (out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 30)) continue;
      out.push({ x: p.x, y: p.y, size: 24 + Math.round(rand() * 12) });
      placed++;
    }
  }
  return out;
})();

/** 도시 주변 땅에 작은 숲우거짓을 흩어 놓는다. 가까이 확대했을 때만 보인다 */
const GROVES = (() => {
  const rand = mulberry32(6450660);
  const fixed = FOREST_PATCHES.concat(MOUNTAINS.map((m) => ({ ...project(m.lon, m.lat), size: 0 })));
  const out = [];
  for (const c of CITY_IDS.map((id) => CITIES[id])) {
    let placed = 0;
    for (let tryNo = 0; tryNo < 40 && placed < 4; tryNo++) {
      const ang = rand() * Math.PI * 2;
      const d = 52 + rand() * 96;
      const p = { x: c.x + Math.cos(ang) * d, y: c.y + Math.sin(ang) * d };
      const lon = 115.5 + p.x / 62.5;
      const lat = 45 - p.y / 81.97;
      if (!onLand(lon, lat)) continue;
      if (CITY_IDS.some((id) => Math.hypot(CITIES[id].x - p.x, CITIES[id].y - p.y) < 48)) continue;
      if (fixed.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < 40)) continue;
      if (out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 24)) continue;
      out.push({ x: p.x, y: p.y, size: 12 + Math.round(rand() * 6) });
      placed++;
    }
  }
  return out;
})();

/**
 * 도시 사이의 작은 정거장들. 자리는 지형과 도시·길만으로 정해지므로 화면을 다시 그려도 흔들리지 않는다.
 * 숲 장식과 겹치지 않게 숲 자리를 미리 알려 준다.
 */
const SETTLEMENTS = buildSettlements({
  avoid: [...FOREST_PATCHES, ...GROVES].map((p) => ({ x: p.x, y: p.y, r: p.size * 0.5 })),
});
const KIND_INFO = /** @type {Record<string, { art: string, size: number, lod: number, name: string }>} */ (SETTLEMENT_KINDS);

/** 정적 지형(회화 텍스처·해안선·강·해 이름·지형 장식) — 최초 1회 생성 */
const STATIC_GEO = (() => {
  const landD = LAND.map((l) => l.rings.map(ringToPath).join(' ')).join(' ');
  const clipPaths = LAND.map((l) => `<path d="${l.rings.map(ringToPath).join(' ')}"/>`).join('');

  const lakePaths = LAKES.map((l) =>
    `<path d="${ringToPath(l.ring)}" fill="#17384a" stroke="rgba(120,175,198,0.5)" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`
  ).join('');

  const riverPaths = RIVERS.map((r) =>
    `<path d="${lineToPath(r.pts)}" fill="none" stroke="#2f6a86" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.8" vector-effect="non-scaling-stroke"/>`
  ).join('');

  const seaLabels = SEA_LABELS.map((s) => {
    const { x, y } = project(s.lon, s.lat);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="13" letter-spacing="5" fill="#5d8aa6" opacity="0.62" font-family="var(--font-serif)" stroke="#060b12" stroke-width="3" paint-order="stroke">${esc(s.name)}</text>`;
  }).join('');

  const relief = MOUNTAINS.map((m) => {
    const { x, y } = project(m.lon, m.lat);
    const s = 66;
    return `<g class="map-relief relief-mtn" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">
      <ellipse cy="${(s * 0.27).toFixed(1)}" rx="${(s * 0.38).toFixed(1)}" ry="${(s * 0.09).toFixed(1)}" fill="url(#map-shadow)"/>
      <image href="${SPRITE.mountain}" x="${-s / 2}" y="${-s / 2}" width="${s}" height="${s}" preserveAspectRatio="xMidYMid meet"/>
    </g>`;
  }).join('') + FOREST_PATCHES.map((p) => `
    <g class="map-relief relief-forest" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
      <ellipse cy="${(p.size * 0.28).toFixed(1)}" rx="${(p.size * 0.38).toFixed(1)}" ry="${(p.size * 0.1).toFixed(1)}" fill="url(#map-shadow)"/>
      <image href="${SPRITE.forest}" x="${(-p.size / 2).toFixed(1)}" y="${(-p.size / 2).toFixed(1)}" width="${p.size}" height="${p.size}" preserveAspectRatio="xMidYMid meet"/>
    </g>`).join('') + GROVES.map((p) => `
    <g class="map-relief relief-grove" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
      <image href="${SPRITE.forest}" x="${-p.size / 2}" y="${-p.size / 2}" width="${p.size}" height="${p.size}" preserveAspectRatio="xMidYMid meet"/>
    </g>`).join('');

  // 작은 정거장: 산·숲 위, 성 아래에 그린다. 숲 한가운데 있으면 빈터를 낸 마을처럼 보인다
  const villages = SETTLEMENTS.map((v) => {
    const k = KIND_INFO[v.kind];
    const near = CITIES[v.near]?.def.name;
    return `<g class="map-village" data-lod-min="${k.lod}" transform="translate(${v.x.toFixed(1)},${v.y.toFixed(1)})">
      <image href="${VILLAGE_ART[k.art]}" x="${(-k.size / 2).toFixed(1)}" y="${(-k.size / 2).toFixed(1)}" width="${k.size}" height="${k.size}" preserveAspectRatio="xMidYMid meet"/>
    </g>`;
  }).join('');

  // 지도 가장자리: 육지가 사각형으로 잘려 보이지 않도록 바다색 안개로 흐린다
  const fog = (x, y, w, h, dir) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#fog-${dir})" pointer-events="none"/>`;
  const edgeFog = fog(-12, LAND_IMG.y, 132, LAND_IMG.size, 'west') + fog(-12, -12, MAP_W + 24, 104, 'north')
    + fog(MAP_W - 92, LAND_IMG.y, 104, LAND_IMG.size, 'east') + fog(-12, MAP_H - 100, MAP_W + 24, 112, 'south');

  const ownGradients = FACTION_IDS.map((fid) => {
    const c = FACTIONS[fid].color;
    return `<radialGradient id="own-${fid}"><stop offset="0%" stop-color="${c}" stop-opacity="0.52"/><stop offset="60%" stop-color="${c}" stop-opacity="0.24"/><stop offset="100%" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  }).join('');
  const fogGradient = (dir) => {
    const [x1, y1, x2, y2] = { west: [0, 0, 1, 0], east: [1, 0, 0, 0], north: [0, 0, 0, 1], south: [0, 1, 0, 0] }[dir];
    return `<linearGradient id="fog-${dir}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">
      <stop offset="0%" stop-color="${SEA_EDGE}" stop-opacity="1"/><stop offset="45%" stop-color="${SEA_EDGE}" stop-opacity="0.62"/><stop offset="100%" stop-color="${SEA_EDGE}" stop-opacity="0"/>
    </linearGradient>`;
  };

  // 울릉도의 작은 봉우리 (확대했을 때만 보인다)
  const ul = project(130.87, 37.6);
  const ulleung = `<g class="map-relief relief-forest" transform="translate(${ul.x.toFixed(1)},${ul.y.toFixed(1)})">
    <image href="${SPRITE.mountain}" x="-8" y="-8" width="16" height="16" preserveAspectRatio="xMidYMid meet"/>
  </g>`;

  // 독도: 우산국(울릉도) 영유 세력 색으로 표시한다
  const dokdoPt = project(131.87, 37.24);
  const dokdoMark = `<g data-role="dokdo-owner" transform="translate(${dokdoPt.x.toFixed(1)},${dokdoPt.y.toFixed(1)})" class="island-dokdo">
    <circle r="9" fill="none" stroke="#f0c869" stroke-width="1.2" stroke-dasharray="2.5 2" opacity="0.88" vector-effect="non-scaling-stroke"/>
    <circle data-role="dokdo-dot" r="3.2" fill="#e3b242" stroke="#fff2cf" stroke-width="1"/>
  </g>`;

  return { landD, clipPaths, lakePaths, riverPaths, seaLabels, relief, villages, ulleung, dokdoMark, edgeFog, ownGradients, fogGradient };
})();

/** 다각형 반평면 절단 (Sutherland–Hodgman) */
function clipHalfPlane(poly, mx, my, nx, ny) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = (a[0] - mx) * nx + (a[1] - my) * ny;
    const db = (b[0] - mx) * nx + (b[1] - my) * ny;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToPolyEdge(x, y, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[j];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), y - (ay + dy * t)));
  }
  return best;
}

/** 보로노이 영토 셀 */
const TERRITORY_CELLS = (() => {
  const pts = CITY_IDS.map((id) => ({ id, x: CITIES[id].x, y: CITIES[id].y }));
  const frame = [[-600, -600], [MAP_W + 600, -600], [MAP_W + 600, MAP_H + 600], [-600, MAP_H + 600]];
  return pts.map((p, i) => {
    let poly = frame;
    for (let j = 0; j < pts.length && poly.length; j++) {
      if (j === i) continue;
      poly = clipHalfPlane(poly, (p.x + pts[j].x) / 2, (p.y + pts[j].y) / 2, pts[j].x - p.x, pts[j].y - p.y);
    }
    const d = poly.map(([x, y], k) => `${k === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ' Z';
    return { id: p.id, x: p.x, y: p.y, poly, d };
  });
})();

function cellsTouch(a, b) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return pointInPoly(mx, my, a.poly) || distToPolyEdge(mx, my, a.poly) < 1.5;
}

function sharedBorder(a, b) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const nx = b.x - a.x;
  const ny = b.y - a.y;
  const len = Math.hypot(nx, ny) || 1;
  const onLine = a.poly.filter(([x, y]) => Math.abs((x - mx) * nx + (y - my) * ny) / len < 0.6);
  if (onLine.length < 2) return '';
  onLine.sort((p, q) => (p[0] * -ny + p[1] * nx) - (q[0] * -ny + q[1] * nx));
  const [s, e] = [onLine[0], onLine[onLine.length - 1]];
  return `M${s[0].toFixed(1)},${s[1].toFixed(1)} L${e[0].toFixed(1)},${e[1].toFixed(1)}`;
}

/** 도시 미니어처 종류: 수도 → 항구 → 산성(방어 500 이상) → 성읍 */
function spriteKind(state, id) {
  const c = state.cities[id];
  const def = CITIES[id].def;
  if (FACTIONS[c.owner]?.capital === id) return 'capital';
  if (def.port) return 'port';
  if (c.defense >= 500) return 'fortress';
  return 'town';
}
function spriteSize(id, kind) {
  return Math.max(30, Math.round(SPRITE_SIZE[kind] * (CITIES[id].def.scale || 1)));
}

/** 도시에서 편성할 수 있는 병과 (장수 특기와 세력 정예 병과 기준). officers에는 밀정 보고의 장수 목록을 넘길 수도 있다 */
function garrisonTypes(state, cityId, officers = servingOfficers(state, cityId)) {
  const owner = state.cities[cityId].owner;
  const types = new Map();
  for (const o of officers) {
    let any = false;
    for (const t of ['cavalry', 'archer', 'spear']) {
      if (hasTrait(state, o, t)) { types.set(t, (types.get(t) || 0) + 1); any = true; }
    }
    if (!any) types.set('infantry', (types.get('infantry') || 0) + 1);
  }
  for (const e of ELITE_TYPES) {
    if (TROOP_TYPES[e].elite !== owner) continue;
    if (officers.some((o) => canFormType(state, o, e, cityId).ok)) types.set(e, 1);
  }
  return [...types.keys()];
}

/** 지도 전체가 한 화면에 다 들어오는지를 전도에 알린다 (그럴 때는 전도가 필요 없다) */
function mmWhole(mm, whole) {
  if (mm.classList.contains('whole') !== whole) mm.classList.toggle('whole', whole);
}

export class StrategyMap {
  /**
   * @param {HTMLElement} container
   * @param {{
   *   onSelectCity: (cityId: string) => void,
   *   onSelectArmy?: (armyId: string) => void,
   *   onSelectNode?: (nodeId: string) => void,
   *   onTargetArmy?: (armyId: string) => void,
   *   onTargetCity?: (cityId: string) => void,
   * }} callbacks
   */
  constructor(container, callbacks) {
    this.container = container;
    this.onSelectCity = callbacks.onSelectCity;
    this.onSelectArmy = callbacks.onSelectArmy || (() => {});
    this.onSelectNode = callbacks.onSelectNode || (() => {});
    this.onTargetArmy = callbacks.onTargetArmy || (() => {});
    this.onTargetCity = callbacks.onTargetCity || (() => {});
    this.cam = { x: MAP_W * 0.56, y: MAP_H * 0.56, zoom: 1.2 };
    this.state = null;
    this.selectedCity = null;
    this.selectedArmyId = null;
    this.fieldMode = null;
    this.fxList = [];
    this.fxSeq = 0;
    this.labelEls = [];
    this.lod = -1;
    this.viewW = 0;
    this.viewH = 0;
    this.pointers = new Map();
    this.dragStart = null;
    this.pinchStart = null;
    this.moved = false;
    this.tapTarget = null;
    this.lastTap = null;
    this._revealTimer = null;
    this._settleTimer = null;
    this._mountedAt = performance.now();
    /** 실제로 화면에 그려진 카메라. 조작 중에는 cam(목표)과 다르고, 그 차이만큼 그림을 통째로 확대·옮겨서 보여 준다 */
    this.rcam = null;
    /** 화면 가장자리 밖까지 미리 그려 두는 폭(px). 조작 중에 그림을 옮겨도 가장자리가 빈 채로 드러나지 않게 한다 */
    this.bleed = { x: 0, y: 0 };
    /** @type {{ l: number, r: number, t: number, b: number } | null} 작은 전도가 차지하는 자리 (지도 화면 좌표). 화면 크기가 바뀔 때만 잰다 */
    this.mmRect = null;
    /** 조작 중에 그림만 다시 그리고 이름표는 아직 다시 놓지 않은 상태인가 */
    this._labelsDirty = false;
    this._mount();
    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(container);
    this._resize();
  }

  destroy() {
    this._resizeObserver?.disconnect();
    if (this._revealTimer) clearTimeout(this._revealTimer);
    if (this._settleTimer) clearTimeout(this._settleTimer);
  }

  /** 지도를 부드럽게 다른 곳으로 옮긴다 (이미 그린 그림을 미끄러뜨리고, 멈춘 뒤 그 자리에 다시 그린다) */
  _panTo(x, y) {
    this.cam.x = x;
    this.cam.y = y;
    this._moveCamera({ animate: 260 });
  }

  /**
   * 좁은 화면에서는 도시 패널이 아래에서 올라와 지도 아랫부분을 가린다.
   * 고른 도시가 패널에 가려지면 지도를 올려 가려지지 않는 가운데에 오게 한다. (패널이 다 올라온 뒤에 잰다)
   */
  _revealCity(cityId) {
    if (this._revealTimer) clearTimeout(this._revealTimer);
    this._revealTimer = setTimeout(() => {
      this._revealTimer = null;
      const c = CITIES[cityId];
      const panel = document.querySelector('.side-panel.open');
      if (!c || !panel || this.selectedCity !== cityId) return;
      const sheetTop = panel.getBoundingClientRect().top - this.container.getBoundingClientRect().top;
      // 패널이 지도를 조금밖에 안 가리면(넓은 화면) 그대로 둔다
      if (sheetTop < 140 || sheetTop > this.viewH - 40) return;
      const sy = this.viewH / 2 + (c.y - this.cam.y) * this.cam.zoom;
      if (sy < sheetTop - 70) return;
      this._panTo(this.cam.x, this.cam.y + (sy - Math.max(110, sheetTop / 2)) / this.cam.zoom);
    }, 260);
  }

  _mount() {
    const sea = SEA_IMG;
    const land = LAND_IMG;
    this.container.innerHTML = `
      <div class="map-canvas" data-role="canvas">
      <svg class="map-svg" preserveAspectRatio="none" role="img" aria-label="동아시아 전략 지도">
        <defs>
          <clipPath id="land-clip">${STATIC_GEO.clipPaths}</clipPath>
          <radialGradient id="map-shadow">
            <stop offset="0" stop-color="#000" stop-opacity="0.5"/>
            <stop offset="0.55" stop-color="#000" stop-opacity="0.26"/>
            <stop offset="1" stop-color="#000" stop-opacity="0"/>
          </radialGradient>
          ${STATIC_GEO.ownGradients}
          ${['west', 'north', 'east', 'south'].map(STATIC_GEO.fogGradient).join('')}
        </defs>
        <g data-role="camera">
          <image href="${SEA_TEXTURE}" x="${sea.x}" y="${sea.y}" width="${sea.size}" height="${sea.size}" preserveAspectRatio="xMidYMid meet"/>
          <g data-role="sea-labels" pointer-events="none">${STATIC_GEO.seaLabels}</g>
          <g pointer-events="none">
            <path d="${STATIC_GEO.landD}" fill="none" stroke="#2f7d97" stroke-width="14" stroke-opacity="0.14" stroke-linejoin="round"/>
            <path d="${STATIC_GEO.landD}" fill="none" stroke="#2f7d97" stroke-width="8" stroke-opacity="0.24" stroke-linejoin="round"/>
            <path d="${STATIC_GEO.landD}" fill="none" stroke="#2f7d97" stroke-width="3" stroke-opacity="0.42" stroke-linejoin="round"/>
            <image href="${LAND_TEXTURE}" x="${land.x.toFixed(1)}" y="${land.y.toFixed(1)}" width="${land.size.toFixed(1)}" height="${land.size.toFixed(1)}"
              preserveAspectRatio="xMidYMid meet" clip-path="url(#land-clip)"/>
            <g data-role="territory" clip-path="url(#land-clip)"></g>
            <path d="${STATIC_GEO.landD}" fill="none" stroke="rgba(243,219,160,0.66)" stroke-width="1" vector-effect="non-scaling-stroke"/>
            ${STATIC_GEO.lakePaths}${STATIC_GEO.riverPaths}
            <g data-role="routes"></g>
            ${STATIC_GEO.edgeFog}
          </g>
          <g data-role="relief" pointer-events="none">${STATIC_GEO.relief}${STATIC_GEO.ulleung}</g>
          <g data-role="villages" pointer-events="none">${STATIC_GEO.villages}</g>
          <g data-role="cities"></g>
          <g pointer-events="none">${STATIC_GEO.dokdoMark}</g>
          <g data-role="waypoints"></g>
          <g data-role="armies"></g>
          <g data-role="fx" pointer-events="none"></g>
        </g>
      </svg>
      <div class="map-grain" data-role="grain"></div>
      </div>
      <div class="map-vignette"></div>
      <div class="map-labels" data-role="labels"></div>
      <div class="map-legend" data-role="legend"></div>
      <div class="map-minimap" data-role="minimap" title="전도(全圖) — 누른 곳으로 이동">
        <svg viewBox="${-MARGIN} ${-MARGIN} ${MAP_W + MARGIN * 2} ${MAP_H + MARGIN * 2}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <path d="${STATIC_GEO.landD}" fill="#4a5442" stroke="#7fa3ad" stroke-width="6" stroke-opacity="0.45"/>
          <g data-role="mm-cities"></g>
          <rect data-role="mm-view" fill="rgba(243,219,160,0.12)" stroke="#f3dba0" vector-effect="non-scaling-stroke"/>
        </svg>
      </div>
      <div data-role="overlay"></div>
      <div class="map-controls">
        <button type="button" data-zoom="in" title="확대">+</button>
        <button type="button" data-zoom="out" title="축소">−</button>
        <button type="button" data-zoom="home" title="수도 중심으로">◎</button>
        <button type="button" data-zoom="all" title="전체 지도">全</button>
      </div>
    `;
    this.svg = /** @type {SVGSVGElement} */ (this.container.querySelector('.map-svg'));
    this.canvas = /** @type {HTMLElement} */ (this.container.querySelector('[data-role="canvas"]'));
    this.gSeaLabels = this.svg.querySelector('[data-role="sea-labels"]');
    this.gTerr = this.svg.querySelector('[data-role="territory"]');
    this.gRoutes = this.svg.querySelector('[data-role="routes"]');
    this.gDokdoDot = this.svg.querySelector('[data-role="dokdo-dot"]');
    this.gWaypoints = this.svg.querySelector('[data-role="waypoints"]');
    this.gCities = this.svg.querySelector('[data-role="cities"]');
    this.gArmies = this.svg.querySelector('[data-role="armies"]');
    this.gFx = this.svg.querySelector('[data-role="fx"]');
    this.elLabels = this.container.querySelector('[data-role="labels"]');
    this.elLegend = this.container.querySelector('[data-role="legend"]');
    this.elOverlay = this.container.querySelector('[data-role="overlay"]');
    this.elGrain = /** @type {HTMLElement} */ (this.container.querySelector('[data-role="grain"]'));
    this.mm = /** @type {HTMLElement|null} */ (this.container.querySelector('[data-role="minimap"]'));
    /** @type {SVGSVGElement|null} */
    this.mmSvg = /** @type {SVGSVGElement|null} */ (this.mm?.querySelector('svg') ?? null);
    /** @type {SVGGElement|null} */
    this.mmCities = /** @type {SVGGElement|null} */ (this.mm?.querySelector('[data-role="mm-cities"]') ?? null);
    /** @type {SVGRectElement|null} */
    this.mmView = /** @type {SVGRectElement|null} */ (this.mm?.querySelector('[data-role="mm-view"]') ?? null);

    // 육지 위에 종이 결을 얹는다. 결은 화면 공간에 고정이라 아무리 확대해도 흐려지지 않고,
    // 육지 모양 마스크만 카메라를 따라 움직인다 (수묵 화폭처럼 보이게 한다).
    // (타일 크기 200px에 주파수 0.05·0.075라서 겹침 없이 이어진다)
    const grain = `<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='g' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='0.05 0.075' numOctaves='4' seed='11' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncR type='linear' slope='2.1' intercept='-0.55'/><feFuncG type='linear' slope='2.1' intercept='-0.55'/><feFuncB type='linear' slope='2.1' intercept='-0.55'/></feComponentTransfer></filter><rect width='200' height='200' filter='url(#g)'/></svg>`;
    const landMask = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${MAP_W} ${MAP_H}' preserveAspectRatio='none'><path d="${STATIC_GEO.landD}" fill='#fff'/></svg>`;
    this.elGrain.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(grain)}")`;
    const mask = `url("data:image/svg+xml,${encodeURIComponent(landMask)}")`;
    this.elGrain.style.maskImage = mask;
    this.elGrain.style.webkitMaskImage = mask;
    this.elGrain.style.maskRepeat = 'no-repeat';
    this.elGrain.style.webkitMaskRepeat = 'no-repeat';

    this._bindEvents();
  }

  _bindEvents() {
    const svg = this.svg;

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      // 손가락·마우스로 실제 눌린 요소를 먼저 기록한다.
      // setPointerCapture를 쓰면 브라우저가 click 이벤트의 대상을 svg로 바꿔 버리기 때문에, 눌린 요소는 click에서 알 수 없다.
      this.tapTarget = e.target;
      // 프로그램이 만든 이벤트나 이미 뗀 손가락에는 잡을 포인터가 없다. 그래도 끌기·탭은 그대로 처리한다
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 활성 포인터가 없으면 생략 */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved = false;
      if (this.pointers.size === 1) {
        this.dragStart = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y };
        svg.classList.add('dragging');
      } else if (this.pointers.size === 2) {
        this.pinchStart = this._pinchInfo();
      }
    });

    svg.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2 && this.pinchStart) {
        const info = this._pinchInfo();
        const z = clamp(this.pinchStart.zoom * (info.dist / this.pinchStart.dist), this.minZoom(), MAX_ZOOM);
        // 두 손가락 사이의 지점이 화면에서 따라오도록 카메라를 옮긴다
        this.cam.zoom = z;
        this.cam.x = this.pinchStart.world.x - (info.mid.x - this.viewW / 2) / z;
        this.cam.y = this.pinchStart.world.y - (info.mid.y - this.viewH / 2) / z;
        this.moved = true;
        this._moveCamera();
        return;
      }
      if (this.pointers.size === 1 && this.dragStart) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (Math.hypot(dx, dy) > 5) this.moved = true;
        if (!this.moved) return;
        this.cam.x = this.dragStart.cx - dx / this.cam.zoom;
        this.cam.y = this.dragStart.cy - dy / this.cam.zoom;
        this._moveCamera();
      }
    });

    const endPtr = (e) => {
      // 한 손가락으로 눌렀다 그대로 뗀 경우만 탭으로 친다 (드래그·핀치 줌은 탭이 아니다)
      const isTap = e.type !== 'pointercancel' && !this.moved && this.pointers.size === 1 && !!this.tapTarget;
      const tapped = this.tapTarget;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchStart = null;
      if (this.pointers.size === 0) {
        this.dragStart = null;
        this.tapTarget = null;
        svg.classList.remove('dragging');
        if (isTap) this._handleTap(tapped, e);
      }
    };
    svg.addEventListener('pointerup', endPtr);
    svg.addEventListener('pointercancel', endPtr);

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      // 트랙패드: 두 손가락 끌기는 이동, 핀치(ctrl+wheel)는 확대. 마우스 휠은 확대
      const pinch = e.ctrlKey || e.metaKey;
      if (!pinch && e.deltaX !== 0 && e.deltaMode === 0) {
        this.cam.x += (e.deltaX + e.deltaY) / this.cam.zoom;
        this._moveCamera();
        return;
      }
      // 화면 좌표는 지도 화면(컨테이너) 기준이다. 그림이 통째로 확대·옮겨져 있는 중에도 목표 카메라와 맞아떨어진다
      const rect = this.container.getBoundingClientRect();
      this._zoomBy(pinch ? 1 + Math.max(-0.4, Math.min(0.4, -e.deltaY * 0.9)) : e.deltaY > 0 ? 0.86 : 1.17,
        { x: e.clientX - rect.left, y: e.clientY - rect.top });
    }, { passive: false });

    // 컨텍스트 메뉴(길게 누르기)로 지도 조작이 끊기지 않게 한다
    svg.addEventListener('contextmenu', (e) => e.preventDefault());

    // 이름표를 눌러도 도시를 선택한다
    this.elLabels.addEventListener('click', (e) => {
      const el = /** @type {Element} */ (e.target).closest('[data-city]');
      const cid = el?.getAttribute('data-city');
      if (cid && !this._fieldModeActive()) this.onSelectCity(cid);
    });

    // 작은 전도: 누르거나 끄는 동안 그곳을 화면 가운데로 옮긴다 (확대율은 그대로)
    if (this.mm && this.mmSvg) {
      const mm = this.mm;
      let pressed = false;
      const moveTo = (/** @type {PointerEvent} */ e) => {
        const svg = this.mmSvg;
        const ctm = svg?.getScreenCTM();
        if (!svg || !ctm) return;
        const pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const q = pt.matrixTransform(ctm.inverse());
        this.cam.x = clamp(q.x, 0, MAP_W);
        this.cam.y = clamp(q.y, 0, MAP_H);
        this._moveCamera();
      };
      mm.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        pressed = true;
        try { mm.setPointerCapture(e.pointerId); } catch (err) { /* 이미 뗀 손가락이면 잡을 것이 없다 */ }
        moveTo(e);
      });
      mm.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => { if (pressed) moveTo(e); });
      const up = () => { pressed = false; };
      mm.addEventListener('pointerup', up);
      mm.addEventListener('pointercancel', up);
    }

    this.container.querySelector('.map-controls').addEventListener('click', (e) => {
      const btn = /** @type {Element} */ (e.target).closest('button[data-zoom]');
      if (!btn) return;
      const mode = btn.getAttribute('data-zoom');
      if (mode === 'in') this._zoomBy(1.3, { x: this.viewW / 2, y: this.viewH / 2 });
      else if (mode === 'out') this._zoomBy(1 / 1.3, { x: this.viewW / 2, y: this.viewH / 2 });
      else if (mode === 'all') {
        this.cam = { x: MAP_W / 2, y: MAP_H / 2, zoom: this.minZoom() };
        this._applyCamera();
      } else if (mode === 'home') {
        const cap = this.state && FACTIONS[this.state.player]?.capital;
        const home = (cap && this.state.cities[cap]?.owner === this.state.player)
          ? cap
          : this.state && Object.values(this.state.cities).find((c) => c.owner === this.state.player)?.id;
        if (home) this.centerOn(home, this.homeZoom());
      }
    });
  }

  /** 지도를 탭(클릭)했다: 두 번 탭이면 확대하고, 눌린 요소는 표적 → 길목 → 부대 → 도시 순으로 처리한다 */
  _handleTap(rawTarget, e) {
    const target = /** @type {Element} */ (rawTarget);
    if (!(target instanceof Element) || !this.svg.contains(target)) return;

    // 두 번 탭: 그 지점을 중심으로 확대(다시 두 번 탭하면 원래대로)
    const rect = this.container.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const now = performance.now();
    if (this.lastTap && now - this.lastTap.t < 320 && Math.hypot(this.lastTap.x - px, this.lastTap.y - py) < 28) {
      this.lastTap = null;
      // 홈 배율보다 들어가 있으면 원래대로, 아니면 두 배 남짓 더 들어간다
      const home = this.homeZoom();
      const targetZoom = this.cam.zoom > home * 1.9 ? home : Math.min(MAX_ZOOM, Math.max(this.cam.zoom, home) * 2.2);
      this._zoomTo(targetZoom, { x: px, y: py });
      return;
    }
    this.lastTap = { t: now, x: px, y: py };

    // 1) 공격·일기토·책략 표적으로 표시된 적 부대 (모드를 골랐을 때만 표시된다)
    const tgtArmy = target.closest('[data-target-army]');
    if (tgtArmy) {
      const aid = tgtArmy.getAttribute('data-target-army');
      if (aid) { this.onTargetArmy(aid); return; }
    }

    // 2) 공성 표적으로 표시된 적 성
    const tgtCity = target.closest('[data-target-city]');
    if (tgtCity) {
      const cid = tgtCity.getAttribute('data-target-city');
      if (cid) { this.onTargetCity(cid); return; }
    }

    // 3) 이동 가능한 길목
    const wpEl = target.closest('[data-move-node]');
    if (wpEl) {
      const nid = wpEl.getAttribute('data-move-node');
      if (nid) { this.onSelectNode(nid); return; }
    }

    // 4) 지도 위 야전 부대 (선택·정보 보기)
    const armyEl = target.closest('[data-army]');
    if (armyEl) {
      const aid = armyEl.getAttribute('data-army');
      if (aid) { this.onSelectArmy(aid); return; }
    }

    // 5) 도시 (선택·정보 보기)
    const cityEl = target.closest('[data-city]');
    if (cityEl) {
      const cid = cityEl.getAttribute('data-city');
      if (cid) this.onSelectCity(cid);
    }
  }

  _fieldModeActive() {
    return !!(this.state && this.state.settings?.onMapBattle);
  }

  _resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    this.viewW = w;
    this.viewH = h;
    this.bleed = { x: Math.round(w * BLEED), y: Math.round(h * BLEED) };
    this.container.style.setProperty('--map-bleed-x', `${this.bleed.x}px`);
    this.container.style.setProperty('--map-bleed-y', `${this.bleed.y}px`);
    this._measureMinimap();
    this._applyCamera();
  }

  /** 지도 전체가 통째로 보이는 최소 확대율. 바다 그림보다 화면이 커지지 않도록 넓은 화면에서는 올린다 */
  minZoom() {
    return Math.max(MIN_ZOOM, this.viewW / 2522, this.viewH / 2946);
  }

  /**
   * 처음 지도를 열 때의 확대율. 옛 사람들은 나라 전체를 한눈에 보지 않았다.
   * 내 성을 가운데 두고 이웃 성 정도까지 보이는 넓이(가로 420·세로 360 지도 단위)로 시작한다.
   */
  homeZoom() {
    return clamp(Math.min(this.viewW / 420, this.viewH / 360), 1.6, 3.4);
  }

  _clampCam() {
    const hw = this.viewW / (2 * this.cam.zoom);
    const hh = this.viewH / (2 * this.cam.zoom);
    // 바다 그림이 화면을 다 덮도록: 그림보다 화면이 크면 지도 중앙에 고정한다
    const loX = -MARGIN + hw;
    const hiX = MAP_W + MARGIN - hw;
    const loY = -MARGIN + hh;
    const hiY = MAP_H + MARGIN - hh;
    this.cam.x = loX <= hiX ? clamp(this.cam.x, loX, hiX) : MAP_W / 2;
    this.cam.y = loY <= hiY ? clamp(this.cam.y, loY, hiY) : MAP_H / 2;
    this.cam.zoom = clamp(this.cam.zoom, this.minZoom(), MAX_ZOOM);
  }

  /**
   * 카메라를 실제로 그린다(무겁다: 그림 전체·종이 결·이름표·단계별 상세를 다시 그린다).
   * 조작 중에는 부르지 않고 _moveCamera로 이미 그린 그림을 옮겨 보이다가, 조작이 멈춘 뒤 여기서 한 번에 그린다.
   * @param {{ labels?: boolean }} [opts] labels: false면 이름표를 다시 놓지 않는다 (조작 중 이름표는 숨겨져 있으니)
   */
  _applyCamera({ labels = true } = {}) {
    if (this.viewW < 2) return;
    if (this._settleTimer) {
      clearTimeout(this._settleTimer);
      this._settleTimer = null;
    }
    this._clampCam();
    const z = this.cam.zoom;
    const w = this.viewW / z;
    const h = this.viewH / z;
    // 화면 가장자리 밖(bleed)까지 같이 그린다
    const bx = this.bleed.x / z;
    const by = this.bleed.y / z;
    this.svg.setAttribute('viewBox', `${(this.cam.x - w / 2 - bx).toFixed(2)} ${(this.cam.y - h / 2 - by).toFixed(2)} ${(w + bx * 2).toFixed(2)} ${(h + by * 2).toFixed(2)}`);
    this.rcam = { x: this.cam.x, y: this.cam.y, zoom: z };
    this._setTransform(null);
    this.container.classList.remove('zooming');

    // 확대 단계: 0 멀리 · 1 산 · 2 산+숲 · 3 선택 성 상세 카드
    const lod = z < 0.9 ? 0 : z < 1.5 ? 1 : z < 2.3 ? 2 : 3;
    if (lod !== this.lod) {
      this.lod = lod;
      this.container.dataset.lod = String(lod);
    }
    this.gSeaLabels.setAttribute('opacity', clamp(1 - (z - 1.3) / 1.1, 0, 0.95).toFixed(2));
    this.svg.querySelector('[data-role="routes-land"]')?.setAttribute('opacity', clamp(1 - (z - 2.2) / 1.3, 0, 1).toFixed(2));
    this.svg.querySelector('[data-role="routes-sea"]')?.setAttribute('opacity', clamp(1 - (z - 3.2) / 1.8, 0, 1).toFixed(2));
    // 종이 결의 육지 마스크를 지도 위치에 맞춘다
    const ox = this.viewW / 2 - this.cam.x * z;
    const oy = this.viewH / 2 - this.cam.y * z;
    const size = `${(MAP_W * z).toFixed(1)}px ${(MAP_H * z).toFixed(1)}px`;
    const pos = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
    this.elGrain.style.maskSize = size;
    this.elGrain.style.webkitMaskSize = size;
    this.elGrain.style.maskPosition = pos;
    this.elGrain.style.webkitMaskPosition = pos;
    this.elGrain.style.backgroundPosition = pos;
    this._updateMinimap(w, h);
    if (labels) this._labelsDirty = false;
    else this._labelsDirty = true; // 이름표는 옛자리에 있다. 조작이 멈춘 뒤 반드시 다시 놓아야 한다
    if (labels) this._placeLabels();
  }

  /**
   * 카메라 목표를 옮기고 화면에 보여 준다(가볍다). 이미 그린 그림을 통째로 확대·이동하는 것으로 따라오게 하고,
   * 조작이 멈춘 뒤에야 실제 자리에 다시 그린다. 다시 그리기 전까지 이름표는 잠시 숨긴다.
   * @param {{ animate?: number }} [opts] animate: 부드럽게 따라오는 시간(ms). 0이면 곧바로 (손가락·끌기)
   */
  _moveCamera({ animate = 0 } = {}) {
    if (this.viewW < 2) return;
    this._clampCam();
    const r = this.rcam;
    const c = this.cam;
    const k = r ? c.zoom / r.zoom : 1;
    // 그려진 그림 위의 점이 목표 화면에서 (tx, ty)만큼 옮겨진 뒤 k배만큼 커진 자리에 오도록 한다
    const tx = r ? (this.viewW / 2 - c.x * c.zoom) - k * (this.viewW / 2 - r.x * r.zoom) : 0;
    const ty = r ? (this.viewH / 2 - c.y * c.zoom) - k * (this.viewH / 2 - r.y * r.zoom) : 0;
    const { x: bx, y: by } = this.bleed;
    // 옮긴 그림이 화면을 다 덮고 너무 많이 늘어나지도 않으면 통째로 옮긴다(두 배 반까지는 잠시 흐려도 그냥 미끄러뜨리는 편이 낫다).
    // 아니면(가장자리가 드러난다 · 그보다 많이 늘어난다) 바로 다시 그린다
    const covered = !!r && k >= 0.5 && k <= 2.5
      && tx - k * bx <= 0.5 && tx + k * (this.viewW + bx) >= this.viewW - 0.5
      && ty - k * by <= 0.5 && ty + k * (this.viewH + by) >= this.viewH - 0.5;
    if (covered) {
      if (Math.abs(tx) > 0.02 || Math.abs(ty) > 0.02 || Math.abs(k - 1) > 1e-4) this._setTransform({ tx, ty, k }, animate);
    } else {
      this._applyCamera({ labels: false });
    }
    this.container.classList.add('zooming');
    if (this._settleTimer) clearTimeout(this._settleTimer);
    this._settleTimer = setTimeout(() => {
      this._settleTimer = null;
      const now = this.rcam;
      const settled = now && now.x === this.cam.x && now.y === this.cam.y && now.zoom === this.cam.zoom && !this._labelsDirty;
      if (settled) this.container.classList.remove('zooming');
      else this._applyCamera();
    }, animate + 170);
    this._updateMinimap(this.viewW / c.zoom, this.viewH / c.zoom);
  }

  /** 그려진 그림을 통째로 확대·옮긴다. t가 null이면 원위치(전환 없이 바로). animate(ms) 동안 부드럽게 따라온다 */
  _setTransform(t, animate = 0) {
    const el = this.canvas;
    if (!el) return;
    el.style.transitionDuration = `${animate}ms`;
    el.style.transform = t ? `translate(${t.tx.toFixed(2)}px, ${t.ty.toFixed(2)}px) scale(${t.k.toFixed(5)})` : 'none';
  }

  /** 작은 전도: 지금 화면이 전도 위 어디인지. 지도 전체가 다 보이면 전도를 감춘다 */
  _updateMinimap(w, h) {
    if (!this.mm || !this.mmView) return;
    mmWhole(this.mm, w >= MAP_W * 0.92 && h >= MAP_H * 0.92);
    this.mmView.setAttribute('x', (this.cam.x - w / 2).toFixed(0));
    this.mmView.setAttribute('y', (this.cam.y - h / 2).toFixed(0));
    this.mmView.setAttribute('width', w.toFixed(0));
    this.mmView.setAttribute('height', h.toFixed(0));
  }

  /** 작은 전도가 차지하는 자리를 잰다. 자리는 화면 크기가 바뀔 때만 달라지므로 이름표를 놓을 때마다 재지 않는다 */
  _measureMinimap() {
    const mm = this.mm;
    const b = mm?.getBoundingClientRect();
    if (!mm || !b || b.width < 2) {
      this.mmRect = null;
      return;
    }
    const base = this.container.getBoundingClientRect();
    this.mmRect = { l: b.left - base.left, r: b.right - base.left, t: b.top - base.top, b: b.bottom - base.top };
  }

  /** 이름표를 놓지 않을 자리: 화면 오른쪽 아래의 작은 전도. 지도 화면 기준 좌표, 전도가 없거나 숨겨져 있으면 null */
  _minimapRect() {
    return this.mm && !this.mm.classList.contains('whole') ? this.mmRect : null;  }

  /**
   * 이름표·상세 카드는 화면 크기를 유지한 채 지도 위치에만 붙어 다닌다.
   * 서로 겹치는 이름표는 중요한 것(선택·수도·아군)부터 보이고 나머지는 숨긴다. 확대하면 자리가 생겨 다시 나타난다.
   * 작은 전도와 상세 카드 밑에 가려질 이름표도 숨긴다 (반쯤 가린 이름표는 없느니만 못하다).
   */
  _placeLabels() {
    const z = this.cam.zoom;
    const ox = this.viewW / 2 - this.cam.x * z;
    const oy = this.viewH / 2 - this.cam.y * z;
    const order = [...this.labelEls].sort((a, b) => b.pri - a.pri || a.y - b.y);
    const mm = this._minimapRect();
    const placed = mm ? [mm] : [];
    const hits = (r) => placed.some((p) => !(r.r < p.l || r.l > p.r || r.b < p.t || r.t > p.b));
    for (const l of order) {
      const sx = ox + l.x * z;
      const sy = oy + l.y * z;
      // 도시 위치가 화면 안에 있을 때만 이름표를 단다 (화면 밖 도시의 이름표를 가장자리로 밀면 다른 도시 것처럼 보인다)
      let show = z >= l.min && sx >= -4 && sx <= this.viewW + 4 && sy >= -4 && sy <= this.viewH + 4;
      let left = sx - l.w / 2;
      let top = sy;
      if (show && l.card) {
        // 상세 카드는 성 오른쪽에 둔다. 화면 오른쪽으로 삐져나가면 성 왼쪽에, 전도를 덮으면 전도 바로 위나 반대편에 둔다
        const flip = sx + 14 + l.w > this.viewW - 8;
        const row = clamp(sy, 8, Math.max(8, this.viewH - l.h - 8));
        const up = mm ? Math.max(8, mm.t - l.h - 8) : row;
        const right = [[sx + 14, row], [sx + 14, up]];
        const leftSpots = [[sx - l.spr * z - 14 - l.w, row], [sx - l.spr * z - 14 - l.w, up]];
        const spots = flip ? [...leftSpots, ...right] : [...right, ...leftSpots];
        const over = (x, y) => x < 8 || y < 8 || !!(mm && x < mm.r && x + l.w > mm.l && y < mm.b && y + l.h > mm.t);
        [left, top] = spots.find(([x, y]) => !over(x, y)) || spots[0];
        l.flip = flip;
      }
      if (show && !l.card) {
        const pad = 2;
        const w = l.short && this.lod <= 1 ? l.wShort : l.w;
        // 화면 가장자리에 걸리면 안쪽으로 밀고, 아래가 잘리면 도시 위로 올린다
        const cx = clamp(sx, w / 2 + 8, Math.max(w / 2 + 8, this.viewW - w / 2 - 8));
        const cy = top + l.h + 6 > this.viewH - 8 ? top - l.h - 8 : top;
        const rect = { l: cx - w / 2 - pad, r: cx + w / 2 + pad, t: cy - pad, b: cy + l.h + pad };
        l.dx = cx - sx;
        l.dy = cy - top;
        if (hits(rect)) show = false;
        else placed.push(rect);
      }
      // 카드는 다른 이름표보다 먼저(중요도 순) 놓이므로 그 자리를 막아 두면 뒤의 이름표들이 카드를 덮지 않는다
      if (show && l.card) placed.push({ l: left, r: left + l.w, t: top, b: top + l.h });
      if (show !== l.shown) {
        l.shown = show;
        l.el.style.display = show ? '' : 'none';
      }
      if (!show) continue;
      if (l.card) {
        l.el.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0)`;
      } else {
        l.el.style.transform = `translate(-50%,0) translate3d(${(sx + l.dx).toFixed(1)}px,${(sy + l.dy).toFixed(1)}px,0)`;
      }
    }
  }

  _collectLabels() {
    this.labelEls = Array.from(this.elLabels.querySelectorAll('[data-ax]'), (node) => {
      const el = /** @type {HTMLElement} */ (node);
      el.style.display = '';
      const card = el.dataset.anchor === 'tl';
      const troops = /** @type {HTMLElement|null} */ (el.querySelector('.ml-troops'));
      const w = el.offsetWidth || (card ? 220 : 80);
      return {
        el,
        x: Number(el.dataset.ax),
        y: Number(el.dataset.ay),
        pri: Number(el.dataset.pri || 1),
        min: Number(el.dataset.min || 0),
        card,
        // 멀리서는 다른 세력 도시는 이름만 보인다(CSS가 병력 수치를 감춘다)
        short: !!troops && !card && !el.classList.contains('mine') && !el.classList.contains('sel'),
        w,
        wShort: troops ? w - troops.offsetWidth - 6 : w,
        h: el.offsetHeight || (card ? 190 : 22),
        spr: Number(el.dataset.spr || 0), // 상세 카드: 고리 위치에서 성 왼쪽 가장자리까지의 거리 (지도 단위)
        dx: 0, // 화면 가장자리로부터 밀어낸 양
        dy: 0,
        shown: null,
      };
    });
    this._placeLabels();
  }

  _pinchInfo() {
    const rect = this.container.getBoundingClientRect();
    const pts = [...this.pointers.values()];
    const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
    return {
      mid,
      dist: Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
      zoom: this.cam.zoom,
      world: this._toWorld(mid),
    };
  }

  _toWorld(p) {
    return { x: this.cam.x + (p.x - this.viewW / 2) / this.cam.zoom, y: this.cam.y + (p.y - this.viewH / 2) / this.cam.zoom };
  }

  /** 화면 위의 한 점에 박힌 지도 위치가 그대로 있도록 확대율을 바꾼다 (그림이 부드럽게 따라온다) */
  _zoomTo(zoom, anchor = { x: this.viewW / 2, y: this.viewH / 2 }, animate = ZOOM_MS) {
    const w = this._toWorld(anchor);
    this.cam.zoom = clamp(zoom, this.minZoom(), MAX_ZOOM);
    this.cam.x = w.x - (anchor.x - this.viewW / 2) / this.cam.zoom;
    this.cam.y = w.y - (anchor.y - this.viewH / 2) / this.cam.zoom;
    this._moveCamera({ animate });
  }

  _zoomBy(factor, anchor) {
    this._zoomTo(this.cam.zoom * factor, anchor);
  }

  centerOn(cityId, zoom) {
    const c = CITIES[cityId];
    if (!c) return;
    this.cam.x = c.x;
    this.cam.y = c.y;
    if (zoom != null) this.cam.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    this._applyCamera();
  }

  centerOnNode(nodeId, zoom) {
    const n = MAP_GRAPH.nodes[nodeId];
    if (!n) return;
    this.cam.x = n.x;
    this.cam.y = n.y;
    if (zoom != null) this.cam.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    this._applyCamera();
  }

  /** 지도 위 타격·공성·점령 플로팅 연출 (화면 크기 일정) */
  flashFx(nodeId, text, color = '#ff8b7b') {
    const n = MAP_GRAPH.nodes[nodeId];
    if (!n) return;
    const k = 1 / this.cam.zoom;
    const fx = { id: ++this.fxSeq, x: n.x, y: n.y, text, color, k };
    this.fxList.push(fx);
    this._renderFx();
    setTimeout(() => {
      this.fxList = this.fxList.filter((f) => f.id !== fx.id);
      this._renderFx();
    }, 1500);
  }

  _renderFx() {
    this.gFx.innerHTML = this.fxList.map((f) => `
      <g transform="translate(${f.x.toFixed(1)},${f.y.toFixed(1)})">
        <g class="map-fx-pop" style="--fx-k:${f.k.toFixed(3)}">
          <text y="${(-34 * f.k).toFixed(1)}" text-anchor="middle" font-size="${(13 * f.k).toFixed(2)}" font-weight="900" fill="${f.color}" stroke="#080a0f" stroke-width="${(3.2 * f.k).toFixed(2)}" paint-order="stroke">${esc(f.text)}</text>
          <circle cy="${(-30 * f.k).toFixed(1)}" r="${(19 * f.k).toFixed(1)}" fill="${f.color}" opacity="0.22"/>
        </g>
      </g>`).join('');
  }

  /** 도시 이름표 (한 줄, 화면 크기 일정). 상세 수치는 가까이 확대했을 때의 상세 카드에 남긴다. 정찰하지 못한 남의 성은 병력을 "미상"으로 적는다 */
  _labelHtml(state, id, selectedCity) {
    const c = state.cities[id];
    const def = CITIES[id].def;
    const f = FACTIONS[c.owner] || FACTIONS.neutral;
    const k = cityIntel(state, id);
    const isSel = id === selectedCity && !this.selectedArmyId;
    const isMine = c.owner === state.player;
    const isCap = FACTIONS[c.owner]?.capital === id;
    const idleCnt = isMine ? idleOfficers(state, id).length : 0;
    const danger = isMine && enemyNeighbors(state, id).length > 0;
    const kind = spriteKind(state, id);
    const size = spriteSize(id, kind);
    const pri = isSel ? 5 : isCap ? 4 : isMine ? 3 : (def.port || (def.scale || 1) >= 1.05) ? 2 : 1;
    const cls = ['map-label', isSel ? 'sel' : '', isMine ? 'mine' : '', danger ? 'danger' : ''].filter(Boolean).join(' ');
    const unknown = k.intel === 'unknown';
    const title = unknown
      ? `${f.name} · ${KIND_LABEL[kind]} · 정찰되지 않은 성 — 밀정을 보내 살피십시오`
      : `${f.name} · ${KIND_LABEL[kind]} · 병력 ${fmtMan(k.troops)} · 방어 ${k.defense} · 식량 ${fmtMan(k.food)}${k.intel === 'report' ? ` (${k.age === 0 ? '이번 달' : `${k.age}개월 전`} 밀정 보고)` : ''}`;
    return `<div class="${cls}" data-city="${id}" data-ax="${CITIES[id].x.toFixed(1)}" data-ay="${(CITIES[id].y + size * 0.36).toFixed(1)}" data-pri="${pri}" title="${esc(title)}">
      <div class="ml-plate"><i class="ml-dot" style="background:${f.color}"></i><span class="ml-name">${esc(def.name)}</span><span class="ml-troops${unknown ? ' unknown' : ''}">${unknown ? '미상' : fmtMan(k.troops)}</span>${idleCnt ? `<b class="ml-idle">${idleCnt}</b>` : ''}</div>
    </div>`;
  }

  /**
   * 선택한 도시의 상세 카드: 주둔 장수와 편성할 수 있는 병과 미니어처 (가까이 확대했을 때만).
   * 남의 성은 밀정 보고가 있어야 숫자·장수가 나오고, 없으면 "알 수 없음"만 적는다
   */
  _cardHtml(state, id) {
    const def = CITIES[id].def;
    const f = FACTIONS[state.cities[id].owner] || FACTIONS.neutral;
    const kind = spriteKind(state, id);
    const size = spriteSize(id, kind);
    const k = cityIntel(state, id);
    const attrs = `data-ax="${(CITIES[id].x + size * 0.55).toFixed(1)}" data-ay="${(CITIES[id].y - size * 0.62).toFixed(1)}" data-spr="${(size * 1.05).toFixed(1)}" data-anchor="tl" data-pri="5" data-min="2.3"`;
    const head = `<div class="mcc-head"><i style="background:${f.color}"></i>${esc(def.name)} <span>${esc(f.name)} · ${KIND_LABEL[kind]}</span></div>`;
    if (k.intel === 'unknown') {
      return `<div class="map-city-card unknown" ${attrs}>
        ${head}
        <div class="mcc-unknown">다른 나라의 성이라 안의 사정은 알 수 없습니다.<br/><b>계략 → 밀정</b>을 보내 살피십시오.</div>
      </div>`;
    }
    const officers = intelOfficers(state, k);
    const types = garrisonTypes(state, id, officers);
    const stamp = k.intel === 'report' ? `<div class="mcc-stamp">밀정 보고 · ${k.age === 0 ? '이번 달' : `${k.age}개월 전`}</div>` : '';
    return `<div class="map-city-card" ${attrs}>
      ${head}
      <div class="mcc-stats">
        <span>병력 <b>${fmtMan(k.troops)}</b></span><span>방어 <b>${k.defense}</b></span>
        <span>식량 <b>${fmtMan(k.food)}</b></span><span>사기 <b>${k.morale}</b></span>
      </div>
      ${stamp}
      ${types.length ? `<div class="mcc-units">${types.map((t) => `
        <figure><img src="${unitArt(t)}" alt="${esc(TROOP_TYPES[t].name)}" loading="lazy"/><figcaption>${esc(TROOP_TYPES[t].name)}</figcaption></figure>`).join('')}</div>` : ''}
      <div class="mcc-officers">${officers.map((o) => `<img src="${portraitImageFor(state, o)}" alt="${esc(o.name)}" title="${esc(o.name)}" loading="lazy"/>`).join('') || '<span class="muted">주둔 장수 없음</span>'}</div>
    </div>`;
  }

  /** 지리 이름 (섬·산): 화면 크기 일정, 확대 단계에 따라 나타난다 */
  _geoLabelsHtml() {
    const isl = ISLAND_LABELS.map((island) => {
      const { x, y } = project(island.lon, island.lat);
      const dokdo = island.name === '독도';
      const ulleung = island.name === '울릉도';
      const ax = dokdo ? x + 13 : x;
      const ay = dokdo ? y : ulleung ? y - 15 : y + 11;
      return `<span class="map-geo-label${dokdo ? ' dokdo' : ''}" data-ax="${ax.toFixed(1)}" data-ay="${ay.toFixed(1)}" data-pri="3" data-min="${dokdo ? 0.55 : 0.75}">${dokdo ? '독도(獨島)' : esc(island.name)}</span>`;
    }).join('');
    const mtn = MOUNTAINS.map((m) => {
      const { x, y } = project(m.lon, m.lat);
      return `<span class="map-geo-label mtn" data-ax="${x.toFixed(1)}" data-ay="${(y + 30).toFixed(1)}" data-pri="3" data-min="1.5">${esc(m.name)}</span>`;
    }).join('');
    return isl + mtn;
  }

  /** 작은 정거장의 이름표: 종류만 적는다. 많이 확대했을 때 도시 이름표에 걸리지 않는 자리에만 보인다 */
  _villageLabelsHtml() {
    return SETTLEMENTS.map((v) => {
      const k = KIND_INFO[v.kind];
      return `<span class="map-geo-label village" data-ax="${v.x.toFixed(1)}" data-ay="${(v.y + k.size * 0.42).toFixed(1)}" data-pri="0" data-min="2.6">${esc(k.name)}</span>`;
    }).join('');
  }

  /** 도시 미니어처 */
  _citiesSvg(state, selectedCity, targetCityIds) {
    const activeBattleCities = new Set((state.pending.battles || []).filter((b) => b.phase === 'active').map((b) => b.to));
    // 선택한 성이 다른 성에 가려지지 않도록 마지막에 그린다
    const order = CITY_IDS.filter((id) => id !== selectedCity);
    if (CITIES[selectedCity]) order.push(selectedCity);
    return order.map((id) => {
      const c = state.cities[id];
      const info = CITIES[id];
      const f = FACTIONS[c.owner] || FACTIONS.neutral;
      const isSel = id === selectedCity && !this.selectedArmyId;
      const kind = spriteKind(state, id);
      const size = spriteSize(id, kind);
      const isTarget = targetCityIds.has(id);
      const dataAttr = isTarget ? `data-target-city="${id}"` : `data-city="${id}"`;
      const ringY = (-size * 0.06).toFixed(1);
      const selRing = isSel ? `<circle cy="${ringY}" r="${(size * 0.62).toFixed(1)}" class="map-sel-ring"/>` : '';
      const battleRing = activeBattleCities.has(id)
        ? `<circle cy="${ringY}" r="${(size * 0.66).toFixed(1)}" fill="none" stroke="#ff5c4d" stroke-width="2.4"/>` : '';
      const targetRing = isTarget
        ? `<g>
             <circle cy="${ringY}" r="${(size * 0.7).toFixed(1)}" fill="rgba(227,101,91,0.18)" stroke="#ff6355" stroke-width="2.2" stroke-dasharray="5 3"/>
             <text y="${(-size * 0.78).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="900" fill="#ff8f85" stroke="#080a0f" stroke-width="2.8" paint-order="stroke">⚔ ${this.fieldMode === 'attack' ? '공격' : '공성'}</text>
           </g>` : '';
      return `<g ${dataAttr} transform="translate(${info.x.toFixed(1)},${info.y.toFixed(1)})" style="cursor:pointer">
        <ellipse cx="2" cy="${(size * 0.33).toFixed(1)}" rx="${(size * 0.42).toFixed(1)}" ry="${(size * 0.12).toFixed(1)}" fill="url(#map-shadow)"/>
        <ellipse cy="${(size * 0.34).toFixed(1)}" rx="${(size * 0.64).toFixed(1)}" ry="${(size * 0.25).toFixed(1)}" fill="url(#own-${c.owner})"/>
        <ellipse cy="${(size * 0.36).toFixed(1)}" rx="${(size * 0.47).toFixed(1)}" ry="${(size * 0.135).toFixed(1)}" fill="none" stroke="${f.color}" stroke-width="1" opacity="0.6" vector-effect="non-scaling-stroke"/>
        ${battleRing}${targetRing}${selRing}
        <image href="${cityArt(c.owner, kind)}" x="${(-size / 2).toFixed(1)}" y="${(-size * 0.58).toFixed(1)}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet"/>
        <circle r="${(size * 0.5).toFixed(1)}" fill="transparent"/>
      </g>`;
    }).join('');
  }

  /**
   * @param {any} state
   * @param {string|null} selectedCity
   * @param {{selectedArmyId?:string|null, fieldMode?:string|null}} [fieldUi]
   */
  render(state, selectedCity, fieldUi = {}) {
    this.state = state;
    this.selectedCity = selectedCity;
    this.selectedArmyId = fieldUi.selectedArmyId || null;
    this.fieldMode = fieldUi.fieldMode || null;
    const onMap = this._fieldModeActive();
    const armies = onMap ? Object.values(state.armies || {}) : [];

    // 범례 (생존 세력별 도시 수)
    this.elLegend.innerHTML = FACTION_IDS.map((fid) => {
      const f = FACTIONS[fid];
      const cnt = Object.values(state.cities).filter((c) => c.owner === fid).length;
      if (!cnt) return '';
      const aCnt = armies.filter((a) => a.faction === fid).length;
      return `<span class="legend-chip"><span class="faction-dot" style="background:${f.color}"></span>${esc(f.name)} ${cnt}${aCnt ? ` · 군${aCnt}` : ''}</span>`;
    }).join('');

    // 보로노이 영토 채색 + 국경선
    const ownerOf = (id) => state.cities[id]?.owner || 'neutral';
    const fills = TERRITORY_CELLS.map((cell) => ({ cell, owner: ownerOf(cell.id), f: FACTIONS[ownerOf(cell.id)] || FACTIONS.neutral }));
    let glow = '';
    let borders = '';
    for (let i = 0; i < fills.length; i++) {
      for (let j = i + 1; j < fills.length; j++) {
        if (fills[i].owner === fills[j].owner) continue;
        const a = fills[i].cell;
        const b = fills[j].cell;
        if (!cellsTouch(a, b)) continue;
        const seg = sharedBorder(a, b);
        if (!seg) continue;
        glow += `<path d="${seg}"/>`;
        borders += `<path d="${seg}"/>`;
      }
    }
    this.gTerr.innerHTML = fills.map(({ cell, owner, f }) =>
      `<path d="${cell.d}" fill="${f.color}" opacity="${owner === 'neutral' ? 0.1 : 0.26}"/>`
    ).join('')
      // 빛 번짐은 흐림 필터 대신 겹친 획으로 그린다. 필터는 지도를 다시 그릴 때마다 따로 계산해서 확대·이동을 느리게 한다
      + (glow ? `<g fill="none" stroke="#f3dba0" stroke-linecap="round" stroke-linejoin="round">
          <g stroke-width="15" stroke-opacity="0.07">${glow}</g>
          <g stroke-width="9" stroke-opacity="0.13">${glow}</g>
          <g stroke-width="4" stroke-opacity="0.26">${glow}</g>
        </g>` : '')
      + (borders ? `<g fill="none" stroke-linecap="round">
          <g stroke="rgba(6,9,14,0.62)" stroke-width="3.4" vector-effect="non-scaling-stroke">${borders}</g>
          <g stroke="rgba(243,219,160,0.86)" stroke-width="1.3" stroke-dasharray="7 5" vector-effect="non-scaling-stroke">${borders}</g>
        </g>` : '');

    // 독도 (우산국 영유 세력 색)
    const dokdoCol = (FACTIONS[state.cities.usan?.owner] || FACTIONS.silla).color;
    this.gDokdoDot.setAttribute('fill', dokdoCol);

    // 육로 & 해로 (선택한 성과 이어진 길은 밝게). 가까이서는 성과 지형이 보이도록 서서히 지운다
    const selAdj = new Set(selectedCity ? CITIES[selectedCity].adjacent : []);
    const selSea = new Set(selectedCity ? CITIES[selectedCity].sea : []);
    const landLines = ROUTES.map(([a, b]) => {
      const pa = CITIES[a];
      const pb = CITIES[b];
      const hi = selectedCity && ((a === selectedCity && selAdj.has(b)) || (b === selectedCity && selAdj.has(a)));
      return `<line x1="${pa.x.toFixed(1)}" y1="${pa.y.toFixed(1)}" x2="${pb.x.toFixed(1)}" y2="${pb.y.toFixed(1)}"
        stroke="${hi ? '#f3dba0' : 'rgba(232,205,142,0.7)'}" stroke-width="${hi ? 2.2 : 1.7}" stroke-linecap="round" stroke-dasharray="0.1 5.2" opacity="${hi ? 0.98 : 0.55}"/>`;
    }).join('');
    const seaLines = SEA_ROUTES.map(([a, b]) => {
      const pa = CITIES[a];
      const pb = CITIES[b];
      const hi = selectedCity && ((a === selectedCity && selSea.has(b)) || (b === selectedCity && selSea.has(a)));
      const mx = (pa.x + pb.x) / 2;
      const my = (pa.y + pb.y) / 2 + 16;
      return `<path d="M${pa.x.toFixed(1)},${pa.y.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${pb.x.toFixed(1)},${pb.y.toFixed(1)}"
        fill="none" stroke="${hi ? '#6fd0e2' : 'rgba(96,180,205,0.62)'}" stroke-width="${hi ? 1.8 : 1.3}" stroke-dasharray="5 5" opacity="${hi ? 0.95 : 0.6}" vector-effect="non-scaling-stroke"/>`;
    }).join('');
    this.gRoutes.innerHTML = `<g data-role="routes-land">${landLines}</g><g data-role="routes-sea">${seaLines}</g>`;

    // 야전 부대 레이어 (원맵 직접 전투 설정을 켠 진행본만)
    let targetCityIds = new Set();
    if (onMap) {
      const layers = renderFieldLayers(state, { selectedArmyId: this.selectedArmyId, fieldMode: this.fieldMode });
      this.gWaypoints.innerHTML = layers.waypoints;
      this.gArmies.innerHTML = layers.armies;
      targetCityIds = layers.targetCityIds;
    } else {
      this.gWaypoints.innerHTML = '';
      this.gArmies.innerHTML = '';
    }

    this.gCities.innerHTML = this._citiesSvg(state, selectedCity, targetCityIds);

    // 작은 전도 위의 성: 세력 색 점. 수도는 크게, 고른 성은 고리
    if (this.mmCities) {
      this.mmCities.innerHTML = CITY_IDS.map((id) => {
        const f = FACTIONS[state.cities[id].owner] || FACTIONS.neutral;
        const cap = FACTIONS[state.cities[id].owner]?.capital === id;
        const ring = id === selectedCity ? `<circle cx="${CITIES[id].x}" cy="${CITIES[id].y}" r="30" fill="none" stroke="#f3dba0" vector-effect="non-scaling-stroke"/>` : '';
        return ring + `<circle cx="${CITIES[id].x}" cy="${CITIES[id].y}" r="${cap ? 22 : 14}" fill="${f.color}"/>`;
      }).join('');
    }

    this.elLabels.innerHTML = this._geoLabelsHtml()
      + this._villageLabelsHtml()
      + CITY_IDS.map((id) => this._labelHtml(state, id, selectedCity)).join('')
      + (selectedCity && !this.selectedArmyId ? this._cardHtml(state, selectedCity) : '');
    this._collectLabels();
    this._renderFx();
    this._applyCamera();
    if (selectedCity && selectedCity !== this._revealed) {
      this._revealed = selectedCity;
      // 막 뜬 화면이 아니라(처음에는 사용자가 고른 도시가 아니다) 도시를 새로 고른 때만 가림을 피한다
      if (performance.now() - this._mountedAt > 600) this._revealCity(selectedCity);
    }
    if (!selectedCity) this._revealed = null;
  }
}
