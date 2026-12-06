// 인물별 초상화의 그림 문구를 만든다. 실행: node tools/gen_portrait_prompts.mjs [아이디 …]
// 결과는 tools/portrait_prompts.json 에 남는다 — 그림 도구에 넣은 문구를 되풀이해 다시 그리거나 고칠 수 있게 한다.
// 두고(화풍·구도·배경)는 모든 인물이 같고, 나라·신분의 옷차림과 얼굴 특징이 인물마다 다르다.
//   - 옷차림: 7세기 고증 (src/data/ranks.js 의 기록과 같은 준거). 신분(왕족·귀족·문관·무관·승려·재야·평민·부족)과
//     무관·문관(능력치)으로 정한다. 그림 도구에 참고 그림을 넘기면 얼굴까지 복사되므로 참고 그림은 쓰지 않는다
//   - 그림 도구는 "한국 사극"이라면 챙 넓은 갓을 그리기 쉽다. "갓은 안 됨"이라고 부정하면 오히려 그리므로,
//     머리에 쓴 것이 머리보다 좁고 정수리만 덮는다는 식으로 긍정해 적는다 (FRAME)
//   - 여자처럼 보리는 얼굴("가늘고 여린", "미인형")과 분장("볕에 그을린")은 뜻밖의 그림을 부른다 — 문구를 직접 고쳤다 (FACE_NOTES)
//   - 얼굴: 나이(출생연도)와 얼굴형·피부·눈썹·눈·코·입·수염·흉터·표정을 고르게 돌아가며 나눈다. 같은 가문은 얼굴형과 코를 공유한다
//   - 유명 인물은 일대기에 맞춘 얼굴을 손으로 적었다 (FACE_NOTES)
// 나이는 두 시나리오(645·660년)의 중간인 652년 기준으로 본다. 어느 판에서나 자연스러워야 하므로 20살부터 일흔 넷까지로 한정한다.
// 그림마다 이 문구로 그렸다. 다만 검수를 통과한 그림은 뒤늦게 문구를 다듬어도 다시 그리지 않았으므로, 처음 그림을 그릴 때와
// 글자가 조금 다를 수 있다 (검수에서 걸린 그림은 다듬은 문구로 다시 그렸다).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const load = (p) => import(pathToFileURL(join(root, p)).href);
const { SCENARIOS } = await load('src/data/scenarios.js');
const { createGame } = await load('src/engine/state.js');

/** 처음 14장으로 이미 제 얼굴이 있는 인물 (다시 그리지 않는다) */
export const KEEP = new Set(['bojang', 'yeon_gaesomun', 'yang_manchun', 'uija', 'gyebaek', 'seondeok', 'kim_chunchu', 'kim_yusin', 'taizong', 'su_dingfang', 'kogyoku', 'nakanooe']);
/** 여성 인물 */
export const WOMEN = new Set(['seondeok', 'jindeok', 'kogyoku', 'myunghwa', 'munhui', 'okchun']);
const MONKS = new Set(['dochim', 'beopran', 'shinseong']);
const HERMITS = new Set(['gohyun', 'wonpil']);
const ROYAL = new Set(['buyeo_pung', 'buyeo_yung', 'buyeo_tae', 'buyeo_hyo', 'munmu', 'kim_inmun', 'kotoku', 'otomo', 'li_zhi', 'li_xian', 'go_yeonsu', 'go_hyejin']);
/** 어느 판에서도 소속이 정해지지 않는 인물의 본래 나라 */
const NATION = { gohyun: 'silla', kimhun: 'silla', paryeon: 'silla', okchun: 'silla', wonpil: 'baekje', yiseop: 'tang', xue_ne: 'tang', li_xian: 'tang', otomo: 'wa', fujiwara_fuhito: 'wa', dae_joyeong: 'goguryeo' };
/** 부족(말갈·거란·부여)의 옷차림을 입는 인물 */
const TRIBAL = { igyulleul: 'Khitan', baegwon: 'Khitan', olsihol: 'Malgal', geolsabiwu: 'Malgal', mukcheol: 'Malgal', gahanhol: 'Malgal', maru: 'Buyeo', wiru: 'Buyeo', dae_jungsang: 'Malgal', dae_joyeong: 'Malgal' };
/**
 * 일대기에 직업이 적힌 인물은 능력치보다 일대기를 따른다 — 항구 관료가 갑옷을 입고, 장수가 관복을 입지 않게
 * (origin 은 "공성 기술관"처럼 장수의 특기를 적는 데도 쓰이므로 일대기만 본다)
 */
const CIVIL_WORDS = /관료|관리|문관|책사|문사|서기|기술관|해사/;
const WARRIOR_WORDS = /장수|장군|무사|대장/;
/** 평민 차림 */
const COMMONER = new Set(['yiseop', 'okchun', 'hanji_pil', 'park_jinseok']);

