import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { renderProgressCardPng } from '@/src/lib/notifications/progressCard';

describe('renderProgressCardPng', () => {
  it('renders a valid 640x200 PNG buffer with PNG magic bytes', async () => {
    const buf = await renderProgressCardPng({
      label: 'Feed',
      kind: 'feed',
      elapsedMinutes: 150,
      targetMinutes: 180,
      progress: 150 / 180,
      state: 'approaching',
      subtitle: '2h 30m since last feed (target 3h)',
    });

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf[0]).toBe(0x89);
    expect(buf[1]).toBe(0x50);
    expect(buf[2]).toBe(0x4e);
    expect(buf[3]).toBe(0x47);

    const metadata = await sharp(buf).metadata();
    expect(metadata.format).toBe('png');
    expect(metadata.width).toBe(640);
    expect(metadata.height).toBe(200);
  });

  it('escapes XML characters and truncates 60+ char labels without throwing', async () => {
    const hostileLabel = '<script>&"Ibuprofen ' + 'x'.repeat(60);
    const hostileSubtitle = '<img src=x onerror="alert(1)"> & ' + 'y'.repeat(60);

    const buf = await renderProgressCardPng({
      label: hostileLabel,
      kind: 'medicine',
      elapsedMinutes: 240,
      targetMinutes: 180,
      progress: 240 / 180,
      state: 'overdue',
      subtitle: hostileSubtitle,
    });

    expect(buf[0]).toBe(0x89);
    expect(buf[1]).toBe(0x50);
    expect(buf[2]).toBe(0x4e);
    expect(buf[3]).toBe(0x47);

    const metadata = await sharp(buf).metadata();
    expect(metadata.width).toBe(640);
    expect(metadata.height).toBe(200);
  });

  it.each(['ok', 'approaching', 'due', 'overdue', 'active', 'none'] as const)(
    'renders state "%s" cleanly at 640x200',
    async (state) => {
      const buf = await renderProgressCardPng({
        label: 'Diaper',
        kind: 'diaper',
        elapsedMinutes: 120,
        targetMinutes: 120,
        progress: state === 'none' ? 0 : 1,
        state,
        subtitle: 'Updated just now',
      });

      const metadata = await sharp(buf).metadata();
      expect(metadata.width).toBe(640);
      expect(metadata.height).toBe(200);
    },
  );
});
