import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const globalsCss = readFileSync(join(root, 'app/globals.css'), 'utf8');
const layoutTsx = readFileSync(join(root, 'app/layout.tsx'), 'utf8');

const REQUIRED_TOKENS = [
  '--color-canvas',
  '--color-surface',
  '--color-surface-muted',
  '--color-border',
  '--color-text',
  '--color-text-muted',
  '--color-primary',
  '--color-primary-soft',
  '--color-primary-fg',
  '--color-warn',
  '--color-warn-soft',
  '--color-danger',
  '--color-danger-soft',
];

describe('Calm Sage Tailwind v4 theme tokens', () => {
  it('defines class-based dark variant and all semantic @theme tokens in globals.css', () => {
    expect(globalsCss).toContain('@custom-variant dark (&:where(.dark, .dark *));');
    expect(globalsCss).toContain('@theme inline');
    for (const token of REQUIRED_TOKENS) {
      expect(globalsCss).toContain(token);
    }
  });

  it('defines Calm Sage day, 3 AM night, and red-shift palettes with fixed dark body selector', () => {
    expect(globalsCss).toContain('#F7F6F2');
    expect(globalsCss).toContain('#111715');
    expect(globalsCss).toContain('#1F6E66');
    expect(globalsCss).toContain('#5EB2A7');
    expect(globalsCss).toContain('#090606');
    expect(globalsCss).toContain('.nursery-red-shift');
    expect(globalsCss).toContain('html.dark body');
    expect(globalsCss).not.toContain('html.dark .body');
  });

  it('removes legacy indigo-purple-pink root gradient and updates themeColor', () => {
    expect(layoutTsx).not.toContain('from-indigo-100');
    expect(layoutTsx).not.toContain('via-purple-50');
    expect(layoutTsx).not.toContain('to-pink-50');
    expect(layoutTsx).toContain("themeColor: '#1F6E66'");
  });
});
