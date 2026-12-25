import { describe, expect, it } from 'vitest';

import { nicknameProblem } from '../../packages/shared/src/nickname.js';
import { plazaProblems } from '../../packages/shared/src/plaza.js';

/** 닉네임에 쓸 수 없는 말 (packages/shared/src/nicknameWords.ts) — 막을 것과, 비슷하지만 막으면 안 되는 것을 함께 본다 */

const REFUSED = '쓸 수 없는 닉네임이에요';
const words = (table: string) => table.trim().split(/\s+/);
const notRefused = (table: string) => words(table).filter((name) => nicknameProblem(name) !== REFUSED);
const refused = (table: string) => words(table).filter((name) => nicknameProblem(name) !== null);

describe('운영자로 보이는 이름', () => {
  it('운영에서 쓰는 말은 막는다', () => {
    expect(
      notRefused(`
        운영 운영1 운영님 운영계정 운영센터 운영본부 운영매니저 운영1자 하루운영 광장운영 앱운영 운_영
        공식 공.식 공식계정 공식_알림 오피셜 윤슬공식 윤슬이 하루던젼 노바 노바팀 noba_team haru_team
        고객지원 고객센타 고객상담 고객팀 신고센터 환불팀 환불접수 결제팀 지원팀 관리인 관리센터
        스태프 하루스태프 매니저 하루매니저 개발자 시스템 광장알림 어드민
        고객서비스 고객담당자 보안담당자 계정보호팀 이벤트팀 정산팀 CS팀 cs_team 운영대표 공식윤슬 윤슬공지 윤슬알림
        staff staff_01 system GM moderator operator manager1
        헬프데스크 하루헬프데스크 helpdesk help_desk 모더레이터 관리봇 하루관리봇 root root1 superuser offical 0ffical 하루덩전 하루덩젼
        본사 본사직원 본사상담 이벤트당첨 이벤트당첨자 이벤트당첨안내 경품당첨 당첨안내 당첨자발표 당첨확인1
      `),
    ).toEqual([]);
  });

  it('자모를 풀거나 섞고, 닮은 글자로 바꿔도 막는다', () => {
    expect(
      notRefused(`
        운영ㅈㅏ 운영ㅈr 관ㄹㅣ자 관ㄹl자 운영ㅌㅣㅁ ㅇㅜㄴㅇㅕㅇ 스ㅌㅐ프 ㅇㅓ드민 고객센ㅌㅓ 하루던ㅈㅓㄴ ㅇㅠㄴ슬
        ㅇfficial suppㅇrt admㅣn officiaㅣ offㅣcㅣal adrnin 5taff st4ff sy5tem operat0r
      `),
    ).toEqual([]);
  });

  it('사람 이름이나 보통 말의 일부이면 쓸 수 있다', () => {
    expect(
      refused(`
        김운영 정운영 고운영 운영이 운영체제 자유로운영혼 맑은영혼 새로운영화 놀라운영국 고마운영수 귀여운영덕게 즐거운영어 쉬운영단어 세운영화관
        수학공식 근의공식 카페매니저 카페스태프 게임개발자 앱개발자 솔라시스템 시스템오류 solarsystem ecosystem staffy manager_kim
        지원 지원이 하루지원 공지원 공지후 신고은 신고운 노바다 노바별 카사노바 센터 안내견 알림장 팀장님 보안관 하루관리 피부관리 환불원정대
        김윤슬 윤슬빛 윤슬하루 윤슬맘 윤슬2020 하루하루 던전탐험가 badminton supporter
        직원 본사랑 당첨 로또당첨 당첨기원 이벤트당첨기원 하루덩실 모더니즘 루트 beetroot rooted roots helper 피부관리봇 officer
      `),
    ).toEqual([]);
  });
});

