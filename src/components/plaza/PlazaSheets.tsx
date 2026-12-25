/**
 * 광장 시트들 — 내 동네 고르기, 관심 취미, 연락하기(안전 안내 먼저), 신고, 확인.
 * 안내 문구는 겁주지 않는다: 하지 말라는 말보다 이렇게 하면 편하다는 말로 (docs/PRIVACY_AND_SAFETY.md 7절).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View, type TextStyle } from 'react-native';

import { plazaApi } from '@/api/plaza';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { fFonts, fLayout, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import {
  HOBBIES,
  type HobbyId,
  PLAZA_REPORT_LABEL,
  type PlazaPost,
  type PlazaReportTarget,
  type RegionKey,
  SIDO,
  SIGUNGU,
  type Sido,
  hobbyOf,
  josa,
  regionKey,
  sidoOf,
} from '../../../packages/shared/src';

import { radioAfterKey } from './choiceKeys';
import { PlazaSheet } from './PlazaSheet';
import { plazaErrorMessage } from './plazaMessage';
import { REPORT_NOTE, type ReportForm, reasonsFor, reportButtonLabel, withTarget } from './reportForm';

// ── 고르는 알약 ──

/** 웹에서만 다는 속성 — 네이티브는 스스로 처리한다 */
const onWeb = (props: { onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void; tabIndex?: 0 | -1 }) =>
  Platform.OS === 'web' ? (props as object) : null;

/** 켜고 끄는 것(checkbox)을 웹에서 스페이스로도 누른다 (choiceKeys.ts) */
const spaceToggles = (onPress: () => void) =>
  onWeb({
    onKeyDown: (event) => {
      if (event.key !== ' ') return;
      event.preventDefault(); // 화면이 스크롤되지 않게
      onPress();
    },
  });

function Pill({ role, label, on, onPress, web }: { role: 'radio' | 'checkbox'; label: string; on: boolean; onPress: () => void; web: object | null }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ selected: on }}
      // 웹(react-native-web)은 accessibilityState를 빼므로 aria-checked로
      aria-checked={on}
      accessibilityLabel={label}
      hitSlop={CHOICE_HIT}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, on && styles.choiceOn, pressed && !on && styles.choicePressed]}
      {...web}
    >
      {on ? <LineIcon name="check" size={14} color={fColors.onSolid} /> : null}
      <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** 따로 켜고 끄는 알약 하나 */
export function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return <Pill role="checkbox" label={label} on={on} onPress={onPress} web={spaceToggles(onPress)} />;
}

/** 여럿 가운데 하나만 고르는 알약들. 웹에서는 탭으로 묶음에 들어와 화살표로 옮기며 고른다 */
export function ChoiceGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  column,
}: {
  /** 무엇을 고르는지 — 화면 읽기에만 */
  label: string;
  options: readonly { id: T; label: string }[];
  value: T | null;
  onChange: (id: T) => void;
  /** 한 줄에 하나씩 */
  column?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  const at = options.findIndex((o) => o.id === value);
  const keys = onWeb({
    onKeyDown: (event) => {
      const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
      const next = radioAfterKey(event.key, radios.indexOf(event.target as HTMLElement), radios.length);
      if (next === null) return;
      event.preventDefault(); // 화면이 스크롤되지 않게
      radios[next].focus();
      onChange(options[next].id);
    },
  });
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={column ? styles.column : styles.wrap} {...keys}>
      {options.map((o, i) => (
        <Pill
          key={o.id}
          role="radio"
          label={o.label}
          on={i === at}
          onPress={() => onChange(o.id)}
          web={onWeb({ tabIndex: i === Math.max(at, 0) ? 0 : -1 })}
        />
      ))}
    </View>
  );
}

// ── 내 동네 ──

