// 세력별 관등(품계)과 그에 따른 복식. 예복 색·관모는 아래 사료의 기록을 따른다.
//  - 고구려: 『구당서』 동이전 — 왕은 오색 옷에 백라관, 신하의 대신은 청라관, 그 다음은 강라관에 조우(鳥羽) 둘, 귀자는 자라관에 금은 장식
//  - 백제: 『주서』 백제전 — 16품 관등. 6품(나솔) 이상은 관에 은화(銀華)를 달고, 7품(장덕) 이하는 자·비·청 띠로 구별. 『통전』은 率 계통 자색, 德 계통 비색, 그 아래 청색의 3색 공복을 전한다
//  - 신라: 골품제 — 성골·진골·두품의 신분이 오를 수 있는 관등(17등)을 제한하고, 관등에 따라 자·비·청·황의 4색 공복을 입는다
//  - 당: 품계에 따라 삼품 이상 자, 사~오품 비, 육~칠품 녹, 팔~구품 청 (원령 포에 복두)
//  - 왜: 관위(冠位) — 덕·인·례·신·의·지 여섯 등급에 크고 작음을 나누고, 자·청·적·황·백·흑으로 품계를 나타낸다
// 각 관등의 dress는 초상화 위의 관등 색 띠(ui/portrait.js)에 쓰인다. 옷색·관모 기록은 인물별 초상화를 그릴 때의 준거다(tools/gen_portrait_prompts.mjs).

/** 옷색 이름 → 실제 색 */
export const DYE = {
  ja: { name: '자색', hex: '#5b2c83', dark: '#3a1a57', light: '#8d6cb0' },
  hong: { name: '홍색', hex: '#a8232b', dark: '#6e161c', light: '#d2615f' },
  bi: { name: '비색', hex: '#cf4a2f', dark: '#8e2f1c', light: '#e88262' },
  jeok: { name: '적색', hex: '#c0392b', dark: '#7f241b', light: '#e0705f' },
  cheong: { name: '청색', hex: '#2b6a86', dark: '#19455a', light: '#6ba5bd' },
  nogok: { name: '녹색', hex: '#3f7d4e', dark: '#285231', light: '#7fb58c' },
  hwang: { name: '황색', hex: '#d9a62e', dark: '#946c15', light: '#f0cf73' },
  baek: { name: '백색', hex: '#e9e3d5', dark: '#b9b2a2', light: '#faf7ef' },
  heuk: { name: '흑색', hex: '#262322', dark: '#111010', light: '#56504e' },
  // 태종 이후 천자의 전용 색인 황포(赭黃)
  hawk: { name: '황포', hex: '#d7a23a', dark: '#8d6616', light: '#f0d07f' },
  ogwang: { name: '오색', hex: '#e2b93b', dark: '#9a7a17', light: '#f3dc85', bands: ['#2b6a86', '#faf7ef', '#a8232b', '#262322'] },
  ozin: { name: '황단', hex: '#e0892b', dark: '#94531a', light: '#f2b86c' },
  ta: { name: '다색', hex: '#8a6a4b', dark: '#5b4630', light: '#b89a77' },
  jam: { name: '점색', hex: '#6f6b63', dark: '#47443f', light: '#a29d93' },
};

/**
 * @typedef {Object} Rank
 * @property {string} id
 * @property {string} name 관등 이름
 * @property {string} hanja
 * @property {string} grade 품·등 표시
 * @property {number} slots 임명 가능 인원 (0 = 무제한)
 * @property {number} cmd 지휘 병력 보너스
 * @property {number} [minBone] 신라: 필요한 최소 골품 (1 성골 ~ 6 평민)
 * @property {number} [relaxYear] 신라: 이 해부터 minBone을 완화한다
 * @property {number} [relaxTo]
 * @property {string} note 제도 설명
 * @property {Object} dress 초상화 복식
 */

