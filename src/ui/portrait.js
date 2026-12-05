// 방향 A(수묵·금박) 고증 일러스트 초상화 + 의관 도감 SVG 복식 도해
import { hashString } from '../core/rng.js';
import { rankOf } from '../engine/state.js';
import { FACTIONS } from '../data/factions.js';
import { RANKS } from '../data/ranks.js';

const FEMALE_IDS = new Set([
  'seondeok', 'jindeok', 'kogyoku', 'myeonghwa', 'seolhwa', 'yeongrang',
]);

/** 7세기 고증 검수를 통과한 수묵·금박 일러스트 초상화 매핑 */
const HERO_PORTRAITS = {
  // 고구려
  bojang: 'assets/web/portraits/bojang.webp',
  yeon_gaesomun: 'assets/web/portraits/yeon_gaesomun.webp',
  yeon_namsaeng: 'assets/web/portraits/yeon_gaesomun.webp',
  yeon_namgeon: 'assets/web/portraits/yeon_gaesomun.webp',
  yang_manchun: 'assets/web/portraits/yang_manchun.webp',
  go_yeonsu: 'assets/web/portraits/yang_manchun.webp',
  go_hyejin: 'assets/web/portraits/yang_manchun.webp',
  // 백제
  uija: 'assets/web/portraits/uija.webp',
  buyeo_pung: 'assets/web/portraits/uija.webp',
  gyebaek: 'assets/web/portraits/gyebaek.webp',
  heukchi_sangji: 'assets/web/portraits/gyebaek.webp',
  boksin: 'assets/web/portraits/gyebaek.webp',
  seongchung: 'assets/web/portraits/uija.webp',
  heungsu: 'assets/web/portraits/uija.webp',
  // 신라·가야
  seondeok: 'assets/web/portraits/seondeok.webp',
  jindeok: 'assets/web/portraits/seondeok.webp',
  kim_chunchu: 'assets/web/portraits/kim_chunchu.webp',
  kim_beopmin: 'assets/web/portraits/kim_chunchu.webp',
  kim_yusin: 'assets/web/portraits/kim_yusin.webp',
  kim_inmun: 'assets/web/portraits/kim_chunchu.webp',
  gwanchang: 'assets/web/portraits/hwarang_youth.webp',
  ban_gul: 'assets/web/portraits/hwarang_youth.webp',
  kim_pumil: 'assets/web/portraits/kim_yusin.webp',
  bidam: 'assets/web/portraits/kim_yusin.webp',
  // 당
  taizong: 'assets/web/portraits/taizong.webp',
  gaozong: 'assets/web/portraits/taizong.webp',
  li_ji: 'assets/web/portraits/su_dingfang.webp',
  su_dingfang: 'assets/web/portraits/su_dingfang.webp',
  xue_rengui: 'assets/web/portraits/su_dingfang.webp',
  liu_renyuan: 'assets/web/portraits/su_dingfang.webp',
  liu_rengui: 'assets/web/portraits/su_dingfang.webp',
  // 왜 (아스카)
  kogyoku: 'assets/web/portraits/kogyoku.webp',
  kotoku: 'assets/web/portraits/nakanooe.webp',
  nakanooe: 'assets/web/portraits/nakanooe.webp',
  nakatomi_kamatari: 'assets/web/portraits/nakanooe.webp',
  abe_hirafu: 'assets/web/portraits/nakanooe.webp',
  kamitsukeno: 'assets/web/portraits/nakanooe.webp',
};

