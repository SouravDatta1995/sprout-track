import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

const LEGACY_PNGS = [
  'crib-128.png',
  'bottle-128.png',
  'diaper-128.png',
  'bath-128.png',
  'pump-128.png',
  'activity-128.png',
  'med-128.png',
  'vaccine-128.png',
  'food-256.png',
  'note-128.png',
  'milestone-128.png',
  'measurement-128.png',
  'default-128.png',
];

function collectFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectFiles(full, acc);
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      acc.push(full);
    }
  }
  return acc;
}

describe('no childish or mismatched legacy icons remain in app surfaces', () => {
  const files = [
    ...collectFiles(join(root, 'src/components')).filter(
      (f) => !f.includes(`${join('src', 'components', 'landing')}`)
    ),
    ...collectFiles(join(root, 'app/(app)')),
  ];

  it('removes all @lucide/lab and LampWallDown references from components and app/(app)', () => {
    const hits: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      if (content.includes('@lucide/lab') || content.includes('LampWallDown')) {
        hits.push(file.slice(root.length + 1));
      }
    }
    expect(hits).toEqual([]);
  });

  it('removes raster sticker PNGs from activity-tile and Timeline/utils.tsx', () => {
    const targets = [
      'src/components/ui/activity-tile/activity-tile.styles.ts',
      'src/components/ui/activity-tile/activity-tile-icon.tsx',
      'src/components/Timeline/utils.tsx',
    ];
    const hits: string[] = [];
    for (const rel of targets) {
      const content = readFileSync(join(root, rel), 'utf8');
      for (const png of LEGACY_PNGS) {
        if (content.includes(png)) hits.push(`${rel}: ${png}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('removes bouncy rotate-12 / scale-110 animations from activity-tile and dead emoji CSS from globals.css', () => {
    const tile = readFileSync(
      join(root, 'src/components/ui/activity-tile/index.tsx'),
      'utf8'
    );
    const globals = readFileSync(join(root, 'app/globals.css'), 'utf8');
    expect(tile).not.toContain('group-active:rotate-12');
    expect(tile).not.toContain('group-hover:scale-110');
    expect(globals).not.toContain('.poop-emoji');
    expect(globals).not.toContain('formulaRipple');
    expect(globals).not.toContain('.star.twinkle');
  });
});