/** dress(관모 종류, 옷색 DYE 키, 기타). 옷색은 실제 색값으로 풀어서 저장한다. */
function dress(crown, robe, extra = {}) {
  const dye = DYE[robe] || DYE.baek;
  return {
    crown,
    robe: dye.hex,
    robeDark: dye.dark,
    robeLight: dye.light,
    robeName: dye.name,
    robeBands: dye.bands || null,
    collar: extra.collar || 'kor',
    crownColor: extra.crownColor || DYE.heuk.hex,
    accent: extra.accent || '#d4af37',
    feather: extra.feather || 0,
    motif: extra.motif || null,
    belt: extra.belt || DYE.baek.hex,
    wide: extra.wide ?? true,
  };
}

// ───────────────────────── 고구려 ─────────────────────────
const G = 'goguryeo';
const GOG = {
  crownK: dress('baengnak', 'ogwang', { crownColor: DYE.baek.hex, accent: '#d4af37', belt: DYE.baek.hex, motif: 'samsogo' }),
  crownJa: dress('jara', 'ja', { crownColor: DYE.ja.hex, accent: '#d4af37', motif: 'samsogo' }),
  crownJa2: dress('jara', 'ja', { crownColor: DYE.ja.light, accent: '#c0c0c8', motif: 'samsogo' }),
  crownCheong: dress('cheongra', 'cheong', { crownColor: DYE.cheong.hex, accent: '#c0c0c8', motif: 'samsogo' }),
  crownGang: dress('gangra', 'hong', { crownColor: DYE.hong.hex, feather: 2, motif: 'samsogo' }),
  geon: dress('geon', 'baek', { crownColor: DYE.baek.hex, motif: 'samsogo', wide: false }),
};

