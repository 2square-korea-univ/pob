import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { HOBBY_ICON } from '@/data/hobbyIcons';
import type { StatDelta } from '@/types';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import type { SkillGainView } from '../../../packages/shared/src';

import { SkillTrack } from './stage';

interface SkillBasisProps {
  /** 이 기록이 기른 숙련도 (그 기록 때의 레벨). 취미가 없는 기록은 빈 배열 — 줄을 그리지 않는다 */
  skills: readonly SkillGainView[];
  /** 보낸 원문 (소유자 화면에서만). 없으면 subtitle로 대신한다 */
  sentText?: string;
  subtitle: string;
  deltas: StatDelta[];
  trackDelay: number;
  run: boolean;
}

const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const progressOf = (s: SkillGainView) => (s.nextLevelXp > 0 ? s.levelXp / s.nextLevelXp : 0);

/**
 * 작은 글씨 카드 (시안 .small): 숙련도 줄 + 판단 근거.
 * 숙련도 줄은 이 기록이 기른 취미마다 "러닝 숙련도 Lv 3 +40" — 부르는 말은 그 기록 테마, 취미 이름은 모든 테마가 같다.
 * 처음 자란 취미는 "새 취미", 레벨이 오르면 "레벨 업"(연두, 오늘 얻은 것). 없는 성장은 지어내지 않는다.
 * 판단 근거는 이름표 없이 보낸 원문 인용 → 오른 능력치 요약 두 줄이다(무엇을 써서 무엇이 올랐는지).
 * 능력치는 서버의 결정기가 정하지만 그 이름은 화면에 쓰지 않는다.
 */
export function SkillBasis({ skills, sentText, subtitle, deltas, trackDelay, run }: SkillBasisProps) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { text } = useTheme(); // 그 기록의 테마 (결과 화면이 RecordTheme으로 감싼다)
  // 피로도는 위 칩에 있다 — 근거 줄은 무엇이 올랐는지만 (시안과 같음)
  const took = deltas.filter((d) => d.key !== 'fatigue');
  const quote = sentText ? `“${sentText}”` : subtitle;
  // 능력치 옆에 그 능력치를 기르는 취미를 붙이고, 맞는 능력치가 없는 취미는 따로 한 칸
  const skillsOn = (key: StatDelta['key']) => skills.filter((s) => s.stat === key);
  const alone = skills.filter((s) => !took.some((d) => d.key === s.stat));
  const tookWords = [
    ...took.map((d) => `${text.stats[d.key]} ${sign(d.delta)}`),
    ...skills.map((s) => `${s.name} ${sign(s.xp)}`),
  ];
  // 이름표가 없으니 화면 읽기에는 한 문장으로 묶어 읽힌다
  const basisLabel = `보낸 한 줄 ${quote}${tookWords.length > 0 ? `, 오른 것 ${tookWords.join(', ')}` : ''}`;

  return (
    <View style={styles.card}>
      {skills.map((s, i) => (
        <View key={s.hobbyId} style={styles.skill}>
          <View style={styles.skillRow}>
            <LineIcon name={HOBBY_ICON[s.hobbyId]} color={fColors.stats[s.stat]} />
            <Text style={styles.skillName} numberOfLines={1}>
              {s.name} {text.words.skill}
              <Text style={[fType.figure, styles.skillLv]}> Lv {s.level}</Text>
            </Text>
            {s.isNew || s.leveledUp ? (
              <View style={styles.lvup}>
                <Text style={styles.lvupText}>{s.isNew ? '새 취미' : '레벨 업'}</Text>
              </View>
            ) : null}
            <Text style={[fType.figure, styles.plus]}>{sign(s.xp)}</Text>
          </View>
          <SkillTrack
            value={progressOf(s)}
            delay={trackDelay + i * 120}
            run={run}
            label={`${s.name} ${text.words.skill} Lv ${s.level}${s.isNew ? ', 새 취미' : s.leveledUp ? ', 레벨 업' : ''}, 다음 레벨까지 ${Math.round(progressOf(s) * 100)}퍼센트`}
          />
        </View>
      ))}

      <View style={[styles.basis, skills.length > 0 ? styles.basisRule : null]} accessible accessibilityLabel={basisLabel}>
        <Text style={styles.quote}>{quote}</Text>
        {took.length > 0 || skills.length > 0 ? (
          <View style={styles.took}>
            <View style={styles.tookChev}>
              <LineIcon name="chev" size={16} color={fColors.muted} />
            </View>
            {took.map((d) => (
              <View key={d.key} style={styles.tookItem}>
                <View style={[styles.dot, { backgroundColor: fColors.stats[d.key] }]} />
                <Text style={styles.tookText}>
                  {text.stats[d.key]} {sign(d.delta)}
                  {skillsOn(d.key).map((s) => `, ${s.name} ${sign(s.xp)}`).join('')}
                </Text>
              </View>
            ))}
            {alone.map((s) => (
              <View key={s.hobbyId} style={styles.tookItem}>
                <View style={[styles.dot, { backgroundColor: fColors.stats[s.stat] }]} />
                <Text style={styles.tookText}>
                  {s.name} {sign(s.xp)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  card: {
    gap: fSpace.sm,
    paddingTop: fSpace.sm,
    paddingHorizontal: fSpace.md,
    paddingBottom: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  skill: {
    gap: fSpace.xs,
  },
  skillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  skillName: {
    ...fType.label,
    flex: 1,
    color: fColors.ink2,
  },
  skillLv: {
    fontSize: 15,
  },
  lvup: {
    paddingHorizontal: fSpace.xs,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.accent,
  },
  lvupText: {
    fontFamily: fFonts.bold,
    fontSize: 12,
    lineHeight: 22,
    color: fColors.accentInk,
  },
  plus: {
    fontSize: 15,
  },
  basis: {
    gap: fSpace['2xs'],
  },
  basisRule: {
    paddingTop: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  quote: {
    ...fType.body,
  },
  took: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    rowGap: fSpace['2xs'],
    columnGap: fSpace.sm,
  },
  /** 시안 .took .ic: 첫 항목에 바짝 붙인다 */
  tookChev: {
    marginRight: -fSpace.xs,
  },
  tookItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  tookText: {
    ...fType.label,
    color: fColors.ink2,
  },
});