/** 견본 단계에서 손으로 쓴 문구로 이미 그린 네 장 — 그대로 남긴다 */
const PREMADE = {
  eulji_mujin: 'Painterly cinematic bust portrait for a historical strategy game: head and shoulders, three-quarter view, centred, looking at the viewer. Style: modern Korean TV sageuk (period drama) concept art painted in an ink-wash and gold-leaf manner — realistic detailed face, loose visible brush strokes, dark charcoal smoke background with a soft warm amber glow behind the figure, dramatic rim light, muted earthy palette of deep crimson, black and ochre. Subject: a 33-year-old male Goguryeo infantry spear commander of the 7th century — weathered tanned skin, square heavy jaw, thick straight black eyebrows, narrow piercing eyes, thin moustache and short bristly black beard, an old pale scar across his left cheek, stern weary expression, black hair tied in a topknot. Costume, historically accurate 7th-century Goguryeo: a conical steel-plated helmet with a short neck guard, steel lamellar shoulder armour of small overlapping rectangular plates, a crimson robe underneath with a white-and-crimson crossed collar sash. Square 1:1 composition with a little space above the helmet. No text, no watermark, no border.',
  yeon_namsaeng: 'Painterly cinematic bust portrait for a historical strategy game: head and shoulders, three-quarter view, centred, looking at the viewer. Style: modern Korean TV sageuk (period drama) concept art painted in an ink-wash and gold-leaf manner — realistic detailed face, loose visible brush strokes, dark charcoal smoke background with a soft warm amber glow behind the figure, dramatic rim light, muted earthy palette of deep crimson, black and ochre. Subject: a 26-year-old Goguryeo young nobleman-general of the 7th century, eldest son of the most powerful man in the kingdom — handsome long face with a high forehead, pale skin, sharp narrow single-fold eyes with a cool calculating gaze, thin arched eyebrows, straight nose, short trimmed moustache and a small pointed goatee, faint arrogant half-smile, black hair tied in a topknot under the cap. Costume, historically accurate 7th-century Goguryeo: a tall purple Goguryeo spired official cap (jaragwan) with a gold band, steel lamellar shoulder armour of small overlapping plates with gold edging over a deep crimson robe with a crossed collar and a gold-trimmed sash. Square 1:1 composition with a little space above the cap. No text, no watermark, no border.',
  yeon_namgeon: 'Painterly cinematic bust portrait for a historical strategy game: head and shoulders, three-quarter view, centred, looking at the viewer. Style: modern Korean TV sageuk (period drama) concept art painted in an ink-wash and gold-leaf manner — realistic detailed face, loose visible brush strokes, dark charcoal smoke background with a soft warm amber glow behind the figure, dramatic rim light, muted earthy palette of deep crimson, black and ochre. Subject: a 21-year-old Goguryeo young warrior of the 7th century, a warlord\'s second son — round blunt face, tanned rough skin, thick muscular neck, bushy black eyebrows knitted in a scowl, small intense deep-set eyes, a broad flat nose, a wispy young moustache above a sulky mouth, clean-shaven chin, black hair in a topknot. Costume, historically accurate 7th-century Goguryeo: a steel-plated conical Goguryeo helmet with a small neck guard, steel lamellar shoulder armour of small overlapping plates over a dark blue robe with a white crossed-collar sash. Square 1:1 composition with a little space above the helmet. No text, no watermark, no border.',
  go_yeonsu: 'Painterly cinematic bust portrait for a historical strategy game: head and shoulders, three-quarter view, centred, looking at the viewer. Style: modern Korean TV sageuk (period drama) concept art painted in an ink-wash and gold-leaf manner — realistic detailed face, loose visible brush strokes, dark charcoal smoke background with a soft warm amber glow behind the figure, dramatic rim light, muted earthy palette of deep crimson, black and ochre. Subject: a 38-year-old Goguryeo noble general of the 7th century from the royal Go clan — long oval face, fair skin with fine lines at the eyes, gently drooping phoenix eyes, neatly trimmed thin moustache and a short pointed beard, composed weary gaze of a court veteran, black hair in a topknot. Costume, historically accurate 7th-century Goguryeo: a crimson Goguryeo pointed cap with two upright black pheasant-feather plumes, steel lamellar shoulder armour of small overlapping plates over a dark green robe with a white-and-crimson crossed collar. Square 1:1 composition with a little space above the cap. No text, no watermark, no border.',
};

const STYLE = 'Painterly cinematic bust portrait for a historical strategy game: head and shoulders, three-quarter view, centred, looking at the viewer. Style: modern Korean TV sageuk (period drama) concept art painted in an ink-wash and gold-leaf manner — realistic detailed face, loose visible brush strokes, dark charcoal smoke background with a soft warm amber glow behind the figure, dramatic rim light, muted earthy palette of deep crimson, black and ochre.';
const STYLE_COLD = STYLE.replace('a soft warm amber glow', 'a cold icy-blue glow').replace('dark charcoal smoke', 'pale ash-grey smoke');
const FRAME = 'Square 1:1 composition with a little space above the head. Headwear stays narrower than the head. No text, no watermark, no border.';
/** 부족의 털모자는 머리보다 넓게 나와도 자연스럽다 */
const FRAME_TRIBAL = FRAME.replace(' Headwear stays narrower than the head.', '');
const ADJ = { goguryeo: 'Goguryeo', baekje: 'Baekje', silla: 'Silla', tang: 'early Tang', wa: 'Japanese' };
/** 옷차림 머리말에 들어가는 나라 이름 */
const PLACE = { goguryeo: 'Goguryeo', baekje: 'Baekje', silla: 'Silla', tang: 'Tang China', wa: 'Asuka-period Japan' };