export function RegionSheet({
  visible,
  initial,
  onDone,
  onClose,
}: {
  visible: boolean;
  initial: RegionKey | null;
  onDone: (region: RegionKey) => void;
  onClose: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const [sido, setSido] = useState<Sido | null>(initial ? sidoOf(initial) : null);
  const [sigungu, setSigungu] = useState<string | null>(initial ? initial.split(' ')[1] : null);
  return (
    <PlazaSheet
      visible={visible}
      title="내 동네 고르기"
      onClose={onClose}
      footer={
        <>
          <FButton
            label={sido && sigungu ? `${josa(sigungu, '으로', '로')} 할게요` : '동네를 골라 주세요'}
            disabled={!sido || !sigungu}
            onPress={() => sido && sigungu && onDone(regionKey(sido, sigungu))}
          />
          <FButton tone="line" label="나중에 고를게요" onPress={onClose} />
        </>
      }
    >
      <Text style={styles.note}>
        동네(시·구)에 맞는 소식을 먼저 보여 줘요. 정확한 주소나 위치(GPS)는 쓰지 않아요. 언제든 제목 옆 동네를 눌러 바꿀 수 있어요.
      </Text>
      <Text style={fType.labelBold}>시·도</Text>
      <ChoiceGroup
        label="시·도"
        options={SIDO.map((s) => ({ id: s, label: s }))}
        value={sido}
        onChange={(s) => {
          setSido(s);
          setSigungu(SIGUNGU[s].length === 1 ? SIGUNGU[s][0] : null);
        }}
      />
      {sido ? (
        <>
          <Text style={fType.labelBold}>시·군·구</Text>
          <ChoiceGroup label="시·군·구" options={SIGUNGU[sido].map((g) => ({ id: g, label: g }))} value={sigungu} onChange={setSigungu} />
        </>
      ) : null}
    </PlazaSheet>
  );
}

// ── 관심 취미 ──

export function HobbySheet({
  visible,
  record,
  initial,
  onDone,
  onClose,
}: {
  visible: boolean;
  /** 기록에서 찾은 취미 — 늘 들어가 있다 */
  record: readonly HobbyId[];
  initial: readonly HobbyId[];
  onDone: (hobbies: HobbyId[]) => void;
  onClose: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const [picked, setPicked] = useState<HobbyId[]>([...initial]);
  const toggle = (id: HobbyId) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <PlazaSheet
      visible={visible}
      title="관심 취미 더하기"
      onClose={onClose}
      footer={<FButton label="이 취미 소식도 볼게요" onPress={() => onDone(picked)} />}
    >
      <Text style={styles.note}>
        {record.length > 0
          ? `기록에서 자란 ${record.map((h) => hobbyOf(h).name).join(', ')} 소식은 늘 먼저 보여 줘요. 더 보고 싶은 취미를 골라요.`
          : '기록이 쌓이면 취미도 함께 찾아요. 지금 보고 싶은 취미를 골라요.'}
      </Text>
      <View style={styles.wrap}>
        {HOBBIES.filter((h) => !record.includes(h.id)).map((h) => (
          <Choice key={h.id} label={h.name} on={picked.includes(h.id)} onPress={() => toggle(h.id)} />
        ))}
      </View>
    </PlazaSheet>
  );
}

// ── 연락하기 ──

const SAFETY_SEEN_KEY = 'haru.plaza.safetySeen';

const SAFETY_LINES = [
  '처음 만날 때는 사람이 많은 공개된 곳에서 만나요.',
  '물건이나 수업을 보기 전에 돈을 먼저 보내 달라는 말은 한 번 더 생각해요. 하루던전은 거래와 결제를 중개하지 않아요.',
  '불편하면 언제든 멈춰도 괜찮아요. 글 아래에서 신고하거나 차단할 수 있어요.',
];
const MINOR_LINE = '미성년자라면 보호자와 함께 연락하고, 수업은 보호자가 아는 곳에서 해요.';

/** 링크면 열기 단추를 단다 (오픈채팅 등) */
function linkOf(contact: string): string | null {
  const m = contact.match(/https?:\/\/[^\s]+/);
  return m ? m[0] : null;
}

type ContactStep = { kind: 'notice' } | { kind: 'loading' } | { kind: 'shown'; contact: string } | { kind: 'error'; error: unknown };

/**
 * 연락 방법 보기: 처음 한 번은 안전 안내를 다 읽고 "알겠어요"를 눌러야 연락 방법을 부른다.
 * 그 뒤로는 바로 부르고 안내는 한 줄로. 과외 글은 매번 미성년자 안내를 먼저 보여 준다.
 * 글이 바뀔 때마다 처음부터 — 부르는 쪽이 key로 새로 그린다.
 */
export function ContactSheet({ post, onClose }: { post: PlazaPost | null; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { text } = useAppTheme();
  const [step, setStep] = useState<ContactStep>({ kind: 'notice' });
  const [seen, setSeen] = useState<boolean | null>(null);
  const lesson = post?.kind === 'lesson';

  const reveal = (id: string) => {
    setStep({ kind: 'loading' });
    plazaApi.contact(id).then(
      ({ contact }) => setStep({ kind: 'shown', contact }),
      (error: unknown) => setStep({ kind: 'error', error }),
    );
  };

  useEffect(() => {
    if (!post) return;
    let alive = true;
    AsyncStorage.getItem(SAFETY_SEEN_KEY)
      .catch(() => null)
      .then((v) => {
        if (!alive) return;
        const was = v === '1';
        setSeen(was);
        if (was && post.kind !== 'lesson') reveal(post.id);
      });
    return () => {
      alive = false;
    };
  }, [post]);

  const acknowledge = () => {
    if (!post) return;
    void AsyncStorage.setItem(SAFETY_SEEN_KEY, '1').catch(() => undefined);
    setSeen(true);
    reveal(post.id);
  };

  const link = step.kind === 'shown' ? linkOf(step.contact) : null;
  return (
    <PlazaSheet
      visible={!!post}
      title={step.kind === 'notice' ? '연락하기 전에' : '연락 방법'}
      onClose={onClose}
      footer={
        step.kind === 'notice' ? (
          <FButton label="알겠어요, 연락 방법 볼게요" onPress={acknowledge} disabled={seen === null} />
        ) : step.kind === 'shown' && link ? (
          <FButton label="연락 방법 열기" onPress={() => void Linking.openURL(link)} />
        ) : step.kind === 'error' && post ? (
          <FButton tone="line" label="다시 불러오기" onPress={() => reveal(post.id)} />
        ) : null
      }
    >
      {step.kind === 'notice' ? (
        <>
          {(seen ? [] : SAFETY_LINES).map((line) => (
            <Bullet key={line} text={line} />
          ))}
          {lesson ? <Bullet text={MINOR_LINE} /> : null}
        </>
      ) : null}
      {step.kind === 'loading' ? <Text style={styles.note}>연락 방법을 불러오는 중이에요</Text> : null}
      {step.kind === 'error' ? (
        <Text style={styles.note}>{plazaErrorMessage(step.error, '연락 방법을 불러오지 못했어요.', text)}</Text>
      ) : null}
      {step.kind === 'shown' ? (
        <>
          <View style={styles.contactBox}>
            <Text style={fType.bodyBold} selectable>
              {step.contact}
            </Text>
          </View>
          <Text style={styles.note}>
            처음 만날 때는 공개된 곳에서, 돈은 직접 확인한 뒤에 주고받아요. 광장 글에 연락해도 경험치는 그대로예요.
          </Text>
          {lesson ? <Text style={styles.note}>{MINOR_LINE}</Text> : null}
        </>
      ) : null}
    </PlazaSheet>
  );
}

function Bullet({ text }: { text: string }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View style={styles.bullet}>
      <LineIcon name="shield" size={18} color={fColors.focus} />
      <Text style={styles.bulletText}>{text}</Text>
    </View>
  );
}

// ── 신고 ──

const POST_TARGETS: readonly { id: PlazaReportTarget; label: string }[] = [
  { id: 'post', label: '이 글' },
  { id: 'person', label: '쓴 사람' },
];

/** 글이면 글과 쓴 사람 가운데 고르고 차단도 함께 할 수 있다. 광고는 이유만 */
export function ReportSheet({
  about,
  visible,
  onSubmit,
  onClose,
  busy,
  problem,
}: {
  about: 'post' | 'ad';
  visible: boolean;
  onSubmit: (form: ReportForm) => void;
  onClose: () => void;
  busy: boolean;
  /** 보내지 못한 까닭 */
  problem: string | null;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const [form, setForm] = useState<ReportForm>({ target: about, reason: null, block: false });
  return (
    <PlazaSheet
      visible={visible}
      title={about === 'ad' ? '이 광고 신고하기' : '신고하기'}
      onClose={onClose}
      problem={problem}
      footer={
        <>
          {/* 이유가 길어 스크롤되므로, 차단은 늘 보이는 단추 바로 위에 둔다 */}
          {about === 'post' ? (
            <CheckRow label="이 사람 차단도 하기" on={form.block} onToggle={() => setForm((f) => ({ ...f, block: !f.block }))} />
          ) : null}
          <FButton
            label={busy ? '보내는 중' : reportButtonLabel(form)}
            disabled={(!form.reason && !form.block) || busy}
            onPress={() => onSubmit(form)}
          />
        </>
      }
    >
      {about === 'post' ? (
        <ChoiceGroup
          label="신고할 대상"
          options={POST_TARGETS}
          value={form.target}
          onChange={(target) => setForm((f) => withTarget(f, target))}
        />
      ) : null}
      <Text style={[styles.note, KEEP_WORDS]} lineBreakStrategyIOS="hangul-word">
        {REPORT_NOTE[form.target]}
      </Text>
      <Text style={fType.labelBold}>이유</Text>
      <ChoiceGroup
        label="신고하는 이유"
        options={reasonsFor(form.target).map((id) => ({ id, label: PLAZA_REPORT_LABEL[id] }))}
        value={form.reason}
        onChange={(reason) => setForm((f) => ({ ...f, reason }))}
        column
      />
    </PlazaSheet>
  );
}

function CheckRow({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <Pressable
      accessibilityRole="checkbox"
      // 웹(react-native-web)은 accessibilityState를 빼므로 aria-checked로
      aria-checked={on}
      accessibilityLabel={label}
      onPress={onToggle}
      style={({ pressed }) => [styles.check, pressed && styles.choicePressed]}
      {...spaceToggles(onToggle)}
    >
      <View style={[styles.checkBox, on && styles.choiceOn]}>
        {on ? <LineIcon name="check" size={14} color={fColors.onSolid} /> : null}
      </View>
      <Text style={styles.checkText}>{label}</Text>
    </Pressable>
  );
}

// ── 확인 ──

export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
  busy,
  problem,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  busy?: boolean;
  problem?: string | null;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <PlazaSheet
      visible={visible}
      title={title}
      onClose={onClose}
      problem={problem}
      footer={
        <>
          <FButton label={busy ? '잠시만요' : confirmLabel} disabled={busy} onPress={onConfirm} />
          <FButton tone="line" label="그만두기" onPress={onClose} />
        </>
      }
    >
      <Text style={[styles.note, KEEP_WORDS]} lineBreakStrategyIOS="hangul-word" accessibilityLiveRegion="polite">
        {message}
      </Text>
    </PlazaSheet>
  );
}

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
export const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

