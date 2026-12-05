// 보물·명품. 수색이나 전투 승리로 얻으며 장수에게 주면 능력치나 특기가 오른다.
export const ITEMS = {
  // 무기
  daedo: { id: 'daedo', name: '대도', hanja: '大刀', type: 'weapon', effect: { war: 5 }, desc: '무력 +5', lore: '두터운 등신 대도. 베는 맛이 무겁다.' },
  changdo: { id: 'changdo', name: '창도', hanja: '長刀', type: 'weapon', effect: { war: 4 }, desc: '무력 +4', lore: '기병용 장도. 말등에서 휘두르기 좋다.' },
  hyeop: { id: 'hyeop', name: '칠척검', hanja: '七尺劍', type: 'weapon', effect: { war: 6 }, desc: '무력 +6', lore: '칠 자에 달하는 보검.' },
  gakgung: { id: 'gakgung', name: '각궁', hanja: '角弓', type: 'weapon', effect: { war: 3, trait: 'archer' }, desc: '무력 +3, 특기 궁병', lore: '뿔로 장식한 강궁. 명사수의 물건.' },
  myeonggung: { id: 'myeonggung', name: '명궁', hanja: '名弓', type: 'weapon', effect: { war: 2, trait: 'archer' }, desc: '무력 +2, 특기 궁병', lore: '대장장이 가문의 비법으로 만든 활.' },
  // 서적
  sonja: { id: 'sonja', name: '손자병법', hanja: '孫子兵法', type: 'book', effect: { int: 6, trait: 'scheme' }, desc: '지력 +6, 특기 책략', lore: '무릇 병법은 나라의 대사다. 살아야 할 곳을 밝히는 글.' },
  yukto: { id: 'yukto', name: '육도', hanja: '六韜', type: 'book', effect: { int: 5, trait: 'siege' }, desc: '지력 +5, 특기 공성', lore: '태공망이 전한 병서. 공성과 진법을 담았다.' },
  sambaek: { id: 'sambaek', name: '삼략', hanja: '三略', type: 'book', effect: { int: 4, trait: 'scout' }, desc: '지력 +4, 특기 첩보', lore: '황석공이 전한 병서.' },
  non_eui: { id: 'non_eui', name: '논어', hanja: '論語', type: 'book', effect: { pol: 6 }, desc: '정치 +6', lore: '배움은 때없이 익히면 또한 즐겁지 않은가.' },
  hyang_yak: { id: 'hyang_yak', name: '향약', hanja: '鄕藥', type: 'book', effect: { pol: 4, trait: 'heal' }, desc: '정치 +4, 특기 의술', lore: '신라에서 향약을 기록한 의서.' },
  // 군마·갑옷
  myeongma: { id: 'myeongma', name: '명마', hanja: '名馬', type: 'horse', effect: { trait: 'cavalry' }, desc: '특기 기병', lore: '하루에 천 리를 달린다는 명마.' },
  cheolgap: { id: 'cheolgap', name: '철갑', hanja: '鐵甲', type: 'armor', effect: { trait: 'defend' }, desc: '특기 수성', lore: '고구려식 판갑. 화살이 튕겨 나간다.' },
  // 기타
  oksae: { id: 'oksae', name: '옥채', hanja: '玉采', type: 'treasure', effect: { cha: 5 }, desc: '매력 +5', lore: '왕실에서 전해온 옥 지팡이.' },
  geumgot: { id: 'geumgot', name: '금곡', hanja: '金穀', type: 'treasure', effect: { lead: 4 }, desc: '통솔 +4', lore: '황금으로 장식한 지휘곡. 군사의 사기가 오른다.' },
  // 가야
  gayageum: { id: 'gayageum', name: '가야금', hanja: '伽倻琴', type: 'treasure', effect: { cha: 6, trait: 'charm' }, desc: '매력 +6, 특기 인덕', lore: '가야의 악사 우륵이 지은 열두 줄 거문고. 신라에 전해져 대악이 되었다.' },
  daegaya_sword: { id: 'daegaya_sword', name: '대가야 철검', hanja: '大加耶鐵劍', type: 'weapon', effect: { war: 5 }, desc: '무력 +5', lore: '철의 나라 대가야에서 나온 검. 날이 가볍고 단단하다.' },
  gaya_crown: { id: 'gaya_crown', name: '가야 금관', hanja: '加耶金冠', type: 'treasure', effect: { cha: 8 }, desc: '매력 +8', lore: '사슴뿔 모양의 큰 쇠가지가 달린 가야의 금관.' },
  // 왜
  shichishito: { id: 'shichishito', name: '칠지도', hanja: '七支刀', type: 'weapon', effect: { war: 7, cha: 3 }, desc: '무력 +7, 매력 +3', lore: '369년 백제의 왕세자가 왜왕에게 보낸 여섯 갈래 가지가 돋친 칼.' },
  ebira: { id: 'ebira', name: '에비라', hanja: '靭', type: 'weapon', effect: { war: 2, trait: 'archer' }, desc: '무력 +2, 특기 궁병', lore: '옻칠한 왜의 화살통. 깃을 단 화살을 꽂아 등에 진다.' },
};

/** 처음부터 장수가 지니고 있는 보물 (수색으로 나오는 목록에서는 뺀다) */
export const INITIAL_ITEMS = {
  taizong: ['hyeop'],
  yeon_gaesomun: ['geumgot'],
  kim_yusin: ['myeongma'],
  gyebaek: ['daedo'],
  xue_rengui: ['gakgung'],
  li_shiji: ['yukto'],
  kim_chunchu: ['sonja'],
  kogyoku: ['shichishito'],
  abe_hirabu: ['ebira'],
};

export const ITEM_IDS = Object.keys(ITEMS);
export const ITEM_TYPE_NAMES = { weapon: '무기', book: '서적', horse: '군마', armor: '갑옷', treasure: '진보' };
