import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { Text, TextInput } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { useAppState } from '@/state/AppState';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { nicknameKey } from '../../../packages/shared/src';

import { fieldLine, keepLabel, NICKNAME_COPY, restoreLabel, sendLabel, waitLine } from './nicknameCopy';
import {
  canSendNickname,
  NICKNAME_CHECK_DELAY_MS,
  type NicknameAnswer,
  type NicknameAnswers,
  nicknameField,
  nicknameStart,
  typedNickname,
} from './nicknameForm';

/** 연 때의 닉네임 상태. 바꾸고 닫히는 동안이나 프로필을 다시 받는 사이에 칸과 제목이 바뀌지 않게 붙잡는다 */
export function useNicknameStart() {
  const { profile } = useAppState();
  const [opened] = useState(() => {
    const now = Date.now();
    return { start: nicknameStart(profile, now), now };
  });
  return opened;
}

/**
 * 닉네임 정하기·바꾸기 — 시트와 친구 초대 앞에서 같이 쓴다. 입력을 멈추면 쓸 수 있는지 한 번 묻고,
 * 저장이 거절되면 같은 상태 줄에 그 까닭을 보인다. 됐으면 onDone (프로필은 changeNickname이 이미 바꿨다).
 */
export function NicknameEditor({ onDone }: { onDone?: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { changeNickname } = useAppState();
  const { start, now } = useNicknameStart();
  const picking = start.mode === 'pick';
  const [input, setInput] = useState(start.input);
  const [focused, setFocused] = useState(false);
  const [answers, setAnswers] = useState<NicknameAnswers>(() => new Map());
  /** 누른 버튼 — 보내는 동안 둘 다 잠그고 누른 쪽 글만 바꾼다 */
  const [sending, setSending] = useState<'typed' | 'other' | null>(null);
  /** 서버가 거절한 말. 입력을 고치면 사라진다 */
  const [refused, setRefused] = useState<string | null>(null);

  const field = nicknameField(input, start.name, answers);
  const unknownName = field.kind === 'checking' && !sending ? field.name : null;
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!unknownName) return;
    const key = nicknameKey(unknownName);
    const timer = setTimeout(() => {
      if (asked.current.has(key)) return; // 답을 기다리는 중
      asked.current.add(key);
      const answered = (answer: NicknameAnswer) => setAnswers((prev) => new Map(prev).set(key, answer));
      api.nicknameAvailable(unknownName).then(
        (res) => answered(res.available ? 'available' : 'taken'),
        () => answered('unknown'),
      );
    }, NICKNAME_CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [unknownName]);

  // iOS는 accessibilityLiveRegion을 읽지 않아 바뀐 상태 줄을 직접 읽어 준다
  const spoken = refused ?? (field.kind === 'available' || field.kind === 'taken' ? fieldLine(field) : null);
  useEffect(() => {
    if (spoken && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  const send = async (nickname: string, from: 'typed' | 'other') => {
    if (sending) return;
    setSending(from);
    setRefused(null);
    const message = await changeNickname(nickname, picking ? start.name : undefined);
    // 됐으면 잠근 채로 둔다 — 곧 이 칸이 사라진다
    if (message === null) return onDone?.();
    // 그사이 남이 가져갔을 수 있다 — 앞서 받은 답은 버리고 다시 묻는다
    const key = nicknameKey(nickname);
    asked.current.delete(key);
    setAnswers((prev) => new Map([...prev].filter(([name]) => name !== key)));
    setSending(null);
    setRefused(message);
  };

  if (start.mode === 'wait') {
    const { previous } = start;
    return (
      <View style={styles.form}>
        <Text style={styles.wait} accessibilityLiveRegion="polite">
          {refused ?? waitLine(start.from, now)}
        </Text>
        {previous ? (
          <FButton
            label={sending ? sendLabel(false, true) : restoreLabel(previous)}
            tone="line"
            disabled={!!sending}
            onPress={() => void send(previous, 'other')}
          />
        ) : null}
      </View>
    );
  }

  const canSend = canSendNickname(field) && !sending;
  const submit = () => {
    if (canSend) void send(typedNickname(input), 'typed');
  };
  return (
    <View style={styles.form}>
      <View style={styles.entry}>
        <Text style={styles.status}>{NICKNAME_COPY.shownTo}</Text>
        <TextInput
          value={input}
          onChangeText={(value) => {
            setInput(value);
            setRefused(null);
          }}
          placeholder={NICKNAME_COPY.placeholder}
          placeholderTextColor={fColors.muted}
          accessibilityLabel={NICKNAME_COPY.placeholder}
          // 12자를 넘겨도 자르지 않는다 — 치던 한글이 깨진다. 상태 줄이 알려 준다
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          editable={!sending}
          returnKeyType="done"
          onSubmitEditing={submit}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, focused && styles.inputOn]}
        />
        <Text style={styles.status} accessibilityLiveRegion="polite">
          {refused ?? fieldLine(field)}
        </Text>
      </View>
      <View style={styles.actions}>
        <FButton label={sendLabel(picking, sending === 'typed')} disabled={!canSend} onPress={submit} />
        {picking ? (
          <FButton
            label={sending === 'other' ? sendLabel(true, true) : keepLabel(start.name)}
            tone="line"
            disabled={!!sending}
            onPress={() => void send(start.name, 'other')}
          />
        ) : (
          <Text style={styles.note}>{NICKNAME_COPY.changeNote}</Text>
        )}
      </View>
    </View>
  );
}

const INPUT_H = 48;

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    form: {
      gap: fSpace.sm,
    },
    entry: {
      gap: fSpace.xs,
    },
    input: {
      height: INPUT_H,
      paddingHorizontal: fSpace.sm,
      borderRadius: fRadius.tile,
      borderWidth: 1,
      borderColor: fColors.muted,
      backgroundColor: fColors.card,
      fontFamily: fFonts.body,
      fontSize: 16,
      color: fColors.ink,
      ...Platform.select({ web: { outlineStyle: 'solid' as const, outlineWidth: 0 }, default: {} }),
    },
    // 테두리가 두꺼워진 만큼 안쪽을 줄여 글자가 밀리지 않게
    inputOn: {
      paddingHorizontal: fSpace.sm - 1,
      borderWidth: 2,
      borderColor: fColors.focus,
    },
    // 늘 한 줄이 있어 높이가 그대로다 (가장 긴 말도 좁은 카드 한 줄에 든다)
    status: {
      ...fType.caption,
      color: fColors.ink2,
    },
    wait: {
      ...fType.body,
    },
    actions: {
      gap: fSpace.xs,
    },
    note: {
      ...fType.caption,
      textAlign: 'center',
    },
  });
