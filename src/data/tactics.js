// 장수 고유의 전법. 이름 있는 장수만 쓸 수 있어 적은 병력으로도 뒤집을 수 있다. 누구나 쓰는 전법(돌격·일제사격·급습·위압·계략·치료·방어)과
// 같은 자리에 뜨고, 쓴 뒤에는 cd일을 기다린다 (engine/war.js act).
//   kind  strike  적 부대 하나를 친다(mult배) · ram 성문·성벽을 친다 · snipe 멀리 있는 적 하나를 친다 · fire 해전에서 불화살
//         army   모든 아군 강화(atk·def·move, days일) · debuff 모든 적 약화 · heal 모든 아군 회복 · wall 수비군이 성벽을 수리
//   req   melee 근접 부대만 · ranged 원거리 부대만 · any 누구나
//   battle any 어디서나 · naval 해전에서만 · siege 공성전에서만 · land 육상 전투(야전·공성전)
export const UNIQUE_TACTICS = [
  { id: 'ut_yeon', officer: 'yeon_gaesomun', name: '철기 돌진', hanja: '鐵', kind: 'army', atk: 0.35, days: 3, cd: 5, battle: 'land',
    desc: '연개소문의 철기가 들판을 뒤흔든다. 모든 아군의 공격 +35% (3일).' },
  { id: 'ut_yang', officer: 'yang_manchun', name: '안시의 성벽', hanja: '巖', kind: 'wall', restore: 0.35, cd: 4, battle: 'siege', side: 'defender',
    desc: '무너진 성벽을 밤새 다시 쌓는다. 모든 성벽·성문의 체력을 35%만큼 되살린다.' },
  { id: 'ut_gyebaek', officer: 'gyebaek', name: '오심창', hanja: '五心', kind: 'strike', mult: 2.0, morale: 20, selfLoss: 0.08, cd: 4, needMorale: 40, req: 'melee', battle: 'land',
    desc: '죽기를 각오하고 덤벼든다. 피해 2배, 사기 +20. 자기 병력의 8%를 잃는다.' },
  { id: 'ut_heukchi', officer: 'heukchi', name: '임존의 창', hanja: '矛', kind: 'army', def: 0.25, days: 3, cd: 5, battle: 'land',
    desc: '임존성에서 물러서지 않은 창. 모든 아군이 받는 피해 −20% (3일).' },
  { id: 'ut_yusin', officer: 'kim_yusin', name: '비호격', hanja: '飛', kind: 'strike', mult: 1.9, noCounter: true, enemyMorale: -15, cd: 3, needMorale: 50, battle: 'land',
    desc: '호랑이처럼 날아들어 치고 빠진다. 피해 1.9배, 반격을 받지 않으며 적 사기 −15.' },
  { id: 'ut_chunchu', officer: 'kim_chunchu', name: '군심 수습', hanja: '收', kind: 'heal', morale: 14, troops: 0.05, cd: 5, battle: 'any',
    desc: '군중의 마음을 모은다. 모든 아군의 사기 +14, 혼란을 풀고 병력 5%를 회복한다.' },
  { id: 'ut_munmu', officer: 'munmu', name: '나당의 맹약', hanja: '盟', kind: 'army', def: 0.2, morale: 8, days: 2, cd: 5, battle: 'any',
    desc: '나라와 나라를 잇는 약속. 모든 아군 사기 +8, 받는 피해 −17% (2일).' },
  { id: 'ut_taizong', officer: 'taizong', name: '현갑 돌진', hanja: '玄', kind: 'army', atk: 0.2, move: 1, days: 2, cd: 5, battle: 'land',
    desc: '검은 갑옷의 기병이 앞장선다. 모든 아군 공격 +20%, 이동 +1 (2일).' },
  { id: 'ut_shiji', officer: 'li_shiji', name: '파성', hanja: '破', kind: 'ram', mult: 2.5, cd: 2, battle: 'siege', side: 'attacker',
    desc: '요동성을 부순 명장의 솜씨. 이번 공성 피해 2.5배.' },
  { id: 'ut_dingfang', officer: 'su_dingfang', name: '수군 기습', hanja: '水軍', kind: 'strike', mult: 1.8, noCounter: true, enemyMorale: -20, cd: 3, battle: 'naval',
    desc: '강과 바다를 건너 온 함대의 기습. 피해 1.8배, 반격을 받지 않으며 적 사기 −20.' },
  { id: 'ut_rengui', officer: 'liu_rengui', name: '화공', hanja: '火', kind: 'fire', mult: 1.6, cd: 3, battle: 'naval', req: 'ranged',
    desc: '순풍을 타고 불화살을 쏟는다. 목표 주변의 적선에 피해 1.6배와 사기 −20 (비 오는 날에는 절반).' },
  { id: 'ut_xue', officer: 'xue_rengui', name: '백의 신궁', hanja: '白衣', kind: 'snipe', mult: 1.6, range: 4, cd: 3, battle: 'land', req: 'ranged',
    desc: '백의를 입고 활을 쏘아 적장을 노린다. 거리 4까지 피해 1.6배, 반격을 받지 않는다.' },
  { id: 'ut_takitsu', officer: 'echi_takitsu', name: '하늘에 맹세', hanja: '誓', kind: 'strike', mult: 1.3, byLoss: 1.5, morale: 20, cd: 4, battle: 'any',
    desc: '하늘을 우러러 맹세하고 활을 쏜다. 잃은 병력이 많을수록 위력이 커진다 (최대 2.8배), 사기 +20.' },
  { id: 'ut_wakako', officer: 'kamitsukenu_wakako', name: '선진의 칼', hanja: '先', kind: 'strike', mult: 1.6, morale: 15, cd: 3, battle: 'land',
    desc: '선봉에 서서 먼저 벤다. 피해 1.6배, 사기 +15.' },
  { id: 'ut_hirabu', officer: 'abe_hirabu', name: '북방의 함대', hanja: '舟', kind: 'army', atk: 0.2, def: 0.15, days: 3, cd: 4, battle: 'naval',
    desc: '에미시와 숙신을 치러 간 함대의 법식. 모든 아군 공격 +20%, 받는 피해 −13% (3일).' },
  { id: 'ut_nakano', officer: 'nakanooe', name: '을사의 변', hanja: '乙巳', kind: 'debuff', morale: -18, confuse: 0.3, cd: 5, battle: 'any',
    desc: '소가씨를 치던 그날의 결단. 모든 적의 사기 −18, 30%는 혼란에 빠진다.' },
  { id: 'ut_heli', officer: 'qibi_heli', name: '철려 기사', hanja: '騎', kind: 'strike', mult: 1.7, noCounter: true, cd: 3, req: 'melee', battle: 'land',
    desc: '철륵의 기사가 활을 쏘며 달려든다. 피해 1.7배, 반격을 받지 않는다.' },
  { id: 'ut_bokxin', officer: 'gwilsil_boksin', name: '부흥군', hanja: '興', kind: 'heal', morale: 10, troops: 0.1, cd: 5, battle: 'land',
    desc: '나라를 되살리려는 군사. 모든 아군 사기 +10, 병력 10% 회복.' },
  { id: 'ut_seongchung', officer: 'seongchung', name: '황산·백강', hanja: '江', kind: 'debuff', atk: -0.25, days: 3, cd: 5, battle: 'land',
    desc: '황산벌과 백강을 지키라는 유언. 모든 적의 공격 −25% (3일).' },
  { id: 'ut_joyeong', officer: 'dae_joyeong', name: '천문령', hanja: '天門', kind: 'debuff', morale: -15, confuse: 0.25, cd: 4, battle: 'any',
    desc: '천문령의 매복. 모든 적의 사기 −15, 25%는 혼란에 빠진다.' },
  { id: 'ut_kotoku', officer: 'kotoku', name: '대개신', hanja: '改', kind: 'army', def: 0.15, morale: 8, days: 3, cd: 5, battle: 'land',
    desc: '새 법도로 군을 다스린다. 모든 아군 사기 +8, 받는 피해 −13% (3일).' },
];

export const UNIQUE_MAP = Object.fromEntries(UNIQUE_TACTICS.map((t) => [t.id, t]));
/** 그 장수의 고유 전법 (없으면 null) */
export const uniqueOf = (officerId) => UNIQUE_TACTICS.find((t) => t.officer === officerId) || null;
