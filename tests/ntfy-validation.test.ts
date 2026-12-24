import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  validateNtfyServerUrl,
  isPublicReachableUrl,
  validateNtfyTopic,
} from '@/src/lib/notifications/ntfyValidation';

describe('ntfyValidation', () => {
  const originalAllowPrivate = process.env.NTFY_ALLOW_PRIVATE_URLS;

  beforeEach(() => {
    delete process.env.NTFY_ALLOW_PRIVATE_URLS;
  });

  afterEach(() => {
    if (originalAllowPrivate === undefined) {
      delete process.env.NTFY_ALLOW_PRIVATE_URLS;
    } else {
      process.env.NTFY_ALLOW_PRIVATE_URLS = originalAllowPrivate;
    }
  });

  describe('validateNtfyServerUrl', () => {
    it('accepts https://ntfy.sh and strips trailing slashes', () => {
      expect(validateNtfyServerUrl('https://ntfy.sh')).toEqual({
        ok: true,
        url: 'https://ntfy.sh',
      });
      expect(validateNtfyServerUrl('https://ntfy.sh///')).toEqual({
        ok: true,
        url: 'https://ntfy.sh',
      });
      expect(validateNtfyServerUrl('  https://ntfy.example.com/prefix/  ')).toEqual({
        ok: true,
        url: 'https://ntfy.example.com/prefix',
      });
    });

    it('rejects private, loopback, link-local, metadata, non-HTTPS, and non-HTTP(S) URLs when allowPrivate=false', () => {
      const blocked = [
        'https://127.0.0.1',
        'https://127.0.0.1:8080',
        'https://[::1]',
        'https://[::1]:8080',
        'https://[::ffff:127.0.0.1]',
        'https://localhost',
        'https://localhost:8080',
        'https://sub.localhost',
        'https://169.254.169.254',
        'https://10.0.0.5',
        'https://172.16.0.1',
        'https://172.31.255.10',
        'https://192.168.1.5',
        'https://0.0.0.0',
        'https://[fc00::1]',
        'https://[fd12:3456::1]',
        'https://[fe80::1]',
        'https://metadata.google.internal',
        'https://ntfy.local',
        'file:///etc/passwd',
        'ftp://ntfy.sh',
        'http://ntfy.sh',
        '',
        '   ',
        'not-a-url',
      ];

      for (const candidate of blocked) {
        const res = validateNtfyServerUrl(candidate, false);
        expect(res.ok, `Expected "${candidate}" to be rejected`).toBe(false);
      }
    });

    it('allows LAN http://192.168.1.5:8080 when allowPrivate=true', () => {
      expect(validateNtfyServerUrl('http://192.168.1.5:8080', true)).toEqual({
        ok: true,
        url: 'http://192.168.1.5:8080',
      });
      expect(validateNtfyServerUrl('http://192.168.1.5:8080/', true)).toEqual({
        ok: true,
        url: 'http://192.168.1.5:8080',
      });
    });

    it('defaults allowPrivate from process.env.NTFY_ALLOW_PRIVATE_URLS', () => {
      process.env.NTFY_ALLOW_PRIVATE_URLS = 'true';
      expect(validateNtfyServerUrl('http://192.168.1.5:8080')).toEqual({
        ok: true,
        url: 'http://192.168.1.5:8080',
      });
      // Non-http(s) schemes are still rejected even when allowPrivate=true
      expect(validateNtfyServerUrl('file:///etc/passwd').ok).toBe(false);
    });
  });

  describe('isPublicReachableUrl', () => {
    it('returns true only for public HTTPS URLs', () => {
      expect(
        isPublicReachableUrl('https://sprout.example.com/api/notifications/card/tok123'),
      ).toBe(true);
    });

    it('returns false for HTTP, localhost, private IPs, and invalid URLs even if NTFY_ALLOW_PRIVATE_URLS=true', () => {
      process.env.NTFY_ALLOW_PRIVATE_URLS = 'true';

      expect(isPublicReachableUrl('http://sprout.example.com/card.png')).toBe(false);
      expect(isPublicReachableUrl('https://localhost:3000/card.png')).toBe(false);
      expect(isPublicReachableUrl('http://localhost:3000/card.png')).toBe(false);
      expect(isPublicReachableUrl('https://127.0.0.1/card.png')).toBe(false);
      expect(isPublicReachableUrl('https://192.168.1.5/card.png')).toBe(false);
      expect(isPublicReachableUrl('https://10.0.0.5/card.png')).toBe(false);
      expect(isPublicReachableUrl('https://[::1]/card.png')).toBe(false);
      expect(isPublicReachableUrl('')).toBe(false);
      expect(isPublicReachableUrl('not-a-url')).toBe(false);
    });
  });

  describe('validateNtfyTopic', () => {
    it('accepts valid topics and trims surrounding whitespace', () => {
      expect(validateNtfyTopic('sprout-track-alerts')).toEqual({
        ok: true,
        topic: 'sprout-track-alerts',
      });
      expect(validateNtfyTopic('  baby_1.reminders  ')).toEqual({
        ok: true,
        topic: 'baby_1.reminders',
      });
    });

    it('rejects empty topics or topics containing spaces or slashes', () => {
      const invalid = ['', '   ', 'my topic', 'foo/bar', '/leading', 'trailing/', 'a\\b', 'a?b=1', 'a#b'];
      for (const topic of invalid) {
        const res = validateNtfyTopic(topic);
        expect(res.ok, `Expected topic "${topic}" to be rejected`).toBe(false);
      }
    });
  });
});