/** @type {Record<string, Rank[]>} */
export const RANKS = {
  [G]: [
    { id: 'gog_king', name: '왕', hanja: '王', grade: '군주', slots: 0, cmd: 5000, dress: GOG.crownK,
      note: '왕은 오색(五彩) 옷을 입고 백라(白羅)로 관을 만들며, 혁대에 모두 금테(金釦)를 둘렀다.' },
    { id: 'daemangnaji', name: '대막리지', hanja: '大莫離支', grade: '특직', slots: 1, cmd: 4200, dress: GOG.crownJa,
      note: '12관등 위에 놓인 특직으로 나라의 군국대권을 쥔다. 연개소문이 왕을 시해하고 스스로 이 자리에 올랐다.' },
    { id: 'taedaehyeong', name: '태대형', hanja: '太大兄', grade: '상위', slots: 3, cmd: 3200, dress: GOG.crownJa,
      note: '‘형(兄)’ 계통의 으뜸. 귀자(貴者)는 자라관(紫羅冠)을 쓰고 금은으로 장식했다.' },
    { id: 'widudaehyeong', name: '위두대형', hanja: '位頭大兄', grade: '상위', slots: 4, cmd: 2600, dress: GOG.crownJa2,
      note: '대형 위에 두어 형(兄) 계통을 거느린 자리. 「조의두대형(皂衣頭大兄)」으로도 전한다.' },
    { id: 'daesaja', name: '대사자', hanja: '大使者', grade: '중위', slots: 6, cmd: 2000, dress: GOG.crownCheong,
      note: '‘사자(使者)’ 계통의 으뜸. 대신은 청라관(靑羅冠)을 썼다.' },
    { id: 'daehyeong', name: '대형', hanja: '大兄', grade: '중위', slots: 8, cmd: 1700, dress: GOG.crownCheong,
      note: '성주·군주를 겸하는 실무직. 7세기에 12관등 가운데 으뜸으로 올라섰다.' },
    { id: 'sohyeong', name: '소형', hanja: '小兄', grade: '하위', slots: 12, cmd: 1100, dress: GOG.crownGang,
      note: '그 다음은 강라관(絳羅冠)을 쓰고 조우(鳥羽) 둘을 꽂았다.' },
    { id: 'sosaja', name: '소사자', hanja: '小使者', grade: '하위', slots: 0, cmd: 700, dress: GOG.crownGang,
      note: '사자(使者) 계통의 말단 관등.' },
    { id: 'seonin', name: '선인', hanja: '先人', grade: '사인', slots: 0, cmd: 300, dress: GOG.geon,
      note: '관등 아래의 사인(士人). 대소(大袖)에 대구고(大口袴), 황혁리(黃革履)를 신는다.' },
  ],
  // ───────────────────────── 백제 ─────────────────────────
  baekje: [
    { id: 'bae_king', name: '왕', hanja: '王', grade: '군주', slots: 0, cmd: 5000, dress: dress('ora', 'ja', { accent: '#c0c0c8', motif: 'yeonhwa', belt: DYE.baek.hex }),
      note: '왕은 자색 대소매(紫大袖)에 청금고(靑錦袴), 소피대(素皮帶), 오라관(烏羅冠)을 쓰고 관을 은화(銀花)로 장식했다.' },
    { id: 'jwapyeong', name: '좌평', hanja: '佐平', grade: '1품', slots: 5, cmd: 4200, dress: dress('eunhwa', 'ja', { crownColor: DYE.ja.dark, accent: '#dfe4ea', motif: 'yeonhwa' }),
      note: '다섯 자리로 정원(定員)이 고정된 1품. 내정·병권을 나누어 맡은 대신이다.' },
    { id: 'dalsol', name: '달솔', hanja: '達率', grade: '2품', slots: 6, cmd: 3400, dress: dress('eunhwa', 'ja', { crownColor: DYE.ja.dark, accent: '#dfe4ea', motif: 'yeonhwa' }),
      note: '정원 서른 명의 2품. 6품 이상은 모두 관에 은화를 달았다.' },
    { id: 'eunsol', name: '은솔', hanja: '恩率', grade: '3품', slots: 8, cmd: 2900, dress: dress('eunhwa', 'ja', { crownColor: DYE.ja.dark, accent: '#dfe4ea', motif: 'yeonhwa' }),
      note: '‘륩니다(率)’ 계통의 3품. 공복은 자색이다.' },
    { id: 'deoksol', name: '덕솔', hanja: '德率', grade: '4품', slots: 10, cmd: 2400, dress: dress('eunhwa', 'ja', { crownColor: DYE.ja.dark, accent: '#dfe4ea', motif: 'yeonhwa' }),
      note: '‘륩니다’ 계통의 4품. 지방의 담로를 다스리기도 했다.' },
    { id: 'hansol', name: '한솔', hanja: '扞率', grade: '5품', slots: 12, cmd: 2000, dress: dress('eunhwa', 'ja', { crownColor: DYE.ja.dark, accent: '#dfe4ea', motif: 'yeonhwa' }),
      note: '‘륩니다’ 계통의 5품.' },
    { id: 'nasol', name: '나솔', hanja: '奈率', grade: '6품', slots: 0, cmd: 1600, dress: dress('eunhwa', 'ja', { crownColor: DYE.ja.dark, accent: '#dfe4ea', motif: 'yeonhwa' }),
      note: '‘륩니다’ 계통의 6품. 은화관(銀花冠)을 쓸 수 있는 마지막 품계다.' },
    { id: 'jangdeok', name: '장덕', hanja: '將德', grade: '7품', slots: 0, cmd: 1100, dress: dress('geon', 'bi', { crownColor: DYE.heuk.hex, belt: DYE.ja.hex, motif: 'yeonhwa' }),
      note: '‘덕(德)’ 계통의 7품. 공복은 비색(緋色)에 자색 띠.' },
    { id: 'sideok', name: '시덕', hanja: '施德', grade: '8품', slots: 0, cmd: 850, dress: dress('geon', 'bi', { crownColor: DYE.heuk.hex, belt: DYE.bi.hex, motif: 'yeonhwa', wide: false }),
      note: '8품. 비색 띠.' },
    { id: 'godeok', name: '고덕', hanja: '固德', grade: '9품~12품', slots: 0, cmd: 550, dress: dress('geon', 'cheong', { crownColor: DYE.heuk.hex, belt: DYE.cheong.hex, wide: false }),
      note: '고덕·계덕·대덕·문독을 아우르는 품계. 공복은 청색에 청색 띠.' },
    { id: 'jwagun', name: '좌군', hanja: '左軍', grade: '13품~16품', slots: 0, cmd: 250, dress: dress('geon', 'cheong', { crownColor: DYE.heuk.hex, belt: DYE.cheong.hex, wide: false }),
      note: '좌군·우군·무관·문관의 말단 품계. 흰 가죽 신(白韋履)을 신었다.' },
  ],
  // ───────────────────────── 신라 ─────────────────────────
  silla: [
    { id: 'sil_king', name: '왕', hanja: '王', grade: '군주', slots: 0, cmd: 5000, dress: dress('geumgwan', 'ja', { accent: '#e6c34a', motif: 'gokok', belt: '#e6c34a' }),
      note: '왕은 금관(金冠)을 쓰고 자색 공복에 금 허리띠를 둘렀다. 금관의 나뭇가지와 사슴뿔, 매달린 곡옥이 나라의 위엄을 드러낸다.' },
    { id: 'ibeolchan', name: '이벌찬', hanja: '伊罰湌', grade: '1등', slots: 1, cmd: 4200, minBone: 1, relaxYear: 654, relaxTo: 2, dress: dress('gilt', 'ja', { motif: 'gokok', belt: '#e6c34a' }),
      note: '17관등의 으뜸. 상대등(上大等)이 겸하는 자리로 성골만이 올 수 있었다.' },
    { id: 'ichan', name: '이찬', hanja: '飡', grade: '2등', slots: 1, cmd: 3800, minBone: 1, relaxYear: 654, relaxTo: 2, dress: dress('gilt', 'ja', { motif: 'gokok', belt: '#e6c34a' }),
      note: '2등. 태종무열왕 이후에는 왕의 아우와 아들이 서는 자리가 되었다.' },
    { id: 'japchan', name: '잡찬', hanja: '雜飡', grade: '3등', slots: 1, cmd: 3400, minBone: 1, relaxYear: 654, relaxTo: 2, dress: dress('gilt', 'ja', { motif: 'gokok', belt: '#c9a23a' }),
      note: '3등. 성골·진골의 대신.' },
    { id: 'pajinchan', name: '파진찬', hanja: '波珍飡', grade: '4등', slots: 1, cmd: 3100, minBone: 1, relaxYear: 654, relaxTo: 2, dress: dress('gilt', 'ja', { motif: 'gokok', belt: '#c9a23a' }),
      note: '4등.' },
    { id: 'daeahan', name: '대아찬', hanja: '大阿飡', grade: '5등', slots: 1, cmd: 2900, minBone: 1, relaxYear: 654, relaxTo: 2, dress: dress('gilt', 'ja', { motif: 'gokok', belt: '#c9a23a' }),
      note: '5등. 무열왕 이후 진골도 이 자리에 올랐다.' },
    { id: 'ahan', name: '아찬', hanja: '阿飡', grade: '6등', slots: 4, cmd: 2300, minBone: 3, dress: dress('gilt', 'bi', { motif: 'gokok', belt: DYE.baek.hex }),
      note: '6등. 6두품이 오를 수 있는 마지막 자리다.' },
    { id: 'ilgilchan', name: '일길찬', hanja: '壹吉飡', grade: '7등', slots: 4, cmd: 2000, minBone: 2, dress: dress('jouwugwan', 'bi', { feather: 2, motif: 'gokok', belt: DYE.baek.hex }),
      note: '7등. 조우관(鳥羽冠)에 비색 공복.' },
    { id: 'sachan', name: '사찬', hanja: '沙飡', grade: '8등', slots: 5, cmd: 1800, minBone: 2, dress: dress('jouwugwan', 'bi', { feather: 2, motif: 'gokok', belt: DYE.baek.hex }),
      note: '8등.' },
    { id: 'geupsabeolchan', name: '급사벌찬', hanja: '級飡', grade: '9등', slots: 6, cmd: 1600, minBone: 2, dress: dress('danghang', 'bi', { motif: 'gokok', belt: DYE.baek.hex }),
      note: '9등. 당항(唐袷)이라는 건(巾)을 쓰고 비색 공복.' },
    { id: 'daesa', name: '대사', hanja: '大舍', grade: '10등', slots: 0, cmd: 1200, minBone: 3, dress: dress('danghang', 'cheong', { motif: 'gokok', belt: DYE.cheong.hex, wide: false }),
      note: '10등. 청색 공복.' },
    { id: 'saji', name: '사지', hanja: '舍知', grade: '11등', slots: 0, cmd: 950, minBone: 3, dress: dress('danghang', 'cheong', { motif: 'gokok', belt: DYE.cheong.hex, wide: false }),
      note: '11등. 청색 공복.' },
    { id: 'gilsa', name: '길사', hanja: '吉士', grade: '12등', slots: 0, cmd: 700, minBone: 4, dress: dress('danghang', 'cheong', { belt: DYE.cheong.hex, wide: false }),
      note: '12등.' },
    { id: 'daeo', name: '대오', hanja: '大烏', grade: '13등', slots: 0, cmd: 500, minBone: 4, dress: dress('danghang', 'hwang', { belt: DYE.hwang.dark, wide: false }),
      note: '13등. 황색 공복.' },
    { id: 'soo', name: '소오', hanja: '小烏', grade: '14등', slots: 0, cmd: 380, minBone: 4, dress: dress('danghang', 'hwang', { belt: DYE.hwang.dark, wide: false }),
      note: '14등.' },
    { id: 'daejo', name: '대조', hanja: '大造', grade: '15등', slots: 0, cmd: 250, minBone: 5, dress: dress('topknot', 'baek', { belt: DYE.baek.dark, wide: false }),
      note: '15등. 사두품 이하의 신분은 여기서 머문다. 기와집을 지을 수 없고 행차의 의장도 제한되었다.' },
    { id: 'sojo', name: '소조', hanja: '小造', grade: '16등~17등', slots: 0, cmd: 120, minBone: 6, dress: dress('topknot', 'baek', { belt: DYE.baek.dark, wide: false }),
      note: '소조·육위(率干)를 아우르는 말단 관등.' },
  ],
  // ───────────────────────── 당 ─────────────────────────
  tang: [
    { id: 'tang_emperor', name: '황제', hanja: '皇帝', grade: '천자', slots: 0, cmd: 6000, dress: dress('bokdu', 'hawk', { collar: 'tang', motif: 'boxang', belt: DYE.heuk.hex }),
      note: '황제는 복두(幞頭)에 황포(黃袍). 황색은 수 말년 이래 천자의 전용 색이 되었다.' },
    { id: 'gong', name: '국공·삼공', hanja: '國公 三公', grade: '正一品~從二品', slots: 8, cmd: 4200, dress: dress('bokdu', 'ja', { collar: 'tang', motif: 'boxang', belt: '#d4af37' }),
      note: '국공(國公)의 작과 삼공·삼사. 삼품 이상은 자색(紫) 관복에 금옥대.' },
    { id: 'sangseo', name: '상서·대총관', hanja: '尙書 大總管', grade: '正三品', slots: 8, cmd: 3400, dress: dress('bokdu', 'ja', { collar: 'tang', motif: 'boxang', belt: '#d4af37' }),
      note: '육부의 상서와 행군대총관. 자색 관복.' },
    { id: 'sirang', name: '시랑·장군', hanja: '侍郎 將軍', grade: '正四品~從五品', slots: 14, cmd: 2500, dress: dress('bokdu', 'bi', { collar: 'tang', motif: 'boxang', belt: '#d4af37' }),
      note: '육부 시랑과 근위의 장군. 사품은 심비(深緋), 오품은 양비(淺緋).' },
    { id: 'nangjung', name: '낭중·장사', hanja: '郎中 長史', grade: '正六品~從七品', slots: 0, cmd: 1700, dress: dress('bokdu', 'nogok', { collar: 'tang', belt: '#c0c0c8' }),
      note: '육품은 심록(深綠), 칠품은 양록(淺綠)에 은대.' },
    { id: 'gyowi', name: '교위·참군', hanja: '校尉 參軍', grade: '正八品~從九品', slots: 0, cmd: 1000, dress: dress('bokdu', 'cheong', { collar: 'tang', belt: '#b08d57', wide: false }),
      note: '팔품은 심청(深靑), 구품은 양청(淺靑)에 유석대.' },
    { id: 'baegui', name: '백의', hanja: '白衣', grade: '무관', slots: 0, cmd: 300, dress: dress('bokdu', 'baek', { collar: 'tang', belt: DYE.baek.dark, wide: false }),
      note: '관직 없는 재사(才士). 설인귀도 백의로 종군하여 안시성에서 이름을 떨쳤다.' },
  ],
  // ───────────────────────── 왜 ─────────────────────────
  wa: [
    { id: 'wa_emperor', name: '천황', hanja: '天皇', grade: '옥체', slots: 0, cmd: 4500, dress: dress('kanmuri', 'ozin', { collar: 'wa', motif: 'naiko', accent: '#e6c34a', belt: DYE.baek.hex }),
      note: '왕은 관(冠)에 금식을 얹고 황단(黃丹) 빛깔의 옷을 입었다.' },
    { id: 'daedeok', name: '대덕', hanja: '大德', grade: '1위', slots: 3, cmd: 4000, dress: dress('kanmuri', 'ja', { collar: 'wa', motif: 'naiko', crownColor: DYE.ja.hex }),
      note: '관위의 으뜸. 자색(紫)으로 품계를 나타낸다.' },
    { id: 'sodeok', name: '소덕', hanja: '小德', grade: '2위', slots: 3, cmd: 3400, dress: dress('kanmuri', 'ja', { collar: 'wa', motif: 'naiko', crownColor: DYE.ja.light }),
      note: '자색.' },
    { id: 'daein', name: '대인', hanja: '大仁', grade: '3위', slots: 4, cmd: 2800, dress: dress('kanmuri', 'cheong', { collar: 'wa', crownColor: DYE.cheong.hex }),
      note: '인(仁)은 청색(靑).' },
    { id: 'soin', name: '소인', hanja: '小仁', grade: '4위', slots: 4, cmd: 2400, dress: dress('kanmuri', 'cheong', { collar: 'wa', crownColor: DYE.cheong.light }),
      note: '청색.' },
    { id: 'daerye', name: '대례', hanja: '大禮', grade: '5위', slots: 5, cmd: 2000, dress: dress('kanmuri', 'jeok', { collar: 'wa', crownColor: DYE.jeok.hex }),
      note: '례(禮)는 적색(赤).' },
    { id: 'sorye', name: '소례', hanja: '小禮', grade: '6위', slots: 5, cmd: 1700, dress: dress('kanmuri', 'jeok', { collar: 'wa', crownColor: DYE.jeok.light }),
      note: '적색.' },
    { id: 'daesin', name: '대신', hanja: '大信', grade: '7위', slots: 6, cmd: 1400, dress: dress('kanmuri', 'hwang', { collar: 'wa', crownColor: DYE.hwang.dark }),
      note: '신(信)은 황색(黃).' },
    { id: 'sosin', name: '소신', hanja: '小信', grade: '8위', slots: 6, cmd: 1200, dress: dress('kanmuri', 'hwang', { collar: 'wa', crownColor: DYE.hwang.dark }),
      note: '황색.' },
    { id: 'daeui', name: '대의', hanja: '大義', grade: '9위', slots: 0, cmd: 900, dress: dress('kanmuri', 'baek', { collar: 'wa', wide: false }),
      note: '의(義)는 백색(白).' },
    { id: 'souui', name: '소의', hanja: '小義', grade: '10위', slots: 0, cmd: 700, dress: dress('kanmuri', 'baek', { collar: 'wa', wide: false }),
      note: '백색.' },
    { id: 'daeji', name: '대지', hanja: '大智', grade: '11위', slots: 0, cmd: 450, dress: dress('kanmuri', 'heuk', { collar: 'wa', wide: false }),
      note: '지(智)는 흑색(黑).' },
    { id: 'soji', name: '소지', hanja: '小智', grade: '12위', slots: 0, cmd: 250, dress: dress('kanmuri', 'heuk', { collar: 'wa', wide: false }),
      note: '흑색. 여기까지가 덕·인·례·신·의·지에 대소를 더한 열두 관위다.' },
  ],
  // ───────────────────────── 재야 ─────────────────────────
  neutral: [
    { id: 'neu_chief', name: '족장', hanja: '酋長', grade: '군주', slots: 0, cmd: 3500, dress: dress('pimacap', 'ta', { collar: 'fur', motif: null, belt: DYE.heuk.hex }),
      note: '부여·말갈·거란·흑수의 족장. 모피를 두른 갓에 가죽옷을 입는다.' },
    { id: 'neu_elder', name: '노인(老人)', hanja: '老人', grade: '원로', slots: 4, cmd: 1800, dress: dress('topknot', 'ta', { collar: 'fur', belt: DYE.heuk.hex, motif: null }),
      note: '부족의 원로. 상투에 머리띠를 두른다.' },
    { id: 'neu_warrior', name: '무사', hanja: '武士', grade: '전사', slots: 0, cmd: 900, dress: dress('topknot', 'jam', { collar: 'fur', belt: DYE.heuk.hex, wide: false }),
      note: '부족의 전사.' },
    { id: 'neu_common', name: '백성', hanja: '百姓', grade: '평민', slots: 0, cmd: 300, dress: dress('topknot', 'baek', { collar: 'fur', belt: DYE.baek.dark, wide: false }),
      note: '목축과 사냥으로 사는 백성.' },
  ],
};