/** 일반 장수용 세력·계급·문무 아키타입 고증 초상화 */
export function portraitImageFor(state, officer, factionOverride) {
  if (officer && HERO_PORTRAITS[officer.id]) return HERO_PORTRAITS[officer.id];
  const fid = factionOverride || (officer && officer.faction) || 'neutral';
  const isFemale = officer ? FEMALE_IDS.has(officer.id) : false;
  const isRuler = officer && state?.factions?.[fid]?.ruler === officer.id;
  const isWarrior = officer ? (officer.war + officer.lead >= officer.int + officer.pol) : true;
  const age = officer && state ? Math.max(15, state.turn.year - officer.birth) : 32;

  if (fid === 'goguryeo') {
    if (isRuler) return 'assets/web/portraits/bojang.webp';
    return isWarrior ? 'assets/web/portraits/yang_manchun.webp' : 'assets/web/portraits/yeon_gaesomun.webp';
  }
  if (fid === 'baekje') {
    if (isRuler) return 'assets/web/portraits/uija.webp';
    return isWarrior ? 'assets/web/portraits/gyebaek.webp' : 'assets/web/portraits/uija.webp';
  }
  if (fid === 'silla') {
    if (isFemale) return 'assets/web/portraits/seondeok.webp';
    if (age <= 28 && isWarrior) return 'assets/web/portraits/hwarang_youth.webp';
    return isWarrior ? 'assets/web/portraits/kim_yusin.webp' : 'assets/web/portraits/kim_chunchu.webp';
  }
  if (fid === 'tang') {
    if (isRuler) return 'assets/web/portraits/taizong.webp';
    return isWarrior ? 'assets/web/portraits/su_dingfang.webp' : 'assets/web/portraits/taizong.webp';
  }
  if (fid === 'wa') {
    if (isFemale) return 'assets/web/portraits/kogyoku.webp';
    return 'assets/web/portraits/nakanooe.webp';
  }
  return 'assets/web/portraits/neutral_chief.webp';
}

const SKIN_TONES = ['#f0cfb2', '#e8c19e', '#dfb48f', '#f4d8be'];
const SKIN_SHADOW = ['#d5ae8b', '#ca9d77', '#c19069', '#dab798'];

function pick(arr, h, shift) {
  return arr[((h >>> shift) & 0xff) % arr.length];
}

function renderMotif(motif, color) {
  if (motif === 'samsogo') {
    return `<g opacity="0.22" stroke="${color}" fill="none" stroke-width="1.3">
      <circle cx="80" cy="24" r="11"/>
      <path d="M74 25 Q80 18 86 25 M76 28 L80 23 L84 28 M80 23 L80 31"/>
    </g>`;
  }
  if (motif === 'yeonhwa') {
    return `<g opacity="0.22" fill="${color}">
      <ellipse cx="80" cy="22" rx="4" ry="8"/>
      <ellipse cx="73" cy="25" rx="4" ry="7" transform="rotate(-35 73 25)"/>
      <ellipse cx="87" cy="25" rx="4" ry="7" transform="rotate(35 87 25)"/>
    </g>`;
  }
  if (motif === 'gokok') {
    return `<g opacity="0.24" fill="${color}">
      <path d="M81 15 C88 15 89 24 83 28 C78 31 74 28 76 25 C79 24 81 22 79 19 C77 17 78 15 81 15 Z"/>
    </g>`;
  }
  if (motif === 'boxang') {
    return `<g opacity="0.22" stroke="${color}" fill="none" stroke-width="1.2">
      <circle cx="80" cy="23" r="6"/>
      <circle cx="80" cy="23" r="11" stroke-dasharray="3 2"/>
    </g>`;
  }
  if (motif === 'naiko') {
    return `<g opacity="0.22" stroke="${color}" fill="none" stroke-width="1.3">
      <circle cx="80" cy="23" r="10"/>
      <path d="M72 23 Q76 17 80 23 Q84 17 88 23 M72 23 Q76 29 80 23 Q84 29 88 23"/>
    </g>`;
  }
  return '';
}

function renderFeathers(count, accent) {
  if (!count) return '';
  return `<g>
    <path d="M40 31 C28 19 25 9 31 6 C35 12 39 20 43 29 Z" fill="#efe6d2" stroke="#5b4c3a" stroke-width="0.9"/>
    <path d="M40 31 C33 21 31 13 33 8" stroke="${accent}" stroke-width="1.1" fill="none"/>
    <path d="M60 31 C72 19 75 9 69 6 C65 12 61 20 57 29 Z" fill="#efe6d2" stroke="#5b4c3a" stroke-width="0.9"/>
    <path d="M60 31 C67 21 69 13 67 8" stroke="${accent}" stroke-width="1.1" fill="none"/>
  </g>`;
}