// ── 얼굴 재료 ──
const FACE = ['long', 'square', 'round', 'oval', 'gaunt hollow-cheeked', 'broad heavy-jawed', 'thin narrow', 'diamond-shaped', 'soft full-cheeked'];
const SKIN = ['pale', 'fair', 'light', 'warm tan', 'weather-bronzed', 'dark leathery'];
const BROWS = ['thick straight black eyebrows', 'bushy black eyebrows', 'thin arched eyebrows', 'thin straight eyebrows', 'heavy eyebrows knotted in a frown', 'long sword-like eyebrows', 'sparse faint eyebrows', 'eyebrows with drooping outer ends'];
const EYES = ['narrow phoenix eyes', 'sharp single-fold eyes', 'round almond eyes', 'deep-set intense eyes', 'sleepy hooded eyes', 'large bright eyes', 'small bead-like dark eyes', "tired eyes with crow's feet", 'wide-staring eyes'];
const NOSE = ['a straight high-bridged nose', 'an aquiline hooked nose', 'a broad flat nose', 'a bulbous nose', 'a small delicate nose', 'a long prominent nose'];
const MOUTH = ['thin pressed lips', 'full lips', 'a tight downturned mouth', 'a wide generous mouth', 'a small pursed mouth', 'a lopsided mouth'];
const BEARDS = ['a thin {c} moustache', 'a full {c} moustache', 'a thin {c} moustache with a short pointed {c} goatee', 'a full {c} moustache with a short {c} boxed beard', 'a full short {c} beard', 'a long thin {c} beard reaching the chest', 'a long full {c} beard reaching the chest', 'thick {c} whiskers curling past the jawline', 'mutton-chop {c} sideburns joining a {c} moustache'];
const MARKS = ['an old pale scar across the left cheek', 'a scar through the right eyebrow', 'a slightly crooked once-broken nose', 'a small dark mole below the left eye', 'a faded burn mark on the right cheek', 'deep vertical frown lines between the brows'];
const LOOKS = ['a stern gaze', 'a calm composed expression', 'a faint knowing smile', 'a kindly warm expression', 'a fierce glaring look', 'a weary resigned look', 'a cold haughty expression', 'a quietly amused look', 'a thoughtful far-away look', 'a faint insolent smirk'];

