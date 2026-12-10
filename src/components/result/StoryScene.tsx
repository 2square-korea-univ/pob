import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { fFonts, fMotion, fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';

import { Rise, STORY } from './stage';

export interface Story {
  title: string;
  narrative: string[];
  titleBadge: string;
  /** 지금 테마와 다른 테마로 쓴 기록이면 제목 아래 한 줄 ("노말 테마로 쓴 기록") */
  themeNote?: string;
}

interface StorySceneProps {
  /** 보낸 원문 (소유자 화면에서만). 번역 장면 위에 작게 남는 "현실 문장" */
  sentText?: string;
  /** 판타지 번역. null이면 아직 옮기는 중 */
  story: Story | null;
  /** 연출을 하는지 (방금 보낸 기록이고 동작 줄이기가 아닐 때) */
  run: boolean;
  /** 화면을 연 때 (Date.now()) — 늦게 도착한 번역의 지연을 여기서부터 잰다 */
  openedAt: number;
  /** 쓴 한 줄이 내려앉는 때 (화면을 연 때부터 ms) */
  captionAt: number;
  /** 번역이 도착한 때(화면을 연 때부터 ms) → 제목이 풀리기 시작하는 때(화면을 연 때부터 ms) */
  revealAt: (arrived: number) => number;
  /** 이번에 처음 얻은 칭호면 짧게 보여 준다 */
  newBadge: boolean;
}

/**
 * 번역 장면 — 기록 결과의 주인공.
 * 보낸 한 줄이 윤슬에게 닿으면 그 한 줄이 위에 작게 남고, 아래에서 판타지 제목이 뒤섞인 픽셀 글자로부터
 * 한 글자씩 풀려 나온다(현실 문장 → 판타지 장면). 서사는 제목이 다 풀린 뒤 한 번에 올라오고, 네 줄이 넘으면 접는다.
 * 번역이 아직이면 쓴 한 줄 아래에서 픽셀 점이 깜박인다 (윤슬의 "이야기로 옮기는 중" 말풍선과 함께).
 * 장면 높이가 바뀌면(점 → 이야기, 펼치기) 아래 모습·얻은 것이 부드럽게 밀려난다.
 */
export function StoryScene({ sentText, story, run, openedAt, captionAt, revealAt, newBadge }: StorySceneProps) {
  const styles = useFStyles(makeStyles);
  return (
    <AutoHeight animate={run}>
      <View style={styles.scene}>
        {sentText ? (
          <Rise delay={captionAt} run={run} style={styles.sentRow}>
            {/* 보낸 한 줄은 이 화면에서 여기 한 번만 (아래 오른 것 카드는 다시 쓰지 않는다) — 긴 기록도 읽히게 세 줄까지 */}
            <Text style={styles.sent} numberOfLines={3} accessibilityLabel={`보낸 한 줄, ${sentText}`}>
              “{sentText}”
            </Text>
          </Rise>
        ) : null}
        {story ? (
          <StoryReveal story={story} run={run} openedAt={openedAt} revealAt={revealAt} newBadge={newBadge} />
        ) : (
          <Rise delay={captionAt} run={run}>
            <InkDots />
          </Rise>
        )}
      </View>
    </AutoHeight>
  );
}

function StoryReveal({
  story,
  run,
  openedAt,
  revealAt,
  newBadge,
}: Pick<StorySceneProps, 'run' | 'openedAt' | 'revealAt' | 'newBadge'> & {
  story: Story;
}) {
  const styles = useFStyles(makeStyles);
  const titleWord = useTheme().text.words.title; // 그 기록의 테마 (결과 화면이 RecordTheme으로 감싼다)
  const [open, setOpen] = useState(false);
  // 번역이 화면에 들어온 이 순간부터 제목이 풀리기까지 — 처음 그릴 때 한 번 정한다
  const [delay] = useState(() => {
    const arrived = Date.now() - openedAt;
    return run ? Math.max(0, revealAt(arrived) - arrived) : 0;
  });
  const text = story.narrative.join(' ');
  const long = text.length > FOLD_CHARS;
  return (
    <View style={styles.story} accessibilityLiveRegion="polite">
      <DecodeTitle text={story.title} delay={delay} run={run} />
      <Rise delay={delay + STORY.narrative} run={run}>
        {story.themeNote ? <Text style={styles.themeNote}>{story.themeNote}</Text> : null}
        <Text style={styles.narrative} numberOfLines={long && !open ? FOLD_LINES : undefined}>
          {text}
        </Text>
        {long ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((v) => !v)}
            hitSlop={8}
            style={({ pressed }) => [styles.more, pressed && styles.morePressed]}
          >
            <Text style={styles.moreText}>{open ? '접기' : '이어서 읽기'}</Text>
          </Pressable>
        ) : null}
      </Rise>
      {newBadge ? (
        <Rise delay={delay + STORY.badge} run={run}>
          <View style={styles.badge} accessible accessibilityLabel={`새 ${titleWord}, ${story.titleBadge}`}>
            <Text style={styles.badgeLabel}>새 {titleWord}</Text>
            <Text style={styles.badgeName} numberOfLines={1}>
              {story.titleBadge}
            </Text>
          </View>
        </Rise>
      ) : null}
    </View>
  );
}

/** 서사를 접는 기준: 390pt 화면에서 15pt 한 줄이 30자 안팎이라 네 줄(120자)이 넘으면 네 줄로 접는다 */
const FOLD_CHARS = 120;
const FOLD_LINES = 4;

// ── 제목 풀기 ───────────────────────────────────────────────────

