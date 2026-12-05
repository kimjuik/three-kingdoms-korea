// 장수 데이터. 실존 인물(fiction=false)과 가공 인물(fiction=true)을 구분한다.
// 생몰년을 아는 인물은 사료를 따르고, 알 수 없는 인물은 시나리오상 그럴듯한 연도를 넣었다.
// 통계는 [통솔, 무력, 지력, 정치, 매력].

/**
 * @typedef {Object} OfficerDef
 * @property {string} id
 * @property {string} name
 * @property {string} hanja
 * @property {string} faction 소속 세력
 * @property {string} city 기본 소재 도시
 * @property {number} birth
 * @property {number} death
 * @property {number} lead
 * @property {number} war
 * @property {number} int
 * @property {number} pol
 * @property {number} cha
 * @property {string[]} traits
 * @property {boolean} fiction 가공 인물 여부
 * @property {boolean} [ruler] 군주 여부(기본 시나리오)
 * @property {string} lore
 * @property {number} [loyalty] 기본 충성도 지정
 */

function R(id, name, hanja, faction, city, birth, death, stats, traits, lore, extra = {}) {
  return {
    id, name, hanja, faction, city, birth, death,
    lead: stats[0], war: stats[1], int: stats[2], pol: stats[3], cha: stats[4],
    traits, lore, fiction: false, ...extra,
  };
}
function F(id, name, hanja, faction, city, birth, death, stats, traits, lore) {
  return { ...R(id, name, hanja, faction, city, birth, death, stats, traits, lore), fiction: true };
}