/** 유명 인물의 얼굴 — 일대기에 맞춰 손으로 적었다 (그림 문구의 얼굴 부분 전체) */
const FACE_NOTES = {
  yeon_namsaeng: 'handsome long face with a high forehead, pale skin, sharp narrow single-fold eyes with a cool calculating gaze, thin arched eyebrows, straight nose, a short trimmed moustache and a small pointed goatee, a faint arrogant half-smile',
  yeon_namgeon: 'round blunt face, tanned rough skin, a thick muscular neck, bushy black eyebrows knitted in a scowl, small intense deep-set eyes, a broad flat nose, a wispy young moustache above a sulky mouth, clean-shaven chin',
  go_yeonsu: 'long oval face, fair skin with fine lines at the eyes, gently drooping phoenix eyes, neatly trimmed thin moustache and a short pointed beard, the composed weary gaze of a court veteran',
  go_hyejin: 'square weathered face, thick straight eyebrows, alert round eyes, a short bristly black beard, a steady soldierly gaze',
  eulji_mujin: 'square heavy jaw, weathered tanned skin, thick straight black eyebrows, narrow piercing eyes, a thin moustache and short bristly black beard, an old pale scar across the left cheek, a stern weary expression',
  dae_jungsang: 'hard middle-aged face, a broad flat nose, narrow watchful eyes, a short black beard, sun-leathered skin',
  dae_joyeong: 'young heroic broad face, bright determined eyes, thick straight eyebrows, clean-shaven, thick black braids',
  buyeo_pung: 'refined proud face, softly arched eyebrows, a thin moustache and a small pointed beard, long black hair showing under the cap, cold dignified eyes',
  buyeo_yung: 'gentle scholarly face, mild almond eyes, a small thin moustache and goatee, a quiet reserved expression',
  buyeo_tae: 'full flushed face, thick neck, bulging determined eyes, a short coarse black beard',
  buyeo_hyo: 'slender delicate face, soft downcast eyes, a thin moustache, a small nervous mouth',
  heukchi: 'young clean-shaven face with a determined square jaw, thick straight eyebrows, unyielding eyes',
  heukchi_munseong: 'lean alert face, a wispy young moustache, quick watchful eyes',
  gwilsil_boksin: 'sharp cunning face, a hooked nose, glittering resolute eyes, a short black beard, a faint scar on the cheekbone',
  seongchung: 'gaunt sorrowful face, sunken cheeks, sorrowful but steadfast eyes, a thin grey-streaked beard',
  imja: 'stout red-faced man, a white-flecked full beard, shrewd narrowed eyes',
  dochim: 'strong square-jawed monk with a shaved head, thick black eyebrows, burning zealous eyes, a faint old scar on the brow',
  beopran: 'serene thin monk with a shaved head, gentle half-closed eyes, long earlobes, a faint compassionate smile',
  shinseong: 'young gentle monk with a shaved head, smooth pale skin, clear innocent eyes, a soft smile',
  wonpil: 'aged hermit with a high forehead, long loose white hair tied with a cord, a wispy white beard, tranquil unworldly eyes',
  jindeok: 'a woman of about forty-five with a calm oval face, clear steady eyes, softly arched eyebrows, a firm but gentle mouth, long black hair drawn back under the crown',
  munhui: 'a graceful woman of about forty, warm intelligent almond eyes, a gentle knowing smile, a small delicate nose, long black hair parted in the middle',
  myunghwa: 'a woman of about thirty with a poised oval face, calm narrow eyes, thin arched eyebrows, a small firm mouth, long black hair drawn into a low knot',
  kim_seohyeon: 'old leonine face, white hair and a full white beard, deep-set commanding eyes, a proud straight nose',
  alcheon: 'mature noble face, a neatly trimmed black-and-grey beard, composed authoritative eyes, a high forehead',
  munmu: 'young refined face, luminous far-seeing eyes, a faint wise smile, a small thin moustache, clean-shaven chin',
  kim_inmun: 'young open face, bright almond eyes, a friendly confident smile, clean-shaven, a straight delicate nose',
  kim_pumil: 'sturdy veteran face, thick brows, a short greying beard, a fearless level look',
  kim_wonsul: 'young square face, earnest determined eyes, a wispy young moustache',
  okchun: 'a young woman of about twenty-five with a plain honest face, clear dark eyes, a calm caring expression, a single black braid over her shoulder',
  gohyun: 'thin scholarly hermit, long grey-streaked hair in a loose knot, a sparse grey beard, tired penetrating eyes',
  li_shiji: "long narrow face, high cheekbones, sharp phoenix eyes with crow's feet, thin raised eyebrows, a long thin black-and-grey goatee beard reaching the chest, thin lips with a faint knowing smile, a small dark mole under the right eye",
  xue_rengui: 'broad weathered face, thick sword-like eyebrows, large bright fearless eyes, a short bristly black beard along the jaw, a powerful resolute stare',
  li_daozong: 'square weather-beaten face, a leather eye patch over the left eye, a short grey-flecked beard, a bold defiant half-smile',
  chu_suiliang: 'slender refined face, pale skin, thin drooping eyebrows, calm downcast eyes, a very long thin black beard, the delicate air of a calligrapher',
  fang_xuanling: 'thin gentle face with deep smile lines, kind tired eyes, white hair and a long white beard',
  zhangsun_wuji: 'broad stout face, heavy jowls, thick black eyebrows, a neat black full beard, a proud confident gaze',
  ma_zhou: 'lean hollow-cheeked face, a sparse stubble beard, tired intelligent eyes, a slightly bitter mouth',
  liu_rengui: 'long composed face, narrow calm eyes, a neatly combed grey-black beard, the unruffled expression of a strategist',
  pei_xingjian: 'handsome chiselled face, bright keen eyes, a short black beard, an elegant confident bearing',
  xue_wanche: 'coarse burly face, a flattened once-broken nose, a wild bristly black beard, bulging fierce eyes',
  xue_wanshu: 'burly square face, a broad flat nose, a short black beard, steady serious eyes',
  li_zhi: 'soft youthful face, pale gentle features, mild timid eyes, clean-shaven, frail and delicate',
  li_xian: 'very young soft-faced man in his early twenties, gentle round eyes, a faint hesitant smile, clean-shaven',
  ashenasheer: 'hawk-like nose, high weathered cheekbones, narrow steely eyes, a thick black moustache and short beard, sun-tanned skin',
  qibi_heli: 'young fierce broad face, blazing dark eyes, a short black beard, thick braided hair, sun-bronzed skin',
  xue_ne: 'young clean-shaven face, a straight serious mouth, determined clear eyes',
  guo_xiaoke: 'lean frontier-hardened face, a grey-streaked short beard, wind-burnt cheeks, wary grey eyes',
  zhang_jian: 'seasoned frontier general, a grey-black full beard, deep horizontal frown lines, watchful narrowed eyes',
  kotoku: 'thin dignified face with a short black-and-grey beard, tired resolute eyes',
  otomo: 'young man of about twenty-two with a delicate proud face, clear narrow masculine eyes, straight thin eyebrows, a thin young moustache, a faint supercilious look',
  soga_emishi: 'heavy jowled old face, grey bushy eyebrows, a grey-white full beard, arrogant hooded eyes',
  soga_iruka: 'haughty handsome face, sharply arched eyebrows, cold contemptuous eyes, a thin moustache and small beard',
  soga_kurayamada: 'narrow watchful face, a thin moustache, a cautious guarded expression',
  fujiwara_kamatari: "refined intelligent face, bright alert eyes, a thin black moustache and neat short beard, a subtle strategist's smile",
  fujiwara_fuhito: 'young composed face, thoughtful dark eyes, a small thin moustache, a quiet proud mouth',
  echi_takitsu: 'wild sun-blackened face, a fierce glare, a thick short beard, an old scar on the forehead',
  abe_hirabu: "weathered seafarer's face, a salt-and-pepper short beard, squinting narrowed eyes, wind-roughened skin",
  adzumi_hirabu: 'thin weathered face, a close-cropped grey-black beard, calm sea-grey eyes',
  adzumi_hohotari: 'thin eager face, a wispy black moustache and chin beard, hot restless eyes',
  kamitsukenu_wakako: 'hard square face, close-set eyes, a bristly black beard',
  tsukushi_kimi_atae: 'broad weathered face, a full black beard, shrewd narrow eyes',
  yuk_jun: 'sturdy square face, thick black eyebrows, sharp single-fold eyes, a broad flat nose, a short bristly black beard, a faded burn mark on the right cheek, a stern dogged look',
  yeon_jeongto: 'long face with the straight high-bridged nose of the Yeon family, weather-bronzed skin, sharply arched eyebrows, wide-staring eyes, a wide generous mouth, a short black beard with a thin drooping moustache, black hair in a topknot, a quietly amused look',
  kawachi_fubito_karaka: 'mild scholarly face, a long thin black beard, quiet studious eyes',
  geolsabiwu: 'broad flat weather-beaten face, a sparse moustache, calm piercing black eyes, a small bone earring',
  igyulleul: 'lean hawk-nosed horseman, a close black beard, narrow quick eyes',
  baegwon: 'young brutal square face, a broken nose, a bristly beard, savage bright eyes',
  maru: 'old deep-wrinkled chieftain, a long white beard, milky wise eyes',
  wiru: 'plain round weathered face, a short rough beard, patient mild eyes',
};

