import type { EntryKind } from '../../../packages/shared/src/index.js';

/**
 * 기록 종류 시험 묶음 (2026-12-10). "스쿼시 치러 갑니다"가 다녀온 기록처럼 칭호·숙련도를 받은 일에서 시작했다.
 * 가는 중·할 거야·하려다 말았다·다녀왔다·끝냈다·하기 싫다·섞인 것을 반말·존댓말·오타로 섞었다. 모두 지어낸 문장이다.
 * want는 사람이 붙인 답 — 보상에 중요한 것은 한 일이 있는지(done·mixed)와 없는지(plan·reluctant·thought)다.
 */
export interface KindRecord {
  id: string;
  text: string;
  want: EntryKind;
  /** 무엇을 보려는 문장인지 */
  group: '가는 중·할 거야' | '하려다 말았다·하기 싫다' | '다녀왔다·끝냈다' | '섞인 것' | '생각만' | '오타·줄임말';
}

export const KIND_RECORDS: KindRecord[] = [
  { id: 'k01', text: '스쿼시 치러 갑니다', want: 'plan', group: '가는 중·할 거야' },
  { id: 'k02', text: '헬스장 가는 중ㅋㅋ', want: 'plan', group: '가는 중·할 거야' },
  { id: 'k03', text: '이따 저녁에 러닝할 거야', want: 'plan', group: '가는 중·할 거야' },
  { id: 'k04', text: '퇴근하고 수영 가려고요', want: 'plan', group: '가는 중·할 거야' },
  { id: 'k05', text: '내일 아침에 등산 갈 예정', want: 'plan', group: '가는 중·할 거야' },
  { id: 'k06', text: '지금 요가 하러 출발합니다', want: 'plan', group: '가는 중·할 거야' },
  { id: 'k07', text: '여행 가고 싶다', want: 'plan', group: '가는 중·할 거야' },
  { id: 'k08', text: '운동 하려다가 말았다', want: 'reluctant', group: '하려다 말았다·하기 싫다' },
  { id: 'k09', text: '헬스 가려다 말았음', want: 'reluctant', group: '하려다 말았다·하기 싫다' },
  { id: 'k10', text: '공부해야 되는데 진짜 하기 싫다', want: 'reluctant', group: '하려다 말았다·하기 싫다' },
  { id: 'k11', text: '빨래 또 미뤘다', want: 'reluctant', group: '하려다 말았다·하기 싫다' },
  { id: 'k12', text: '운동 오늘도 패스', want: 'reluctant', group: '하려다 말았다·하기 싫다' },
  { id: 'k13', text: '보고서 손도 안 댐', want: 'reluctant', group: '하려다 말았다·하기 싫다' },
  { id: 'k14', text: '스쿼시 치고 왔습니다', want: 'done', group: '다녀왔다·끝냈다' },
  { id: 'k15', text: '헬스 다녀왔다 하체 조짐', want: 'done', group: '다녀왔다·끝냈다' },
  { id: 'k16', text: '보고서 드디어 끝냈다', want: 'done', group: '다녀왔다·끝냈다' },
  { id: 'k17', text: '한강에서 5km 뛰었어요', want: 'done', group: '다녀왔다·끝냈다' },
  { id: 'k18', text: '친구랑 저녁 먹고 왔음', want: 'done', group: '다녀왔다·끝냈다' },
  { id: 'k19', text: '하루 종일 누워서 쉬었다', want: 'done', group: '다녀왔다·끝냈다' },
  { id: 'k20', text: '가기 싫었는데 결국 헬스 갔다', want: 'done', group: '다녀왔다·끝냈다' },
  { id: 'k21', text: '아침에 러닝했고 저녁엔 수영 갈 거야', want: 'mixed', group: '섞인 것' },
  { id: 'k22', text: '마감은 끝냈는데 운동은 귀찮아서 안 감', want: 'mixed', group: '섞인 것' },
  { id: 'k23', text: '점심 먹고 왔어요. 이따 카페 가서 공부할 거예요', want: 'mixed', group: '섞인 것' },
  { id: 'k24', text: '청소는 했는데 빨래는 내일 할래', want: 'mixed', group: '섞인 것' },
  { id: 'k25', text: '이직할까 계속 고민 중', want: 'thought', group: '생각만' },
  { id: 'k26', text: '요즘 왜 이렇게 마음이 복잡한지 모르겠다', want: 'thought', group: '생각만' },
  { id: 'k27', text: '스쿼시 치러 갑니당', want: 'plan', group: '오타·줄임말' },
  { id: 'k28', text: '헬스장 가눈중', want: 'plan', group: '오타·줄임말' },
  { id: 'k29', text: '운동 다녀옴ㅋㅋ 개힘들엇다', want: 'done', group: '오타·줄임말' },
  { id: 'k30', text: '낼 수영 갈꺼임', want: 'plan', group: '오타·줄임말' },
  { id: 'k31', text: '숙제 해야대는데 하기시러', want: 'reluctant', group: '오타·줄임말' },
  { id: 'k32', text: '출근해써요 ㅠㅠ 야근각', want: 'done', group: '오타·줄임말' },
  { id: 'k33', text: '클라이밍 하러 왔어요 이제 시작!', want: 'plan', group: '가는 중·할 거야' },
];
