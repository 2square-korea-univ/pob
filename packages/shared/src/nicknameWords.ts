import { BANNED_WORDS, OTHER_WORDS } from './plaza';

/**
 * 닉네임에 쓸 수 없는 말 — 운영자로 보이는 이름과 욕설·성적·혐오 표현 (nickname.ts가 쓴다).
 *
 * 광장 글(plaza.ts BANNED_WORDS)보다 엄하다. 닉네임은 짧고 글마다 따라다니며, 한번 가져가면 목록을 넓혀도 풀리지 않는다.
 * 광장 글에는 이 목록을 쓰지 않는다 — 긴 글에는 "새끼 고양이 분양", "홍어회 모임"처럼 뜻이 다른 말이 흔한데
 * 걸리면 글을 아예 올릴 수 없다. 글은 신고와 운영자 검수가 따로 있다.
 *
 * 낱말 경계가 없는 한국어라 앞뒤 글자로 뜻을 가른다("자유로운영혼", "도시발레"). 숫자는 떼고 보지 않는다("제주도1박2일").
 * 목록을 고치면 server/tests/nicknameWords.test.ts의 정상 이름 표를 함께 돌린다.
 */

// ── 글자 흉내 ──

const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const FINALS = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
/** 자모 뒤에서 모음처럼 쓰는 글자 (ㅈr, ㅅl, ㄱH) */
const VOWEL_LIKE: Record<string, string> = { r: 'ㅏ', h: 'ㅐ', l: 'ㅣ', i: 'ㅣ', '1': 'ㅣ' };

/** 풀어 쓴 자모를 글자로 모은다 ("운영ㅈㅏ" → "운영자", "시바ㄹ" → "시발") */
function joinJamo(text: string): string {
  return text
    .replace(/([ㄱ-ㅎ])([ㅏ-ㅣrlih1])/g, (pair, first: string, vowel: string) => {
      const i = INITIALS.indexOf(first);
      const v = (VOWEL_LIKE[vowel] ?? vowel).charCodeAt(0) - 'ㅏ'.charCodeAt(0);
      return i < 0 ? pair : String.fromCharCode(0xac00 + (i * 21 + v) * 28);
    })
    .replace(/([가-힣])([ㄱ-ㅎ])/g, (pair, syllable: string, last: string) => {
      const code = syllable.charCodeAt(0);
      const f = FINALS.indexOf(last);
      return (code - 0xac00) % 28 !== 0 || f < 0 ? pair : String.fromCharCode(code + f);
    });
}

/** 눈으로 가리기 어려운 글자 — i·l·1·ㅣ, o·0·ㅇ, m·rn … */
const LOOKS: Record<string, string> = {
  a: '[a4]', e: '[e3]', i: '[il1ㅣ]', l: '[il1ㅣ]', m: '(?:m|rn)', o: '[o0ㅇ]', s: '[s5]', t: '[t7]',
};

/** 영문 낱말들 → 정규식. {는 낱말 앞, }는 낱말 끝("badminton"의 admin은 아니다). 닮은 글자도 같이 본다. 낱말에 [ ]는 쓰지 않는다 */
function latin(words: string, looks = LOOKS): string {
  return words
    .trim()
    .split(/\s+/)
    .join('|')
    .replace(/[a-z]/g, (c) => looks[c] ?? c)
    .replace(/\{/g, '(?<![a-z])')
    .replace(/\}/g, '(?![a-z])');
}

/** 욕설에서는 숫자 뒤에 영문이 더 있을 때만 글자로 본다 — "sh1t"은 막고 "ana1004", "hoshi7"은 둔다 */
const LOOKS_INSIDE = Object.fromEntries(
  Object.entries(LOOKS).map(([letter, look]) => [letter, look.replace(/\[(.*)(\d)(.*)\]/, '(?:[$1$3]|$2(?=[a-z0-9]*[a-z]))')]),
);
const swear = (words: string) => latin(words, LOOKS_INSIDE);

const any = (...sources: string[]) => new RegExp(sources.join('|'));

// ── 운영자로 보이는 이름 ──

