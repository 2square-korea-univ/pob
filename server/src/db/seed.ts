import { eq } from 'drizzle-orm';

import { NPC_NAMES } from '../../../packages/shared/src/nickname.js';
import { env } from '../env.js';
import { ensureCatalog } from '../game/starter.js';
import { createDb, runMigrations, type DB } from './index.js';
import { backfillNicknames } from '../social/nicknames.js';
import { backfillThemeKeys } from './themeBackfill.js';
import { comments, feedPosts, users } from './schema.js';

/**
 * 데모 시드 — NPC 모험가들(민지/현우/소희)과 그들의 공유 모험을 피드에 채운다.
 * 고정 ID + onConflictDoNothing으로 몇 번을 실행해도 안전하다 (멱등).
 * 능력치·전리품 태그는 키·칸으로 넣는다 (이름은 응답할 때 카드 테마로). 지금 앱은 내 카드만 보여 줘서 화면에는 안 나온다.
 */

const NPC_USERS = [
  { id: 'npc-minji', name: NPC_NAMES['npc-minji'], avatar: '🧙‍♀️', colorRole: 'gold' },
  { id: 'npc-hyunwoo', name: NPC_NAMES['npc-hyunwoo'], avatar: '🧝', colorRole: 'mind' },
  { id: 'npc-sohee', name: NPC_NAMES['npc-sohee'], avatar: '🧚', colorRole: 'fatigue' },
] as const;

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
}

export async function seedDemoFeed(db: DB) {
  const now = new Date().toISOString();

  for (const npc of NPC_USERS) {
    await db
      .insert(users)
      .values({
        id: npc.id,
        displayName: npc.name,
        nickname: npc.name,
        nicknameKey: npc.name,
        avatarKey: npc.avatar,
        authProvider: 'seed',
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
  }

  const posts = [
    {
      id: 'post-minji-subway',
      npc: NPC_USERS[0],
      createdAt: hoursAgo(2),
      title: '지하철 던전을 돌파한 빛의 사제',
      summary: [
        '어둠 속의 환영을 이겨내고, 잊힌 제단을 밝혔어요.',
        '동료들과의 믿음이 길이 되어 준 모험이었습니다.',
        '다음엔 더 깊은 곳으로!',
      ],
      statTags: [
        { key: 'will', delta: 2 },
        { key: 'social', delta: 1 },
      ],
      lootTags: [{ slot: 'cafe' }],
      imageVariant: 'night',
      seedReactions: { blessing: 27, potion: 18, cheer: 34, comment: 4 },
    },
    {
      id: 'post-hyunwoo-deadline',
      npc: NPC_USERS[1],
      createdAt: hoursAgo(4),
      title: '마감의 용을 베어낸 서기',
      summary: [
        '노을의 언덕에서 마감의 용을 맞아 싸웠습니다.',
        '기록은 힘이 되고, 협력은 기적이 되었어요.',
        '오늘도 한 줄의 역사를 새겨봅니다.',
      ],
      statTags: [
        { key: 'intellect', delta: 2 },
        { key: 'health', delta: 1 },
      ],
      lootTags: [{ slot: 'done' }],
      imageVariant: 'sunset',
      seedReactions: { blessing: 41, potion: 23, cheer: 52, comment: 11 },
    },
    {
      id: 'post-sohee-rest',
      npc: NPC_USERS[2],
      createdAt: hoursAgo(7),
      title: '달잠의 숲에서 낮잠 정령을 만난 여행자',
      summary: [
        '포근한 이불 결계 안에서 낮잠 정령과 계약을 맺었습니다.',
        '아무것도 하지 않은 하루가 아니라, 기력을 빚은 하루였어요.',
        '회복도 성장입니다.',
      ],
      statTags: [
        { key: 'recovery', delta: 3 },
        { key: 'emotion', delta: 1 },
      ],
      lootTags: [{ slot: 'rest' }],
      imageVariant: 'forest',
      seedReactions: { blessing: 19, potion: 31, cheer: 25, comment: 3 },
    },
  ];

  for (const post of posts) {
    await db
      .insert(feedPosts)
      .values({
        id: post.id,
        userId: post.npc.id,
        adventureId: null,
        authorName: post.npc.name,
        authorAvatar: post.npc.avatar,
        authorColorRole: post.npc.colorRole,
        themeId: 'normal',
        adventureTitle: post.title,
        summaryJson: JSON.stringify(post.summary),
        statTagsJson: JSON.stringify(post.statTags),
        lootTagsJson: JSON.stringify(post.lootTags),
        imageVariant: post.imageVariant,
        visibility: 'public',
        seedReactionsJson: JSON.stringify(post.seedReactions),
        createdAt: post.createdAt,
        updatedAt: post.createdAt,
      })
      .onConflictDoNothing();
  }

  const seedComments = [
    {
      id: 'comment-minji-1',
      postId: 'post-minji-subway',
      userId: 'npc-sohee',
      body: '오늘도 무사히 던전 클리어! 축복을 보냈어요 🙌',
    },
    {
      id: 'comment-minji-2',
      postId: 'post-minji-subway',
      userId: 'npc-hyunwoo',
      body: '빛의 사제님 덕분에 저도 힘이 나요. 내일도 함께 모험해요!',
    },
  ];
  for (const comment of seedComments) {
    await db
      .insert(comments)
      .values({ ...comment, createdAt: now })
      .onConflictDoNothing();
  }
}

/** 시드가 이미 적용됐는지 (부팅 시 자동 시드 판단용) */
export async function isDemoFeedSeeded(db: DB): Promise<boolean> {
  const row = await db.select().from(feedPosts).where(eq(feedPosts.id, 'post-minji-subway')).get();
  return !!row;
}

// CLI: npm run db:seed
if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  const { db, dbPath } = createDb(env.DATABASE_URL);
  runMigrations(db);
  backfillThemeKeys(db);
  backfillNicknames(db, env.JWT_SECRET);
  await ensureCatalog(db);
  await seedDemoFeed(db);
  console.log(`[seed] 데모 데이터 시드 완료 → ${dbPath}`);
}
