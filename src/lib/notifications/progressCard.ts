import sharp from 'sharp';
import type { CardTokenPayload } from './actionToken';
import type { ReminderState } from '@/src/lib/reminders/status';

const CARD_WIDTH = 640;
const CARD_HEIGHT = 200;
const TRACK_X = 32;
const TRACK_Y = 130;
const TRACK_WIDTH = 576;
const TRACK_HEIGHT = 16;

const FONT_STACK =
  "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(input: string, maxLength: number): string {
  if (input.length <= maxLength) return input;
  if (maxLength <= 1) return input.slice(0, maxLength);
  return `${input.slice(0, maxLength - 1)}…`;
}

function getStateColors(state: ReminderState): {
  accent: string;
  badgeBg: string;
  stateLabel: string;
} {
  switch (state) {
    case 'ok':
      return { accent: '#2dd4bf', badgeBg: '#134e4a', stateLabel: 'ON TRACK' };
    case 'approaching':
      return { accent: '#fbbf24', badgeBg: '#451a03', stateLabel: 'APPROACHING' };
    case 'due':
      return { accent: '#fb7185', badgeBg: '#4c0519', stateLabel: 'DUE' };
    case 'overdue':
      return { accent: '#fb7185', badgeBg: '#4c0519', stateLabel: 'OVERDUE' };
    case 'active':
      return { accent: '#2dd4bf', badgeBg: '#134e4a', stateLabel: 'ACTIVE' };
    case 'none':
    default:
      return { accent: '#94a3b8', badgeBg: '#1e293b', stateLabel: 'NO DATA' };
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
  const safeLabel = escapeXml(truncateText(String(snapshot.label ?? ''), 32));
  const safeSubtitle = escapeXml(truncateText(String(snapshot.subtitle ?? ''), 48));
  const safeKind = escapeXml(String(snapshot.kind ?? '').toUpperCase());

  const safeProgress =
    typeof snapshot.progress === 'number' && Number.isFinite(snapshot.progress)
      ? Math.max(0, snapshot.progress)
      : 0;
  const pct = Math.round(safeProgress * 100);
  const clampedFillRatio = Math.min(1, safeProgress);
  const fillWidth = Math.round(clampedFillRatio * TRACK_WIDTH);

  const { accent, badgeBg, stateLabel } = getStateColors(snapshot.state);

  const elapsedFormatted = formatDurationMinutes(snapshot.elapsedMinutes);
  const targetFormatted =
    typeof snapshot.targetMinutes === 'number' &&
    Number.isFinite(snapshot.targetMinutes) &&
    snapshot.targetMinutes > 0
      ? formatDurationMinutes(snapshot.targetMinutes)
      : null;

  const timingText = escapeXml(
    targetFormatted ? `${elapsedFormatted} / ${targetFormatted}` : elapsedFormatted,
  );
  const pctText = escapeXml(`${pct}%`);
  const safeStateLabel = escapeXml(stateLabel);

  const progressFillSvg =
    fillWidth > 0
      ? `<rect x="${TRACK_X}" y="${TRACK_Y}" width="${fillWidth}" height="${TRACK_HEIGHT}" rx="8" fill="${accent}" clip-path="url(#progress-track-clip)" />`
      : '';

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="progress-track-clip">
      <rect x="${TRACK_X}" y="${TRACK_Y}" width="${TRACK_WIDTH}" height="${TRACK_HEIGHT}" rx="8" />
    </clipPath>
  </defs>
  <rect x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="20" fill="#0f172a" />
  <rect x="1" y="1" width="${CARD_WIDTH - 2}" height="${CARD_HEIGHT - 2}" rx="19" fill="none" stroke="#1e293b" stroke-width="2" />

  <text x="32" y="38" font-family="${FONT_STACK}" font-size="12" font-weight="700" letter-spacing="1.2" fill="#94a3b8">${safeKind}</text>

  <rect x="512" y="24" width="96" height="34" rx="17" fill="${badgeBg}" />
  <text x="560" y="46" font-family="${FONT_STACK}" font-size="15" font-weight="700" text-anchor="middle" fill="${accent}">${pctText}</text>

  <text x="32" y="74" font-family="${FONT_STACK}" font-size="26" font-weight="700" fill="#f8fafc">${safeLabel}</text>
  <text x="32" y="104" font-family="${FONT_STACK}" font-size="15" font-weight="400" fill="#94a3b8">${safeSubtitle}</text>

  <rect x="${TRACK_X}" y="${TRACK_Y}" width="${TRACK_WIDTH}" height="${TRACK_HEIGHT}" rx="8" fill="#1e293b" />
  ${progressFillSvg}

  <text x="32" y="176" font-family="${FONT_STACK}" font-size="14" font-weight="500" fill="#cbd5e1">${timingText}</text>
  <text x="608" y="176" font-family="${FONT_STACK}" font-size="13" font-weight="700" letter-spacing="0.8" text-anchor="end" fill="${accent}">${safeStateLabel}</text>
</svg>`;

  return sharp(Buffer.from(svg, 'utf8')).png().toBuffer();
}
