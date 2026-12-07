import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/f/LineIcon';
import type { StatDelta } from '@/types';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';

import type { SkillToday } from './skillMock';
import { SkillTrack } from './stage';

interface SkillBasisProps {
  skill: SkillToday | null;
  /** 보낸 원문 (소유자 화면에서만). 없으면 subtitle로 대신한다 */
  sentText?: string;
  subtitle: string;
  deltas: StatDelta[];
  trackDelay: number;
  run: boolean;
}

const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/**
 * 작은 글씨 카드 (시안 .small): 숙련도 줄 + 판단 근거.
 * 판단 근거는 이름표 없이 보낸 원문 인용 → 오른 능력치 요약 두 줄이다(무엇을 써서 무엇이 올랐는지).
 * 능력치는 서버의 Jev가 정하지만 그 이름은 화면에 쓰지 않는다. 문구별 밑줄은 Jev가 문구↔능력치를 돌려줄 때.
 */
export function SkillBasis({ skill, sentText, subtitle, deltas, trackDelay, run }: SkillBasisProps) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { text } = useTheme(); // 그 기록의 테마 (결과 화면이 RecordTheme으로 감싼다)
  // 피로도는 위 칩에 있다 — 근거 줄은 무엇이 올랐는지만 (시안과 같음)
  const took = deltas.filter((d) => d.key !== 'fatigue');
  const quote = sentText ? `“${sentText}”` : subtitle;
  const tookWords = [
    ...took.map((d) => `${text.stats[d.key]} ${sign(d.delta)}`),
    ...(skill ? [`${skill.skill.name} ${sign(skill.gain)}`] : []),
  ];
  // 이름표가 없으니 화면 읽기에는 한 문장으로 묶어 읽힌다
  const basisLabel = `보낸 한 줄 ${quote}${tookWords.length > 0 ? `, 오른 것 ${tookWords.join(', ')}` : ''}`;

  return (
    <View style={styles.card}>
      {skill ? (
        <View style={styles.skill}>
          <View style={styles.skillRow}>
            <LineIcon name="route" color={fColors.stats[skill.skill.stat]} />
            <Text style={styles.skillName} numberOfLines={1}>
              {skill.skill.name} 숙련도
              <Text style={[fType.figure, styles.skillLv]}> Lv {skill.skill.level}</Text>
            </Text>
            {skill.skill.leveledUpToday ? (
              <View style={styles.lvup}>
                <Text style={styles.lvupText}>레벨 업</Text>
              </View>
            ) : null}
            <Text style={[fType.figure, styles.plus]}>{sign(skill.gain)}</Text>
          </View>
          <SkillTrack
            value={skill.skill.progress}
            delay={trackDelay}
            run={run}
            label={`${skill.skill.name} Lv ${skill.skill.level}, 다음 레벨까지 ${Math.round(skill.skill.progress * 100)}퍼센트`}
          />
        </View>
      ) : null}

      <View style={[styles.basis, skill ? styles.basisRule : null]} accessible accessibilityLabel={basisLabel}>
        <Text style={styles.quote}>{quote}</Text>
        {took.length > 0 || skill ? (
          <View style={styles.took}>
            <View style={styles.tookChev}>
              <LineIcon name="chev" size={16} color={fColors.muted} />
            </View>
            {took.map((d) => (
              <View key={d.key} style={styles.tookItem}>
                <View style={[styles.dot, { backgroundColor: fColors.stats[d.key] }]} />
                <Text style={styles.tookText}>
                  {text.stats[d.key]} {sign(d.delta)}
                  {skill && skill.skill.stat === d.key ? `, ${skill.skill.name} ${sign(skill.gain)}` : ''}
                </Text>
              </View>
            ))}
            {skill && !took.some((d) => d.key === skill.skill.stat) ? (
              <View style={styles.tookItem}>
                <View style={[styles.dot, { backgroundColor: fColors.stats[skill.skill.stat] }]} />
                <Text style={styles.tookText}>
                  {skill.skill.name} {sign(skill.gain)}
                </Text>
              </View>
            ) : null}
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
