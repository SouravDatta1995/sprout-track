import React from 'react';
import { Button } from '@/src/components/ui/button';
import { Baby as BabyIcon } from 'lucide-react';
import { FullLogActivityListProps } from './full-log-timeline.types';
import { cn } from '@/src/lib/utils';
import styles from './full-log-timeline.styles';
import { getActivityIcon, getActivityDescription } from '@/src/components/Timeline/utils';
import { useLocalization } from '@/src/context/localization';
import { EntryPointBadge } from '@/src/components/Gamification/EntryPointBadge';

/**
 * FullLogActivityList Component
 * 
 * Displays a list of activities with pagination controls
 */
const FullLogActivityList: React.FC<FullLogActivityListProps> = ({
  activities,
  totalCount,
  settings,
  isLoading,
  itemsPerPage,
  currentPage,
  totalPages,
  onActivitySelect,
  onPageChange,
  onItemsPerPageChange,
  entryScores,
}) => {
  const { t } = useLocalization();
  const effectiveTotal = totalCount ?? activities.length;
  const startItem = effectiveTotal === 0 ? 0 : itemsPerPage === 0 ? 1 : (currentPage - 1) * itemsPerPage + 1;
  const endItem = itemsPerPage === 0 ? effectiveTotal : Math.min(startItem + activities.length - 1, effectiveTotal);
  
  return (
    <>
      {/* Scrollable Content */}
      <div className={cn(styles.content, "full-log-timeline-content")}>
        <div className={cn(styles.activityList, "full-log-timeline-activity-list")}>
          {activities.length > 0 ? (
            activities.map((activity) => {
              const description = getActivityDescription(activity, settings, t);
              return (
                <button
                  type="button"
                  key={activity.id}
                  className={cn(styles.activityItem, "block w-full text-left", "full-log-timeline-activity-item")}
                  onClick={() => onActivitySelect(activity)}
                >
                  <div className={cn(styles.activityContent, "full-log-timeline-activity-content")}>
                    <div
                      className={cn(
                        "flex-shrink-0 mr-4 full-log-timeline-activity-icon",
                        'reason' in activity && 'amount' in activity && !('type' in activity) && !('leftAmount' in activity)
                          ? "flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-surface-muted"
                          : undefined
                      )}
                    >
                      {getActivityIcon(activity)}
                    </div>
                    <div className={cn(styles.activityDetails, "full-log-timeline-activity-details")}>
                      <div className="flex items-center gap-2 text-xs">
                        <span className={cn(styles.activityType, "full-log-timeline-activity-type")}>
                          {description.type}
                        </span>
                        <EntryPointBadge score={entryScores?.[activity.id]} />
                        <span className={cn(styles.activityInfo, "full-log-timeline-activity-info")}>
                          {description.details}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          ) : !isLoading && (
            <div className={cn(styles.emptyState, "full-log-timeline-empty-state")}>
              <div className={cn(styles.emptyStateContent, "full-log-timeline-empty-state-content")}>
                <div className={cn(styles.emptyStateIcon, "full-log-timeline-empty-state-icon")}>
                  <BabyIcon className={cn(styles.emptyStateIconInner, "full-log-timeline-empty-state-icon-inner")} aria-hidden="true" />
                </div>
                <h3 className={cn(styles.emptyStateTitle, "full-log-timeline-empty-state-title")}>
                  {t('No activities recorded')}
                </h3>
                <p className={cn(styles.emptyStateDescription, "full-log-timeline-empty-state-description")}>
                  {t('Activities will appear here once you start tracking')}
                </p>
              </div>
            </div>
          )}
          
          {/* Loading State */}
          {isLoading && activities.length === 0 && (
            <div className={cn(styles.emptyState, "full-log-timeline-loading-container")}>
              <div className={cn(styles.emptyStateContent, "full-log-timeline-loading-content")}>
                <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-blue-100 flex items-center justify-center">
                  <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full"></div>
                </div>
                <h3 className={cn(styles.emptyStateTitle, "full-log-timeline-loading-text")}>
                  {t('Loading activities...')}
                </h3>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Pagination Controls */}
      {effectiveTotal > 0 && (
        <div className={cn(styles.paginationContainer, "flex-wrap gap-2 full-log-timeline-pagination-container")}>
          <div className="flex items-center gap-3">
            <select
              className={cn(styles.paginationSelect, "full-log-timeline-pagination-select")}
              value={itemsPerPage}
              onChange={(e) => onItemsPerPageChange(Number(e.target.value))}
            >
              <option value="5">{t('5 per page')}</option>
              <option value="10">{t('10 per page')}</option>
              <option value="20">{t('20 per page')}</option>
              <option value="50">{t('50 per page')}</option>
              <option value="100">100</option>
              <option value="0">{t('All')}</option>
            </select>
            <span className={cn("text-xs text-text-muted tabular-nums", "full-log-timeline-pagination-text")}>
              {t('Showing')} {startItem}–{endItem} {t('of')} {effectiveTotal}
            </span>
          </div>
          
          {itemsPerPage !== 0 && totalPages > 1 && (
            <div className={cn(styles.paginationControls, "full-log-timeline-pagination-controls")}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                disabled={currentPage === 1}
              >
                {'<'}
              </Button>
              <span className={cn(styles.paginationText, "full-log-timeline-pagination-text")}>
                {t('Page')} {currentPage} {t('of')} {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
                disabled={currentPage === totalPages}
              >
                {'>'}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
};

export default FullLogActivityList;
