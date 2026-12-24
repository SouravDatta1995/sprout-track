import { describe, it, expect } from 'vitest';
import { canonicalOwnerKey, resolvePreferenceOwner } from '@/src/lib/notifications/preferenceOwner';

describe('resolvePreferenceOwner', () => {
  it('prefers the subscription when present, even if the preference has its own (stale) owner columns', () => {
    // The subscription is live; the preference's own columns are a
    // write-time snapshot. POST /api/notifications/subscribe re-stamps
    // ownership on an existing endpoint (shared tablet, PIN switch), so a
    // preference row can go stale while the subscription stays current.
    // Subscription must win for a web row to keep byte-identical behavior.
    const owner = resolvePreferenceOwner({
      caretakerId: 'stale-caretaker',
      accountId: 'stale-account',
      familyId: 'stale-fam',
      subscription: { caretakerId: 'care1', accountId: null, familyId: 'fam1' },
    });
    expect(owner).toEqual({ caretakerId: 'care1', accountId: null, familyId: 'fam1' });
  });

  it('prefers the subscription over ntfyEndpoint if both are somehow present', () => {
    const owner = resolvePreferenceOwner({
      caretakerId: 'pref-care',
      accountId: null,
      familyId: 'pref-fam',
      subscription: { caretakerId: 'sub-care', accountId: null, familyId: 'sub-fam' },
      ntfyEndpoint: { caretakerId: 'ntfy-care', accountId: null, familyId: 'ntfy-fam' },
    });
    expect(owner).toEqual({ caretakerId: 'sub-care', accountId: null, familyId: 'sub-fam' });
  });

  it('resolves from ntfyEndpoint right after subscription when subscription is absent', () => {
    const owner = resolvePreferenceOwner({
      caretakerId: 'stale-care',
      accountId: 'stale-acct',
      familyId: 'stale-fam',
      subscription: null,
      ntfyEndpoint: { caretakerId: null, accountId: 'acct1', familyId: 'fam1' },
    });
    expect(owner).toEqual({ caretakerId: null, accountId: 'acct1', familyId: 'fam1' });
  });

  it('falls back to the preference row\'s own owner columns when there is no subscription (native path)', () => {
    const owner = resolvePreferenceOwner({
      caretakerId: 'care1',
      accountId: null,
      familyId: 'fam1',
      subscription: null,
    });
    expect(owner).toEqual({ caretakerId: 'care1', accountId: null, familyId: 'fam1' });
  });

  it('resolves to all-null when there is neither a subscription nor a direct owner', () => {
    const owner = resolvePreferenceOwner({});
    expect(owner).toEqual({ caretakerId: null, accountId: null, familyId: null });
  });

  it('handles the no-subscription (native) case with subscription undefined entirely', () => {
    const owner = resolvePreferenceOwner({ caretakerId: null, accountId: 'acct9', familyId: 'fam9' });
    expect(owner).toEqual({ caretakerId: null, accountId: 'acct9', familyId: 'fam9' });
  });

  it('treats a present-but-empty subscription owner as null rather than falling through to the preference columns', () => {
    // A live subscription with no owner (shouldn't normally happen, but
    // defensive: presence of `subscription` alone determines which source
    // is used) still wins over the preference's own columns.
    const owner = resolvePreferenceOwner({
      caretakerId: 'care1',
      accountId: null,
      familyId: 'fam1',
      subscription: { caretakerId: null, accountId: null, familyId: null },
    });
    expect(owner).toEqual({ caretakerId: null, accountId: null, familyId: null });
  });
});

describe('canonicalOwnerKey', () => {
  it('returns account:<id> when accountId is present and caretakerId is null', () => {
    expect(canonicalOwnerKey({ accountId: 'acc1', caretakerId: null, familyId: 'f1' })).toBe('account:acc1');
  });

  it('returns caretaker:<id> when accountId is null and caretakerId is present', () => {
    expect(canonicalOwnerKey({ accountId: null, caretakerId: 'ct1', familyId: 'f1' })).toBe('caretaker:ct1');
  });

  it('pins account:<id> when both accountId and caretakerId are present', () => {
    expect(canonicalOwnerKey({ accountId: 'acc1', caretakerId: 'ct1', familyId: 'f1' })).toBe('account:acc1');
  });

  it('returns null when both accountId and caretakerId are null', () => {
    expect(canonicalOwnerKey({ accountId: null, caretakerId: null, familyId: 'f1' })).toBeNull();
  });
});

