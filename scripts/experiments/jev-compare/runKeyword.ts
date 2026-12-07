/**
 * 지금 앱의 키워드 엔진(오프라인 폴백·mock 프로바이더)에 같은 기록을 넣는다. 과금 없음.
 *
 *   server/node_modules/.bin/tsx scripts/experiments/jev-compare/runKeyword.ts
 */
import { EMPTY_TUTORIAL, generateAdventureFromEntry, UserProfile } from '../../../packages/shared/src/index.js';
import { EXPERIMENT_DATE, outPath, PROFILE, writeJson } from './common.js';
import { RECORDS } from './records.js';

/** 보상 계산은 level·streakDays만 읽는다. 나머지는 형태만 맞춘다 */
const profile: UserProfile = {
  id: 'compare-user',
  name: PROFILE.displayName,
  avatar: '🧭',
  level: PROFILE.level,
  className: PROFILE.className,
  streakDays: PROFILE.streakDays,
  xp: 0,
  nextLevelXp: 1800,
  stardust: 0,
  memoryStones: 0,
  stats: [],
  fatigue: 0,
  titles: [],
  titleKeys: [],
  themeId: 'normal',
  inventory: [],
  worldAreas: [],
  tutorial: EMPTY_TUTORIAL,
  ownedThemeIds: ['normal'],
  skills: [],
};

const results = RECORDS.map((record) => {
  const started = performance.now();
  const adventure = generateAdventureFromEntry(
    {
      id: record.id,
      date: EXPERIMENT_DATE,
      rawText: record.rawText,
      moodTags: [],
      activityTags: [],
      attachments: [],
      visibility: 'private',
      createdAt: `${EXPERIMENT_DATE}T12:00:00.000Z`,
    },
    profile,
  );
  const elapsedMs = performance.now() - started;
  return { record, elapsedMs, statDeltas: adventure.statDeltas, title: adventure.title };
});

writeJson(outPath('keyword.json'), results);
for (const r of results) {
  console.log(`${r.record.id}: ${r.statDeltas.map((d) => `${d.key}+${d.delta}`).join(' ')}`);
}