function renderCrown(dress, hairColor) {
  const c = dress.crown;
  const col = dress.crownColor || '#262322';
  const acc = dress.accent || '#d4af37';
  const feathers = renderFeathers(dress.feather, acc);

  switch (c) {
    case 'baengnak':
      return `${feathers}<g>
        <path d="M31 37 Q50 11 69 37 Z" fill="#f6f1e6" stroke="#7d6c55" stroke-width="1.2"/>
        <path d="M30 36 Q50 31 70 36 L68 41 Q50 37 32 41 Z" fill="${acc}" stroke="#6c5015" stroke-width="0.8"/>
        <circle cx="50" cy="24" r="3.2" fill="${acc}" stroke="#6c5015" stroke-width="0.7"/>
      </g>`;
    case 'jara':
      return `${feathers}<g>
        <path d="M33 38 L39 17 Q50 13 61 17 L67 38 Z" fill="${col}" stroke="#241628" stroke-width="1.1"/>
        <path d="M32 36 Q50 32 68 36 L67 40 Q50 37 33 40 Z" fill="${acc}" stroke="#4b3811" stroke-width="0.7"/>
        <path d="M44 26 L50 19 L56 26 L50 31 Z" fill="${acc}" opacity="0.9"/>
      </g>`;
    case 'cheongra':
      return `${feathers}<g>
        <path d="M34 38 L40 19 Q50 15 60 19 L66 38 Z" fill="${col}" stroke="#143240" stroke-width="1.1"/>
        <rect x="33" y="34" width="34" height="4.5" rx="2" fill="${acc}" opacity="0.85"/>
      </g>`;
    case 'gangra':
      return `${feathers}<g>
        <path d="M35 38 L41 21 Q50 17 59 21 L65 38 Z" fill="${col}" stroke="#501217" stroke-width="1.1"/>
        <rect x="34" y="35" width="32" height="4" rx="1.5" fill="${acc}"/>
      </g>`;
    case 'ora':
      return `<g>
        <path d="M32 37 L38 16 Q50 12 62 16 L68 37 Z" fill="#232022" stroke="#111" stroke-width="1.1"/>
        <path d="M31 35 Q50 31 69 35 L68 39 Q50 36 32 39 Z" fill="${acc}" stroke="#5b5f66" stroke-width="0.7"/>
        <path d="M50 13 L46 21 L50 19 L54 21 Z M42 20 L38 26 L44 25 Z M58 20 L62 26 L56 25 Z" fill="#eef3f8" stroke="#7c8591" stroke-width="0.6"/>
      </g>`;
    case 'eunhwa':
      return `<g>
        <path d="M34 38 L40 19 Q50 16 60 19 L66 38 Z" fill="${col}" stroke="#1c1125" stroke-width="1.1"/>
        <path d="M50 11 L47 21 L50 18 L53 21 Z" fill="#f0f4f8" stroke="#7c8691" stroke-width="0.6"/>
        <path d="M44 21 Q50 15 56 21" stroke="#eef3f8" stroke-width="1.5" fill="none"/>
        <rect x="33" y="34" width="34" height="4" rx="1.5" fill="#dfe4ea"/>
      </g>`;
    case 'geumgwan':
      return `<g>
        <rect x="31" y="32" width="38" height="7" rx="1.5" fill="#e8c246" stroke="#856312" stroke-width="0.9"/>
        <path d="M50 32 L50 10 M43 16 L57 16 M44 23 L56 23" stroke="#e8c246" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M38 32 L35 16 M33 22 L40 22 M62 32 L65 16 M60 22 L67 22" stroke="#e8c246" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="42" cy="27" r="2.2" fill="#2f8a68"/>
        <circle cx="58" cy="27" r="2.2" fill="#2f8a68"/>
        <circle cx="50" cy="19" r="2" fill="#2f8a68"/>
        <line x1="33" y1="39" x2="31" y2="52" stroke="#e8c246" stroke-width="1.4"/>
        <line x1="67" y1="39" x2="69" y2="52" stroke="#e8c246" stroke-width="1.4"/>
      </g>`;
    case 'gilt':
      return `<g>
        <rect x="33" y="33" width="34" height="6" rx="1.5" fill="#d9ad3b" stroke="#7d5c10" stroke-width="0.9"/>
        <path d="M50 33 L50 14 M44 21 L56 21 M39 33 L37 21 M61 33 L63 21" stroke="#d9ad3b" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="50" cy="26" r="1.8" fill="#2b7e60"/>
      </g>`;
    case 'jouwugwan':
      return `${feathers}<g>
        <path d="M34 38 L42 20 Q50 16 58 20 L66 38 Z" fill="#6b5133" stroke="#3c2b17" stroke-width="1.1"/>
        <rect x="33" y="34" width="34" height="4.5" rx="1.5" fill="#d9ad3b"/>
      </g>`;
    case 'danghang':
      return `<g>
        <path d="M33 38 Q35 21 50 20 Q65 21 67 38 Z" fill="#3a332d" stroke="#1e1915" stroke-width="1.1"/>
        <path d="M33 34 Q50 31 67 34 L66 38 Q50 36 34 38 Z" fill="${dress.robeLight}" opacity="0.8"/>
      </g>`;
    case 'bokdu':
      return `<g>
        <path d="M33 37 Q34 18 50 17 Q66 18 67 37 Z" fill="#232020" stroke="#0f0e0e" stroke-width="1.1"/>
        <path d="M39 20 Q50 14 61 20" stroke="#3f3a3a" stroke-width="2.2" fill="none"/>
        <path d="M33 34 C24 35 20 43 22 49 C25 45 29 40 34 38 Z" fill="#1c1919"/>
        <path d="M67 34 C76 35 80 43 78 49 C75 45 71 40 66 38 Z" fill="#1c1919"/>
        <rect x="34" y="34" width="32" height="3" fill="${acc}" opacity="0.7"/>
      </g>`;
    case 'kanmuri':
      return `<g>
        <path d="M34 37 L38 22 Q50 17 62 22 L66 37 Z" fill="${col}" stroke="#1c1816" stroke-width="1.1"/>
        <ellipse cx="50" cy="20" rx="10" ry="5" fill="${col}" stroke="#1c1816" stroke-width="0.9"/>
        <rect x="33" y="34" width="34" height="4" rx="1.5" fill="${acc}"/>
        <circle cx="50" cy="14" r="2.6" fill="${acc}"/>
      </g>`;
    case 'pimacap':
      return `<g>
        <path d="M30 39 Q32 16 50 15 Q68 16 70 39 Z" fill="#6b5037" stroke="#3b2a1b" stroke-width="1.2"/>
        <path d="M29 35 Q39 30 50 32 Q61 30 71 35 Q68 42 50 40 Q32 42 29 35 Z" fill="#b49a79" stroke="#5b4630" stroke-width="1"/>
      </g>`;
    case 'geon':
      return `<g>
        <path d="M33 38 Q35 22 50 21 Q65 22 67 38 Z" fill="${col}" stroke="#3e372f" stroke-width="1.1"/>
        <path d="M33 35 Q50 32 67 35" stroke="#5e5245" stroke-width="1.4" fill="none"/>
      </g>`;
    case 'topknot':
    default:
      return `<g>
        <ellipse cx="50" cy="22" rx="7" ry="6" fill="${hairColor}" stroke="#151210" stroke-width="0.9"/>
        <path d="M33 35 Q50 31 67 35 L66 38 Q50 35 34 38 Z" fill="${dress.belt || '#b9b2a2'}" stroke="#4e4236" stroke-width="0.7"/>
      </g>`;
  }
}

