/**
 * 모임·대회 날짜와 시각 고르기 — 달력 한 장(지난 날은 못 고름)과 시·분 알약. 기기 날짜 선택기 없이 웹·iOS가 같다.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 6시 ~ 23시
const MINUTES = ['00', '10', '20', '30', '40', '50'];
/** 고를 수 있는 가장 먼 달 (오늘부터) */
const MONTHS_AHEAD = 12;

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

export function MonthCalendar({
  value,
  today,
  onChange,
}: {
  value: string | null;
  /** yyyy-mm-dd */
  today: string;
  onChange: (iso: string) => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [ty, tm] = today.split('-').map(Number);
  const start = value ?? today;
  const [cursor, setCursor] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 });
  const monthIndex = (cursor.y - ty) * 12 + (cursor.m - (tm - 1));
  const first = new Date(cursor.y, cursor.m, 1).getDay();
  const days = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const move = (delta: number) =>
    setCursor((c) => {
      const next = new Date(c.y, c.m + delta, 1);
      return { y: next.getFullYear(), m: next.getMonth() };
    });

  return (
    <View style={styles.cal}>
      <View style={styles.calHead}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="이전 달"
          disabled={monthIndex <= 0}
          onPress={() => move(-1)}
          style={[styles.nav, monthIndex <= 0 && styles.off]}
        >
          <View style={styles.flip}>
            <LineIcon name="chev" size={18} color={fColors.ink} />
          </View>
        </Pressable>
        <Text style={styles.calTitle} accessibilityRole="header">
          {cursor.y}년 {cursor.m + 1}월
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="다음 달"
          disabled={monthIndex >= MONTHS_AHEAD}
          onPress={() => move(1)}
          style={[styles.nav, monthIndex >= MONTHS_AHEAD && styles.off]}
        >
          <LineIcon name="chev" size={18} color={fColors.ink} />
        </Pressable>
      </View>
      <View style={styles.row}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={styles.weekday}>
            {w}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={styles.row}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (d === null) return <View key={`e${i}`} style={styles.cell} />;
            const iso = isoOf(cursor.y, cursor.m, d);
            const past = iso < today;
            const on = iso === value;
            return (
              <Pressable
                key={iso}
                accessibilityRole="button"
                accessibilityLabel={`${cursor.m + 1}월 ${d}일 ${WEEKDAYS[(first + d - 1) % 7]}요일`}
                accessibilityState={{ selected: on, disabled: past }}
                disabled={past}
                onPress={() => onChange(iso)}
                style={({ pressed }) => [styles.cell, on && styles.cellOn, pressed && !on && styles.cellPressed]}
              >
                <Text style={[styles.day, past && styles.dayPast, on && styles.dayOn, iso === today && !on && styles.dayToday]}>{d}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** 시각: "19:30" */
export function TimeChips({ value, onChange }: { value: string | null; onChange: (hhmm: string) => void }) {
  const styles = useFStyles(makeStyles);
  const hour = value ? Number(value.slice(0, 2)) : null;
  const minute = value ? value.slice(3, 5) : '00';
  return (
    <View style={styles.time}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hourRow} accessibilityLabel="시">
        {HOURS.map((h) => {
          const on = h === hour;
          return (
            <Pressable
              key={h}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시`}
              onPress={() => onChange(`${pad(h)}:${minute}`)}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{h}시</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.timeRow} accessibilityLabel="분">
        {MINUTES.map((m) => {
          const on = hour !== null && m === minute;
          return (
            <Pressable
              key={m}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: hour === null }}
              accessibilityLabel={`${Number(m)}분`}
              disabled={hour === null}
              onPress={() => hour !== null && onChange(`${pad(hour)}:${m}`)}
              style={[styles.chip, on && styles.chipOn, hour === null && styles.off]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{m}분</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const CELL = 44;
const CHIP_H = 36;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  cal: {
    padding: fSpace.sm,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  calHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: fSpace['2xs'],
  },
  calTitle: {
    ...fType.labelBold,
  },
  nav: {
    width: CELL,
    height: CELL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flip: {
    transform: [{ scaleX: -1 }],
  },
  off: {
    opacity: 0.35,
  },
  row: {
    flexDirection: 'row',
  },
  weekday: {
    ...fType.micro,
    flex: 1,
    textAlign: 'center',
    paddingVertical: fSpace['2xs'],
  },
  cell: {
    flex: 1,
    height: CELL,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: CELL / 2,
  },
  cellOn: {
    backgroundColor: fColors.solid,
  },
  cellPressed: {
    backgroundColor: fColors.track,
  },
  day: {
    ...fType.figure,
    fontSize: 15,
  },
  dayPast: {
    color: fColors.muted,
  },
  dayOn: {
    color: fColors.onSolid,
  },
  dayToday: {
    textDecorationLine: 'underline',
  },
  time: {
    gap: fSpace.xs,
  },
  hourRow: {
    flexDirection: 'row',
    gap: fSpace['2xs'],
  },
  timeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace['2xs'],
  },
  chip: {
    minHeight: CHIP_H,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
    justifyContent: 'center',
  },
  chipOn: {
    backgroundColor: fColors.solid,
    borderColor: fColors.ink,
  },
  chipText: {
    ...fType.label,
    color: fColors.ink,
  },
  chipTextOn: {
    color: fColors.onSolid,
    fontFamily: fFonts.bold,
  },
});
