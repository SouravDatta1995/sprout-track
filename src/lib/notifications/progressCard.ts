import sharp from 'sharp';
import type { CardTokenPayload } from './actionToken';
import type { ReminderKind, ReminderState } from '@/src/lib/reminders/status';

const CARD_WIDTH = 640;
const CARD_HEIGHT = 200;
const TRACK_X = 32;
const TRACK_Y = 128;
const TRACK_WIDTH = 576;
const TRACK_HEIGHT = 12;

// Put DejaVu Sans first so Alpine's font-dejavu renders crisply via librsvg.
const FONT_STACK =
  "'DejaVu Sans', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function escapeXml(input: string): string {
  return input
    // Strip XML 1.0 illegal control characters so librsvg never throws.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(input: string, maxLength: number): string {
  const codePoints = Array.from(input);
  if (codePoints.length <= maxLength) return input;
  if (maxLength <= 1) return codePoints.slice(0, maxLength).join('');
  return `${codePoints.slice(0, maxLength - 1).join('')}…`;
}

function getStateTheme(state: ReminderState): {
  startColor: string;
  endColor: string;
  glowColor: string;
  pillBg: string;
  pillBorder: string;
  stateLabel: string;
} {
  switch (state) {
    case 'ok':
      return {
        startColor: '#14b8a6',
        endColor: '#5eead4',
        glowColor: '#14b8a6',
        pillBg: 'rgba(45,212,191,0.14)',
        pillBorder: 'rgba(45,212,191,0.35)',
        stateLabel: 'ON TRACK',
      };
    case 'approaching':
      return {
        startColor: '#f59e0b',
        endColor: '#fcd34d',
        glowColor: '#f59e0b',
        pillBg: 'rgba(251,191,36,0.14)',
        pillBorder: 'rgba(251,191,36,0.38)',
        stateLabel: 'COMING UP',
      };
    case 'due':
      return {
        startColor: '#f97316',
        endColor: '#fb7185',
        glowColor: '#fb7185',
        pillBg: 'rgba(251,113,133,0.16)',
        pillBorder: 'rgba(251,113,133,0.40)',
        stateLabel: 'DUE NOW',
      };
    case 'overdue':
      return {
        startColor: '#e11d48',
        endColor: '#fda4af',
        glowColor: '#e11d48',
        pillBg: 'rgba(244,63,94,0.18)',
        pillBorder: 'rgba(251,113,133,0.45)',
        stateLabel: 'OVERDUE',
      };
    case 'active':
      return {
        startColor: '#0ea5e9',
        endColor: '#5eead4',
        glowColor: '#38bdf8',
        pillBg: 'rgba(56,189,248,0.14)',
        pillBorder: 'rgba(56,189,248,0.38)',
        stateLabel: 'IN PROGRESS',
      };
    case 'none':
    default:
      return {
        startColor: '#64748b',
        endColor: '#94a3b8',
        glowColor: '#64748b',
        pillBg: 'rgba(148,163,184,0.14)',
        pillBorder: 'rgba(148,163,184,0.30)',
        stateLabel: 'NO DATA',
      };
  }
}

function getKindGlyph(kind: ReminderKind, color: string): string {
  switch (kind) {
    case 'feed':
      // Simple bottle icon
      return `<g transform="translate(46, 40)" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 2h6v3l2 3v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8l2-3V2z"/>
        <path d="M7 11h10"/>
        <path d="M9.5 15h3"/>
        <path d="M9.5 18.5h3"/>
      </g>`;
    case 'diaper':
      // Soft droplet/shield icon
      return `<g transform="translate(46, 40)" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2.5C12 2.5 5 10 5 14.8a7 7 0 0 0 14 0C19 10 12 2.5 12 2.5z"/>
        <path d="M9.5 15a2.8 2.8 0 0 0 2.5 2.5"/>
      </g>`;
    case 'medicine':
      // Clean capsule icon
      return `<g transform="translate(46, 40)" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M10.5 3.5a5 5 0 0 1 7.07 7.07l-7 7a5 5 0 1 1-7.07-7.07l7-7z"/>
        <path d="M7 10l7 7"/>
      </g>`;
    case 'pump':
    default:
      // Simple heart/drop pulse icon
      return `<g transform="translate(46, 40)" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9"/>
        <path d="M12 7v5l3 2"/>
      </g>`;
  }
}

function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return '—';
  const rounded = Math.round(minutes);
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

