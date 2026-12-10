import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { HOBBY_ICON } from '@/data/hobbyIcons';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import type { SkillGainView } from '../../../packages/shared/src';

import { SkillTrack } from './stage';

interface SkillBasisProps {
  /** 이 기록이 기른 숙련도 (그 기록 때의 레벨). 취미가 없는 기록은 빈 배열 — 카드를 그리지 않는다 */
  skills: readonly SkillGainView[];
  trackDelay: number;
  run: boolean;
}

const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const progressOf = (s: SkillGainView) => (s.nextLevelXp > 0 ? s.levelXp / s.nextLevelXp : 0);

/**
 * 작은 글씨 카드 (시안 .small): 숙련도 줄.
 * 이 기록이 기른 취미마다 "러닝 숙련도 Lv 3 +40" — 부르는 말은 그 기록 테마, 취미 이름은 모든 테마가 같다.
 * 처음 자란 취미는 "새 취미", 레벨이 오르면 "레벨 업"(연두, 오늘 얻은 것). 없는 성장은 지어내지 않는다.
 * 예전에는 보낸 한 줄 인용과 오른 능력치 줄도 여기 있었는데, 보낸 한 줄은 위 번역 장면(StoryScene)과, 능력치는
 * 바로 위 얻은 것 칩과 같은 말이라 뺐다 (2026-12-10 점검 — 같은 문장이 두 번 나왔다). 취미가 없는 기록은 카드가 없다.
 */
export function SkillBasis({ skills, trackDelay, run }: SkillBasisProps) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { text } = useTheme(); // 그 기록의 테마 (결과 화면이 RecordTheme으로 감싼다)
  if (skills.length === 0) return null;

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
});