function renderRobe(dress) {
  const robe = dress.robe || '#8a6a4b';
  const dark = dress.robeDark || '#5b4630';
  const light = dress.robeLight || '#b89a77';
  const collar = dress.collar || 'kor';
  const belt = dress.belt || '#e9e3d5';
  const wide = dress.wide !== false;
  const shoulder = wide ? 'M12 100 C14 78 26 70 40 68 L60 68 C74 70 86 78 88 100 Z'
    : 'M18 100 C20 80 29 72 41 69 L59 69 C71 72 80 80 82 100 Z';

  let bands = '';
  if (dress.robeBands && dress.robeBands.length) {
    bands = dress.robeBands.map((b, i) =>
      `<rect x="${18 + i * 16}" y="76" width="8" height="24" fill="${b}" opacity="0.55"/>`
    ).join('');
  }

  let collarSvg = '';
  if (collar === 'tang') {
    collarSvg = `<path d="M40 68 Q50 79 60 68" fill="none" stroke="${dark}" stroke-width="4.2"/>
      <path d="M41 68 Q50 77 59 68" fill="none" stroke="${light}" stroke-width="1.6"/>
      <line x1="56" y1="74" x2="58" y2="98" stroke="${dark}" stroke-width="1.4" opacity="0.6"/>`;
  } else if (collar === 'fur') {
    collarSvg = `<path d="M36 68 Q50 82 64 68 L61 78 Q50 86 39 78 Z" fill="#c2ab8b" stroke="#5b4630" stroke-width="1"/>`;
  } else if (collar === 'wa') {
    collarSvg = `<path d="M39 68 L54 88 L61 68" fill="${light}" stroke="${dark}" stroke-width="1.3"/>
      <path d="M40 68 L51 84" stroke="#faf6ee" stroke-width="2.6"/>
      <path d="M60 68 L48 87" stroke="${dark}" stroke-width="3.2"/>`;
  } else {
    collarSvg = `<path d="M38 68 L50 87 L62 68" fill="#faf5ea" stroke="${dark}" stroke-width="1.2"/>
      <path d="M38 68 L53 91" stroke="${dark}" stroke-width="4.2"/>
      <path d="M38 68 L53 91" stroke="${light}" stroke-width="1.6"/>
      <path d="M62 68 L47 85" stroke="${dark}" stroke-width="3.4"/>`;
  }

  return `<g>
    <path d="${shoulder}" fill="${robe}" stroke="${dark}" stroke-width="1.4"/>
    ${bands}
    <path d="M24 88 Q50 83 76 88 L78 93 Q50 89 22 93 Z" fill="${belt}" stroke="${dark}" stroke-width="0.9" opacity="0.92"/>
    <rect x="46" y="85" width="8" height="7" rx="1.5" fill="${dress.accent || '#d4af37'}" stroke="#4e3810" stroke-width="0.7"/>
    ${collarSvg}
  </g>`;
}

