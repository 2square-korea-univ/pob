import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/common/PressableScale';
import { colors } from '@/theme/colors';
import { radius, shadows, spacing } from '@/theme/spacing';

export interface FilterOption {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

interface Props {
  options: FilterOption[];
  selected: string;
  onSelect: (id: string) => void;
}

/** 피드 상단의 세그먼트 필터 (친구 / 인기 모험 / 길드) */
export function SegmentedFilter({ options, selected, onSelect }: Props) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {options.map((option) => {
        const active = option.id === selected;
        return (
          <PressableScale
            key={option.id}
            onPress={() => onSelect(option.id)}
            style={[styles.chip, active && styles.chipActive]}
          >
            <View style={styles.chipContent}>
              <Ionicons
                name={option.icon}
                size={15}
                color={active ? '#FFF9EC' : colors.goldDeep}
              />
              <Text style={[styles.label, active && styles.labelActive]}>{option.label}</Text>
            </View>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: 10,
    paddingHorizontal: spacing.screenX,
    paddingVertical: 4,
  },
  chip: {
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.goldSoft,
    paddingHorizontal: 18,
    paddingVertical: 10,
    ...shadows.soft,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  labelActive: {
    color: '#FFF9EC',
  },
});
