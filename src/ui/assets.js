// 회화 아트 에셋 경로. 생성된 그림은 어디서든 통째로·등비율로만 화면에 올린다.
const UNIT = 'assets/web/units/';
const TILE = 'assets/web/tiles/';
const SPRITE_DIR = 'assets/web/sprites/';

/** 병과 소대 미니어처 (검은 바탕을 투명하게 빼 둔 그림) */
export const UNIT_ART = {
  infantry: `${UNIT}infantry.webp`,
  spear: `${UNIT}spear.webp`,
  archer: `${UNIT}archer.webp`,
  cavalry: `${UNIT}cavalry.webp`,
  gaema: `${UNIT}gaema.webp`,
  saulabi: `${UNIT}saulabi.webp`,
  hwarang: `${UNIT}hwarang.webp`,
  hyeongab: `${UNIT}hyeongab.webp`,
  musha: `${UNIT}musha.webp`,
};
export const unitArt = (type) => UNIT_ART[type] || UNIT_ART.infantry;
/** 해전에서 부대가 타고 있는 배 (검은 바탕을 투명하게 빼 둔 그림, tools/prep_ship.py) */
export const SHIP_ART = `${UNIT}ship.webp`;

/** 전술 전장에 쓰는 질감 (물길·성안 돌바닥·성벽·널판). 들판·숲·언덕 바닥은 GROUND_ART 위에 색만 입힌다 */
export const TILE_ART = {
  water: `${TILE}water.webp`,
  castle: `${TILE}castle.webp`,
  wall: `${TILE}wall.webp`,
  bridge: `${TILE}bridge.webp`,
};

/** 전술 전장 지면. 칸마다가 아니라 판 전체에 한 장으로 깔린다 */
export const GROUND_ART = `${TILE}ground.webp`;

/** 전술 전장에 흩뿌리는 그림 (검은 바탕을 투명하게 빼 둔 그림) */
export const DECAL_ART = {
  forest: [`${SPRITE_DIR}bt-forest.webp`, `${SPRITE_DIR}bt-forest2.webp`],
  hill: `${SPRITE_DIR}bt-hill.webp`,
  rock: `${SPRITE_DIR}bt-rock.webp`,
  tuft: `${SPRITE_DIR}bt-tuft.webp`,
  bush: `${SPRITE_DIR}bt-bush.webp`,
};

/** 전략 지도 장식 (산·숲 부조). 성 미니어처는 CITY_SPRITES. mountainHi는 산 부조의 두 배 큰 그림 */
export const SPRITE = {
  mountain: `${SPRITE_DIR}relief-mountains.webp`,
  forest: `${SPRITE_DIR}relief-forest.webp`,
  mountainHi: `${SPRITE_DIR}relief-mountains-hi.webp`,
};

/**
 * 성 미니어처: 나라별·종류별(수도·산성·성읍). 어느 나라든 7세기 그 나라의 축성 방식대로 그렸다.
 *  고구려 = 화강암 석축(산성은 능선을 따라 쌓고 성문에 단층 문루), 백제 = 목책을 얹은 토축,
 *  신라 = 수도는 초승달 토성(월성), 산성은 할석 석축과 옹성, 당 = 판축 성벽·여장·문루,
 *  왜 = 목책과 기와 올린 흙담(산성은 백제인이 가르친 토루 산성). 다층 누각은 당 문루에만 있다.
 * 항구는 따로 그리지 않고 그 나라 성읍 그림을 쓴다.
 * lo는 640px 그림, hi은 1280px 그림이다. 원본은 2048px라 hi은 더 잘게 담은 것이다 (통째로 등비율로 줄였다).
 */
const city = (faction, kind) => ({
  lo: `${SPRITE_DIR}city-${faction}-${kind}.webp`,
  hi: `${SPRITE_DIR}city-${faction}-${kind}-hi.webp`,
});
export const CITY_SPRITES = {
  goguryeo: { capital: city('goguryeo', 'capital'), fortress: city('goguryeo', 'fortress'), town: city('goguryeo', 'town') },
  baekje: { capital: city('baekje', 'capital'), fortress: city('baekje', 'fortress'), town: city('baekje', 'town') },
  silla: { capital: city('silla', 'capital'), fortress: city('silla', 'fortress'), town: city('silla', 'town') },
  tang: { capital: city('tang', 'capital'), fortress: city('tang', 'fortress'), town: city('tang', 'town') },
  wa: { capital: city('wa', 'capital'), fortress: city('wa', 'fortress'), town: city('wa', 'town') },
  neutral: { capital: city('neutral', 'town'), fortress: city('neutral', 'town'), town: city('neutral', 'town') },
};

/**
 * 세력별 성 그림. kind는 수도·산성·성읍·항구
 * @param {string} owner 세력 id
 * @param {string} kind 그림 종류
 * @param {boolean} [hi] true면 두 배 큰 그림 (가까이에서 화소가 촘촘한 화면으로 볼 때)
 */
export const cityArt = (owner, kind, hi = false) => {
  const art = (CITY_SPRITES[/** @type {keyof typeof CITY_SPRITES} */ (owner)] || CITY_SPRITES.neutral)[kind === 'port' ? 'town' : kind];
  return hi ? art.hi : art.lo;
};

/** 전략 지도의 작은 정거장 (농촌·촌락·장터·어촌·전답·산촌·사찰·봉수대·관문). 종류 이름은 data/settlements.js와 맞춘다 */
const VILLAGE_DIR = 'assets/web/villages/';
export const VILLAGE_ART = {
  'vil-farm': `${VILLAGE_DIR}vil-farm.webp`,
  'vil-farm2': `${VILLAGE_DIR}vil-farm2.webp`,
  'vil-market': `${VILLAGE_DIR}vil-market.webp`,
  'vil-fishing': `${VILLAGE_DIR}vil-fishing.webp`,
  'vil-fields': `${VILLAGE_DIR}vil-fields.webp`,
  'vil-mountain': `${VILLAGE_DIR}vil-mountain.webp`,
  'vil-temple': `${VILLAGE_DIR}vil-temple.webp`,
  'vil-beacon': `${VILLAGE_DIR}vil-beacon.webp`,
  'vil-gate': `${VILLAGE_DIR}vil-gate.webp`,
};

export const SEA_TEXTURE = 'assets/web/map/sea-texture.webp';
export const LAND_TEXTURE = 'assets/web/map/land-texture.webp';
/**
 * 육지 위의 가는 결(종이 결·먹 알갱이·붓 자국). 산수도 그림 한 장은 지도 전체에 2048px라 가까이 보면 흐려지는데,
 * 이 결은 지도에 붙어 있어 확대하면 같이 커지므로 화폭의 결이 드러나는 것처럼 보인다. tools/make_land_detail.py가 만든다
 */
export const LAND_DETAIL = 'assets/web/map/land-detail.webp';
/** 위 결 타일 한 장이 덮는 지도 단위 (1단위는 약 1.4km). tools/make_land_detail.py의 --units 기본값과 같아야 한다 */
export const LAND_DETAIL_UNITS = 64;