export async function renderProgressCardPng(
  snapshot: Omit<CardTokenPayload, 'action' | 'exp'>,
): Promise<Buffer> {
  const safeLabel = escapeXml(truncateText(String(snapshot.label ?? ''), 28));
  const safeSubtitle = escapeXml(truncateText(String(snapshot.subtitle ?? ''), 44));

  const safeProgress =
    typeof snapshot.progress === 'number' && Number.isFinite(snapshot.progress)
      ? Math.max(0, snapshot.progress)
      : 0;
  const pct = Math.round(safeProgress * 100);
  const clampedFillRatio = Math.min(1, safeProgress);
  const fillWidth = Math.round(clampedFillRatio * TRACK_WIDTH);

  const theme = getStateTheme(snapshot.state);
  const elapsedFormatted = formatDurationMinutes(snapshot.elapsedMinutes);
  const targetFormatted =
    typeof snapshot.targetMinutes === 'number' &&
    Number.isFinite(snapshot.targetMinutes) &&
    snapshot.targetMinutes > 0
      ? formatDurationMinutes(snapshot.targetMinutes)
      : null;

  const timingText = escapeXml(
    targetFormatted ? `${elapsedFormatted} of ${targetFormatted}` : elapsedFormatted,
  );
  const pctText = escapeXml(`${pct}%`);
  const safeStateLabel = escapeXml(theme.stateLabel);
  const iconGlyph = getKindGlyph(snapshot.kind, theme.endColor);

  const indicatorX = Math.max(TRACK_X + 6, Math.min(TRACK_X + TRACK_WIDTH - 6, TRACK_X + fillWidth));
  const progressFillSvg =
    fillWidth > 0
      ? `<rect x="${TRACK_X}" y="${TRACK_Y}" width="${Math.max(12, fillWidth)}" height="${TRACK_HEIGHT}" rx="6" fill="url(#bar-grad)" clip-path="url(#progress-track-clip)" />
         <circle cx="${indicatorX}" cy="${TRACK_Y + TRACK_HEIGHT / 2}" r="4" fill="#ffffff" opacity="0.92" />`
      : '';

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0d1526" />
      <stop offset="100%" stop-color="#141e33" />
    </linearGradient>
    <radialGradient id="ambient-glow" cx="88%" cy="15%" r="60%">
      <stop offset="0%" stop-color="${theme.glowColor}" stop-opacity="0.22" />
      <stop offset="100%" stop-color="${theme.glowColor}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="bar-grad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${theme.startColor}" />
      <stop offset="100%" stop-color="${theme.endColor}" />
    </linearGradient>
    <clipPath id="progress-track-clip">
      <rect x="${TRACK_X}" y="${TRACK_Y}" width="${TRACK_WIDTH}" height="${TRACK_HEIGHT}" rx="6" />
    </clipPath>
  </defs>

  <!-- Base card -->
  <rect x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="24" fill="url(#bg-grad)" />
  <rect x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="24" fill="url(#ambient-glow)" />
  <rect x="0.75" y="0.75" width="${CARD_WIDTH - 1.5}" height="${CARD_HEIGHT - 1.5}" rx="23.25" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1.5" />

  <!-- Icon badge -->
  <rect x="32" y="28" width="52" height="52" rx="16" fill="${theme.pillBg}" stroke="${theme.pillBorder}" stroke-width="1" />
  ${iconGlyph}

  <!-- Title & subtitle -->
  <text x="102" y="52" font-family="${FONT_STACK}" font-size="25" font-weight="700" fill="#f8fafc">${safeLabel}</text>
  <text x="102" y="76" font-family="${FONT_STACK}" font-size="14" font-weight="400" fill="#94a3b8">${safeSubtitle}</text>

  <!-- Percentage pill -->
  <rect x="520" y="34" width="88" height="36" rx="18" fill="${theme.pillBg}" stroke="${theme.pillBorder}" stroke-width="1" />
  <text x="564" y="58" font-family="${FONT_STACK}" font-size="16" font-weight="700" text-anchor="middle" fill="${theme.endColor}">${pctText}</text>

  <!-- Subtle divider spacing & modern progress track -->
  <rect x="${TRACK_X}" y="${TRACK_Y}" width="${TRACK_WIDTH}" height="${TRACK_HEIGHT}" rx="6" fill="rgba(255,255,255,0.09)" />
  ${progressFillSvg}

  <!-- Footer -->
  <text x="32" y="170" font-family="${FONT_STACK}" font-size="13" font-weight="600" fill="#cbd5e1">${timingText}</text>
  <text x="608" y="170" font-family="${FONT_STACK}" font-size="12" font-weight="700" letter-spacing="1.2" text-anchor="end" fill="${theme.endColor}">${safeStateLabel}</text>
</svg>`;

  return sharp(Buffer.from(svg, 'utf8')).png({ compressionLevel: 9 }).toBuffer();
}
