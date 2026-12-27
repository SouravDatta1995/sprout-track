'use client';

import React, { useState, useCallback, useEffect } from 'react';
import { useBaby } from '../../../context/baby';
import { useTimezone } from '../../../context/timezone';
import { useFamily } from '@/src/context/family';
import { useLocalization } from '@/src/context/localization';
import { useParams } from 'next/navigation';
import FullLogTimeline from '@/src/components/FullLogTimeline';
import { NoBabySelected } from '@/src/components/ui/no-baby-selected';
import { Baby as BabyIcon } from 'lucide-react';

function FullLogPage() {
  const { selectedBaby, accountStatus, isAccountAuth, isCheckingAccountStatus } = useBaby();
  const { userTimezone } = useTimezone();
  const { family } = useFamily();
  const { t } = useLocalization();
  const params = useParams();
  const familySlug = params?.slug as string;
  
  const [activities, setActivities] = useState([]);
  const [startDate, setStartDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() - 7); // Default to last 7 days
    return date;
  });
  const [endDate, setEndDate] = useState(() => new Date());
  const [isLoading, setIsLoading] = useState(false);

  const refreshActivities = useCallback(async () => {
    if (!selectedBaby?.id) return;

    setIsLoading(true);
    try {
      // Set start date to beginning of day (00:00:00) and end date to end of day (23:59:59)
      const adjustedStartDate = new Date(startDate);
      adjustedStartDate.setHours(0, 0, 0, 0);
      
      const adjustedEndDate = new Date(endDate);
      adjustedEndDate.setHours(23, 59, 59, 999);

      // Build the URL with query parameters
      let url = `/api/timeline?babyId=${selectedBaby.id}&startDate=${adjustedStartDate.toISOString()}&endDate=${adjustedEndDate.toISOString()}&timezone=${encodeURIComponent(userTimezone)}`;
      
      // Add family ID if available
      if (family?.id) {
        url += `&familyId=${family.id}`;
      }

      const authToken = localStorage.getItem('authToken');
      const response = await fetch(url, {
        headers: authToken ? {
          'Authorization': `Bearer ${authToken}`
        } : {}
      });
      const data = await response.json();
      if (data.success) {
        setActivities(data.data);
      }
    } catch (error) {
      console.error('Error fetching activities:', error);
    } finally {
      setIsLoading(false);
    }
  }, [selectedBaby?.id, startDate, endDate, userTimezone, family]);

  // Initial load
  React.useEffect(() => {
    refreshActivities();
  }, [refreshActivities]);

  const handleDateRangeChange = (newStartDate: Date, newEndDate: Date) => {
    setStartDate(newStartDate);
    setEndDate(newEndDate);
  };

  // Update unlock timer on any activity
  const updateUnlockTimer = () => {
    const unlockTime = localStorage.getItem('unlockTime');
    if (unlockTime) {
      localStorage.setItem('unlockTime', Date.now().toString());
    }
  };

  // Add activity tracking
  useEffect(() => {
    // Add listeners for user activity
    window.addEventListener('click', updateUnlockTimer);
    window.addEventListener('keydown', updateUnlockTimer);
    window.addEventListener('mousemove', updateUnlockTimer);
    window.addEventListener('touchstart', updateUnlockTimer);

    return () => {
      // Clean up event listeners
      window.removeEventListener('click', updateUnlockTimer);
      window.removeEventListener('keydown', updateUnlockTimer);
      window.removeEventListener('mousemove', updateUnlockTimer);
      window.removeEventListener('touchstart', updateUnlockTimer);
    };
  }, []);

  return (
    <div className="h-full relative isolate">
      {selectedBaby ? (
        <div className="relative z-0">
          <FullLogTimeline
            activities={activities}
            onActivityDeleted={refreshActivities}
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={handleDateRangeChange}
            babyId={selectedBaby?.id}
            isLoading={isLoading}
          />
        </div>
      ) : (
        <div className="h-full">
          {isCheckingAccountStatus ? (
            <div className="flex flex-col items-center justify-center h-[calc(100vh-192px)] text-center bg-surface border-t border-border">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-primary-soft flex items-center justify-center animate-pulse">
                <BabyIcon className="h-8 w-8 text-primary" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-medium text-text mb-1">{t('Loading')}...</h3>
              <p className="text-sm text-text-muted">
                {t('Checking your account status')}
              </p>
            </div>
          ) : isAccountAuth && accountStatus && !accountStatus.hasFamily ? (
            <div className="flex flex-col items-center justify-center h-[calc(100vh-192px)] text-center bg-surface border-t border-border">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-primary-soft flex items-center justify-center">
                <BabyIcon className="h-8 w-8 text-primary" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-medium text-text mb-1">{t('Family Setup Required')}</h3>
              <p className="text-sm text-text-muted mb-4">
                {t('Welcome')} {accountStatus.firstName}! {t('You need to set up your family before you can view activity logs.')}
              </p>
              <button
                onClick={() => window.location.href = '/account/family-setup'}
                className="inline-flex min-h-[44px] items-center px-4 py-2 border border-transparent text-sm font-medium rounded-xl text-primary-fg bg-primary hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary"
              >
                {t('Set up your family')}
              </button>
            </div>
          ) : isAccountAuth && accountStatus && !accountStatus.verified ? (
            <div className="flex flex-col items-center justify-center h-[calc(100vh-192px)] text-center bg-surface border-t border-border">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-warn-soft flex items-center justify-center">
                <BabyIcon className="h-8 w-8 text-warn" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-medium text-text mb-1">{t('Email Verification Required')}</h3>
              <p className="text-sm text-text-muted mb-4">
                {t('Welcome')} {accountStatus.firstName}! {t('Please verify your email address to continue.')}
              </p>
              <p className="text-xs text-text-muted">
                {t('Check your inbox for a verification link, or click your account button to resend the email.')}
              </p>
            </div>
          ) : (
            <NoBabySelected 
              title={t('Start Logging')}
              description={t('Choose a baby to view their full activity log.')}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default FullLogPage;
