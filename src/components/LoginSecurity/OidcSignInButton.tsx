'use client';

import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '@/src/components/ui/button';

interface OidcSignInButtonProps {
  familySlug?: string;
}

export default function OidcSignInButton({ familySlug }: OidcSignInButtonProps) {
  const [oidcConfig, setOidcConfig] = useState<{ enabled: boolean; displayName: string } | null>(null);
  const [oidcError, setOidcError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const err = params.get('oidcError');
      if (err) {
        setOidcError(err);
      }
    }

    fetch('/api/auth/oidc/config')
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data.success && data.data?.enabled) {
          setOidcConfig(data.data);
        }
      })
      .catch(() => {
        // Ignore if OIDC endpoint is unavailable
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!oidcConfig?.enabled && !oidcError) {
    return null;
  }

  const handleOidcLogin = () => {
    const url = familySlug
      ? `/api/auth/oidc/login?familySlug=${encodeURIComponent(familySlug)}`
      : '/api/auth/oidc/login';
    window.location.href = url;
  };

  return (
    <div className="w-full max-w-[320px] space-y-2">
      {oidcError && (
        <div className="p-2.5 text-xs text-red-600 bg-red-50 border border-red-200 rounded-md text-center">
          {oidcError}
        </div>
      )}
      {oidcConfig?.enabled && (
        <Button
          type="button"
          variant="outline"
          onClick={handleOidcLogin}
          className="w-full h-11 text-sm font-medium border-teal-600/40 text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:border-teal-400/40 dark:hover:bg-teal-950/40"
        >
          <span className="flex items-center justify-center gap-2">
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Sign in with {oidcConfig.displayName}</span>
          </span>
        </Button>
      )}
    </div>
  );
}