/** 어디에 들어 있어도 */
const STAFF_ANYWHERE = any(
  '하루[던덩][전젼]|노바프로토콜|어드민',
  '운영\\d*[자팀진]|(?:관리|보안|계정|결제)담당|운영(?:계정|센[터타]|본부|매니저|관리|지원|담당|총괄|위원|사무|알림|공지|공식|스태프|스탭|봇)',
  '(?:앱|서비스|커뮤니티|고객|회원)운영$',
  '관리\\d*[자팀]|관리(?:센[터타]|본부|계정)',
  '공식(?:계정|알림|공지|채널|운영|지원|문의|상담|센[터타]|안내|관리|스태프|봇|팀)',
  '고객(?:센|지원|상담|문의|안내|만족|관리|응대|서비스|담당|보호|팀)',
  '신고(?:센[터타]|접수|처리|담당)',
  '환불(?:팀|센[터타]|접수|처리|담당|지원|문의|안내|상담|관리)',
  latin('{admin admin} {off?ici?al off?ici?al} support} harudungeon haruteam teamharu nobaprotocol nobateam teamnoba'),
);

/**
 * 이름 전체가 운영에서 쓰는 말로만 되어 있을 때 — "운영", "하루매니저", "환불팀", "staff_01".
 * 보통 말이나 사람 이름의 일부인 것은 둔다: 정운영, 자유로운영혼, 수학공식, 카페매니저, 솔라시스템.
 */
const ROLE = `운영|공식|오피셜|시스템|스태프|스탭|매니저|개발자|관리인|공지(?:사항)?|알림|신고|환불|노바|헬프데스크|모더레이터|관리봇|${latin(
  'staff system gm operator moderator manager developer notice noba helpdesk root superuser',
)}`;
const TEAM = `팀|센[터타]|본부|본사|직원|${latin('team center')}`;
const AROUND = `하루|광장|던전|서버|고객|계정|관리|지원|상담|문의|안내|접수|처리|담당자?|개발|결제|보안|인증|검수|보호|회원|서비스|서포트|이벤트|정산|팀원|님|봇|${latin(
  'haru dungeon plaza bot account help desk service cs',
)}`;
/** 당첨됐다며 연락을 끌어내는 이름. "당첨", "로또당첨"은 둔다 */
const PRIZE = '안내|알림|공지|발표|확인|문의|상담|접수|지원|담당자?|센[터타]|팀';
const STAFF_ONLY = any(
  `^(?:${AROUND})*(?:${ROLE})(?:${ROLE}|${TEAM}|${AROUND}|\\d+)*$`,
  `^(?:${AROUND})+(?:${TEAM})(?:${AROUND}|\\d+)*$`,
  `^본사(?:${TEAM}|${AROUND}|\\d+)*$`,
  `^(?:이벤트|경품|광장)당첨[자님]?(?:${PRIZE})*\\d*$|^당첨자?(?:${PRIZE})+\\d*$`,
  '^운영(?:대표|사|실)$|^공식윤슬|^윤슬(?:이|님|봇|팀|공식|운영|공지|알림|안내)$',
);

/** 운영자로 보이나. name은 nicknameKey, 밑줄과 마침표를 떼거나 자모를 모아도 본다 */
export function looksLikeStaff(name: string): boolean {
  const bare = name.replace(/[._]/g, '');
  return [name, bare, joinJamo(bare)].some((text) => STAFF_ANYWHERE.test(text) || STAFF_ONLY.test(text));
}

// ── 욕설·성적·혐오 표현 ──

const SWEARS = any(
  '[시씨][\\dil]{1,2}발|[시씨]bal|[시씨]부[랄럴]|[씌쒸싀쓔]발|(?<![저가날솜글불맵])씨[빨팔벌]|(?<![가-힣])(?:시[빨팔벌]|쉬발)|슈발(?!리에|블랑)',
  'ㅆㅂ|ㅅㅂ|ㅆㅃ|[ㅅㅆ]발|[시씨]바[놈년]|(?:십팔|18)놈|십팔년(?![차째간전동만])|씹[새년놈할창발덕선질팔]|십[섀쉐쎄]|십새[끼기]|십색[끼히]',
  '좃|좇(?:같|밥|나|까)|조까라|(?<![가-힣])조까(?![치지])|(?<![가-힣])족[같까]|ㅈ(?:같|까|밥|ㄴ|ㄹ)|(?<![의공생보현자잔])존[나내]',
  // 새끼손가락, 새끼그리핀, 고양이새끼는 아니다
  '(?<!내|우리|고양이|냥이|호랑이|사자|늑대|여우|토끼|오리|펭귄|판다|드래곤|그리핀|다람쥐|햄스터|고래|곰|사슴|기린|수달|물개|거북이|병아리|고슴도치)' +
    '새끼(?:$|[^가-힣]|들(?![쥐개꽃])|야(?!옹)|[놈년]|[가는를도의네]$)|(?:미친|호로|[십잡쌍애쥐])새끼',
  '(?<![지번날베조안])개(?:[새색쉐쌔섀쎄][끼기키]|세끼|시키|쉑)|[쌔섀쉐쎄]끼|색[끼히]|[ㄱㅅㅆ]ㄲ|ㄱㅅㄲ|ㅁㅊㄴ|(?<![가-힣])개자식|개같은[놈년]',
  '느금|느검마|늑[음금]마|네애미|느개비|느그[엄어애]|[엠앰]창|니미럴|니기미|(?<![가-힣])니(?:엄마|[애에][미비])|ㄴㄱㅁ',
  '병[\\dil]신|븅[신딱]|[병빙]딱|(?<![가-힣])빙신|ㅄ|ㅂㅅ|ㅂ신|썅|[쌍잡][놈년]|걸레(?:[놈년]|같)|(?<![\\d일이삼사오육칠팔구십몇여러])개년',
  '뒈[져질지]|(?<!박)엿먹어|염병할|호로자|후레[자아]|육시랄',
);