/** @type {OfficerDef[]} */
export const OFFICER_DEFS = [
  // ══════════ 고구려 ══════════
  R('bojang', '보장왕', '寶藏王', 'goguryeo', 'pyongyang', 598, 681, [32, 30, 45, 40, 52], [], '연개소문이 옹립한 고구려의 마지막 왕. 실권은 대막리지에게 있다.', { ruler: true }),
  R('yeon_gaesomun', '연개소문', '淵蓋蘇文', 'goguryeo', 'pyongyang', 600, 666, [96, 93, 92, 74, 42], ['cavalry', 'siege', 'scheme', 'awe'], '왕을 시해하고 정권을 잡은 대막리지. 당태종의 대군을 요동에서 막아낸 철혈의 장상.'),
  R('yang_manchun', '양만춘', '楊萬春', 'goguryeo', 'ansi', 598, 672, [90, 86, 81, 60, 74], ['defend', 'archer', 'awe'], '안시성주. 당태종의 60일에 걸친 공격을 버텨낸 인물. 이름은 후대의 기록에 전해진다.'),
  R('go_yeonsu', '고연수', '高延壽', 'goguryeo', 'yoosung', 615, 668, [76, 70, 52, 55, 60], ['cavalry'], '고구려의 대신. 645년 구원군을 이끌고 당군과 맞섰다가 패했다.'),
  R('go_hyejin', '고혜진', '高惠眞', 'goguryeo', 'ansi', 617, 668, [73, 68, 57, 50, 55], ['cavalry'], '고연수와 함께 구원군을 지휘한 장군.'),
  R('dae_jungsang', '대중상', '大仲象', 'goguryeo', 'gungnae', 610, 696, [82, 83, 61, 58, 66], ['cavalry', 'scout'], '고구려에 복무한 말갈 추장. 발해 건국자 대조영의 아버지.'),
  R('yeon_jeongto', '연정토', '淵淨土', 'goguryeo', 'gungnae', 612, 680, [68, 66, 55, 48, 44], ['cavalry'], '연개소문의 동생.'),
  R('shinseong', '신성', '信誠', 'goguryeo', 'pyongyang', 620, 690, [40, 22, 72, 62, 56], ['heal', 'lore'], '평양의 승려.'),
  R('yeon_namsaeng', '연남생', '淵男生', 'goguryeo', 'pyongyang', 634, 699, [82, 72, 78, 70, 74], ['cavalry', 'scheme'], '연개소문의 장남.'),
  R('yeon_namgeon', '연남건', '淵男建', 'goguryeo', 'pyongyang', 639, 698, [70, 78, 55, 45, 40], ['spear'], '연개소문의 차남.'),
  F('eulji_mujin', '을지무진', '乙支武進', 'goguryeo', 'ansi', 612, 680, [72, 78, 50, 45, 50], ['spear', 'defend'], '안시성의 창병 대장.'),
  F('son_gwangyeol', '손광열', '孫光烈', 'goguryeo', 'yoosung', 610, 675, [60, 74, 48, 40, 46], ['archer'], '요동성의 궁병 대장.'),
  F('ma_geonyang', '마건양', '馬建陽', 'goguryeo', 'yoosung', 600, 665, [58, 62, 55, 58, 52], ['trade'], '요동의 상인 출신 관리.'),
  F('jitaepyeong', '지태평', '支太平', 'goguryeo', 'pyongyang', 598, 670, [50, 40, 66, 72, 58], ['farm'], '평양의 농정 관료.'),
  F('yeon_unseong', '연운성', '淵雲星', 'goguryeo', 'daehaeng', 615, 685, [65, 70, 62, 50, 54], ['archer', 'scout'], '연씨 문중의 젊은 장수.'),
  F('godolbi', '고돌비', '高突飛', 'goguryeo', 'gungnae', 617, 670, [55, 80, 35, 30, 40], ['charge', 'valor'], '국내성의 맹장.'),
  F('dusara', '두사라', '頭沙羅', 'goguryeo', 'bisa', 605, 672, [62, 66, 50, 48, 50], ['navy'], '비사성의 수군 장수.'),
  F('eumrisul', '음리술', '陰利述', 'goguryeo', 'sinseong', 596, 668, [48, 38, 70, 66, 52], ['build'], '변방 성곽을 수리한 기술관.'),
  F('taewon', '태원', '太原', 'goguryeo', 'sinseong', 608, 676, [56, 60, 52, 50, 48], ['defend'], '신성의 수비대장.'),
  F('guanhun', '관훈', '管訓', 'goguryeo', 'jolbon', 603, 670, [52, 58, 60, 55, 50], ['recruit'], '졸본의 군사 교관.'),
  F('myunghwa', '명화', '明和', 'goguryeo', 'pyongyang', 612, 690, [45, 35, 68, 74, 64], ['diplomat'], '외교 문서를 맡은 관료.'),
  F('sabineung', '사비능', '斯比能', 'goguryeo', 'ogol', 614, 681, [64, 72, 44, 38, 46], ['scout', 'cavalry'], '오골성의 정찰대장.'),
  F('pajin', '파진', '波進', 'goguryeo', 'baekam', 611, 678, [60, 68, 40, 42, 44], ['valor'], '백암성의 보병 대장.'),

  // ══════════ 백제 ══════════
  R('uija', '의자왕', '義慈王', 'baekje', 'saebi', 599, 660, [62, 60, 56, 52, 46], ['trade'], '백제의 마지막 왕. 초기에는 성군이었으나 말년에는 사치와 실정이 나라를 흔들었다.', { ruler: true }),
  R('gyebaek', '계백', '階伯', 'baekje', 'saebi', 615, 660, [88, 92, 68, 42, 70], ['valor', 'charge', 'awe'], '황산벌에서 오천 결사대로 신라의 대군을 막은 백제의 명장.'),
  R('seongchung', '성충', '成忠', 'baekje', 'saebi', 610, 655, [58, 40, 86, 72, 60], ['scheme', 'defend', 'lore'], '간언하다 옥에 갇힌 충신. 죽으며 황산·백강의 방략을 남겼다.'),
  R('imja', '임자', '任子', 'baekje', 'daeya', 605, 660, [64, 62, 55, 50, 50], ['archer'], '백제의 대신.'),
  R('heukchi', '흑치상주', '黑齒常之', 'baekje', 'ungjin', 630, 689, [84, 80, 68, 56, 64], ['defend', 'navy', 'build'], '백제 멸망 후에도 임존성에서 항전한 명장. 훗날 당의 대장이 된다.'),
  R('buyeo_hyo', '부여효', '扶餘孝', 'baekje', 'saebi', 620, 680, [52, 50, 54, 52, 58], ['diplomat'], '의자왕의 왕자.'),
  R('buyeo_yung', '부여융', '扶餘隆', 'baekje', 'saebi', 618, 682, [44, 40, 52, 50, 56], ['diplomat', 'lore'], '의자왕의 왕자.'),
  R('buyeo_tae', '부여태', '扶餘泰', 'baekje', 'ungjin', 622, 660, [50, 58, 40, 42, 44], ['charge'], '의자왕의 왕자. 사비가 함락되자 스스로 왕이라 칭했다.'),
  R('buyeo_pung', '부여풍', '扶餘豐', 'baekje', 'daeya', 616, 663, [62, 66, 56, 46, 60], ['navy'], '왜에 있던 왕자. 백제 부흥군의 왕으로 추대되었다.'),
  R('gwilsil_boksin', '귀실복신', '鬼室福信', 'baekje', 'geuyeol', 615, 663, [72, 74, 80, 56, 66], ['scheme', 'scout'], '백제 멸망 후 부흥군을 일으킨 장수.'),
  R('dochim', '도침', '道琛', 'baekje', 'mujin', 612, 661, [60, 58, 64, 50, 54], ['heal', 'lore'], '부흥군을 이끈 승려 장군.'),
  R('sataek_chungsang', '사택충상', '沙宅忠紹', 'baekje', 'saebi', 605, 660, [66, 60, 62, 60, 54], ['farm'], '백제의 좌평.'),
  F('sataek_jiweon', '사택지원', '沙宅智遠', 'baekje', 'garim', 606, 672, [60, 58, 64, 60, 55], ['navy', 'trade'], '가림의 항구를 관리한 문관.'),
  F('heukchi_munseong', '흑치문성', '黑齒文成', 'baekje', 'ungjin', 622, 690, [66, 72, 50, 46, 50], ['spear'], '흑치씨 문중의 장수.'),
  F('go_ikryeok', '고이력', '高乙力', 'baekje', 'songak', 608, 668, [56, 68, 42, 40, 44], ['cavalry'], '송악의 기병 대장.'),
  F('gyemun', '계문', '階文', 'baekje', 'songak', 616, 665, [54, 62, 46, 44, 46], ['archer', 'defend'], '계백의 친족.'),
  F('uyun', '우윤', '于倫', 'baekje', 'saebi', 598, 666, [50, 44, 62, 66, 56], ['farm', 'build'], '사비의 재정 관료.'),
  F('jinsagyun', '진사균', '眞思均', 'baekje', 'mujin', 604, 675, [58, 56, 58, 62, 54], ['farm'], '무진의 곡창을 관리한 관료.'),
  F('dalsu', '달수', '達修', 'baekje', 'geuyeol', 612, 670, [52, 60, 44, 40, 42], ['valor'], '거열의 산간 수비대장.'),
  F('byeokon', '벽온', '碧溫', 'baekje', 'daeya', 600, 672, [48, 40, 66, 68, 60], ['scheme'], '대야의 책사.'),
  F('beopran', '법란', '法蘭', 'baekje', 'saebi', 608, 690, [44, 38, 70, 58, 62], ['heal', 'lore'], '왕흥사의 승려.'),
  F('haesujin', '해수진', '解水眞', 'baekje', 'garim', 614, 680, [62, 64, 50, 48, 52], ['navy', 'archer'], '서해를 지키는 수군 장수.'),
  F('mukgyeomdan', '목겸단', '木兼丹', 'baekje', 'mujin', 618, 669, [60, 70, 40, 36, 42], ['charge'], '무진의 맹장.'),
  F('yeonggeukjong', '연극종', '燕擊宗', 'baekje', 'geuyeol', 610, 676, [64, 66, 48, 44, 48], ['drill'], '거열의 훈련 교관.'),

  // ══════════ 신라 ══════════
  R('seondeok', '선덕여왕', '善德女王', 'silla', 'geumseong', 595, 647, [46, 30, 78, 82, 88], ['charm', 'lore', 'diplomat'], '신라 최초의 여왕. 김춘추·김유신을 발탁하고 당과의 관계를 열었다.', { ruler: true }),
  R('jindeok', '진덕여왕', '眞德女王', 'silla', 'geumseong', 600, 654, [42, 28, 72, 76, 84], ['diplomat', 'lore'], '선덕여왕을 이은 두 번째 여왕.'),
  R('kim_chunchu', '김춘추', '金春秋', 'silla', 'geumseong', 604, 661, [74, 56, 88, 92, 92], ['diplomat', 'scheme', 'charm'], '훗날 태종무열왕. 당과 동맹을 맺어 삼국 통일의 기틀을 놓은 정치가.'),
  R('kim_yusin', '김유신', '金庾信', 'silla', 'geumseong', 595, 673, [97, 92, 90, 72, 88], ['cavalry', 'scheme', 'awe', 'drill'], '신라의 군신(軍神). 화랑도 출신으로 나당 연합군을 지휘했다.'),
  R('kim_inmun', '김인문', '金仁問', 'silla', 'geumseong', 629, 694, [82, 76, 80, 86, 82], ['diplomat', 'cavalry'], '김춘추의 둘째 아들. 당에 여러 차례 사신으로 다녔다.'),
  R('alcheon', '알천', '閼川', 'silla', 'geumseong', 598, 658, [82, 84, 60, 54, 66], ['cavalry'], '김유신의 벗. 상대등을 지낸 진골 귀족.'),
  R('kim_pumil', '김품일', '金品日', 'silla', 'bisabeol', 600, 660, [78, 82, 56, 50, 62], ['valor', 'archer'], '황산벌에서 아들 관창과 함께 싸운 장군.'),
  R('bijang', '비장', '悲壯', 'silla', 'hanju', 610, 660, [72, 74, 48, 44, 50], ['valor', 'charge'], '김유신의 부장. 용맹하기로 이름높다.'),
  R('imjon', '임존', '林宗', 'silla', 'guwon', 610, 670, [68, 66, 60, 50, 56], ['scout'], '김유신의 부장.'),
  R('piltan', '필탄', '必炭', 'silla', 'hanju', 615, 670, [62, 70, 42, 40, 44], ['spear'], '김유신의 부장.'),
  R('kim_beommin', '김범민', '金凡敏', 'silla', 'guwon', 610, 670, [62, 58, 64, 70, 62], ['farm'], '국원의 행정을 맡은 귀족.'),
  R('munmu', '문무왕', '金法敏', 'silla', 'geumseong', 626, 681, [76, 60, 84, 86, 84], ['diplomat', 'scheme'], '김춘추의 아들. 훗날 삼국 통일을 완수한 문무왕.'),
  R('yeomjong', '염종', '廉宗', 'silla', 'sakju', 600, 660, [50, 56, 44, 40, 36], ['scout'], '647년 반란을 일으킨 대감.', { loyalty: 45 }),
  R('munhui', '문희', '文姬', 'silla', 'geumseong', 610, 660, [32, 24, 70, 76, 86], ['charm', 'lore'], '김유신의 누이이자 김춘추의 아내.'),
  R('kim_wonsul', '김원술', '金元述', 'silla', 'geumseong', 628, 690, [74, 70, 66, 68, 66], ['defend'], '김유신의 아들.'),
  R('kim_seohyeon', '김서현', '金舒玄', 'silla', 'hanju', 580, 647, [70, 66, 60, 58, 60], ['cavalry'], '김유신의 아버지.'),
  F('kim_ryang', '김량', '金良', 'silla', 'hasulla', 606, 670, [60, 64, 50, 48, 52], ['navy'], '하슬라의 수군 장수.'),
  F('park_jinseok', '박진석', '朴津石', 'silla', 'sakju', 612, 680, [56, 70, 42, 44, 48], ['archer'], '삭주의 산림 사냥꾼 출신 장수.'),
  F('seol_gongjin', '설공진', '薛公津', 'silla', 'geumgwan', 604, 672, [58, 60, 56, 54, 52], ['trade'], '금관의 항구 관료.'),
  F('choi_eunjin', '최은진', '崔恩津', 'silla', 'bisabeol', 600, 668, [50, 46, 66, 70, 60], ['farm', 'build'], '비사벌의 축조 관료.'),
  F('i_sunrye', '이순례', '李順禮', 'silla', 'geumseong', 608, 676, [54, 58, 52, 56, 54], ['recruit', 'drill'], '왕경의 군사 교관.'),
  F('kim_udon', '김유돈', '金柔敦', 'silla', 'guwon', 614, 685, [48, 42, 64, 68, 62], ['trade', 'diplomat'], '국원의 외교 관료.'),
  F('geumgwan_gil', '김길', '金吉', 'silla', 'geumgwan', 618, 684, [66, 72, 46, 44, 50], ['cavalry'], '금관의 기병 대장.'),
  F('chukryeong_san', '죽령산', '竹嶺山', 'silla', 'guwon', 611, 679, [62, 66, 50, 46, 48], ['scout', 'defend'], '죽령 고개를 지키는 장수.'),

  // ══════════ 당 ══════════
  R('taizong', '당 태종', '唐太宗 李世民', 'tang', 'yuju', 598, 649, [98, 96, 94, 96, 98], ['cavalry', 'awe', 'scheme', 'siege', 'charge', 'duel'], '당의 제2대 황제. 천하를 평정하고 마지막 남은 적 고구려를 직접 원정했다.', { ruler: true }),
  R('li_shiji', '이적', '李世勣', 'tang', 'yeongju', 594, 669, [96, 88, 91, 78, 76], ['siege', 'scheme', 'cavalry'], '당의 명장. 645년 요동성을 함락했다.'),
  R('su_dingfang', '소정방', '蘇定方', 'tang', 'yeongju', 592, 667, [94, 91, 86, 58, 66], ['cavalry', 'navy', 'siege'], '돌궐과 백제를 정벌한 당의 대장.'),
  R('xue_rengui', '설인귀', '薛仁貴', 'tang', 'yeongju', 614, 683, [86, 95, 70, 50, 72], ['valor', 'archer', 'duel'], '안시성 전투에서 백의를 입고 활을 쏘아 이름을 떨친 장수.'),
  R('li_daozong', '이도종', '李道宗', 'tang', 'yeongju', 602, 653, [82, 78, 76, 64, 68], ['cavalry', 'build'], '태종의 사촌. 안시성 공략 중 눈에 화살을 맞았다.'),
  R('zhang_liang', '장량', '張亮', 'tang', 'deungju', 600, 646, [70, 56, 66, 60, 40], ['navy'], '해로로 비사성을 공격한 당의 수군 장수.'),
  R('xue_wanche', '설만철', '薛萬徹', 'tang', 'yeongju', 610, 652, [80, 86, 55, 44, 44], ['spear', 'charge'], '당의 맹장.'),
  R('xue_wanshu', '설만숙', '薛萬淑', 'tang', 'pyeongju', 605, 660, [72, 76, 60, 54, 56], ['cavalry'], '설만철의 형제.'),
  R('qibi_heli', '계실합종', '契苾何力', 'tang', 'yeongju', 620, 677, [86, 89, 66, 50, 62], ['cavalry', 'valor'], '철륵족 출신의 당 장군.'),
  R('ashenasheer', '아사나사이', '阿史那社爾', 'tang', 'yeongju', 609, 655, [84, 87, 62, 50, 64], ['cavalry'], '돌궐 왕족 출신의 당 장군.'),
  R('zhangsun_wuji', '장손무기', '長孫無忌', 'tang', 'yuju', 597, 659, [64, 50, 86, 96, 86], ['diplomat', 'lore'], '태종의 처남. 당의 재상.'),
  R('fang_xuanling', '방현령', '房玄齡', 'tang', 'yuju', 579, 648, [60, 40, 91, 97, 88], ['farm', 'trade', 'lore'], '태종의 모사(謀士).'),
  R('ma_zhou', '마주', '馬周', 'tang', 'yuju', 601, 648, [42, 30, 89, 93, 72], ['trade', 'lore'], '중서령을 지낸 재상.'),
  R('chu_suiliang', '저수량', '褚遂良', 'tang', 'yuju', 596, 658, [32, 26, 86, 92, 70], ['diplomat', 'lore'], '태종의 고명 대신이자 서예가.'),
  R('zhang_jian', '장검', '張儉', 'tang', 'yeongju', 590, 660, [74, 72, 66, 68, 62], ['cavalry', 'scout'], '영주도독.'),
  R('cheng_mingzhen', '정명진', '程名振', 'tang', 'deungju', 600, 661, [80, 76, 73, 58, 56], ['siege'], '비사성을 함락한 당 장군.'),
  R('niu_jinda', '우진달', '牛進達', 'tang', 'pyeongju', 600, 660, [78, 81, 60, 54, 56], ['cavalry'], '645년 해로로 고구려를 친 당 장군.'),
  R('pei_xingjian', '배행검', '裴行儉', 'tang', 'yuju', 619, 682, [92, 80, 95, 88, 84], ['scheme', 'cavalry', 'diplomat'], '훗날 서역을 평정한 명장.'),
  R('liu_rengui', '유인궤', '劉仁軌', 'tang', 'deungju', 602, 685, [88, 70, 93, 91, 82], ['navy', 'scheme'], '백강 전투에서 왜군을 격파한 당의 재상.'),
  R('liu_zhongyuan', '유충', '劉仁願', 'tang', 'deungju', 610, 670, [76, 75, 62, 56, 56], ['valor'], '백제에 주둔한 당 장군.'),
  R('sun_renshi', '손인사', '孫仁師', 'tang', 'pyeongju', 610, 670, [72, 70, 60, 56, 52], ['cavalry'], '백제 원정에 참가한 당 장군.'),
  R('guo_xiaoke', '곽효각', '郭孝恪', 'tang', 'yuju', 600, 649, [72, 70, 66, 56, 50], ['cavalry'], '안서도호부를 지킨 당 장군.'),
  R('fu_fuai', '부복애', '傅伏愛', 'tang', 'yeongju', 615, 660, [50, 62, 40, 38, 38], [], '안시성 전투에서 무너진 성벽을 놓친 장수.'),
  R('wang_wendu', '왕문도', '王文度', 'tang', 'yeongju', 602, 660, [58, 56, 60, 62, 48], ['scheme'], '645년 원정에서 이적을 방해한 장수.', { loyalty: 70 }),
  R('li_zhi', '이치', '李治', 'tang', 'yuju', 628, 683, [30, 26, 70, 76, 66], ['diplomat'], '태종의 아들. 훗날 고종.'),
  R('li_xian', '이현', '李顯', 'tang', 'yuju', 656, 710, [40, 38, 62, 70, 66], [], '훗날 중종.'),
  R('xue_ne', '설눌', '薛訥', 'tang', 'yuju', 649, 720, [80, 76, 78, 70, 66], ['cavalry', 'siege'], '설인귀의 아들.'),
  R('guo_daifeng', '곽처봉', '郭待封', 'tang', 'yuju', 620, 690, [60, 50, 78, 72, 60], ['scheme'], '백제 원정에 종군한 문사(文士).'),
  F('li_jeongmyeong', '이정명', '李正明', 'tang', 'pyeongju', 604, 668, [68, 72, 60, 58, 60], ['drill'], '평주의 군사 교관.'),
  F('choi_honggeol', '최홍걸', '崔弘傑', 'tang', 'jejusa', 600, 665, [58, 62, 64, 70, 60], ['farm', 'build'], '제주의 수리 관료.'),
  F('jo_heum', '조흠', '趙欽', 'tang', 'milju', 606, 672, [62, 68, 52, 50, 50], ['navy'], '밀주의 수군 장수.'),
  F('jeong_cheorip', '정처립', '鄭處立', 'tang', 'deungju', 598, 670, [54, 50, 68, 72, 62], ['trade'], '등주의 항구 관료.'),
  F('du_ui', '두의', '杜義', 'tang', 'yuju', 610, 680, [64, 70, 58, 56, 58], ['cavalry'], '유주의 기병 대장.'),
  F('yuk_jun', '육준', '陸俊', 'tang', 'yeongju', 616, 684, [56, 64, 54, 50, 52], ['siege'], '공성 병기를 다루는 장수.'),

  // ══════════ 왜 ══════════
  R('kogyoku', '고교쿠 천황', '皇極天皇', 'wa', 'asuka', 594, 661, [44, 30, 72, 76, 86], ['charm', 'lore', 'diplomat'], '두 번 왕위에 오른 여왕(642~645, 655~661). 소가씨를 무너뜨린 이사이의 변을 지켜보았고, 말년에는 백제를 구원하러 대군과 함께 쓰쿠시까지 내려갔다.', { ruler: true }),
  R('kotoku', '고토쿠 천황', '孝德天皇', 'wa', 'asuka', 596, 654, [50, 34, 70, 78, 70], ['diplomat', 'lore', 'farm'], '이사이의 변 뒤에 즉위해 다이카 개신을 시작한 왕. 나니와 궁으로 옮겨 정치한 개혁군주.', { loyalty: 95 }),
  R('nakanooe', '나카노오에 황자', '中大兄皇子', 'wa', 'asuka', 626, 672, [84, 72, 88, 90, 76], ['scheme', 'diplomat', 'awe'], '고교쿠 천황의 황자. 가마타리와 함께 이사이의 변을 일으켜 소가씨를 멸하고, 훗날 덴지 천황으로 즉위한다.'),
  R('fujiwara_kamatari', '후지와라노 가마타리', '中臣鎌足', 'wa', 'asuka', 614, 669, [62, 48, 92, 90, 84], ['scheme', 'diplomat', 'lore'], '나카노오에의 두뇌. 이사이의 변을 주도했고 내신(內臣)이 되어 개신 정치를 이끌었다. 후지와라씨의 시조.'),
  R('soga_iruka', '소가노 이루카', '蘇我入鹿', 'wa', 'asuka', 610, 645, [58, 62, 60, 58, 30], ['scheme', 'awe'], '소가씨의 권력자. 왕족을 시해하고 정권을 농단하다 645년 이사이의 변에서 주살되었다.', { loyalty: 40 }),
  R('soga_emishi', '소가노 에미시', '蘇我蝦夷', 'wa', 'asuka', 585, 645, [56, 44, 62, 70, 36], ['farm', 'scheme'], '대신(大臣)으로서 왕위 계승을 좌우한 소가씨의 수장. 이루카와 함께 몰락했다.', { loyalty: 40 }),
  R('soga_kurayamada', '소가노 쿠라야마다노 마로', '蘇我倉山田麻呂', 'wa', 'asuka', 600, 649, [64, 58, 68, 72, 62], ['diplomat', 'scheme'], '이루카를 미워해 나카노오에에 가담한 소가씨 일족. 이사이의 변에서 거짓 칙령을 읽어 올렸다.'),
  R('otomo', '오토모 황자', '大友皇子', 'wa', 'asuka', 648, 672, [60, 44, 66, 72, 56], ['diplomat', 'lore'], '고토쿠 천황의 황자. 훗날 홍문천황이라 불린다.', { loyalty: 85 }),
  R('fujiwara_fuhito', '후지와라노 후히토', '藤原不比等', 'wa', 'asuka', 659, 720, [70, 40, 78, 86, 80], ['diplomat', 'lore'], '가마타리의 아들. 훗날 대보율령을 편찬한 정치가.'),
  R('abe_hirabu', '아베노 히라부', '阿倍比羅夫', 'wa', 'tsukushi', 615, 670, [80, 74, 62, 56, 58], ['navy', 'archer'], '658년부터 200척의 선단을 이끌고 북쪽 에미시와 숙신을 정벌한 왜의 수군 장군.'),
  R('kamitsukenu_wakako', '가미츠케노노 와카코', '上毛野君稚子', 'wa', 'asuka', 620, 680, [82, 76, 66, 58, 60], ['valor', 'drill'], '662년 선발대로 백제에 건너가 신라의 성 두 곳을 함락한 왜군의 대장. 백강에서 당·신라군과 맞섰다.'),
  R('adzumi_hirabu', '아즈미노 히라부', '阿曇連比羅夫', 'wa', 'tsukushi', 615, 663, [72, 70, 58, 50, 54], ['navy'], '대금중(大錦中) 관위의 수군 장수. 170척의 선단을 이끌고 백제 부흥군을 지원했다.'),
  R('echi_takitsu', '에치노 다킷쓰', '朴市田來津', 'wa', 'tsukushi', 615, 663, [76, 84, 50, 40, 52], ['valor', 'archer', 'charge'], '백강 전투에서 하늘을 우러러 맹세하고 스스로 수십 명을 쏘아 죽인 뒤 전사한 왜의 맹장.'),
  R('sakai_ajimu', '사이노 무라지 아지무', '狹井連檳榔', 'wa', 'asuka', 618, 663, [68, 70, 54, 48, 50], ['archer'], '661년 백제에 파견된 왜의 장수. 백강 전투에서 전사했다.'),
  R('adzumi_hohotari', '아즈미노 무라지 호호타리', '阿曇連頬垂', 'wa', 'tsukushi', 618, 663, [66, 72, 50, 46, 50], ['valor'], '아지무와 함께 백제에 건너간 왜의 장수. 백강 전투에서 전사했다.'),
  F('ohotomo_kumagei', '오토모노 무라지 쿠마게이', '大伴連熊凝', 'wa', 'naniwa', 610, 672, [60, 74, 44, 40, 46], ['charge', 'spear'], '나니와의 무사. 오오토모씨 문중의 장수.'),
  F('ki_no_omi_shio', '기노 오미 시오', '紀臣塩屋', 'wa', 'kii', 608, 670, [66, 60, 62, 64, 58], ['navy', 'trade'], '기이의 해사(海司)로 바닷길과 항구를 관장한다.'),
  F('tsukushi_kimi_atae', '쓰쿠시노 기미 아다에', '筑紫君跡', 'wa', 'tsukushi', 605, 675, [70, 68, 54, 50, 56], ['navy', 'recruit'], '쓰쿠시의 호족. 한반도로 건너는 배와 병사를 모은다.'),
  F('hata_miyatsuko_kuma', '하타노 미야츠코 쿠마', '秦造熊', 'wa', 'naniwa', 600, 668, [52, 46, 60, 68, 58], ['trade', 'farm'], '비단 짜는 한씨(秦氏) 문중의 재정 관료.'),
  F('kawachi_fubito_karaka', '가와치노 후비토 카라카', '西文首加羅', 'wa', 'asuka', 604, 676, [48, 38, 70, 72, 60], ['lore', 'diplomat'], '백계 도래인의 후예로 한자 문서를 맡은 서기(書記).'),
  F('suminoe_muraji_tatsu', '스미노에노 무라지 다테', '住吉連竜', 'wa', 'naniwa', 612, 680, [64, 66, 48, 44, 50], ['navy', 'scout'], '스미요시의 바닷가에서 배를 준비하는 수군 장수.'),
  F('ki_no_kimi_maro', '기노 기미 마로', '紀君麻呂', 'wa', 'kii', 616, 684, [56, 64, 46, 44, 48], ['drill', 'defend'], '기이 산간의 훈련 교관.'),
  F('awa_kunino_miyatsuko_oshi', '아와노 쿠니노 미야츠코 오시', '阿波国造忍', 'wa', 'tsukushi', 610, 678, [58, 62, 44, 50, 52], ['archer', 'valor'], '남쪽 섬에서 건너온 궁병 대장.'),
  F('tanabe_fubito_sasame', '타나베노 후비토 사사메', '田辺史覚', 'wa', 'kii', 610, 690, [44, 36, 68, 70, 66], ['heal', 'lore'], '기이의 약초와 의술을 아는 서기.'),
  F('sasaki_miyatsuko_tori', '사사키노 미야츠코 토리', '佐々木造鳥', 'wa', 'asuka', 614, 686, [60, 68, 42, 40, 44], ['scout', 'cavalry'], '기내(畿內)의 정찰대장.'),
  // ══════════ 재야 ══════════
  R('geolsabiwu', '걸사비우', '乞四比羽', 'neutral', 'malgal', 615, 696, [74, 80, 50, 44, 56], ['cavalry', 'scout'], '말갈 추장.'),
  R('dae_joyeong', '대조영', '大祚榮', 'neutral', 'malgal', 646, 719, [88, 85, 80, 72, 90], ['cavalry', 'awe', 'scout'], '발해의 건국자.'),
  F('maru', '마루', '馬魯', 'neutral', 'buyeo', 600, 668, [66, 70, 48, 44, 52], ['cavalry'], '부여의 노(老) 추장.'),
  F('wiru', '위루', '尉婁', 'neutral', 'buyeo', 612, 678, [58, 62, 44, 42, 46], ['farm'], '부여의 목축장.'),
  F('olsihol', '올시홀', '奧思曷', 'neutral', 'malgal', 606, 670, [64, 74, 42, 40, 46], ['archer'], '말갈의 사냥 대장.'),
  F('mukcheol', '묵철', '墨鐵', 'neutral', 'heuksu', 603, 672, [70, 76, 46, 40, 44], ['valor'], '흑수말갈의 전사.'),
  F('gahanhol', '가한홀', '可汗忽', 'neutral', 'heuksu', 610, 680, [62, 66, 50, 48, 54], ['scout'], '흑수의 정찰대장.'),
  F('igyulleul', '이굴륵', '李屈勒', 'neutral', 'georan', 598, 665, [60, 70, 48, 46, 50], ['cavalry'], '거란의 기마 대장.'),
  F('baegwon', '백원', '白元', 'neutral', 'georan', 608, 676, [72, 78, 50, 44, 50], ['cavalry', 'charge'], '거란의 맹장.'),
  // 재야(도시에 숨어 있는 인재) — 수색으로 발견할 수 있다.
  F('gohyun', '고현', '高賢', 'goguryeo', 'yoosung', 596, 668, [58, 54, 70, 68, 62], ['lore', 'diplomat'], '요동에서 은둔하는 학자.'),
  F('paryeon', '박연', '朴演', 'silla', 'hanju', 604, 670, [56, 60, 54, 56, 60], ['build'], '한주의 명공(名工).'),
  F('kimhun', '김훈', '金訓', 'silla', 'bisabeol', 610, 678, [60, 68, 50, 48, 52], ['cavalry'], '호남의 무사.'),
  F('okchun', '옥춘', '玉春', 'silla', 'geumseong', 616, 690, [40, 46, 64, 60, 78], ['charm', 'heal'], '왕경의 의녀(醫女).'),
  F('yiseop', '이섭', '李燮', 'tang', 'deungju', 608, 676, [62, 64, 58, 66, 58], ['navy'], '등주의 뱃사공.'),
  F('wonpil', '원필', '元弼', 'baekje', 'saebi', 598, 668, [54, 50, 66, 70, 60], ['scheme'], '사비의 은사(隱士).'),
  F('hanji_pil', '한지필', '韓支筆', 'silla', 'usan', 608, 676, [50, 56, 48, 52, 50], ['navy', 'scout'], '우산섬의 섬 지기(島長). 울릉도와 독도의 바다를 누구보다 잘 안다.'),
];