/** 보이는 높이 36 → 누르는 높이 44 */
const CHOICE_HIT = { top: 4, bottom: 4, left: 0, right: 0 } as const;
const CHOICE_H = 36;
const CHECK_BOX = 22;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  note: {
    ...fType.label,
    color: fColors.ink2,
  },
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
  },
  column: {
    alignItems: 'flex-start',
    gap: fSpace.xs,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    minHeight: CHOICE_H,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  choiceOn: {
    backgroundColor: fColors.solid,
    borderColor: fColors.ink,
  },
  choicePressed: {
    backgroundColor: fColors.track,
  },
  choiceText: {
    ...fType.label,
    color: fColors.ink,
  },
  choiceTextOn: {
    color: fColors.onSolid,
    fontFamily: fFonts.bold,
  },
  check: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    minHeight: fLayout.hit,
    borderRadius: fRadius.chip,
  },
  checkBox: {
    width: CHECK_BOX,
    height: CHECK_BOX,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: fRadius.chip,
    borderWidth: 1,
    borderColor: fColors.muted,
    backgroundColor: fColors.card,
  },
  checkText: {
    ...fType.label,
    color: fColors.ink,
    flex: 1,
  },
  bullet: {
    flexDirection: 'row',
    gap: fSpace.xs,
    alignItems: 'flex-start',
    padding: fSpace.sm,
    borderRadius: fRadius.tile,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  bulletText: {
    ...fType.label,
    color: fColors.ink,
    flex: 1,
  },
  contactBox: {
    padding: fSpace.md,
    borderRadius: fRadius.tile,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
});