/** 도감용: 세력별 복식제 설명 */
export const DRESS_LORE = {
  goguryeo: {
    title: '뿔깎지 관과 조우(鳥羽)',
    text: '고구려는 오방색(五方色)을 즐겨 썼다. 왕은 오색 옷에 흰 비단 관을 쓰고 금테 띠를 둘렀다. 신하의 대신은 푸른 비단 관(靑羅冠), 그 다음은 진홍 관(絳羅冠)에 새 깃털 두 개를 꽂고, 귀족은 보라 비단 관(紫羅冠)에 금은을 장식했다. 옷은 큰 소매의 저고리(大袖衫)에 통이 넓은 바지(大口袴), 가죽 띠에 노란 가죽 신을 신었다. 무덤 벽화의 인물들은 뿔깎지 같은 갓이나 꽃모자를 쓰고, 여인들은 주름 치마에 스카프를 두르고 있다.',
    rankText: '12관등은 ‘형(兄)’ 계통과 ‘사자(使者)’ 계통으로 나뉜다. 기록마다 순서가 조금씩 달라 여기서는 대표적인 이름으로 재구성했다. 연개소문은 그 위에 대막리지라는 자리를 세워 왕을 대신해 나라를 다스렸다.',
  },
  baekje: {
    title: '은화관(銀花冠)과 자색 대소매',
    text: '백제의 관등은 16품이다. 1품 좌평은 다섯 자리, 2품 달솔은 서른 자리로 정원이 정해져 있었다. 6품 나솔까지는 관에 은으로 만든 꽃(銀華)을 달았고, 왕은 보라색 대소매에 검은 오라관(烏羅冠)을 썼다. 7품 장덕부터는 옷과 띠의 색으로 품계를 구별했다. 관등은 문신(文臣)과 무신(武臣)의 길로 나뉘어 나라의 관제가 삼국 가운데 가장 짜여 있었다.',
    rankText: '『통전』은 率 계통의 관등은 자색, 德 계통은 비색, 그 아래는 청색 옷을 입었다고 전한다. 게임은 이 3색 공복제를 따른다.',
  },
  silla: {
    title: '금관과 골품(骨品)',
    text: '신라는 태어난 골품으로 입을 수 있는 옷과 오를 수 있는 벼슬이 정해졌다. 성골은 왕비와 왕이 되고, 진골은 대신이 된다. 공복은 관등에 따라 자·비·청·황의 네 색으로 나뉘고, 15등 이하의 두품(頭品)은 기와집을 지을 수도 행차의 의장을 갖출 수도 없었다. 왕과 왕족은 나뭇가지와 사슴뿔 모양의 금관에 곡옥을 매달았고, 귀족은 도금동관이나 새 깃털 관(鳥羽冠)을, 실무자는 당항(唐袷)이라는 건(巾)을 썼다.',
    rankText: '6두품은 6등 아찬까지만, 두품 아래는 더 낮은 자리에서 머문다. 654년 진골의 김춘추가 왕이 된 뒤에야 5등 대아찬까지 열렸다. 가야는 이미 신라에 속했지만, 대가야 왕실의 후예인 김유신처럼 가야의 핏줄이 신라의 장군이 되었다.',
  },
  tang: {
    title: '원령포(圓領袍)와 복두(幞頭)',
    text: '당의 관복은 둥근 깃의 좁은 소매 포(袍)에 검은 천관(幞頭)을 쓰고 검은 가죽 장화를 신는다. 색으로 품계를 나타내는 것이 특징이다. 삼품 이상은 자색, 사품·오품은 비색, 육품·칠품은 녹색, 팔품·구품은 청색이며 띠의 금속도 품계에 따라 다르다. 황색은 수 말년 이후 천자만 입을 수 있었다.',
    rankText: '당은 9품으로 관등을 나누고 정(正)·종(從)으로 세분했다. 삼성(三省)과 육부(六部)가 나라의 정사를 맡고, 군사는 행군대총관이 임시로 임명되었다.',
  },
  wa: {
    title: '관위(冠位)와 여섯 빛깔',
    text: '왜는 7세기 초부터 관(冠)의 빛깔로 품계를 나타냈다. 덕·인·례·신·의·지 여섯 글자에 크고 작음을 더해 열두 관위를 두고, 자·청·적·황·백·흑으로 구별했다. 옷은 낙(絡)이라 부르는 호화로운 비단옷과 다라(多羅)가 있었고, 남자는 바지(袴)에 상의를 입었다. 645년 다이카 개신 뒤로는 당의 제도가 하나씩 들어와 관제와 복식이 바뀌어 간다.',
    rankText: '『일본서기』는 603년에 관위 12계를 세웠다고 전한다. 이 뒤 19계·26계로 늘어나고, 701년 대보율령에서야 옷 색깔까지 법으로 정해졌다.',
  },
  neutral: {
    title: '말갈·거란의 풍속',
    text: '만주와 흑룡강 유역의 부족들은 말을 타고 사냥과 약탈으로 살았다. 모피를 두른 갓에 가죽옷을 입고 상투를 틀었다. 부여는 온화하고 농사를 지었으며, 말갈은 흉悍하여 고구려에 병사를 보내기도 하고 변경을 약탈하기도 했다.',
    rankText: '족장 밑에 원로와 전사가 있다. 정복하거나 족장을 등용해 세력에 편입할 수 있다.',
  },
};