const SEXUAL = any(
  '^보지\\d*$|(?:왕|개|백|찐|씹|핑|흑)보지(?![못않])|보지(?:털|년|물|구멍|빨|왕|킹)|^자지\\d*$|왕자지(?!만|요|롱|기|망)|자지(?:털|빨|왕|킹)',
  '(?<![에서들니])[섹쎅섻][스쓰](?!폰)|[섹쎅]파|(?<![가-힣])야동|(?:한국|일본|서양|무료|국산)야동',
  '창녀|창년(?!도)|매춘|(?<![한건])강간(?![식판격호지])|윤간(?![호지])|성폭행|성추행|몰카(?!드)',
  '(?<![의탁상여남모과])자위[왕질녀남행중]|딸딸이(?!엄마|아빠|맘|네|집|파파|할|가족)|(?<!카)페도(?!라)|로리콘|쇼타콘|[소아]아성애|아동성애|근친(?:상간|물)|^근친',
  '보빨(?![래리강간대])|질싸(?![움우])|콘돔|오르가[즘슴]|사까[시치]|빨통|젖[탱통]|젖가슴|원나잇|키스방|안마방(?!석)|(?:룸|풀)[싸살]롱|오피걸|섹녀|성노예|애인대행|(?<![가-힣])대딸(?!기)',
);

const HATE = any(
  '찐따|[앰엠]생|김치녀|된장녀|꼴페미|페미[년충]|워마드|한[남녀]유?충|맘충|급식충|똥꼬충|틀딱|좌빨|수꼴|[전절]라디언|노알라|노무노|(?<![매제통생평휴과])일베(?![이스르트리네어])',
  '짱깨|짱개(?![구운미성발])|짱꼴|쪽[바발]리|조센징|(?<![른왼대한양])쪽발이|왜놈|깜둥이|똥남아|니그로|히틀러|네오나치|나치당|정신병자|저능아',
  '홍어(?:새|족|좌|놈|년|드립|국가)|전라도홍어',
);

/** 다른 낱말에 자주 들어 있어서("다음부터", "고운지아") 이름 전체가 그 말일 때만 */
const ALONE = /^(?:유방|음부|음경|음순|자위|발기|정액|고환|ㅂㅈ|홍어|운지|나치|호모|등신|개년|상놈|상년|창년|염병|십할|야설|딸치기?|메갈(?:리아)?)\d*$/;

const ENGLISH = any(
  swear('fuck fvck fxck phuck fuk} {fck} fcking motherf (?<!pu|wi|cru|sma|ca)shit(?!a|o|u) (?<!rab)bitch biatch asshole arsehole {twat} {wanker bastard'),
  swear('(?<!s)nigga(?!r) (?<!s)nigger faggot {fags?} {retard {chinks?} {gooks?} {japs?} {spics?} {nazis?} neonazi hitler'),
  swear('(?<!es|us|le|ni|is|a|inter)sex(?!t|ual) sextape porn (?<!s)cunt (?<!moby)(?<!moby_)dick(?!en|er|ey|in|so|ie) {cocks?} cocksuck pussy(?!cat|foot|will)'),
  swear('whore {sluts? slut} penis {vagina {anal} {anus} {cum} {tits} {boobs dildo blowjob handjob hentai (?<!the)rapist {rape} {rapes} {raped} {raper} {pedo} pedophil {milf}'),
  // 욕설을 영문으로 적거나 영문 자판으로 친 것
  'sh?[i1]bal|tlqkf|qudtls',
);

