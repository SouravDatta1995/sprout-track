'use client';

import { Suspense } from 'react';
import { useLocalization } from '@/src/context/localization';
import Reports from '@/src/components/Reports';

function ReportsPageContent() {
  return <Reports />;
}

export default function ReportsPage() {
  const { t } = useLocalization();
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen bg-canvas text-text-muted">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
            <p>{t('Loading reports...')}</p>
          </div>
        </div>
      }
    >
      <ReportsPageContent />
    </Suspense>
  );
}