export const BONES = {
  seonggol: { id: 1, key: 'seonggol', name: '성골', hanja: '聖骨', desc: '왕비와 왕이 되는 신분. 진골과 달리 뼈가 다르다 하여 성골이라 불렀다.' },
  jingol: { id: 2, key: 'jingol', name: '진골', hanja: '眞骨', desc: '김·박·석 씨의 귀족. 대신이 되어 6등 아찬까지, 654년 이후에는 5등 대아찬까지 오른다.' },
  yukdupum: { id: 3, key: 'yukdupum', name: '육두품', hanja: '六頭品', desc: '진골 다음가는 신분. 6등 아찬이 한계라 재능이 있어도 더 오르지 못했다.' },
  odupum: { id: 4, key: 'odupum', name: '오두품', hanja: '五頭品', desc: '중인(中人) 신분. 12등 길사까지.' },
  sadupum: { id: 5, key: 'sadupum', name: '사두품', hanja: '四頭品', desc: '15등 대조까지 오를 수 있다. 기와집을 지을 수 없다.' },
  pyeongmin: { id: 6, key: 'pyeongmin', name: '평민', hanja: '平人', desc: '농사와 장사로 사는 백성. 벼슬의 길이 거의 막혀 있다.' },
};
export const BONE_IDS = Object.keys(BONES);
export const boneById = (id) => BONES[id] || BONES.pyeongmin;

/** 관등 하나가 지금 신라에서 요구하는 최소 골품 단계 */
export function rankMinBone(factionId, rank, year) {
  if (factionId !== 'silla' || !rank || rank.minBone == null) return 0;
  if (rank.relaxYear && year >= rank.relaxYear) return rank.relaxTo;
  return rank.minBone;
}

export const rankList = (fid) => RANKS[fid] || RANKS.neutral;
