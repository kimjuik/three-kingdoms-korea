// 도시 정의. lon/lat는 실제 위치이며, 표시 좌표(x,y)는 라벨 겹침을 피하려고 약간 보정한 값이다.
// 지도 좌표: 세로 1도 = 81.97, 가로 1도 = 62.5 (위도 39도 부근의 실제 축척 비율과 거의 같다).
// 가로는 경도 115.5~137.3도(서일본까지), 세로는 위도 45~31.4도를 담는다.
import { ROUTES, SEA_ROUTES } from './routes.js';

export const MAP_LON_MIN = 115.5;
export const MAP_LON_MAX = 137.3;
export const MAP_LAT_MIN = 31.4;
export const MAP_LAT_MAX = 45;
export const UNIT_LAT = 1000 / 12.2;
export const UNIT_LON = 62.5;
export const MAP_W = (MAP_LON_MAX - MAP_LON_MIN) * UNIT_LON; // 1362.5
export const MAP_H = (MAP_LAT_MAX - MAP_LAT_MIN) * UNIT_LAT; // 1114.8

/** 경위도 → 지도 좌표 */
export function project(lon, lat) {
  return { x: (lon - MAP_LON_MIN) * UNIT_LON, y: (MAP_LAT_MAX - lat) * UNIT_LAT };
}

/**
 * @typedef {Object} CityBase
 * @property {number} pop 인구
 * @property {number} troops 병사
 * @property {number} training 훈련(0~100)
 * @property {number} morale 사기(0~100)
 * @property {number} agri 농업(0~999)
 * @property {number} trade 상업(0~999)
 * @property {number} defense 방어(0~999)
 * @property {number} order 치안(0~100)
 * @property {number} gold
 * @property {number} food
 *
 * @typedef {Object} CityDef
 * @property {string} id
 * @property {string} name
 * @property {string} hanja
 * @property {string} owner 시나리오 기본 소속
 * @property {number} lon
 * @property {number} lat
 * @property {string} modern 오늘날의 위치
 * @property {boolean} port 항구(해로 사용 가능)
 * @property {boolean} [capital] 수도 여부(기본 시나리오)
 * @property {number} [scale] 표시 크기(0.8~1.25)
 * @property {string} [spec] 특산물: iron 철, salt 소금, rice 쌀, horse 말
 * @property {CityBase} base
 * @property {string} desc
 */

const B = (pop, troops, training, morale, agri, trade, defense, order, gold, food) => ({
  pop, troops, training, morale, agri, trade, defense, order, gold, food,
});

