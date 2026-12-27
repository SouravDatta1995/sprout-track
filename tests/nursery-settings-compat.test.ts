import { describe, expect, it } from 'vitest';
import {
  NURSERY_DEFAULTS,
  normalizeNurserySettings,
} from '@/src/utils/nursery/settings';

describe('NurserySettings v1 backwards compatibility and Calm Sage defaults', () => {
  it('defaults new setups to Calm Sage Low-Light preset with wakeWindow timer enabled', () => {
    expect(NURSERY_DEFAULTS.lightingPreset).toBe('sage');
    expect(NURSERY_DEFAULTS.timers.wakeWindow).toBe(true);
    expect(NURSERY_DEFAULTS.acts.play).toBe(false);
    expect(NURSERY_DEFAULTS.acts.bath).toBe(false);
  });

  it('normalizes legacy v1 JSON missing new keys without throwing and preserves saved custom scene choices', () => {
    const legacy = {
      v: 1,
      scene: 'starlit',
      layout: 'tiles',
      hue: 190,
      dim: 35,
      sat: 40,
      trans: 50,
      iconShape: 'circle',
      iconColor: '#a7f3d0',
      acts: { feed: true, pump: true, diaper: true, sleep: true },
      timers: { wake: true, feed: true, diaper: false, meds: true },
      sleep: { locations: ['Bassinet', 'Stroller'] },
    };

    const normalized = normalizeNurserySettings(legacy);
    expect(normalized.scene).toBe('starlit');
    expect(normalized.hue).toBe(190);
    expect(normalized.layout).toBe('tiles');
    expect(normalized.sleep.locations).toEqual(['Bassinet', 'Stroller']);
    // Saved custom scene stays 'custom' rather than overwriting user preference
    expect(normalized.lightingPreset).toBe('custom');
    expect(normalized.acts.play).toBe(false);
    expect(normalized.acts.bath).toBe(false);
    expect(normalized.timers.wakeWindow).toBe(true);
    expect(normalized.timers.diaper).toBe(false);
  });

  it('accepts redShift preset explicitly', () => {
    const normalized = normalizeNurserySettings({ lightingPreset: 'redShift' });
    expect(normalized.lightingPreset).toBe('redShift');
  });
});
