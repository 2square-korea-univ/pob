import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';
import { WorldArea } from '@/types';

const AREA_ICONS: Record<WorldArea['theme'], keyof typeof MaterialCommunityIcons.glyphMap> = {
  castle: 'castle',
  mountain: 'image-filter-hdr',
  forest: 'pine-tree',
  sea: 'waves',
};

const AREA_TINTS: Record<WorldArea['theme'], string> = {
  castle: '#8E9BC9',
  mountain: '#7FA4C4',
  forest: '#67A886',
  sea: '#7FB6D9',
};

/** "나의 월드" — 점선 길로 이어진 지역 노드들 */
export function WorldMapPreviewCard({ areas }: { areas: WorldArea[] }) {
  const totalProgress = Math.round(
    areas.reduce((sum, a) => sum + a.progress, 0) / Math.max(areas.length, 1),
  );

  return (
    <LinearGradient
      colors={[colors.primarySoft, '#E6E0F8']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.card}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="location" size={15} color={colors.primary} />
          <Text style={styles.title}>나의 월드</Text>
        </View>
        <Text style={styles.total}>
          탐험 진행도 <Text style={styles.totalValue}>{totalProgress}%</Text>
        </Text>
      </View>

      <View style={styles.mapRow}>
        {areas.map((area, index) => (
          <React.Fragment key={area.id}>
            {index > 0 ? <View style={styles.path} /> : null}
            <View style={styles.node}>
              <View
                style={[
                  styles.nodeCircle,
                  { backgroundColor: area.locked ? '#CFCBE2' : AREA_TINTS[area.theme] },
                ]}
              >
                {area.locked ? (
                  <Ionicons name="lock-closed" size={17} color="#8B87A8" />
                ) : (
                  <MaterialCommunityIcons
                    name={AREA_ICONS[area.theme]}
                    size={24}
                    color="rgba(255,255,255,0.95)"
                  />
                )}
                {!area.locked && area.progress >= 100 ? (
                  <View style={styles.completeBadge}>
                    <Ionicons name="checkmark" size={9} color="#fff" />
                  </View>
                ) : null}
              </View>
              <Text style={styles.nodeName} numberOfLines={1}>
                {area.locked ? '???' : area.name}
              </Text>
              <Text style={[styles.nodeProgress, area.locked && { color: colors.textFaint }]}>
                {area.locked ? '잠김' : `${area.progress}%`}
              </Text>
            </View>
          </React.Fragment>
        ))}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderLavender,
    padding: 16,
    gap: 16,
    ...shadows.soft,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 16,
    fontWeight: '900',
    color: colors.indigo,
  },
  total: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  totalValue: {
    color: colors.primary,
    fontWeight: '900',
  },
  mapRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  path: {
    flex: 1,
    height: 2,
    marginTop: 26,
    marginHorizontal: 2,
    borderRadius: 1,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    borderStyle: 'dashed',
  },
  node: {
    alignItems: 'center',
    width: 68,
    gap: 4,
  },
  nodeCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: colors.card,
    ...shadows.soft,
  },
  completeBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.success,
    borderWidth: 1.5,
    borderColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeName: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 2,
  },
  nodeProgress: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.primary,
  },
});