describe('욕설·성적·혐오 표현', () => {
  it('광장 글보다 엄하게 막는다', () => {
    expect(
      notRefused(`
        ㅂㅅ ㅆㅂ ㅅㅂ ㅈㄴ ㅄ같은 새끼 이새끼야 저새끼들 미친새끼 호로새끼 십새끼 개새기 개색기 존나 느금마 니애미 엠창 븅신 병딱 썅년 쌍놈 개년 좃같은 ㅈ같네
        18시발 1시발 18시발아 ㅅ발 ㅆ발놈 ㅂ신 조까 족같은 십팔놈 씨바놈 개자식 개같은년 시팔 씨팔 씹새 씹년 씌발 씨1발 시bal ㅅ1발 씨ㅂ발 sibal
        보지 자지 왕자지 섹스 섹파 야동 한국야동 섹녀 룸싸롱 씹보지 창녀 걸레년 매춘부 강간범 자위왕 딸딸이 페도 몰카
        장애인새끼 찐따 앰생 김치녀 한남충 맘충 틀딱 홍어 전라디언 일베충 노알라 운지 짱깨 쪽바리 깜둥이 똥꼬충 히틀러
        18놈 십할 느검마 ㅁㅊㄴ 성노예 애인대행 야설 딸치 딸치기 조센징 된장녀 꼴페미 페미년 페미충 워마드 메갈 메갈리아
        fck fck_you fcking biatch milf
        fuck fuckyou shit bitch nigger nigga sex porn pussy dick cunt asshole whore rape rape_me rapist faggot nazi shibal
      `),
    ).toEqual([]);
  });

  it('자모를 풀거나, 밑줄로 가르거나, 닮은 글자로 바꿔도 막는다', () => {
    expect(
      notRefused(`
        ㅅㅣㅂㅏㄹ 시바ㄹ ㅅl발 ㅂㅕㅇㅅㅣㄴ 병1신 새ㄲㅣ ㄱㅐㅅㅐㄲㅣ 새.끼 존_나 섹_스 보ㅈㅣ 찐ㄸㅏ 도ㅂㅏㄱ 마ㅇㅑㄱ
        FUCK fu_ck f_u_c_k sh1t 5hit b1tch p0rn d1ck n1gger pen1s s3x r4pe s_e_x se_x holy_shit
      `),
    ).toEqual([]);
  });

  it('글자만 겹치는 말은 쓸 수 있다', () => {
    expect(
      refused(`
        대마도 대마도여행 대마법사 무대마스터 고대마녀 그대마카롱 연세대마라톤 고구마약과 치마약속 장마약속 하마약국
        도시발레 도시발전 도시발라드 역시발랄 택시발견 잠시발랄 포도박사 포도박쥐 파도박수 지도박사 광견병신고
        제주도1박2일 울릉도1박2일 독도1박2일 거제도2박3일 포도1박스
        새끼손가락 새끼고양이 고양이새끼 새끼그리핀 새끼도깨비 자지않는밤 보지못한별 홍어회 에섹스 유니섹스 섹스폰
        내새끼 우리새끼 미운우리새끼 최강간지 윤간지 스마일베어 왕자지롱 어린왕자지기 가족같은 조까치 욕조까지 십팔년차 대딸기 7시발열차
        2018년생 수십할인 열십할매 야설악산 딸치과의사 메갈로돈 오메갈비 페미니스트 페미닌 된장찌개 한남동 한남동주민 milford 민지랄라 수지랄라 은지랄라
        의존나무 공존나라 전염병 호박엿먹자 유니엄마 딸딸이엄마 조나단 엄창민 한강간식 건강간식 몰카드 윤간호사 카페도장 페도라 상자위냥이 오후장사 떡치즈 안마방석
        다음부터 마음부자 마음경영 유방암완치 개발기록 하나치즈 나치킨 고운지아 제일베이커리 퇴근친구 왼쪽발이 삼시세끼 삼개년 팔등신 시바견 졸라맨 읽씹 꼭꼭씹어
        shibainu ShibaInu shiba123 ana1004 Ana1995 hoshi7 yoshi77 sushi7942 josh17 open15 민수7175
        therapist grape cocktail peacock hancock essex sextet moby_dick ashita matsushita push_it rabbit_chan news_exo torpedo popcorn pussycat analysis document raccoon asexual snigger
      `),
    ).toEqual([]);
  });

  it('성과 이름을 붙인 보통 이름은 막지 않는다', () => {
    const family = [...'김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국은편용'];
    const given = words(`
      민준 서준 예준 도윤 시우 주원 하준 지호 준서 건우 현우 도현 지훈 우진 선우 서진 연우 정우 승우 승현 준혁 은우 지환 지우 윤우 준영 시후 진우 지원 수호 재윤 시현 동현 태윤 재원 한결 윤호 지안 이안 하진 태민 성민 준호 은찬 로운
      서연 서윤 하은 하윤 민서 지유 윤서 채원 수아 지아 지윤 다은 은서 예은 수빈 소율 예린 하린 소윤 유나 시은 윤아 예원 채은 아린 민지 소희 가은 나은 서영 예나 다인 지현 은지 혜진 미경 영희 철수 영수 상훈 은영 병호 병철 병수 시원 시연
      하늘 바다 슬기 아름 초롱 이슬 가람 다솜 새봄 윤슬 노을 햇살 은하 우주 소라 단비 다온 누리 한별 샛별 운영 고은 존수 보라 자영 성기 창녕 나라 새롬 시내
    `);
    expect(refused(family.flatMap((f) => given.map((g) => f + g)).join(' '))).toEqual([]);
  });
});