/** 가문 — 얼굴형과 코를 공유한다 */
const FAMILY = [
  { ids: ['yeon_namsaeng', 'yeon_namgeon', 'yeon_jeongto', 'yeon_unseong'], face: 'long', nose: NOSE[0] },
  { ids: ['buyeo_pung', 'buyeo_yung', 'buyeo_tae', 'buyeo_hyo'], face: 'soft full-cheeked', nose: NOSE[4] },
  { ids: ['soga_emishi', 'soga_iruka', 'soga_kurayamada'], face: 'broad heavy-jawed', nose: NOSE[5] },
  { ids: ['munmu', 'kim_inmun'], face: 'oval', nose: NOSE[0] },
  { ids: ['xue_wanche', 'xue_wanshu'], face: 'broad heavy-jawed', nose: NOSE[2] },
  { ids: ['kim_seohyeon', 'kim_wonsul'], face: 'square', nose: NOSE[0] },
  { ids: ['adzumi_hirabu', 'adzumi_hohotari'], face: 'thin narrow', nose: NOSE[1] },
  { ids: ['ki_no_omi_shio', 'ki_no_kimi_maro'], face: 'diamond-shaped', nose: NOSE[3] },
  { ids: ['dae_jungsang', 'dae_joyeong'], face: 'broad heavy-jawed', nose: NOSE[2] },
];

// ── 옷차림 재료 (7세기 고증) ──
/** 무관의 머리에 쓴 것만 따로 정한 인물 */
const HEAD = {
  yeon_jeongto: 'a steel-plated conical Goguryeo helmet with a short neck guard', // 깃털 모자가 이상하게 그려졌다
  buyeo_tae: 'a low rounded plain steel helmet with a silver rim, his neck and beard uncovered', // 목도리가 얼굴을 가렸다
};
const GOG_ROBES = ['deep crimson', 'dark green', 'dark blue', 'plum purple', 'ochre brown', 'black-brown'];
const BAEKJE_ROBES = ['deep purple', 'crimson', 'dark blue', 'dark green', 'brown'];
const TANG_ROBES = ['crimson', 'crimson', 'dark green', 'teal blue'];
const WA_BANDS = ['purple', 'blue', 'red', 'yellow', 'white', 'black'];
const LAMELLAR = {
  goguryeo: 'steel lamellar shoulder armour of small overlapping rectangular plates with bronze rivets',
  baekje: 'Baekje lamellar shoulder armour of long rectangular iron plates laced with leather cord',
  silla: 'Silla lamellar shoulder armour of small iron plates laced with red cord',
  tang: 'Tang mirror-plate armour (mingguangkai) with polished round chest plates and shoulder guards',
  wa: 'a Japanese keiko lamellar cuirass of small iron plates laced with red cord, with wide shoulder straps',
};
const NOUN = {
  'royal-general': { goguryeo: 'royal-clan general', baekje: 'prince and general', silla: 'royal-clan general', tang: 'young imperial prince', wa: 'prince' },
  'royal-civil': { goguryeo: 'royal-clan nobleman', baekje: 'prince', silla: 'royal-clan nobleman', tang: 'imperial prince', wa: 'prince' },
  'noble-general': { goguryeo: 'nobleman general', baekje: 'nobleman general', silla: 'nobleman general', tang: 'general', wa: 'court noble and general' },
  'noble-civil': { goguryeo: 'nobleman official', baekje: 'nobleman official', silla: 'nobleman official', tang: 'court official', wa: 'court noble' },
  general: 'general', 'youth-warrior': 'young warrior', warrior: 'warrior', civil: 'official',
};

const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** n가지 가운데 고르게 도는 차례표의 간격 (n과 서로소) */
const strideFor = (n) => { let s = 2; while (gcd(s, n) !== 1) s++; return s; };
const pick = (list, i, salt) => list[(i * strideFor(list.length) + salt) % list.length];
const AGE = (o) => Math.min(74, Math.max(20, 652 - o.birth));
const ageWord = (a) => (a >= 70 ? 'in his early seventies' : a >= 60 ? 'in his sixties' : a >= 50 ? 'in his fifties' : a >= 40 ? 'in his forties' : a >= 30 ? 'in his thirties' : a >= 25 ? 'in his mid-twenties' : 'about twenty');