/** 밑줄로 갈라 써도 뜻이 하나뿐인 말. 나머지는 "push_it", "news_exo"처럼 두 낱말 사이에서 생긴다 */
const ENGLISH_SPLIT = any(swear('fuck (?<!s)nigger (?<!s)nigga(?!r) asshole faggot'));

/** 닉네임에 쓸 수 없는 욕설·성적·혐오 표현이 들었나. name은 nicknameKey */
export function hasNicknameSwear(name: string): boolean {
  const bare = name.replace(/[._]/g, '');
  const joined = joinJamo(bare);
  if ([bare, joined].some((text) => [SWEARS, SEXUAL, HATE, ALONE].some((list) => list.test(text)))) return true;
  // "f_u_c_k"처럼 한 글자씩 떼어 쓴 것은 붙여 보고, 이름 전체가 갈라 쓴 한 낱말이어도 본다 ("se_x")
  const spelled = name.replace(/(?<![a-z0-9])([a-z0-9])[._]+(?=[a-z0-9](?![a-z0-9]))/g, '$1');
  if (ENGLISH.test(name) || ENGLISH.test(spelled) || ENGLISH_SPLIT.test(bare)) return true;
  const whole = bare.match(ENGLISH);
  return whole !== null && whole[0].length === bare.length;
}

/** 자모를 풀어 쓴 낱말("도ㅂㅏㄱ")도 보려고 모은 글자 */
export const joinedLetters = (name: string) => joinJamo(name.replace(/[._]/g, ''));

// ── 광장 금지 낱말 ──

/**
 * 앞 낱말의 끝과 뒤 낱말의 처음이 이어져 생긴 것 — "도시발레", "포도박사", "고구마약과". 앞뒤 글자로 가른다.
 * 닉네임에만 쓴다. 광장 글에서 풀어 주면 "이마약방 텔레 문의", "대마켓 오픈"처럼 약을 파는 글이 통과한다.
 */
const ACROSS_WORDS = new RegExp(
  [
    '(?<=[도다역택잠혹표즉동임전게출접몹낚무제일당가감실정공수상\\d])시발(?=[전레랄견표명굴매행송령급동화]|라드|자국|걸음|끝|가락|바닥|목|길)',
    // "7시발열차"
    '(?<=\\d)시발(?=버스|열차|기차|전철|지하철|비행기|항공|배편|막차|첫차|고속|ktx|srt|[가-힣]{2,4}행)',
    '(?<=[저가날솜글불맵말])씨발(?=[견표휘랄레음끝]|라드|자국|걸음)',
    '도박(?=물관|람회)|(?<=[가-힣])도박(?=수(?!익|수료)|자(?![금본동리]))|(?<=[포파지독속태온각완])도박(?=사(?!이)|쥐|스|살)',
    '대마(?=법|왕|녀|라톤|스터|음(?!료)|을|카롱|린|트|켓|술|당|감|지막|들렌|이크)|(?<=[가-힣])대마(?=다|루)|' +
      '대마도(?!매|팝|팔아|팔고|팔게|판매(?!장)|구해|구합|구매|드려|드립|있어요|있습|삽니|사요|취급|거래|문의|텔레|도매)',
    '(?<=고구|치|장|하|엄|꼬|이|도|화)마약(?=과|속|국|손|사(?!범)|수터|식|밥|쑥|초|재|방)',
    '(?<=[간질꽃물유리발견염성])병신(?=[청고호상기발규약])|(?<=[아민수은현윤예연혜])지랄(?=라)',
  ].join('|'),
  'g',
);

/** 띄어쓰기를 뗀 광장 금지 낱말 — 닉네임에는 띄어쓰기가 없다 */
const PLAZA_WORDS = Object.values(BANNED_WORDS)
  .flat()
  .map((word) => word.replace(/\s/g, ''));

/** 광장 글에 쓸 수 없는 낱말이 들었나. name은 nicknameKey */
export function hasBannedWord(name: string): boolean {
  return [name.replace(/[._]/g, ''), joinedLetters(name)].some((letters) => {
    const cleaned = OTHER_WORDS.reduce((text, word) => text.split(word).join(' '), letters).replace(ACROSS_WORDS, ' ');
    return PLAZA_WORDS.some((word) => cleaned.includes(word));
  });
}
