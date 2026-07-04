import { ColorRole } from '@/theme/colors';
import { StatKey } from '@/types';

/** 스탯 키 → 아이콘/색 역할 매핑 (Ionicons 이름) */
export const STAT_VISUALS: Record<StatKey, { icon: string; role: ColorRole }> = {
  health: { icon: 'heart', role: 'health' },
  intellect: { icon: 'book', role: 'mind' },
  emotion: { icon: 'moon', role: 'fatigue' },
  social: { icon: 'people', role: 'social' },
  will: { icon: 'shield-half', role: 'will' },
  recovery: { icon: 'leaf', role: 'recovery' },
  luck: { icon: 'sparkles', role: 'luck' },
  fatigue: { icon: 'cloudy-night', role: 'fatigue' },
};