/** 나이에 맞는 수염·머리 색 (둘은 같은 색) */
function hairColour(age, h) {
  if (age < 35) return 'black';
  if (age < 46) return h % 10 < 7 ? 'black' : 'black-and-grey';
  if (age < 52) return ['black', 'black-and-grey', 'black-and-grey', 'grey', 'grey'][h % 5];
  if (age < 60) return ['black-and-grey', 'grey', 'grey', 'grey', 'white'][h % 5];
  return h % 10 < 6 ? 'white' : 'grey';
}

function faceOf(o, i) {
  if (FACE_NOTES[o.id]) return FACE_NOTES[o.id];
  const h = hash(o.id);
  const age = AGE(o);
  const fam = FAMILY.find((f) => f.ids.includes(o.id));
  const parts = [
    `${fam ? fam.face : pick(FACE, i, 3)} face`,
    `${pick(SKIN, i, 5)} skin`,
    pick(BROWS, i, 2),
    pick(EYES, i, 0),
    fam ? fam.nose : pick(NOSE, i, 1),
    pick(MOUTH, i, 4),
  ];
  // 수염: 젊을수록 없는 경우가 많다
  const bare = age <= 22 ? h % 10 < 6 : age <= 30 ? h % 10 < 4 : h % 10 === 0;
  if (!bare) parts.push(pick(BEARDS, i, 6).replaceAll('{c}', hairColour(age, h)));
  if (h % 10 < 3) parts.push(pick(MARKS, i, 7));
  const t = o.traits || [];
  let look = null;
  if (t.some((x) => ['valor', 'charge', 'awe'].includes(x)) && o.war >= 84) look = 'a fierce glaring look';
  else if (t.includes('scheme')) look = 'a faint knowing smile';
  else if (o.cha >= 84) look = 'a kindly warm expression';
  else if (t.includes('lore') && o.int >= 86) look = 'a thoughtful far-away look';
  parts.push(look || pick(LOOKS, i, 8));
  parts.push(`${hairColour(age, h)} hair`);
  return parts.join(', ');
}

