// 도시와 도시 사이의 작은 정거장들: 농촌·촌락·전답·장터·어촌·산촌·사찰·봉수대·관문.
// 나라는 성만으로 이루어지지 않았다. 사람이 살아가는 틈을 지도에 채워 넣는다.
// 자리는 지형과 도시·길만으로 정해지고(정해진 난수) 진행과 무관하게 매번 같다. 아직은 명령을 내릴 수 없는 장식이다.
import { CITIES, CITY_IDS, MAP_LON_MIN, MAP_LAT_MAX, UNIT_LON, UNIT_LAT, project } from './cities.js';
import { ROUTES } from './routes.js';
import { LAND, LAKES, MOUNTAINS, pointInRing } from './geo.js';
import { mulberry32 } from '../core/rng.js';

/** 종류별 그림 이름·지도 위 크기·보이기 시작하는 상세 단계·이름 */
export const SETTLEMENT_KINDS = /** @type {const} */ ({
  farm: { art: 'vil-farm', size: 34, lod: 1, name: '농촌' },
  hamlet: { art: 'vil-farm2', size: 32, lod: 1, name: '촌락' },
  market: { art: 'vil-market', size: 34, lod: 1, name: '장터' },
  fishing: { art: 'vil-fishing', size: 34, lod: 1, name: '어촌' },
  fields: { art: 'vil-fields', size: 36, lod: 1, name: '전답' },
  mountain: { art: 'vil-mountain', size: 27, lod: 2, name: '산촌' },
  temple: { art: 'vil-temple', size: 25, lod: 2, name: '사찰' },
  beacon: { art: 'vil-beacon', size: 19, lod: 2, name: '봉수대' },
  gate: { art: 'vil-gate', size: 24, lod: 2, name: '관문' },
});

const lonOf = (x) => MAP_LON_MIN + x / UNIT_LON;
const latOf = (y) => MAP_LAT_MAX - y / UNIT_LAT;

/** 지도 좌표 (x, y)가 육지인가 (호수는 제외) */
export function landAt(x, y) {
  const lon = lonOf(x);
  const lat = latOf(y);
  return LAND.some((l) => l.rings.some((r) => pointInRing(lon, lat, r)))
    && !LAKES.some((l) => pointInRing(lon, lat, l.ring));
}

/** (x, y)를 중심으로 반경 r 안에 바다가 닿는가 */
function coastAt(x, y, r) {
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    if (!landAt(x + Math.cos(a) * r, y + Math.sin(a) * r)) return true;
  }
  return false;
}

/** 그림 속 둥근 대지의 반지름. 그림 가로세로의 약 42%다 */
const radiusOf = (kind) => SETTLEMENT_KINDS[/** @type {keyof typeof SETTLEMENT_KINDS} */ (kind)].size * 0.42;

/**
 * 정거장 자리를 정한다.
 *  1) 도시 사이 길목: 길이에 따라 1~3곳. 바다가 보이면 어촌, 산골이면 산촌, 그 밖은 농촌·전답·장터·사찰·관문
 *  2) 도시 둘레: 전답, 바다가 보이는 성에는 어촌, 드물게 사찰·농촌·장터
 *  3) 봉수대: 산꼭대기 곁
 * 성 미니어처·다른 정거장·산과 겹치지 않게 두고, 피할 곳(숲 장식)도 피한다.
 * @param {{ avoid?: { x: number, y: number, r: number }[] }} [opts]
 * @returns {{ kind: string, x: number, y: number, near: string }[]}
 */
