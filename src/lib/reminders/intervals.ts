const DIGITS_ONLY = /^\d+$/;

/**
 * Parse an interval string in `"DD:HH:MM"` or `"HH:MM"` format into total
 * minutes. Returns `null` when empty, malformed, out of range, or zero.
 */
export function parseIntervalMinutes(
  value: string | null | undefined,
): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const parts = trimmed.split(':');
  if (parts.some((part) => !DIGITS_ONLY.test(part))) return null;

  if (parts.length === 3) {
    const [days, hours, minutes] = parts.map(Number);
    if (hours > 23 || minutes > 59) return null;
    const total = days * 24 * 60 + hours * 60 + minutes;
    return total > 0 ? total : null;
  }

  if (parts.length === 2) {
    const [hours, minutes] = parts.map(Number);
    if (minutes > 59) return null;
    const total = hours * 60 + minutes;
    return total > 0 ? total : null;
  }

  return null;
}