/** 전사·처형 등으로 요절한 인물: 게임에서는 전투·사건으로만 죽고 수명이 몇 해 늘어난다 */
export const BATTLE_DEATHS = ['echi_takitsu', 'sakai_ajimu', 'adzumi_hohotari', 'adzumi_hirabu', 'uija', 'gyebaek', 'buyeo_tae', 'buyeo_pung', 'gwilsil_boksin', 'dochim', 'kim_pumil', 'zhang_liang', 'zhangsun_wuji', 'li_daozong', 'xue_wanche', 'ashenasheer', 'yeomjong', 'wang_wendu', 'fu_fuai', 'kim_seohyeon'];

/** 사망 월 지정 (기본은 무작위) */
export const DEATH_MONTHS = { uija: 7, gyebaek: 7, seondeok: 1, jindeok: 5, taizong: 5, kim_chunchu: 6, yeon_gaesomun: 5, li_daozong: 3, kogyoku: 7, kotoku: 10, soga_iruka: 6, soga_emishi: 6, fujiwara_kamatari: 10, nakanooe: 8 };

/** 수색으로만 발견되는 재야 인재 */
export const HIDDEN_OFFICERS = ['gohyun', 'paryeon', 'kimhun', 'okchun', 'yiseop', 'wonpil'];