/** @type {CityDef[]} */
export const CITY_DEFS = [
  // ───── 고구려 ─────
  {
    id: 'pyongyang', name: '평양', hanja: '平壤', owner: 'goguryeo', lon: 125.75, lat: 39.03, capital: true, scale: 1.2, port: true, modern: '평양',
    base: B(310000, 24000, 80, 85, 520, 380, 800, 85, 2400, 26000),
    desc: '고구려의 수도. 대동강변의 대성산성과 안학궁이 있는 나라의 심장.',
  },
  {
    id: 'gungnae', name: '국내성', hanja: '國內城', owner: 'goguryeo', lon: 126.19, lat: 41.12, port: false, modern: '지린 성 지안',
    base: B(120000, 12000, 75, 80, 300, 220, 720, 80, 1000, 14000),
    desc: '고구려의 옛 도읍. 압록강 상류의 험준한 산성 도시.',
  },
  {
    id: 'jolbon', name: '졸본', hanja: '卒本', owner: 'goguryeo', lon: 125.36, lat: 41.27, port: false, scale: 0.85, spec: 'horse', modern: '랴오닝 환런',
    base: B(60000, 7000, 65, 70, 200, 120, 520, 70, 400, 7000),
    desc: '주몽이 세운 나라의 발상지. 말 목장이 많은 산간 분지.',
  },
  {
    id: 'daehaeng', name: '대행성', hanja: '大行城', owner: 'goguryeo', lon: 124.52, lat: 40.12, port: true, scale: 0.85, modern: '랴오닝 단둥 인근',
    base: B(50000, 8000, 70, 75, 180, 100, 500, 65, 300, 6000),
    desc: '압록강을 지나 평양으로 가는 길목의 요새.',
  },
  {
    id: 'bisa', name: '비사성', hanja: '卑沙城', owner: 'goguryeo', lon: 121.7, lat: 39.1, port: true, scale: 0.85, modern: '랴오닝 다롄 금주',
    base: B(70000, 9000, 72, 76, 220, 260, 560, 70, 600, 7000),
    desc: '요동반도 끝의 항구 산성. 바다를 건너는 당군의 첫 관문.',
  },
  {
    id: 'baekam', name: '백암성', hanja: '白巖城', owner: 'goguryeo', lon: 123.29, lat: 40.28, port: false, scale: 0.85, modern: '랴오닝 시우옌',
    base: B(60000, 8000, 70, 72, 200, 130, 600, 70, 350, 6500),
    desc: '험한 바위산에 세운 성. 645년 당군에게 함락되었다가 곧 탈환되었다.',
  },
  {
    id: 'ansi', name: '안시성', hanja: '安市城', owner: 'goguryeo', lon: 122.72, lat: 40.86, port: false, scale: 1.05, modern: '랴오닝 하이청',
    base: B(110000, 15000, 85, 88, 320, 180, 850, 82, 700, 12000),
    desc: '요동에서 가장 견고한 산성. 성주 양만춘의 성벽은 당태종의 대군도 꺾었다.',
  },
  {
    id: 'yoosung', name: '요동성', hanja: '遼東城', owner: 'goguryeo', lon: 123.17, lat: 41.27, port: false, scale: 1.05, modern: '랴오닝 랴오양',
    base: B(150000, 17000, 78, 80, 380, 320, 820, 76, 1100, 15000),
    desc: '요하 유역의 중심 도시. 요동의 곡창지대를 지배한다.',
  },
  {
    id: 'sinseong', name: '신성', hanja: '新城', owner: 'goguryeo', lon: 123.43, lat: 41.8, port: false, scale: 0.85, modern: '랴오닝 선양 인근',
    base: B(70000, 9000, 72, 74, 240, 150, 600, 70, 450, 8000),
    desc: '고구려 서북 변경의 군사 요충. 영주의 당군과 가장 가깝다.',
  },
  {
    id: 'ogol', name: '오골성', hanja: '烏骨城', owner: 'goguryeo', lon: 124.07, lat: 40.45, port: false, scale: 0.8, modern: '랴오닝 펑청',
    base: B(60000, 7000, 68, 70, 200, 110, 540, 68, 300, 6000),
    desc: '요동성과 안시성을 잇는 길목의 산성.',
  },

  // ───── 백제 ─────
  {
    id: 'saebi', name: '사비', hanja: '泗沚', owner: 'baekje', lon: 126.9, lat: 36.0, capital: true, scale: 1.2, port: false, modern: '충남 부여',
    base: B(230000, 17000, 72, 76, 560, 460, 620, 72, 2600, 22000),
    desc: '백제의 수도. 백마강변의 궁궐과 부소산성이 있는 화려한 도읍.',
  },
  {
    id: 'ungjin', name: '웅진', hanja: '熊津', owner: 'baekje', lon: 127.15, lat: 36.47, port: true, modern: '충남 공주',
    base: B(110000, 10000, 70, 72, 380, 300, 540, 70, 900, 12000),
    desc: '금강 중류의 교역 도시이자 북방의 관문. 흑치상주가 지키는 임존성이 가깝다.',
  },
  {
    id: 'songak', name: '송악', hanja: '松岳', owner: 'baekje', lon: 126.56, lat: 37.97, port: false, scale: 0.9, modern: '개성',
    base: B(70000, 11000, 68, 68, 240, 160, 520, 62, 400, 7000),
    desc: '백제의 최북단 요새. 예성강 유역에서 고구려·신라와 맞선다.',
  },
  {
    id: 'garim', name: '가림', hanja: '加林', owner: 'baekje', lon: 126.55, lat: 36.2, port: true, scale: 0.9, spec: 'salt', modern: '충남 서천·보령 일대',
    base: B(90000, 7000, 66, 68, 320, 280, 420, 66, 700, 9000),
    desc: '서해안의 항구 도시. 소금과 바닷길 무역으로 번화하며 왜의 사신이 드나들었다.',
  },
  {
    id: 'mujin', name: '무진', hanja: '武珍', owner: 'baekje', lon: 126.71, lat: 35.35, port: true, scale: 1, spec: 'rice', modern: '전남 나주',
    base: B(120000, 8000, 62, 66, 460, 300, 380, 64, 800, 14000),
    desc: '전라 서부의 곡창. 넉넉한 논과 소금 산지.',
  },
  {
    id: 'geuyeol', name: '거열', hanja: '居烈', owner: 'baekje', lon: 128.0, lat: 35.57, port: false, scale: 0.9, modern: '경남 합천',
    base: B(80000, 7000, 64, 66, 340, 200, 400, 64, 500, 9000),
    desc: '낙동강 상류의 산간 요지. 신라와 국경을 맞댄다.',
  },
  {
    id: 'daeya', name: '대야', hanja: '大耶', owner: 'baekje', lon: 128.4, lat: 35.27, port: false, scale: 0.95, modern: '경남 함안',
    base: B(90000, 9000, 68, 70, 360, 240, 460, 66, 600, 10000),
    desc: '백제 동남부의 군사 요충. 신라의 침공이 잦은 전선 도시.',
  },

  // ───── 신라 ─────
  {
    id: 'geumseong', name: '금성', hanja: '金城', owner: 'silla', lon: 129.54, lat: 35.79, capital: true, scale: 1.2, port: false, modern: '경북 경주',
    base: B(170000, 15000, 74, 78, 420, 380, 600, 80, 1900, 17000),
    desc: '신라의 수도. 첨성대와 황룡사가 있는 왕경.',
  },
  {
    id: 'hanju', name: '한주', hanja: '漢州', owner: 'silla', lon: 126.97, lat: 37.57, port: true, modern: '서울',
    base: B(90000, 9000, 66, 68, 300, 240, 480, 66, 600, 8000),
    desc: '한강 하류의 교통 요지. 553년 빼앗은 땅으로 삼국이 다투는 곳.',
  },
  {
    id: 'guwon', name: '국원', hanja: '國原', owner: 'silla', lon: 127.93, lat: 36.97, port: false, scale: 0.95, modern: '충북 충주',
    base: B(80000, 7000, 64, 66, 320, 200, 420, 66, 450, 8000),
    desc: '한강 상류의 소경(小京). 중앙 내륙의 거점.',
  },
  {
    id: 'sakju', name: '삭주', hanja: '朔州', owner: 'silla', lon: 127.73, lat: 37.88, port: false, scale: 0.85, modern: '강원 춘천',
    base: B(50000, 6000, 62, 64, 180, 110, 400, 60, 250, 5000),
    desc: '북한강 상류의 변경 도시. 고구려와 맞닿은 국경.',
  },
  {
    id: 'hasulla', name: '하슬라', hanja: '河西', owner: 'silla', lon: 128.9, lat: 37.75, port: true, scale: 0.85, modern: '강원 강릉',
    base: B(50000, 5000, 60, 62, 190, 150, 380, 60, 300, 5500),
    desc: '동해안의 항구. 고구려의 동남 변경과 접한다.',
  },
  {
    id: 'bisabeol', name: '비사벌', hanja: '比斯伐', owner: 'silla', lon: 127.15, lat: 35.82, port: false, scale: 0.95, spec: 'rice', modern: '전북 전주',
    base: B(90000, 7000, 62, 64, 420, 260, 420, 62, 500, 12000),
    desc: '호남 평야의 중심. 신라의 쌀창고.',
  },
  {
    id: 'geumgwan', name: '금관', hanja: '金官', owner: 'silla', lon: 128.89, lat: 35.23, port: true, scale: 0.95, modern: '경남 김해',
    base: B(80000, 7000, 64, 66, 320, 340, 420, 64, 700, 8000),
    desc: '김해만의 옛 금관가야 땅. 가야의 금관과 철의 문화가 남아 있으며 바다를 통한 당·왜 사신의 착륙지다.',
  },
  {
    id: 'daegaya', name: '대가야', hanja: '大加耶', owner: 'silla', lon: 128.6, lat: 35.73, port: false, scale: 0.9, spec: 'iron', modern: '경북 고령',
    base: B(70000, 6000, 60, 62, 260, 360, 380, 62, 500, 7000),
    desc: '562년 신라에 속한 대가야의 옛 도읍. 철과 가야금의 고장으로 가야 왕실의 후예들이 신라의 장수가 되었다.',
  },
  {
    id: 'usan', name: '우산', hanja: '于山', owner: 'silla', lon: 130.87, lat: 37.5, port: true, scale: 0.75, modern: '경북 울릉도',
    base: B(12000, 1500, 50, 70, 60, 90, 120, 70, 150, 1500),
    desc: '동쪽 바다에 뜬 섬. 512년 지증왕 때 하슬라의 이사부가 정복한 우산국(于山國)의 본섬이며, 부속 섬인 독도가 함께 신라에 속해 있다.',
  },

  // ───── 당 ─────
  {
    id: 'yuju', name: '유주', hanja: '幽州', owner: 'tang', lon: 116.4, lat: 39.9, capital: true, scale: 1.2, port: false, modern: '베이징',
    base: B(420000, 22000, 80, 82, 520, 520, 600, 78, 3400, 32000),
    desc: '당의 동북 방면 거점. 태종의 원정군이 모이는 곳.',
  },
  {
    id: 'pyeongju', name: '평주', hanja: '平州', owner: 'tang', lon: 118.9, lat: 39.9, port: true, scale: 0.9, spec: 'horse', modern: '허베이 루룽',
    base: B(150000, 12000, 76, 78, 300, 240, 480, 72, 1100, 14000),
    desc: '유주와 영주를 잇는 요서 회랑의 도시. 말 시장이 선다.',
  },
  {
    id: 'yeongju', name: '영주', hanja: '營州', owner: 'tang', lon: 120.45, lat: 41.57, port: false, scale: 1.05, modern: '랴오닝 차오양',
    base: B(160000, 26000, 84, 86, 260, 260, 640, 70, 1300, 30000),
    desc: '요서의 최전방. 고구려 원정의 출발 기지.',
  },
  {
    id: 'deungju', name: '등주', hanja: '登州', owner: 'tang', lon: 120.75, lat: 37.8, port: true, modern: '산동 펑라이',
    base: B(200000, 10000, 72, 74, 340, 420, 460, 74, 1600, 16000),
    desc: '산동반도 끝의 항구. 바닷길로 요동·백제·왜로 건너간다.',
  },
  {
    id: 'jejusa', name: '제주', hanja: '齊州', owner: 'tang', lon: 117.0, lat: 36.65, port: false, scale: 1.05, modern: '산동 지난',
    base: B(380000, 14000, 74, 76, 560, 440, 520, 76, 2600, 28000),
    desc: '산동 내륙의 대도시. 원정군의 양식창고.',
  },
  {
    id: 'milju', name: '밀주', hanja: '密州', owner: 'tang', lon: 119.4, lat: 35.99, port: true, scale: 0.9, spec: 'salt', modern: '산동 주청',
    base: B(210000, 9000, 70, 72, 400, 340, 420, 72, 1300, 16000),
    desc: '산동 남부의 항구와 소금 산지.',
  },

  // ───── 왜 ─────
  {
    id: 'asuka', name: '아스카', hanja: '飛鳥', owner: 'wa', lon: 135.82, lat: 34.48, capital: true, scale: 1.15, port: false, modern: '나라 현 아스카',
    base: B(260000, 15000, 55, 70, 420, 300, 420, 76, 1500, 14000),
    desc: '왜의 궁궐이 모인 곶안(飛鳥)의 땅. 이타부키 궁에서 여왕이 나라를 다스린다.',
  },
  {
    id: 'naniwa', name: '나니와', hanja: '難波', owner: 'wa', lon: 135.5, lat: 34.69, port: true, scale: 1, modern: '오사카',
    base: B(90000, 6000, 50, 65, 200, 320, 260, 70, 1000, 6000),
    desc: '바다로 통하는 나니와의 항구. 당과 신라·백제로 떠나는 사신의 배가 여기서 출항한다.',
  },
  {
    id: 'kii', name: '기이', hanja: '紀伊', owner: 'wa', lon: 135.17, lat: 34.23, port: true, scale: 0.85, spec: 'salt', modern: '와카야마',
    base: B(70000, 7000, 55, 70, 150, 160, 220, 66, 500, 5000),
    desc: '기이반도의 숲과 항구. 기씨(紀氏) 문중의 본거지로 바닷길을 지킨다.',
  },
  {
    id: 'tsukushi', name: '쓰쿠시', hanja: '筑紫', owner: 'wa', lon: 130.45, lat: 33.6, port: true, scale: 1, modern: '후쿠오카',
    base: B(110000, 11000, 60, 75, 260, 260, 300, 62, 600, 7000),
    desc: '바다 건너 한반도로 향하는 관문. 왜의 수군과 사신이 여기서 집결하며 백제와 가장 가깝다.',
  },

  // ───── 재야 ─────
  {
    id: 'buyeo', name: '부여', hanja: '扶餘', owner: 'neutral', lon: 125.8, lat: 43.6, port: false, scale: 0.9, spec: 'horse', modern: '지린 성 북부',
    base: B(80000, 9000, 50, 60, 260, 90, 420, 55, 300, 6000),
    desc: '만주 평원의 옛 부여 땅. 말과 소가 나는 초원.',
  },
  {
    id: 'malgal', name: '말갈', hanja: '靺鞨', owner: 'neutral', lon: 127.6, lat: 43.0, port: false, scale: 0.9, spec: 'horse', modern: '지린 성 중부',
    base: B(60000, 11000, 55, 62, 150, 80, 320, 50, 200, 5000),
    desc: '송화강 유역의 말갈 부족. 고구려에 병사를 보내기도 하고 약탈하기도 한다.',
  },
  {
    id: 'heuksu', name: '흑수', hanja: '黑水', owner: 'neutral', lon: 129.0, lat: 43.5, port: false, scale: 0.8, spec: 'horse', modern: '연해주·흑룡강',
    base: B(40000, 7000, 52, 60, 100, 60, 280, 50, 150, 3500),
    desc: '두만강 너머 흑수말갈의 땅. 험준하고 인적이 드물다.',
  },
  {
    id: 'georan', name: '거란', hanja: '契丹', owner: 'neutral', lon: 119.5, lat: 43.0, port: false, scale: 0.9, spec: 'horse', modern: '내몽골',
    base: B(70000, 12000, 58, 64, 180, 140, 300, 52, 350, 5500),
    desc: '시라무렌강 유역의 거란 유목 부족.',
  },
  {
    id: 'tamra', name: '탐라', hanja: '耽羅', owner: 'neutral', lon: 126.53, lat: 33.37, port: true, scale: 0.8, spec: 'horse', modern: '제주',
    base: B(30000, 4000, 45, 60, 120, 110, 200, 55, 200, 3000),
    desc: '한가운데 바다에 뜬 섬나라. 백제에 사신을 보내며 말과 약초가 나는 곳.',
  },
];

