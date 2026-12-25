import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import { api, type InviteResponse, userMessage } from '@/api/client';
import { useKeepVisible } from '@/components/common/FormScroll';
import { Text, TextInput } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { NICKNAME_COPY } from '@/components/nickname/nicknameCopy';
import { NicknameEditor } from '@/components/nickname/NicknameEditor';
import { useNicknameState } from '@/components/nickname/useNicknameState';
import { useAppState } from '@/state/AppState';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { josa } from '../../../packages/shared/src';

/**
 * 친구 초대 — 내 초대 코드·링크 보내기와 친구 코드 넣기 (서버 /invites, 7일·20명). 파티는 아직 없어 보이지 않는다.
 * 친구가 되어도 보상은 그대로다 — 순위·비교도 없다.
 * 닉네임을 고르기 전이면 서버가 초대와 친구 목록을 주지 않아(409 nickname_required) 여기서 먼저 고른다.
 */
export function InviteCard() {
  return useNicknameState()?.pick ? <NicknameFirst /> : <Invite />;
}

function NicknameFirst() {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <LineIcon name="people" size={18} color={fColors.ink} />
        <Text style={[fType.section, styles.headText]} accessibilityRole="header">
          {NICKNAME_COPY.pickForFriends}
        </Text>
      </View>
      <NicknameEditor />
    </View>
  );
}

function Invite() {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { showToast } = useAppState();
  const [invite, setInvite] = useState<InviteResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [friends, setFriends] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const entry = useRef<View>(null);
  const keepVisible = useKeepVisible(entry);

  const loadFriends = useCallback(() => {
    api.friends().then(
      (res) => setFriends(res.friends.map((f) => f.name)),
      () => {},
    );
  }, []);
  useEffect(() => {
    let alive = true;
    api.createInvite().then(
      (res) => alive && setInvite(res),
      () => alive && setFailed(true),
    );
    loadFriends();
    return () => {
      alive = false;
    };
  }, [loadFriends]);

  const link = invite ? (invite.url ?? webLink(invite.code)) : null;

  const send = async () => {
    if (!invite) return;
    const message = `하루던전에서 같이 기록해요. 친구 코드 ${invite.code}`;
    const result = await shareInvite(message, link);
    if (result === 'copied') showToast('초대 링크를 복사했어요');
    else if (result === 'failed') showToast('링크를 보내지 못했어요. 코드를 알려 주세요');
  };

  const accept = async () => {
    const typed = code.trim().toUpperCase();
    if (typed.length < 6 || busy) return;
    setBusy(true);
    try {
      const res = await api.acceptInvite(typed);
      showToast(res.already ? `${josa(res.inviterName, '과', '와')} 이미 친구예요` : `${josa(res.inviterName, '과', '와')} 친구가 됐어요`);
      setCode('');
      loadFriends();
    } catch (error) {
      showToast(userMessage(error, '코드를 확인하지 못했어요. 다시 넣어 주세요'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <LineIcon name="people" size={18} color={fColors.ink} />
        <Text style={fType.section} accessibilityRole="header">
          친구 초대
        </Text>
      </View>

      {invite ? (
        <View style={styles.codeRow} accessible accessibilityLabel={`내 친구 코드 ${invite.code.split('').join(' ')}`}>
          <Text style={styles.code} selectable>
            {invite.code}
          </Text>
        </View>
      ) : (
        <Text style={fType.caption}>{failed ? '코드를 만들지 못했어요. 잠시 뒤에 다시 열어 주세요' : '코드를 만드는 중'}</Text>
      )}
      <FButton
        label="링크 보내기"
        icon={<LineIcon name="share" size={18} color={fColors.onSolid} />}
        disabled={!invite}
        onPress={() => void send()}
      />

      <View ref={entry} style={styles.enter}>
        <TextInput
          value={code}
          onChangeText={(v) => setCode(v.replace(/[^0-9a-zA-Z]/g, '').slice(0, 6))}
          placeholder="친구 코드"
          placeholderTextColor={fColors.muted}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={6}
          style={styles.input}
          accessibilityLabel="친구 코드 넣기"
          returnKeyType="done"
          onSubmitEditing={() => void accept()}
          {...keepVisible}
        />
        <FButton label="친구 맺기" tone="line" size="sm" disabled={code.length < 6 || busy} onPress={() => void accept()} />
      </View>

      {friends.length > 0 ? (
        <View style={styles.friends} accessibilityLabel={`친구 ${friends.join(', ')}`}>
          {friends.map((name, i) => (
            <View key={`${name}-${i}`} style={styles.friend}>
              <Text style={styles.friendText} numberOfLines={1}>
                {name}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** 운영 주소가 안 정해진 서버면 웹은 지금 주소로 링크를 만든다 (앱은 코드만 보낸다) */
function webLink(code: string): string | null {
  if (Platform.OS !== 'web') return null;
  const origin = (globalThis as { location?: { origin?: string } }).location?.origin;
  return origin ? `${origin}/i/${code}` : null;
}

/** 보내기 — 앱은 공유 시트, 웹은 공유가 되면 공유·안 되면 복사 */
async function shareInvite(message: string, url: string | null): Promise<'shared' | 'copied' | 'failed'> {
  if (Platform.OS === 'web') {
    const nav = (globalThis as { navigator?: Navigator }).navigator;
    if (nav?.share) {
      try {
        await nav.share({ text: message, url: url ?? undefined });
        return 'shared';
      } catch (error) {
        if ((error as { name?: string })?.name === 'AbortError') return 'shared';
      }
    }
    if (nav?.clipboard) {
      try {
        await nav.clipboard.writeText(url ? `${message}\n${url}` : message);
        return 'copied';
      } catch {
        return 'failed';
      }
    }
    return 'failed';
  }
  try {
    await Share.share({ message: url ? `${message}\n${url}` : message });
    return 'shared';
  } catch {
    return 'failed';
  }
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  card: {
    gap: fSpace.sm,
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  headText: {
    flexShrink: 1,
  },
  codeRow: {
    alignItems: 'center',
    paddingVertical: fSpace.xs,
    borderRadius: fRadius.tile,
    backgroundColor: fColors.track,
  },
  code: {
    fontFamily: fFonts.figure,
    fontSize: 30,
    lineHeight: 40,
    letterSpacing: 6,
    color: fColors.ink,
  },
  enter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  input: {
    ...fType.body,
    flex: 1,
    // 웹 입력 칸은 스스로 줄지 않아 폭 320에서 옆 버튼을 카드 밖으로 민다
    minWidth: 0,
    height: 40,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.paper,
    color: fColors.ink,
    letterSpacing: 2,
  },
  friends: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
  },
  friend: {
    height: 30,
    justifyContent: 'center',
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.paper,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  friendText: {
    ...fType.caption,
    color: fColors.ink2,
  },
});
