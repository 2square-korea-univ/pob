export type Feature = 'social' | 'party' | 'guardian';
export type Features = Readonly<Record<Feature, boolean>>;

export function readFeatures(value: unknown): Features {
  const flags = value && typeof value === 'object' ? value : {};
  return {
    social: 'social' in flags && flags.social === true,
    party: 'party' in flags && flags.party === true,
    guardian: 'guardian' in flags && flags.guardian === true,
  };
}