/** 표시 좌표 보정(라벨 겹침 방지). 없으면 project() 값 사용 */
const DISPLAY_NUDGE = {
  // 고구려
  pyongyang: [641, 489],
  gungnae: [668, 318],
  jolbon: [616, 306],
  daehaeng: [564, 400],
  bisa: [388, 484],
  baekam: [487, 387],
  ansi: [451, 339],
  yoosung: [479, 306],
  sinseong: [496, 262],
  ogol: [536, 373],
  // 백제
  saebi: [712, 740],
  ungjin: [734, 701],
  songak: [688, 574],
  garim: [686, 722],
  mujin: [696, 796],
  geuyeol: [778, 778],
  daeya: [806, 806],
  // 신라
  geumseong: [872, 752],
  hanju: [722, 606],
  guwon: [781, 661],
  sakju: [760, 580],
  hasulla: [838, 588],
  bisabeol: [734, 764],
  geumgwan: [840, 812],
  daegaya: [812, 746],
  usan: [961, 615],
  // 당
  yuju: [56, 418],
  pyeongju: [213, 418],
  yeongju: [309, 281],
  deungju: [326, 594],
  jejusa: [94, 684],
  milju: [244, 739],
  // 왜
  asuka: [1276, 872],
  naniwa: [1240, 836],
  kii: [1238, 890],
  tsukushi: [934, 934],
  // 재야
  buyeo: [644, 115],
  malgal: [756, 164],
  heuksu: [844, 123],
  georan: [250, 164],
  tamra: [689, 953],
};

