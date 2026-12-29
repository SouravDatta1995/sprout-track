import { NextRequest, NextResponse } from 'next/server';
import prisma from '../db';
import { ApiResponse } from '../types';
import { AuthResult, getAuthenticatedUser } from '../utils/auth';

export async function requireGamificationAdmin(
  req: NextRequest,
): Promise<{ ok: true; auth: AuthResult & { familyId: string } } | { ok: false; response: NextResponse<ApiResponse<null>> }> {
  const auth = await getAuthenticatedUser(req);
  if (!auth.authenticated || !auth.familyId) {
    return {
      ok: false,
      response: NextResponse.json<ApiResponse<null>>(
        { success: false, error: auth.error || 'Authentication required' },
        { status: 401 },
      ),
    };
  }

  let isSystemCaretaker = false;
  if (auth.caretakerId) {
    const ct = await prisma.caretaker.findFirst({
      where: { id: auth.caretakerId, loginId: '00', deletedAt: null },
      select: { id: true },
    });
    isSystemCaretaker = Boolean(ct);
  }

  const isAdmin =
    auth.caretakerRole === 'ADMIN' ||
    auth.isSysAdmin ||
    auth.isAccountAuth ||
    isSystemCaretaker;

  if (!isAdmin) {
    return {
      ok: false,
      response: NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Admin access required.' },
        { status: 403 },
      ),
    };
  }

  return { ok: true, auth: { ...auth, familyId: auth.familyId } };
}
