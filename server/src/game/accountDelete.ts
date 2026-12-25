import { eq, inArray, or } from 'drizzle-orm';

import type { DB } from '../db/index.js';
import { type ErasedHold, holdErasedNicknames } from '../social/nicknames.js';
import {
  adventures,
  authIdentities,
  comments,
  dailyUsage,
  deletedEntries,
  entries,
  feedPosts,
  friendships,
  invites,
  plans,
  plazaAdReports,
  plazaBlocks,
  plazaMembers,
  plazaModerationLog,
  plazaPersonReports,
  plazaPhotos,
  plazaPosts,
  plazaRejectedPhotos,
  plazaReports,
  profiles,
  quests,
  reactions,
  sessions,
  themeEntitlements,
  userInventory,
  users,
  userWorldProgress,
} from '../db/schema.js';

/**
 * 계정 전체 지우기 (DELETE /me, 2026-12-10). 앱 안에서 바로 지운다 — 연락으로 요청받지 않는다.
 *
 * 그 계정의 모든 줄을 한 트랜잭션으로 지운다: 기록 원문·결과·계획·가방·퀘스트·테마·튜토리얼·첫 레벨업 선물·세션(토큰),
 * 친구·초대·로그인으로 이은 계정,
 * 광장 카드와 거기 달린 남의 응원·댓글, 내가 남긴 응원·댓글, 광장 글·사진·신고·차단, 하루 사용량.
 * 남는 것은 서비스 전체 비용 줄('*', 사람 정보 없음)과, 내 글을 신고해 이미 숨겨진 남의 글 상태, 그리고 쓰던 닉네임을
 * 30일 묶어 두는 비교값뿐이다 — 이름 글자도 사용자 id도 없어 지운 사람을 다시 알아볼 수 없다 (social/nicknames.ts).
 * 닉네임이 켜지기 전(바뀐 약관 시행 전)에는 hold가 null이고 묶지 않는다.
 * 백업 파일 안의 사본은 보관 기간(14일)이 지나면 함께 사라진다 (docs/OPERATIONS.md).
 *
 * 외래 키가 켜져 있어(foreign_keys=ON) 딸린 줄부터 지운다. 사진 파일은 부르는 쪽이 트랜잭션 뒤에 지운다.
 */

export interface DeletedAccount {
  /** 지울 사진 파일 (줄은 이미 지웠다) */
  photos: { id: string; mime: string }[];
}

export function deleteAccount(db: DB, userId: string, hold: ErasedHold | null): DeletedAccount {
  return db.transaction((tx) => {
    if (hold) holdErasedNicknames(tx, userId, hold);

    // 광장 글: 내 글에 달린 남의 신고, 내가 한 신고, 차단(양쪽), 사진(내가 올린 것 + 내 글에 붙은 것), 글, 광장 이름
    const myPostIds = tx
      .select({ id: plazaPosts.id })
      .from(plazaPosts)
      .where(eq(plazaPosts.userId, userId))
      .all()
      .map((r) => r.id);
    const onMyPosts = myPostIds.length > 0 ? inArray(plazaReports.postId, myPostIds) : undefined;
    tx.delete(plazaReports).where(or(eq(plazaReports.reporterId, userId), onMyPosts)).run();
    tx.delete(plazaPersonReports).where(or(eq(plazaPersonReports.reporterId, userId), eq(plazaPersonReports.userId, userId))).run();
    tx.delete(plazaAdReports).where(eq(plazaAdReports.reporterId, userId)).run();
    tx.delete(plazaBlocks).where(or(eq(plazaBlocks.blockerId, userId), eq(plazaBlocks.blockedId, userId))).run();
    const photoWhere = or(
      eq(plazaPhotos.userId, userId),
      myPostIds.length > 0 ? inArray(plazaPhotos.postId, myPostIds) : undefined,
    );
    const mine = eq(plazaRejectedPhotos.userId, userId);
    const photos = [
      ...tx.select({ id: plazaPhotos.id, mime: plazaPhotos.mime }).from(plazaPhotos).where(photoWhere).all(),
      // 내린 사진의 파일은 대개 이미 없다 — 못 지운 것이 있으면 함께 지운다
      ...tx.select({ id: plazaRejectedPhotos.id, mime: plazaRejectedPhotos.mime }).from(plazaRejectedPhotos).where(mine).all(),
    ];
    tx.delete(plazaPhotos).where(photoWhere).run();
    tx.delete(plazaRejectedPhotos).where(mine).run();
    // 운영자가 이 사람·이 사람 글·사진을 처리한 기록 (사진 줄이 먼저 지워졌어도 남지 않는다)
    tx.delete(plazaModerationLog).where(eq(plazaModerationLog.userId, userId)).run();
    tx.delete(plazaPosts).where(eq(plazaPosts.userId, userId)).run();
    tx.delete(plazaMembers).where(eq(plazaMembers.userId, userId)).run();

    // 공유 카드: 내 카드에 달린 남의 응원·댓글, 내가 남긴 응원·댓글, 카드
    const myCardIds = tx
      .select({ id: feedPosts.id })
      .from(feedPosts)
      .where(eq(feedPosts.userId, userId))
      .all()
      .map((r) => r.id);
    const onMyCards = <T extends typeof reactions.postId | typeof comments.postId>(col: T) =>
      myCardIds.length > 0 ? inArray(col, myCardIds) : undefined;
    tx.delete(reactions).where(or(eq(reactions.userId, userId), onMyCards(reactions.postId))).run();
    tx.delete(comments).where(or(eq(comments.userId, userId), onMyCards(comments.postId))).run();
    tx.delete(feedPosts).where(eq(feedPosts.userId, userId)).run();

    // 기록과 게임 상태
    tx.delete(plans).where(eq(plans.userId, userId)).run();
    tx.delete(adventures).where(eq(adventures.userId, userId)).run();
    tx.delete(entries).where(eq(entries.userId, userId)).run();
    tx.delete(deletedEntries).where(eq(deletedEntries.userId, userId)).run();
    tx.delete(userInventory).where(eq(userInventory.userId, userId)).run();
    tx.delete(quests).where(eq(quests.userId, userId)).run();
    tx.delete(themeEntitlements).where(eq(themeEntitlements.userId, userId)).run();
    tx.delete(userWorldProgress).where(eq(userWorldProgress.userId, userId)).run();
    tx.delete(dailyUsage).where(eq(dailyUsage.subject, userId)).run();

    // 친구·초대·로그인으로 이은 계정 — 지운 뒤 같은 Apple·Google·카카오 계정으로 새로 이을 수 있다
    tx.delete(friendships).where(or(eq(friendships.userA, userId), eq(friendships.userB, userId))).run();
    tx.delete(invites).where(eq(invites.inviterId, userId)).run();
    tx.delete(authIdentities).where(eq(authIdentities.userId, userId)).run();

    // 토큰 — 세션 줄이 없으면 그 토큰은 더 받지 않는다 (auth.ts requireUser)
    tx.delete(sessions).where(eq(sessions.userId, userId)).run();
    tx.delete(profiles).where(eq(profiles.userId, userId)).run();
    tx.delete(users).where(eq(users.id, userId)).run();
    return { photos };
  });
}