/** @type {Record<string, OfficerDef>} */
export const OFFICERS = Object.fromEntries(OFFICER_DEFS.map((o) => [o.id, o]));

export const OFFICER_IDS = OFFICER_DEFS.map((o) => o.id);

/** 시나리오에서 소속·위치를 바꾸는 오버라이드 */
export const SCENARIO_OFFICER_OVERRIDES = {
  s660: {
    taizong: null, // 붕어
    fang_xuanling: null,
    ma_zhou: null,
    zhang_liang: null,
    guo_xiaoke: null,
    kim_seohyeon: null,
    seongchung: null,
    seondeok: null,
    jindeok: null,
    yeomjong: null,
    li_daozong: null,
    ashenasheer: null,
    uija: { city: 'saebi' },
    heukchi: { city: 'ungjin' },
    dae_joyeong: null,
    kim_yusin: { rank: 2 },
    kim_inmun: { rank: 3 },
    munmu: { rank: 1 },
    su_dingfang: { rank: 1 },
    pei_xingjian: { rank: 4 },
  },
};

/** 군주 계승 순서: 군주가 죽거나 폐위되면 이 순서로 다음 군주를 고른다 */
export const SUCCESSION = {
  goguryeo: ['bojang', 'yeon_gaesomun', 'yeon_namsaeng', 'dae_jungsang'],
  baekje: ['uija', 'buyeo_pung', 'buyeo_hyo', 'buyeo_yung', 'gyebaek', 'heukchi'],
  silla: ['seondeok', 'jindeok', 'kim_chunchu', 'munmu', 'kim_yusin', 'kim_inmun'],
  tang: ['taizong', 'li_zhi', 'li_xian', 'zhangsun_wuji', 'li_shiji', 'pei_xingjian'],
  wa: ['kogyoku', 'kotoku', 'nakanooe', 'otomo', 'fujiwara_kamatari', 'abe_hirabu'],
};