function costume(nation, klass, o) {
  const h = hash(o.id);
  const alt = (list) => list[h % list.length];
  const an = (w) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
  const warrior = /general|warrior/.test(klass);
  if (TRIBAL[o.id]) {
    const tribe = TRIBAL[o.id];
    const hair = tribe === 'Khitan' ? 'the crown of the head shaved and the remaining hair in thin braids looped at the sides' : tribe === 'Malgal' ? 'thick black hair in two long braids' : 'hair in a topknot bound with a fur headband';
    const head = alt(['a shaggy wolf-fur hat with ear flaps', 'a fox-fur-trimmed leather cap', 'a heavy bearskin hood thrown back']);
    return warrior
      ? `${head}, ${hair}, leather-and-iron lamellar armour with fur trim over a coarse wool coat`
      : `${head}, ${hair}, a fur-collared wool chieftain's coat with a bronze-buckled leather belt`;
  }
  if (klass === 'monk') return 'a shaved head, a grey-brown Buddhist monk robe (kasaya) draped over one shoulder';
  if (klass === 'hermit') return `long loose hair tied with a cord, plain undyed hemp robes with a narrow cloth sash${o.id === 'gohyun' ? ' and a worn scroll-case strap' : ''}`;
  if (klass === 'queen') return 'a tall Silla gold crown with upright antler-like branches and dangling jade pendants, a violet crossed-collar robe with gold trim';
  if (klass === 'noblewoman') return 'long black hair parted in the middle, gathered low and pinned with a small gold hairpin, a deep blue crossed-collar jacket (jeogori) with a long crimson skirt and a red waist ribbon';
  if (klass === 'commoner' || klass === 'commoner-warrior') {
    if (nation === 'tang') return 'a plain coarse hemp short jacket, a straw-coloured headwrap, a rope belt';
    return 'a coarse short jacket (jeogori) and trousers, a worn cloth headband over tousled hair';
  }
  if (nation === 'goguryeo') {
    const robe = alt(GOG_ROBES);
    if (warrior) {
      const head = HEAD[o.id] || alt(['a steel-plated conical Goguryeo helmet with a short neck guard', 'a crimson Goguryeo pointed cap with two upright black pheasant-feather plumes, narrower than the head', 'a tall Goguryeo spired official cap (jaragwan) with a gold band, narrower than the head']);
      return `${head}, ${LAMELLAR.goguryeo} over ${an(robe)} robe with a white-and-crimson crossed collar`;
    }
    const head = alt(['a tall Goguryeo spired official cap (jaragwan) with a gold band, narrower than the head', 'a dark blue-green Goguryeo gauze cap (cheongnagwan), a soft rounded cloth cap shaped like a small hood that covers only the topknot', 'a crimson Goguryeo gauze cap (gangnagwan) with two small pheasant-feather plumes, narrower than the head']);
    return `${head}, ${an(robe)} Goguryeo crossed-collar robe with gold trim at the collar and a wide cloth belt`;
  }
  if (nation === 'baekje') {
    const robe = alt(BAEKJE_ROBES);
    if (warrior) {
      const head = HEAD[o.id] || alt(['a tall softly pointed black Baekje cap (jeolpung) that hugs the topknot, narrower than the head', 'a low rounded steel helmet with a silver edge', 'a small black Baekje official cap shaped like a soft pointed dome, covering only the topknot and narrower than the head, with tiny silver-flower ornaments (eunhwa) on the front']);
      return `${head}, ${LAMELLAR.baekje} over ${an(robe)} robe with a crossed collar`;
    }
    const head = alt(['a small black Baekje official cap shaped like a soft pointed dome, covering only the topknot and narrower than the head, with tiny silver-flower ornaments (eunhwa) on the front', 'a small black Baekje royal cap (oragwan) shaped like a soft pointed dome, covering only the topknot and narrower than the head, with a patterned band and silver flowers']);
    return `${head}, a ${robe} round-collared Baekje official robe with a ${alt(['purple', 'crimson', 'blue'])} waist sash`;
  }
  if (nation === 'silla') {
    const robe = alt(['crimson', 'deep purple', 'dark blue', 'ivory white', 'dark green']);
    if (warrior) {
      const head = HEAD[o.id] || alt(['a Silla segmented iron helmet (jongjangpan) with a neck guard and a small gold finial', 'a small black Silla official cap shaped like a soft pointed dome, covering only the topknot and narrower than the head, with small gold ornaments on the front', 'a black headband tied over a topknot']);
      return `${head}, ${LAMELLAR.silla} over ${an(robe)} robe with a white inner collar`;
    }
    const purple = o.bone === 'jingol' || ROYAL.has(o.id);
    const head = alt(['a small black Silla official cap shaped like a soft pointed dome, covering only the topknot and narrower than the head, with small gold ornaments on the front', 'a small black Silla official cap shaped like a soft pointed dome, covering only the topknot and narrower than the head, with a single gold ornament at the top of the front']);
    return `${head}, ${purple ? 'a deep purple round-collar noble robe with gold trim and a gold belt' : `${an(alt(['crimson', 'dark blue', 'ochre']))} narrow-sleeved robe with a plain cloth belt`}`;
  }
  if (nation === 'tang') {
    if (warrior) {
      const head = HEAD[o.id] || alt(['a black soft Tang futou cap with short back tails', 'a Tang iron helmet with a small red plume and a neck guard']);
      const steppe = ['ashenasheer', 'qibi_heli'].includes(o.id);
      const armour = alt([LAMELLAR.tang, LAMELLAR.tang, 'Tang liangdangkai armour of two lamellar chest and back plates over the shoulders']);
      return `${head}, ${armour} over ${an(alt(['deep purple', 'crimson', 'crimson', 'dark green', 'teal blue']))} round-collar robe${steppe ? ', a fur-trimmed collar' : ''}`;
    }
    const robe = o.int + o.pol >= 160 ? 'deep purple' : alt(TANG_ROBES);
    return `a black soft Tang futou cap with short back tails, ${an(robe)} round-collar robe (yuanlingpao) with narrow sleeves and a black leather belt with bronze buckles`;
  }
  if (nation === 'wa') {
    if (warrior) {
      const head = HEAD[o.id] || alt(['an iron helmet with a short neck guard', 'a black Asuka-period court cap with a raised rounded top', 'a low iron helmet with a small ridge on top and a short neck guard']);
      return `${head}, ${LAMELLAR.wa} over a plain crossed-collar robe`;
    }
    const young = AGE(o) <= 30;
    return `a black Asuka-period court cap with a raised rounded top and a ${alt(WA_BANDS)} rank band, ${young ? 'black hair in a topknot under the cap' : 'hair in a topknot'}, a round-collared Asuka court robe of ${alt(['pale yellow', 'plum', 'white', 'ochre'])} with a pleated lower garment (mo) and a narrow belt`;
  }
  return 'a shaggy fur hat with ear flaps, leather-and-iron lamellar armour with fur trim';
}