/** 도감용 SVG 복식 도해 */
function renderDressDiagram(state, officer, opts = {}) {
  const size = opts.size || 64;
  const fid = opts.factionOverride || (officer && officer.faction) || 'neutral';
  const f = FACTIONS[fid] || FACTIONS.neutral;
  const rank = officer && state ? rankOf(state, officer) : null;
  const fallbackRank = (RANKS[fid] && RANKS[fid][RANKS[fid].length - 1]) || RANKS.neutral[3];
  const dress = opts.dressOverride || (rank && rank.dress) || fallbackRank.dress;

  const id = (officer && officer.id) || `sample_${fid}_${dress.crown}`;
  const h = hashString(id);
  const isFemale = officer ? FEMALE_IDS.has(officer.id) : false;
  const age = officer && state ? Math.max(15, state.turn.year - officer.birth) : 34;

  const skin = pick(SKIN_TONES, h, 0);
  const skinSh = pick(SKIN_SHADOW, h, 0);
  const hair = age >= 62 ? '#b8b2a8' : age >= 50 ? '#5b5550' : '#231d19';
  const browTilt = officer && officer.war >= 82 ? 2.4 : officer && officer.int >= 82 ? -0.8 : 0.8;
  const hasBeard = !isFemale && age >= 28 && (age >= 42 || (h & 3) !== 0);
  const fullBeard = hasBeard && (age >= 46 || ((h >>> 4) & 3) === 0);

  const bgGradId = `pg_${(h >>> 0).toString(36)}_${size}`;
  const facePath = isFemale
    ? 'M37 42 C37 56 42 65 50 66 C58 65 63 56 63 42 C63 32 57 27 50 27 C43 27 37 32 37 42 Z'
    : 'M36 42 C36 56 41 66 50 67 C59 66 64 56 64 42 C64 31 58 26 50 26 C42 26 36 31 36 42 Z';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    <defs>
      <linearGradient id="${bgGradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e2433"/>
        <stop offset="100%" stop-color="${f.color || '#7d7970'}" stop-opacity="0.45"/>
      </linearGradient>
    </defs>
    <rect width="100" height="100" fill="url(#${bgGradId})"/>
    ${renderMotif(dress.motif, '#f0d797')}
    ${renderRobe(dress)}
    <rect x="44" y="61" width="12" height="11" rx="3" fill="${skinSh}"/>
    <path d="M33 42 C32 30 40 24 50 24 C60 24 68 30 67 42 C68 50 65 56 63 58 L37 58 C35 56 32 50 33 42 Z" fill="${hair}"/>
    <ellipse cx="36" cy="48" rx="2.6" ry="4.4" fill="${skinSh}"/>
    <ellipse cx="64" cy="48" rx="2.6" ry="4.4" fill="${skinSh}"/>
    <path d="${facePath}" fill="${skin}" stroke="${skinSh}" stroke-width="0.9"/>
    <path d="M40 ${43 - browTilt * 0.4} Q43.5 ${41 - browTilt * 0.5} 47 ${43 + browTilt * 0.4}" stroke="${hair}" stroke-width="${isFemale ? 1.2 : 1.7}" fill="none" stroke-linecap="round"/>
    <path d="M53 ${43 + browTilt * 0.4} Q56.5 ${41 - browTilt * 0.5} 60 ${43 - browTilt * 0.4}" stroke="${hair}" stroke-width="${isFemale ? 1.2 : 1.7}" fill="none" stroke-linecap="round"/>
    <ellipse cx="43.5" cy="46.5" rx="2.1" ry="${isFemale ? 1.7 : 1.4}" fill="#1f1813"/>
    <ellipse cx="56.5" cy="46.5" rx="2.1" ry="${isFemale ? 1.7 : 1.4}" fill="#1f1813"/>
    <circle cx="44" cy="46" r="0.5" fill="#fff"/>
    <circle cx="57" cy="46" r="0.5" fill="#fff"/>
    <path d="M50 47 L49 53 L51.5 53.5" stroke="${skinSh}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    <path d="M46 58 Q50 ${isFemale ? 60 : 59} 54 58" stroke="${isFemale ? '#b44842' : '#8a5646'}" stroke-width="${isFemale ? 1.6 : 1.3}" fill="none" stroke-linecap="round"/>
    ${hasBeard ? `<path d="M43 56 Q50 54 57 56 Q55 58 50 57 Q45 58 43 56 Z" fill="${hair}" opacity="0.88"/>` : ''}
    ${fullBeard ? `<path d="M41 59 Q50 73 59 59 Q56 67 50 69 Q44 67 41 59 Z" fill="${hair}" opacity="0.85"/>` : ''}
    ${isFemale ? `<circle cx="40.5" cy="52" r="2.2" fill="#dc7d73" opacity="0.28"/><circle cx="59.5" cy="52" r="2.2" fill="#dc7d73" opacity="0.28"/>` : ''}
    ${renderCrown(dress, hair)}
  </svg>`;
}

/**
 * 장수의 방향 A 수묵·금박 초상화 HTML을 만든다.
 * 상단 공복 색 띠로 관등 복식을 표시하며, 일러스트 본체(우하단 포함)를 가리지 않는다.
 * @param {any} state
 * @param {any} officer
 * @param {{size?:number, dressOverride?:any, factionOverride?:string, diagram?:boolean}} [opts]
 */
export function renderPortrait(state, officer, opts = {}) {
  if (opts.diagram || opts.dressOverride) {
    return renderDressDiagram(state, officer, opts);
  }
  const fid = opts.factionOverride || (officer && officer.faction) || 'neutral';
  const rank = officer && state ? rankOf(state, officer) : null;
  const fallbackRank = (RANKS[fid] && RANKS[fid][RANKS[fid].length - 1]) || RANKS.neutral[3];
  const robeColor = (rank && rank.dress?.robe) || fallbackRank.dress?.robe || '#d4af64';
  const imgSrc = portraitImageFor(state, officer, opts.factionOverride);
  const alt = officer ? `${officer.name} 초상화` : '장수 초상화';
  return `<span class="portrait-wrap">
    <img class="portrait-img" src="${imgSrc}" alt="${alt}" loading="lazy" />
    <span class="portrait-rank-stripe" style="background:${robeColor};"></span>
  </span>`;
}

/** 도감용: 특정 관등(rank)의 복식·관모 SVG 도해 */
export function renderRankSample(fid, rank) {
  return renderDressDiagram(null, null, { size: 72, dressOverride: rank.dress, factionOverride: fid });
}