/**
 * 장수의 신분·출신과 시작 관등. ranks.js의 관등 순서(0 = 군주)를 따른다.
 *  - rank: 시작 관등 (없으면 능력에 따라 자동으로 채운다)
 *  - origin: 출신·문벌 표기
 *  - bone: 신라의 골품 (ranks.js BONES의 key)
 */
export const OFFICER_TAGS = {
  // 고구려
  yeon_gaesomun: { rank: 1, origin: '연씨 문중' },
  yang_manchun: { rank: 2, origin: '안시성주' },
  go_yeonsu: { rank: 4, origin: '왕족 고씨' },
  go_hyejin: { rank: 5, origin: '왕족 고씨' },
  dae_jungsang: { rank: 5, origin: '말갈 추장' },
  yeon_jeongto: { rank: 6, origin: '연씨 문중' },
  shinseong: { rank: 8, origin: '승려' },
  yeon_namsaeng: { rank: 3, origin: '연씨 문중' },
  yeon_namgeon: { rank: 5, origin: '연씨 문중' },
  eulji_mujin: { rank: 5, origin: '을지씨 문중' },
  yeon_unseong: { rank: 6, origin: '연씨 문중' },
  ma_geonyang: { rank: 7, origin: '상인 출신' },
  // 백제
  seongchung: { rank: 1, origin: '대성팔씨' },
  imja: { rank: 1, origin: '대성팔씨' },
  sataek_chungsang: { rank: 1, origin: '대성팔씨 사택씨' },
  gyebaek: { rank: 2, origin: '대성팔씨 계씨' },
  buyeo_hyo: { rank: 2, origin: '왕족 부여씨' },
  buyeo_yung: { rank: 2, origin: '왕족 부여씨' },
  buyeo_tae: { rank: 2, origin: '왕족 부여씨' },
  buyeo_pung: { rank: 2, origin: '왕족 부여씨' },
  heukchi: { rank: 4, origin: '흑치씨 문중' },
  gwilsil_boksin: { rank: 4, origin: '귀실씨 문중' },
  sataek_jiweon: { rank: 5, origin: '대성팔씨 사택씨' },
  uyun: { rank: 5, origin: '관료' },
  heukchi_munseong: { rank: 6, origin: '흑치씨 문중' },
  haesujin: { rank: 6, origin: '대성팔씨 해씨' },
  dochim: { rank: 7, origin: '승려' },
  beopran: { rank: 7, origin: '승려' },
  gyemun: { rank: 7, origin: '계백의 친족' },
  // 신라
  jindeok: { rank: 1, origin: '성골 김씨', bone: 'seonggol' },
  kim_chunchu: { rank: 6, origin: '진골 김씨(용림 종가)', bone: 'jingol' },
  kim_yusin: { rank: 7, origin: '대가야 왕실 후예', bone: 'jingol' },
  alcheon: { rank: 2, origin: '진골 김씨', bone: 'jingol' },
  kim_inmun: { rank: 8, origin: '진골 김씨', bone: 'jingol' },
  kim_pumil: { rank: 5, origin: '진골 김씨', bone: 'jingol' },
  munmu: { rank: 9, origin: '진골 김씨', bone: 'jingol' },
  kim_seohyeon: { rank: 3, origin: '대가야 왕실 후예', bone: 'jingol' },
  munhui: { rank: 8, origin: '진골 김씨', bone: 'jingol' },
  kim_wonsul: { rank: 10, origin: '대가야 왕실 후예', bone: 'jingol' },
  bijang: { rank: 10, origin: '김유신의 부장', bone: 'yukdupum' },
  imjon: { rank: 10, origin: '김유신의 부장', bone: 'yukdupum' },
  piltan: { rank: 11, origin: '김유신의 부장', bone: 'yukdupum' },
  kim_beommin: { rank: 9, origin: '진골 김씨', bone: 'jingol' },
  yeomjong: { rank: 11, origin: '중인', bone: 'yukdupum' },
  kim_ryang: { rank: 10, origin: '진골 김씨', bone: 'jingol' },
  park_jinseok: { rank: 11, origin: '진골 박씨', bone: 'jingol' },
  seol_gongjin: { rank: 11, origin: '진골 설씨', bone: 'jingol' },
  kim_udon: { rank: 10, origin: '진골 김씨', bone: 'jingol' },
  geumgwan_gil: { rank: 11, origin: '가야계 김씨', bone: 'jingol' },
  choi_eunjin: { rank: 13, origin: '육두품 한주(韓主) 최씨', bone: 'yukdupum' },
  i_sunrye: { rank: 12, origin: '육두품', bone: 'yukdupum' },
  chukryeong_san: { rank: 13, origin: '오두품', bone: 'odupum' },
  gohyun: { rank: 8, origin: '가야계 김씨', bone: 'jingol' },
  paryeon: { rank: 11, origin: '진골 박씨', bone: 'jingol' },
  kimhun: { rank: 11, origin: '가야계 김씨', bone: 'jingol' },
  okchun: { rank: 16, origin: '왕경의 의녀', bone: 'pyeongmin' },
  // 당
  li_shiji: { rank: 1, origin: '영국공(英国公)' },
  su_dingfang: { rank: 3, origin: '행군총관' },
  li_daozong: { rank: 1, origin: '종실 강하군왕' },
  zhangsun_wuji: { rank: 1, origin: '외척 장손씨' },
  fang_xuanling: { rank: 1, origin: '양국공(梁國公)' },
  ma_zhou: { rank: 2, origin: '한인(寒人) 출신 재상' },
  chu_suiliang: { rank: 3, origin: '남조 귀족 출신' },
  zhang_liang: { rank: 2, origin: '평양도행군대총관' },
  zhang_jian: { rank: 2, origin: '영주도독' },
  guo_xiaoke: { rank: 2, origin: '안서도호' },
  xue_wanche: { rank: 3, origin: '당의 종실 부마' },
  xue_wanshu: { rank: 3, origin: '장안의 장군' },
  qibi_heli: { rank: 3, origin: '철륵족' },
  ashenasheer: { rank: 3, origin: '돌궐 왕족' },
  cheng_mingzhen: { rank: 3, origin: '요동도총관' },
  niu_jinda: { rank: 3, origin: '장안의 장군' },
  liu_zhongyuan: { rank: 3, origin: '백제 주둔군 장군' },
  sun_renshi: { rank: 3, origin: '백제 원정군 장군' },
  liu_rengui: { rank: 4, origin: '한인 출신 재상' },
  pei_xingjian: { rank: 5, origin: '장안의 명문' },
  fu_fuai: { rank: 5, origin: '안시성 전선의 장수' },
  wang_wendu: { rank: 3, origin: '장안의 장군' },
  li_zhi: { rank: 1, origin: '황태자' },
  li_xian: { rank: 1, origin: '황족 이씨' },
  xue_ne: { rank: 4, origin: '설인귀의 아들' },
  guo_daifeng: { rank: 4, origin: '문사(文士)' },
  xue_rengui: { rank: 6, origin: '백의(무관 종군)' },
  li_jeongmyeong: { rank: 5, origin: '평주의 교관' },
  choi_honggeol: { rank: 4, origin: '수리 관료' },
  jo_heum: { rank: 5, origin: '밀주의 수군' },
  jeong_cheorip: { rank: 4, origin: '등주의 항구 관료' },
  du_ui: { rank: 5, origin: '유주의 기병 대장' },
  yuk_jun: { rank: 5, origin: '공성 기술관' },
  yiseop: { rank: 5, origin: '등주의 뱃사공' },
  // 왜
  kotoku: { rank: 1, origin: '왕족' },
  nakanooe: { rank: 1, origin: '왕족' },
  otomo: { rank: 1, origin: '왕족' },
  fujiwara_kamatari: { rank: 2, origin: '중신씨(후지와라씨)' },
  soga_iruka: { rank: 2, origin: '소가씨' },
  soga_emishi: { rank: 1, origin: '소가씨' },
  soga_kurayamada: { rank: 3, origin: '소가씨' },
  abe_hirabu: { rank: 3, origin: '아베씨' },
  fujiwara_fuhito: { rank: 3, origin: '중신씨(후지와라씨)' },
  kamitsukenu_wakako: { rank: 3, origin: '가미츠케노 군(君)' },
  adzumi_hirabu: { rank: 3, origin: '아즈미 연(連)' },
  sakai_ajimu: { rank: 4, origin: '사이 연(連)' },
  adzumi_hohotari: { rank: 4, origin: '아즈미 연(連)' },
  echi_takitsu: { rank: 5, origin: '백계 도래인' },
  ohotomo_kumagei: { rank: 5, origin: '오오토모 연(連)' },
  ki_no_omi_shio: { rank: 3, origin: '기씨(紀氏) 오미(臣)' },
  tsukushi_kimi_atae: { rank: 4, origin: '쓰쿠시 군(君)' },
  hata_miyatsuko_kuma: { rank: 6, origin: '한씨(秦氏) 미야츠코(造)' },
  kawachi_fubito_karaka: { rank: 6, origin: '백계 도래인 후비토(史)' },
  suminoe_muraji_tatsu: { rank: 6, origin: '스미노에 연(連)' },
  ki_no_kimi_maro: { rank: 7, origin: '기씨(紀氏) 군(君)' },
  awa_kunino_miyatsuko_oshi: { rank: 8, origin: '국조(國造)' },
  tanabe_fubito_sasame: { rank: 8, origin: '후비토(史)' },
  sasaki_miyatsuko_tori: { rank: 8, origin: '미야츠코(造)' },
  // 재야
  geolsabiwu: { rank: 1, origin: '말갈 추장' },
  dae_joyeong: { rank: 1, origin: '말갈·고구려계' },
  maru: { rank: 1, origin: '부여의 노(老) 추장' },
  wiru: { rank: 2, origin: '부여의 목축장' },
  olsihol: { rank: 2, origin: '말갈 사냥 대장' },
  mukcheol: { rank: 2, origin: '흑수말갈 전사' },
  gahanhol: { rank: 1, origin: '흑수의 족장' },
  igyulleul: { rank: 2, origin: '거란 기마 대장' },
  baegwon: { rank: 2, origin: '거란 전사' },
  wonpil: { rank: 8, origin: '사비의 은사' },
  hanji_pil: { rank: 14, origin: '우산국 섬 지기의 후예', bone: 'pyeongmin' },
};