/** @type {Record<string, {def: CityDef, x: number, y: number, adjacent: string[], sea: string[]}>} */
export const CITIES = {};
for (const def of CITY_DEFS) {
  const p = project(def.lon, def.lat);
  const nudge = DISPLAY_NUDGE[def.id];
  CITIES[def.id] = {
    def,
    x: nudge ? nudge[0] : Math.round(p.x),
    y: nudge ? nudge[1] : Math.round(p.y),
    adjacent: [],
    sea: [],
  };
}
for (const [a, b] of ROUTES) {
  if (!CITIES[a] || !CITIES[b]) throw new Error(`잘못된 국경 경로: ${a}-${b}`);
  CITIES[a].adjacent.push(b);
  CITIES[b].adjacent.push(a);
}
for (const [a, b] of SEA_ROUTES) {
  if (!CITIES[a] || !CITIES[b]) throw new Error(`잘못된 해로: ${a}-${b}`);
  if (!CITIES[a].def.port || !CITIES[b].def.port) throw new Error(`항구가 아닌 도시의 해로: ${a}-${b}`);
  CITIES[a].sea.push(b);
  CITIES[b].sea.push(a);
}

export const CITY_IDS = CITY_DEFS.map((c) => c.id);
export const CITY_NAME = Object.fromEntries(CITY_DEFS.map((c) => [c.id, c.name]));
export const CITY_HANJA = Object.fromEntries(CITY_DEFS.map((c) => [c.id, c.hanja]));
export const SPEC_NAMES = { iron: '철', salt: '소금', rice: '쌀', horse: '말' };
