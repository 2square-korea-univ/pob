import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { useAppState } from '@/state/AppState';
import { useWinter } from '@/state/Winter';
import { fLayout, fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';

import { FEELINGS, type Cue, type Feeling } from './director';
import { POSES, type Pose } from './rig';
import { changeLook, FIRST_LOOK, lookName, pieces, sameLook, type Change, type WinterLook } from './winter';
import { WinterFigure, type Trouble } from './WinterFigure';
import './controls.css';

const poseNames = { base: '기본', heart: '팔 하트', sit: '털썩 앉기' };
const feelingNames = { joy: '기쁨', proud: '뿌듯함', tired: '피곤함', greet: '반기기' };
const faces = [[0, '윤슬'], [1, '별핀 친구'], [null, '원래 모습']] as const;
const jackets = [[0, '파란 재킷'], [1, '빨간 더플코트']] as const;
const hats = [[0, '벗기'], [1, '쓰기']] as const;
const scarves = [[null, '없음'], ['match', '세트'], [0, '초록'], [1, '노랑']] as const;
const capes = [[null, '없음'], [0, '청록'], [1, '자주']] as const;

export function ChoiceRow<T extends number | string | null>({
  label, options, selected, onChange, tabs = false,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  selected: T;
  onChange: (next: T) => void;
  tabs?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.row} accessibilityRole={tabs ? 'tablist' : 'radiogroup'} accessibilityLabel={label}>
      {tabs ? null : <Text style={styles.label}>{label}</Text>}
      {options.map(([value, name]) => {
        const on = selected === value;
        return (
          <Pressable
            key={name}
            accessibilityRole={tabs ? 'tab' : 'radio'}
            accessibilityLabel={tabs ? name : `${label} ${name}`}
            aria-checked={tabs ? undefined : on}
            aria-selected={tabs ? on : undefined}
            onPress={() => onChange(value)}
            style={({ pressed }) => [styles.option, on && styles.active, pressed && styles.pressed]}
          >
            <Text style={[styles.optionText, on && styles.selected]}>{name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PoseButtons({ pose, onChange }: { pose: Pose; onChange: (pose: Pose) => void }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.moves} testID="winter-poses" accessibilityRole="radiogroup" accessibilityLabel="자세">
      {POSES.map((id) => (
        <Pressable
          key={id}
          accessibilityRole="radio"
          accessibilityLabel={`자세 ${poseNames[id]}`}
          aria-checked={id === pose}
          onPress={() => onChange(id)}
          style={({ pressed }) => [styles.move, id === pose && styles.moveOn, pressed && styles.pressed]}
        >
          <Text style={id === pose ? styles.moveTextOn : styles.optionText}>{poseNames[id]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** 누를 때마다 미리보기가 한 번 연기한다. 고르는 값이 아니라서 눌린 상태로 남지 않는다 */
function FeelingButtons({ onPress }: { onPress: (feeling: Feeling) => void }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.moves} testID="winter-feelings">
      {FEELINGS.map((id) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityLabel={`${feelingNames[id]} 보기`}
          onPress={() => onPress(id)}
          style={({ pressed }) => [styles.move, pressed && styles.pressed]}
        >
          <Text style={styles.optionText}>{feelingNames[id]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function WinterEditor({ shown, unlocked, onClose }: {
  /** 테마 칸을 보는 동안에는 그리지 않고, 고르던 옷만 들고 있는다 */
  shown: boolean;
  unlocked: boolean;
  onClose: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { height } = useWindowDimensions();
  const { look } = useAppTheme();
  const { heroMood } = useAppState();
  const { worn, apply, saving } = useWinter();
  const reduced = useReducedMotion();
  const [draft, setDraft] = useState<WinterLook>(worn ?? FIRST_LOOK);
  const [original, setOriginal] = useState(false);
  const [pose, setPose] = useState<Pose>('base');
  const [cue, setCue] = useState<Cue | null>(null);
  const [trouble, setTrouble] = useState<Trouble>(null);
  const [saveError, setSaveError] = useState(false);
  const { face, jacket, hat } = pieces(draft.skin);
  const size = height >= 880 ? 240 : height >= 740 ? 192 : height >= 660 ? 160 : 128;
  const next = original ? null : draft;
  const failed = !!next && trouble === 'failed';
  const changed = !sameLook(worn, next);

  function edit(change: Change) {
    setSaveError(false);
    setDraft((prev) => changeLook(prev, change));
  }

  const confirm = async () => {
    setSaveError(false);
    if (!await apply(next)) {
      setSaveError(true);
      return;
    }
    onClose();
  };

  if (!shown) return null;

  const fallback = (
    <Image source={look.hero[heroMood.mood]} style={{ width: size, height: size }} fadeDuration={0} />
  );
  const preview = (
    <View style={styles.preview}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={next && !failed ? `${lookName(next)}, ${poseNames[pose]}` : '원래 모습'}
      >
        {next ? (
          <WinterFigure
            look={next}
            size={size}
            pose={pose}
            reduced={reduced}
            cue={cue}
            fallback={fallback}
            onTrouble={setTrouble}
          />
        ) : fallback}
      </View>
      {next && !failed ? (
        <>
          <PoseButtons pose={pose} onChange={setPose} />
          <FeelingButtons onPress={(feeling) => setCue((prev) => ({ feeling, key: (prev?.key ?? 0) + 1 }))} />
        </>
      ) : null}
    </View>
  );
  const compact = height < 500;
  return (
    <>
      {compact ? null : preview}
      <ScrollView style={styles.list} contentContainerStyle={styles.options} showsVerticalScrollIndicator>
        {compact ? preview : null}
        <ChoiceRow label="얼굴" options={faces} selected={original ? null : face} onChange={(value) => {
          setSaveError(false);
          setOriginal(value === null);
          if (value !== null) edit({ face: value });
        }} />
        {next ? (
          <>
            <ChoiceRow label="외투" options={jackets} selected={jacket} onChange={(j) => edit({ jacket: j })} />
            <ChoiceRow label="모자" options={hats} selected={hat} onChange={(h) => edit({ hat: h })} />
            <ChoiceRow label="목도리" options={scarves} selected={draft.scarf} onChange={(scarf) => edit({ scarf })} />
            <ChoiceRow label="망토" options={capes} selected={draft.cape} onChange={(cape) => edit({ cape })} />
          </>
        ) : null}
      </ScrollView>
      <Text style={styles.note} accessibilityLiveRegion="polite">
        {saveError ? '저장하지 못했어요. 다시 시도해 주세요.'
          : failed ? '그림을 불러오지 못해 원래 모습을 보여 드려요.'
          : next && trouble ? '옷을 꺼내는 중이에요.'
          : !unlocked ? '미리 입어 보고 첫 하루를 마치면 적용할 수 있어요.'
          : original ? '이 테마에서 쓰던 내 모습으로 돌아가요.'
          : '이 기기에서만 바뀌어요. 원래 모습은 그대로 남아요.'}
      </Text>
      <View style={styles.actions}>
        <FButton label="취소" tone="line" size="md" disabled={saving} onPress={onClose} style={styles.cancel} />
        <FButton
          label={saving ? '저장 중' : !changed ? '지금 모습' : original ? '원래 모습으로' : '적용하기'}
          onPress={confirm}
          size="md"
          disabled={!changed || saving || !unlocked || failed}
          style={styles.apply}
        />
      </View>
    </>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  preview: { alignItems: 'center', gap: fSpace['2xs'] },
  list: { flexGrow: 0 },
  options: { gap: fSpace['2xs'], paddingVertical: fSpace['2xs'] },
  row: { flexDirection: 'row', gap: fSpace['2xs'], alignItems: 'stretch', minHeight: fLayout.hit },
  label: { ...fType.labelBold, alignSelf: 'center', width: 58 },
  option: {
    flex: 1, minHeight: fLayout.hit, alignItems: 'center', justifyContent: 'center',
    borderRadius: fRadius.chip, backgroundColor: fColors.card, borderColor: fColors.rule, borderWidth: 1,
  },
  optionText: { ...fType.label, textAlign: 'center' },
  active: { backgroundColor: fColors.solid, borderColor: fColors.solid },
  selected: { ...fType.labelBold, color: fColors.onSolid },
  pressed: { opacity: 0.7 },
  moves: { alignSelf: 'stretch', flexDirection: 'row', gap: fSpace.xs, alignItems: 'stretch' },
  move: {
    flex: 1, minHeight: fLayout.hit, justifyContent: 'center', alignItems: 'center',
    backgroundColor: fColors.glass, borderWidth: 1, borderColor: fColors.rule, borderRadius: fRadius.pill,
  },
  moveOn: { borderColor: fColors.ink, borderWidth: 2, backgroundColor: fColors.card },
  moveTextOn: { ...fType.labelBold, textAlign: 'center' },
  note: { ...fType.caption, color: fColors.ink, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: fSpace.xs },
  cancel: { flex: 1 },
  apply: { flex: 2 },
});
