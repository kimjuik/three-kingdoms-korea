// 지도의 지형 데이터. 모든 좌표는 [경도, 위도]이며 cities.js의 project()로 지도 좌표로 바꾼다.
// 육지 외곽선은 손으로 그리지 않고 실제 해안선(Natural Earth 10m, 공개 도메인)을 쓴다: src/data/landOutline.js.
// 그 파일은 tools/build_land.py가 만든다. 지금의 해안선이라 7세기와 다른 곳(황하 삼각주, 강소 해안)은 아직 손보지 않았다.
import { LAND } from './landOutline.js';

export { LAND };

const C = (lon, lat) => [lon, lat];
const line = (...pts) => pts.map(([lon, lat]) => C(lon, lat));

/** 섬 이름과 표시용 이름 위치 (경위도) */
export const ISLAND_LABELS = [
  { name: '독도', hanja: '獨島', lon: 131.87, lat: 37.24, size: 1 },
  { name: '울릉도', hanja: '鬱陵島', lon: 130.87, lat: 37.62, size: 0.8 },
  { name: '제주', hanja: '濟州', lon: 126.55, lat: 33.14, size: 0.8 },
  { name: '쓰시마', hanja: '對馬', lon: 129.33, lat: 34.78, size: 0.7 },
  { name: '이키', hanja: '壹岐', lon: 129.72, lat: 33.62, size: 0.55 },
  { name: '강화도', hanja: '江華島', lon: 126.2, lat: 37.72, size: 0.6 },
  { name: '거제도', hanja: '巨濟島', lon: 128.65, lat: 34.66, size: 0.6 },
  { name: '아와지', hanja: '淡路', lon: 134.88, lat: 34.33, size: 0.6 },
  { name: '시고쿠', hanja: '四國', lon: 133.3, lat: 33.55, size: 0.9 },
  { name: '규슈', hanja: '九州', lon: 130.75, lat: 32.5, size: 0.9 },
];

/** 호수 */
export const LAKES = [
  { id: 'biwa', name: '비와호', ring: line([135.85, 35.5], [136.0, 35.6], [136.1, 35.5], [136.15, 35.3], [136.05, 35.15], [135.9, 35.2], [135.82, 35.35]) },
];

/** 강 (폴리라인) */
export const RIVERS = [
  { id: 'amnok', name: '압록강', pts: line([128.0, 42.0], [127.6, 41.45], [126.6, 40.97], [126.0, 40.7], [125.6, 40.5], [125.0, 40.55], [124.72, 40.43], [124.45, 40.1], [124.42, 39.9]) },
  { id: 'daedong', name: '대동강', pts: line([127.2, 39.7], [126.8, 39.6], [126.5, 39.35], [126.0, 39.3], [125.75, 39.03], [125.55, 38.85], [125.37, 38.82]) },
  { id: 'han', name: '한강', pts: line([128.3, 37.1], [127.9, 37.35], [127.55, 37.25], [127.2, 37.3], [126.95, 37.55], [126.75, 37.65]) },
  { id: 'geum', name: '금강', pts: line([127.65, 36.2], [127.4, 36.35], [127.0, 36.4], [126.8, 36.2], [126.75, 36.0]) },
  { id: 'nakdong', name: '낙동강', pts: line([128.7, 36.9], [128.6, 36.3], [128.55, 35.9], [128.4, 35.5], [128.4, 35.3], [128.7, 35.15], [128.95, 35.1]) },
  { id: 'liao', name: '요하', pts: line([122.5, 43.5], [122.5, 42.6], [122.4, 41.8], [122.1, 41.3], [122.15, 40.65]) },
  { id: 'huang', name: '황하', pts: line([115.5, 34.9], [116.1, 35.9], [116.4, 36.5], [116.9, 37.1], [117.4, 37.65], [117.8, 37.85], [118.0, 38.05]) },
  { id: 'chang', name: '장강', pts: line([119.3, 32.4], [119.9, 32.1], [120.5, 31.95], [121.2, 31.7], [121.6, 31.42]) },
  { id: 'yodo', name: '요도가와', pts: line([136.0, 35.2], [135.75, 34.95], [135.5, 34.65]) },
];

/** 산 (표시 위치와 이름) */
export const MOUNTAINS = [
  { name: '백두산', lon: 128.0, lat: 42.0 },
  { name: '천산', lon: 123.3, lat: 41.1 },
  { name: '의무려산', lon: 121.6, lat: 41.6 },
  { name: '낭림산', lon: 125.3, lat: 40.6 },
  { name: '금강산', lon: 128.2, lat: 38.65 },
  { name: '태백산', lon: 128.6, lat: 37.1 },
  { name: '오대산', lon: 128.55, lat: 37.75 },
  { name: '지리산', lon: 127.53, lat: 35.3 },
  { name: '한라산', lon: 126.53, lat: 33.36 },
  { name: '태산', lon: 117.1, lat: 36.25 },
  { name: '아소산', lon: 131.1, lat: 32.9 },
];

/** 바다 이름 표시 */
export const SEA_LABELS = [
  { name: '서해', lon: 125.2, lat: 36.4 },
  { name: '남해', lon: 127.3, lat: 33.7 },
  { name: '동해', lon: 129.9, lat: 36.7 },
  { name: '발해', lon: 120.6, lat: 38.7 },
  { name: '황해', lon: 123.2, lat: 36.0 },
  { name: '대마해협', lon: 129.6, lat: 34.4 },
  { name: '세토내해', lon: 133.6, lat: 34.25 },
];

/** 점이 육지 폴리곤 안에 있는가 (경위도 기준, ray casting) */
export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** 점이 육지인가. 바깥선은 landOutline.js의 단순화한 육지(큰 섬 이상)로 판정한다 */
export function isLand(lon, lat) {
  return LAND.some((land) => {
    const b = land.box;
    if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) return false;
    return land.rings.some((ring) => pointInRing(lon, lat, ring));
  });
}