/** 아직 안 풀린 자리에 잠깐 비치는 글자 — 갈무리11에 다 있는 흔한 음절 */
const NOISE = '별빛달숲꿈룬불물바람구름종탑성문용알깃펜두루마리망토부적모래시계';
const FRAME_MS = 40;
/** 풀리는 앞머리에서 아직 뒤섞여 있는 글자 수 */
const BAND = 3;

/**
 * p(0~1)만큼 왼쪽부터 풀린 제목. 안 풀린 한글 자리만 뒤섞인 한글로 바꾼다 —
 * 같은 폭의 글자끼리 바뀌어서 제목 폭이 처음부터 그대로다(가운데 정렬이 흔들리지 않는다).
 */
export function decodeFrame(text: string, p: number, random: () => number = Math.random): string {
  const chars = [...text];
  const front = p * (chars.length + BAND);
  return chars
    .map((ch, i) => (i < front - BAND || !/[가-힣]/.test(ch) ? ch : NOISE[Math.floor(random() * NOISE.length)]))
    .join('');
}

function DecodeTitle({ text, delay, run }: { text: string; delay: number; run: boolean }) {
  const styles = useFStyles(makeStyles);
  const [shown, setShown] = useState(() => decodeFrame(text, 0));
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!run) return;
    const frames = Math.ceil(STORY.decode / FRAME_MS);
    let k = 0;
    let tick: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      setStarted(true);
      tick = setInterval(() => {
        k += 1;
        setShown(k >= frames ? text : decodeFrame(text, k / frames));
        if (k >= frames && tick) clearInterval(tick);
      }, FRAME_MS);
    }, delay);
    return () => {
      clearTimeout(start);
      if (tick) clearInterval(tick);
    };
  }, [text, delay, run]);

  return (
    <Text style={[styles.title, run && !started && styles.hidden]} accessibilityRole="header" accessibilityLabel={text}>
      {run ? shown : text}
    </Text>
  );
}

// ── 옮기는 중 ───────────────────────────────────────────────────

const DOT_STEP = 260;

/** 픽셀 점 셋이 차례로 짙어진다 — 윤슬이 한 줄을 이야기로 옮기는 중 */
function InkDots() {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.dots} accessible accessibilityLabel="이야기로 옮기는 중이에요">
      {[0, 1, 2].map((i) => (
        <InkDot key={i} index={i} />
      ))}
    </View>
  );
}

function InkDot({ index }: { index: number }) {
  const styles = useFStyles(makeStyles);
  const still = useReducedMotion();
  const o = useSharedValue(still ? 0.6 : 0.2);
  useEffect(() => {
    if (still) return;
    o.set(
      withDelay(
        index * DOT_STEP,
        withRepeat(
          withSequence(
            withTiming(1, { duration: fMotion.micro }),
            withTiming(1, { duration: DOT_STEP }),
            withTiming(0.2, { duration: fMotion.short }),
            withTiming(0.2, {
              duration: DOT_STEP * 3 - fMotion.micro - fMotion.short,
            }),
          ),
          -1,
        ),
      ),
    );
    return () => cancelAnimation(o);
  }, [index, o, still]);
  const anim = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View style={[styles.dot, anim]} />;
}

// ── 높이 따라가기 ───────────────────────────────────────────────

/** 안쪽 높이가 바뀌면 바깥 높이를 부드럽게 따라간다 — 아래 내용이 툭 밀리지 않게 */
function AutoHeight({ animate, children }: { animate: boolean; children: React.ReactNode }) {
  const styles = useFStyles(makeStyles);
  const h = useSharedValue(-1);
  const anim = useAnimatedStyle(() => (h.get() < 0 ? {} : { height: h.get() }));
  const onLayout = (e: LayoutChangeEvent) => {
    const next = Math.ceil(e.nativeEvent.layout.height);
    if (h.get() < 0 || !animate) h.set(next);
    else h.set(withTiming(next, { duration: fMotion.long, easing: fMotion.easeOut }));
  };
  return (
    <Animated.View style={[styles.clip, anim]}>
      <View onLayout={onLayout}>{children}</View>
    </Animated.View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  scene: {
    alignItems: 'center',
    gap: fSpace.xs,
    paddingTop: fSpace['2xs'],
    paddingBottom: fSpace.md,
  },
  /** 긴 한 줄은 화면 폭에서 말줄임 — 가운데 정렬 그대로 양옆으로 넘치지 않게 */
  sentRow: {
    alignSelf: 'stretch',
  },
  sent: {
    ...fType.caption,
    textAlign: 'center',
  },
  story: {
    alignItems: 'center',
    gap: fSpace.xs,
  },
  /** 판타지 제목: 갈무리11 굵게 22 (11 격자의 두 배라 픽셀이 번지지 않는다) */
  title: {
    fontFamily: fFonts.pixel,
    fontSize: 22,
    lineHeight: 30,
    color: fColors.ink,
    textAlign: 'center',
  },
  hidden: {
    opacity: 0,
  },
  narrative: {
    ...fType.bodySm,
    color: fColors.ink,
    textAlign: 'center',
  },
  themeNote: {
    ...fType.caption,
    textAlign: 'center',
    marginBottom: fSpace['2xs'],
  },
  more: {
    alignSelf: 'center',
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: fSpace.xs,
  },
  morePressed: {
    opacity: 0.6,
  },
  moreText: {
    ...fType.label,
    color: fColors.ink2,
    textDecorationLine: 'underline',
    textDecorationColor: fColors.rule,
  },
  /** 새 칭호: 결과 화면 모습 칩과 같은 알약 (픽셀 글꼴) */
  badge: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
    maxWidth: '100%',
  },
  badgeLabel: {
    ...fType.pixelRegular,
    color: fColors.muted,
  },
  badgeName: {
    ...fType.pixel,
    flexShrink: 1,
  },
  dots: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    backgroundColor: fColors.ink,
  },
});