describe('광장 글의 금지 낱말', () => {
  const blocked = (text: string) => plazaProblems('meetup', [text]).length > 0;
  /** 정상 닉네임이지만, 광장 글에서 풀어 주면 약이나 도박 광고가 되는 말 */
  const ONLY_NICKNAMES = ['이마약방', '치마약국', '하마약재', '대마켓', '대마린', '대마트', '대마술', '대마을', '고구마약과', '인터넷도박수', '7시발버스', '간병신호등'];

  it('닉네임에서 풀어 주는 말도 광장 글에서는 그대로 막는다', () => {
    expect(refused(ONLY_NICKNAMES.join(' '))).toEqual([]);
    expect(ONLY_NICKNAMES.filter((word) => !blocked(`${word} 텔레 문의`))).toEqual([]);
    const ads = ['이마약방 텔레 문의', '대마켓 오픈 텔레 문의', '대마린 1g 5만원',
      '대마도 낚시 모임', '도시발전 토론 모임', '포도박스 나눔', '고구마약과 만들기', '연세대마라톤 모임', '강화도박물관 나들이', '저녁 7시발 기차 여행', '간병신청 도와드려요', '아저씨발걸음 맞춰 걷기',
      '10시발 부산행 KTX', '시간대마다 인원이 달라요', '연령대마다 반이 달라요', '원목 침대마루', '대마도 구경 가실 분', '대마도 드라이브', '대마도 있는 동안 낚시', '대마도 여행 문의', '택배 수시발송', '파도박수 연습', '제주도박람회'];
    expect(ads.filter((text) => !blocked(text))).toEqual([]);
  });

  it('진짜 뜻이면 그대로 막는다', () => {
    const real = ['대마 팝니다', '대마도 팝니다', '대마도매', '대마도 삽니다', '대마도 취급합니다', '대마도 텔레 문의', '도박수익 인증', '도박자 모집', '도박자동배팅', '18시발 진짜', '야 1시발', '대마초', '대마음료', '꼬마약 2g 팝니다', '마약 구해요', '온라인도박사이트', '도박자금', '스포츠도박', '야 시발놈아', '이 병신아', '씨발'];
    expect(real.filter((text) => !blocked(text))).toEqual([]);
  });

  it('닉네임도 진짜 뜻이면 막는다', () => {
    const real = `대마도팝니다 대마도매 대마도삽니다 대마도취급 대마도텔레문의 도박수익 도박자모집 도박자동배팅 18시발진짜 야1시발 대마초 대마음료 꼬마약2g 마약구해요 도박사이트 도박자금 스포츠도박 시발놈아 병신아 개지랄라 이지랄라 지랄라 토토사이트`;
    expect(notRefused(real)).toEqual([]);
  });

  it('닉네임의 더 엄한 목록은 글에 쓰지 않는다 — 긴 글에는 뜻이 다른 말이 흔하다', () => {
    const fine = ['새끼 고양이 분양해요', '홍어회 같이 먹어요', '하루던전 운영 문의', '공식 대회 접수', '경품 당첨 안내', '본사 앞 러닝 모임'];
    expect(fine.filter(blocked)).toEqual([]);
  });
});
