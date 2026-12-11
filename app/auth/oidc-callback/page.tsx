'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Image from 'next/image';

function OidcCallbackContent() {
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const completeLogin = async () => {
      try {
        const res = await fetch('/api/auth/refresh-token', {
          method: 'POST',
          credentials: 'include',
        });
        const data = await res.json();

        if (!res.ok || !data.success || !data.data?.token) {
          throw new Error(data.error || 'Failed to complete SSO login');
        }

        localStorage.setItem('authToken', data.data.token);
        localStorage.setItem('unlockTime', Date.now().toString());
        if (data.data.id && !data.data.isAccountAuth) {
          localStorage.setItem('caretakerId', data.data.id);
        }

        try {
          const [authLifeRes, idleTimeRes] = await Promise.all([
            fetch('/api/settings/auth-life'),
            fetch('/api/settings/idle-time'),
          ]);
          const authLifeData = await authLifeRes.json();
          const idleTimeData = await idleTimeRes.json();
          if (authLifeData.success) {
            localStorage.setItem('authLifeSeconds', authLifeData.data.toString());
          }
          if (idleTimeData.success) {
            localStorage.setItem('idleTimeSeconds', idleTimeData.data.toString());
          }
        } catch {
          // Non-fatal; session-timeout falls back to defaults
        }

        const rawNext = searchParams.get('next') || '/';
        const safeNext =
          rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';

        if (!cancelled) {
          window.location.href = safeNext;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'SSO authentication failed');
        }
      }
    };

    completeLogin();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white dark:bg-gray-950">
      <div className="w-full max-w-sm mx-auto p-6 text-center space-y-4">
        <div className="w-16 h-16 mx-auto flex items-center justify-center">
          <Image
            src="/sprout-128.png"
            alt="Sprout Logo"
            width={64}
            height={64}
            className="object-contain"
            priority
          />
        </div>
        {error ? (
          <div className="space-y-3">
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
            <a
              href="/family-select"
              className="inline-block text-sm font-medium text-teal-600 hover:underline"
            >
              Return to login
            </a>
          </div>
        ) : (
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Completing SSO sign-in...
          </p>
        )}
      </div>
    </div>
  );
}

export default function OidcCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white dark:bg-gray-950">
          <p className="text-sm text-gray-500">Completing SSO sign-in...</p>
        </div>
      }
    >
      <OidcCallbackContent />
    </Suspense>
  );
}