const nationOf = (o) => o.faction || NATION[o.id] || 'neutral';
function klassOf(o) {
  if (WOMEN.has(o.id)) return o.id === 'jindeok' ? 'queen' : COMMONER.has(o.id) ? 'commoner' : 'noblewoman';
  if (MONKS.has(o.id)) return 'monk';
  if (HERMITS.has(o.id)) return 'hermit';
  if (TRIBAL[o.id]) return /추장|족장/.test(o.lore || '') ? 'tribal-chief' : 'tribal-warrior';
  if (COMMONER.has(o.id)) return o.war + o.lead >= o.int + o.pol ? 'commoner-warrior' : 'commoner';
  const job = CIVIL_WORDS.test(o.lore || '') ? 'civil' : WARRIOR_WORDS.test(o.lore || '') ? 'warrior' : null;
  const warrior = job ? job === 'warrior' : o.war + o.lead >= o.int + o.pol;
  if (ROYAL.has(o.id)) return warrior ? 'royal-general' : 'royal-civil';
  const text = `${o.origin || ''} ${o.lore || ''}`;
  const noble = /씨|문중|왕족|귀족|진골|종실|대신|재상|좌평|황족|호족|군\(|국조|미야츠코|오미|무라지|연\(|친족|부마|국공|명문|외척/.test(text) || o.bone === 'jingol';
  if (noble) return warrior ? 'noble-general' : 'noble-civil';
  if (warrior) return AGE(o) <= 28 ? 'youth-warrior' : 'general';
  return 'civil';
}
/** 특기에서 직역 하나 (그림의 인상을 좁히는 데 쓴다) */
function roleOf(o) {
  const t = o.traits || [];
  if (t.includes('navy')) return 'naval commander';
  if (t.includes('archer')) return 'archer captain';
  if (t.includes('siege')) return 'siege officer';
  if (t.includes('scout')) return 'scout captain';
  if (t.includes('cavalry')) return 'cavalry officer';
  return null;
}

export function buildPrompts() {
  const officers = new Map();
  for (const sc of SCENARIOS) {
    for (const fid of ['goguryeo', 'baekje', 'silla', 'tang', 'wa']) {
      const s = createGame({ scenarioId: sc.id, faction: fid, seed: 1 });
      for (const o of Object.values(s.officers)) if (!officers.has(o.id)) officers.set(o.id, { ...o });
    }
  }
  // 고르게 돌려 뽑는 차례 — 해시로 섞어 형제끼리 이웃하지 않게 한다
  const order = [...officers.keys()].sort((a, b) => hash(a) - hash(b));
  const out = {};
  const seen = new Map();
  for (const [i, id] of order.entries()) {
    const o = officers.get(id);
    const nation = nationOf(o);
    const klass = klassOf(o);
    if (KEEP.has(id)) { out[id] = { skip: true, nation, klass }; continue; }
    if (PREMADE[id]) { out[id] = { nation, klass, age: AGE(o), prompt: PREMADE[id] }; continue; }
    const face = faceOf(o, i);
    if (seen.has(face)) throw new Error(`같은 얼굴이 둘: ${id} / ${seen.get(face)}`);
    seen.set(face, id);
    const age = AGE(o);
    const adj = TRIBAL[id] || ADJ[nation] || 'northern';
    const noun = id === 'kotoku' ? 'emperor' : klass.startsWith('tribal') ? (klass === 'tribal-chief' ? 'tribal chief' : 'tribal warrior')
      : klass === 'monk' ? 'Buddhist monk' : klass === 'hermit' ? 'hermit' : klass === 'queen' ? 'queen' : klass === 'noblewoman' ? 'noblewoman' : klass.startsWith('commoner') ? 'commoner'
        : (typeof NOUN[klass] === 'string' ? NOUN[klass] : NOUN[klass][nation]);
    const man = WOMEN.has(id) || klass === 'monk' ? '' : `, a man ${ageWord(age)}`;
    const role = warriorRole(klass, o);
    const article = /^[aeiou]/i.test(adj) ? 'an' : 'a';
    out[id] = {
      nation, klass, age,
      prompt: `${TRIBAL[id] ? STYLE_COLD : STYLE} Subject: ${article} ${adj} ${noun} of the 7th century${man}${role} — ${face}. Costume, historically accurate for 7th-century ${TRIBAL[id] || PLACE[nation] || 'northern tribes'}: ${costume(nation, klass, o)}. ${TRIBAL[id] ? FRAME_TRIBAL : FRAME}`,
    };
  }
  return out;
}
function warriorRole(klass, o) {
  if (!/general|warrior/.test(klass)) return '';
  const r = roleOf(o);
  return r ? `, ${r === 'naval commander' ? 'a naval commander' : `an ${r}`}`.replace('an cavalry', 'a cavalry').replace('an scout', 'a scout').replace('an siege', 'a siege') : '';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = buildPrompts();
  writeFileSync(join(here, 'portrait_prompts.json'), JSON.stringify(out, null, 1));
  // 화면이 쓰는 목록 (src/ui/portrait.js). 손으로 고치지 않는다
  writeFileSync(join(root, 'src/data/portraits.js'), [
    '// 제 초상화가 있는 인물의 아이디 — tools/gen_portrait_prompts.mjs 가 만든다. 손으로 고치지 말고 그 도구를 다시 실행할 것',
    '// 그림: assets/portraits/<아이디>.jpg (원본) → assets/web/portraits/<아이디>.webp (python3 -I tools/prep_assets.py assets assets/web portrait:)',
    'export const INDIVIDUAL_PORTRAITS = new Set([',
    ...Object.keys(out).sort().map((id) => `  '${id}',`),
    ']);',
    '',
  ].join('\n'));
  const todo = Object.entries(out).filter(([, v]) => !v.skip);
  console.log(`인물 ${Object.keys(out).length}명, 그릴 것 ${todo.length}장, 이미 있음 ${Object.keys(out).length - todo.length}장`);
  const byN = {};
  for (const [, v] of todo) byN[v.nation] = (byN[v.nation] || 0) + 1;
  console.log('나라별', JSON.stringify(byN));
  const byK = {};
  for (const [, v] of todo) byK[v.klass] = (byK[v.klass] || 0) + 1;
  console.log('신분별', JSON.stringify(byK));
  for (const id of process.argv.slice(2)) console.log(`\n[${id}] ${out[id].prompt}`);
}