export function buildSettlements({ avoid = [] } = {}) {
  const rand = mulberry32(6450611);
  const peaks = MOUNTAINS.map((m) => project(m.lon, m.lat));
  const out = [];
  const fits = (kind, x, y) => {
    const r = radiusOf(kind);
    if (!landAt(x, y)) return false;
    // 성 미니어처(지도 위 51~66)에 걸리지 않게. 마을은 성곽 바로 밖에 붙어 살았으니 가까이 와도 된다
    if (CITY_IDS.some((id) => Math.hypot(CITIES[id].x - x, CITIES[id].y - y) < 34 + r)) return false;
    if (out.some((s) => Math.hypot(s.x - x, s.y - y) < radiusOf(s.kind) + r + 3)) return false;
    const nearPeak = kind === 'mountain' || kind === 'beacon';
    if (peaks.some((p) => Math.hypot(p.x - x, p.y - y) < (nearPeak ? 27 : 44))) return false;
    if (avoid.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r * 0.7)) return false;
    return true;
  };
  // 가까운 성은 자리가 정해진 뒤에 실제 거리로 정한다 (길 양 끝 중 어느 쪽인지와는 다를 수 있다)
  const add = (kind, x, y) => {
    out.push({ kind, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, near: nearestCity(x, y) });
  };
  const pickKind = (x, y, routeLen) => {
    const r = rand();
    if (coastAt(x, y, 20) && r < 0.52) return 'fishing';
    if (peaks.some((p) => Math.hypot(p.x - x, p.y - y) < 75) && r < 0.7) return 'mountain';
    if (r < 0.44) return rand() < 0.6 ? 'farm' : 'hamlet';
    if (r < 0.6) return 'fields';
    if (r < 0.74) return 'market';
    if (r < 0.82) return routeLen > 150 && rand() < 0.75 ? 'gate' : 'farm';
    if (r < 0.9) return 'temple';
    return rand() < 0.5 ? 'hamlet' : 'fields';
  };

  // 1) 도시 사이 길목
  for (const [aId, bId] of ROUTES) {
    const a = CITIES[aId];
    const b = CITIES[bId];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const n = len > 190 ? 3 : len > 104 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const base = (i + 1) / (n + 1);
      for (let tryNo = 0; tryNo < 9; tryNo++) {
        const t = base + (rand() - 0.5) * 0.2;
        const side = (rand() - 0.5) * 38;
        const x = a.x + (b.x - a.x) * t - uy * side;
        const y = a.y + (b.y - a.y) * t + ux * side;
        const kind = pickKind(x, y, len);
        if (fits(kind, x, y)) {
          add(kind, x, y);
          break;
        }
      }
    }
  }

  // 1b) 길에서 조금 떨어진 빈 땅: 긴 길 옆에 촌락·농촌·전답이 하나 더 들어선다
  for (const [aId, bId] of ROUTES) {
    const a = CITIES[aId];
    const b = CITIES[bId];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 95 || rand() < 0.3) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    for (let tryNo = 0; tryNo < 8; tryNo++) {
      const t = 0.2 + rand() * 0.6;
      const side = (rand() < 0.5 ? -1 : 1) * (30 + rand() * 40);
      const x = a.x + (b.x - a.x) * t - uy * side;
      const y = a.y + (b.y - a.y) * t + ux * side;
      const r = rand();
      const kind = r < 0.4 ? 'hamlet' : r < 0.72 ? 'farm' : r < 0.92 ? 'fields' : 'farm';
      if (fits(kind, x, y)) {
        add(kind, x, y);
        break;
      }
    }
  }

  // 2) 도시 둘레
  for (const id of CITY_IDS) {
    const c = CITIES[id];
    const bySea = coastAt(c.x, c.y, 34);
    const want = [];
    if (rand() < 0.8) want.push('fields');
    if (bySea && rand() < 0.7) want.push('fishing');
    if (rand() < 0.18) want.push('temple');
    if (rand() < 0.45) want.push(rand() < 0.55 ? 'farm' : 'market');
    for (const kind of want) {
      for (let tryNo = 0; tryNo < 22; tryNo++) {
        const ang = rand() * Math.PI * 2;
        const d = 48 + rand() * 26;
        const x = c.x + Math.cos(ang) * d;
        const y = c.y + Math.sin(ang) * d;
        if (kind === 'fishing' && !coastAt(x, y, 22)) continue;
        if (kind === 'fields' && coastAt(x, y, 12)) continue;
        if (fits(kind, x, y)) {
          add(kind, x, y);
          break;
        }
      }
    }
  }

  // 3) 봉수대: 산꼭대기 곁, 한 산 걸러 한 곳
  for (let i = 0; i < peaks.length; i += 2) {
    for (let tryNo = 0; tryNo < 10; tryNo++) {
      const ang = rand() * Math.PI * 2;
      const d = 29 + rand() * 9;
      const x = peaks[i].x + Math.cos(ang) * d;
      const y = peaks[i].y + Math.sin(ang) * d;
      if (fits('beacon', x, y)) {
        add('beacon', x, y);
        break;
      }
    }
  }

  // 지도 위치순(위에서 아래로): 아래쪽 것이 위쪽 것을 가리도록 그리기 좋다
  out.sort((p, q) => p.y - q.y || p.x - q.x);
  return out;
}

/** (x, y)에서 가장 가까운 도시 */
export function nearestCity(x, y) {
  let best = '';
  let bd = Infinity;
  for (const id of CITY_IDS) {
    const d = Math.hypot(CITIES[id].x - x, CITIES[id].y - y);
    if (d < bd) {
      bd = d;
      best = id;
    }
  }
  return best;
}
