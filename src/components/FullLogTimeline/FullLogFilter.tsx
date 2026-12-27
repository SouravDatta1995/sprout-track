import React, { useState } from 'react';
import { Button } from '@/src/components/ui/button';
import {
  ArrowUpDown,
  ChevronDown,
} from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/src/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/src/components/ui/popover';
import { Calendar } from '@/src/components/ui/calendar';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { formatDateDisplay } from '@/src/utils/dateFormat';
import { toggleFilterSelection } from '@/src/components/Timeline/filterUtils';
import type { FullLogFilterKey, FullLogFilterProps } from './full-log-timeline.types';

/**
 * FullLogFilter Component
 *
 * Displays filter controls for the full log timeline, including:
 * - Date range selection
 * - Quick date range filters
 * - Multi-select activity type filtering with colored Calm Sage icons
 */
const FullLogFilter: React.FC<FullLogFilterProps> = ({
  activeFilters,
  onFiltersChange,
  startDate,
  endDate,
  onDateRangeChange,
  onQuickFilter,
  enableBreastMilkTracking = true,
}) => {
  const { t } = useLocalization();
  const { dateFormat } = useTimezone();

  // State for popover open/close
  const [calendarOpen, setCalendarOpen] = useState(false);

  // Define filter types and their Calm Sage colored icons
  const filterOptions: ReadonlyArray<{ type: FullLogFilterKey; icon: React.ReactNode; labelKey: string }> = [
    { type: 'sleep', icon: <ActivityIcon type="sleep" size="xs" container={false} />, labelKey: 'Sleep' },
    { type: 'feed', icon: <ActivityIcon type="feed" size="xs" container={false} />, labelKey: 'Feed' },
    { type: 'diaper', icon: <ActivityIcon type="diaper" size="xs" container={false} />, labelKey: 'Diaper' },
    { type: 'bath', icon: <ActivityIcon type="bath" size="xs" container={false} />, labelKey: 'Bath' },
    { type: 'note', icon: <ActivityIcon type="note" size="xs" container={false} />, labelKey: 'Note' },
    { type: 'pump', icon: <ActivityIcon type="pump" size="xs" container={false} />, labelKey: 'Pump' },
    ...(enableBreastMilkTracking
      ? [{
          type: 'breast-milk-adjustment' as const,
          icon: <ArrowUpDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--icon-pump)' }} aria-hidden="true" />,
          labelKey: 'Milk Adjust',
        }]
      : []),
    { type: 'milestone', icon: <ActivityIcon type="milestone" size="xs" container={false} />, labelKey: 'Milestone' },
    { type: 'measurement', icon: <ActivityIcon type="measurement" size="xs" container={false} />, labelKey: 'Measurement' },
    { type: 'medicine', icon: <ActivityIcon type="medicine" size="xs" container={false} />, labelKey: 'Medicine' },
    { type: 'play', icon: <ActivityIcon type="play" size="xs" container={false} />, labelKey: 'Activity' },
    { type: 'vaccine', icon: <ActivityIcon type="vaccine" size="xs" container={false} />, labelKey: 'Vaccine' },
    { type: 'food', icon: <ActivityIcon type="food" size="xs" container={false} />, labelKey: 'Food' },
    { type: 'photo', icon: <ActivityIcon type="photo" size="xs" container={false} />, labelKey: 'Photo' },
  ];

  // Format date range for display
  const formatDateRange = () => {
    return `${formatDateDisplay(startDate, dateFormat)} - ${formatDateDisplay(endDate, dateFormat)}`;
  };

  return (
    <div className="flex flex-wrap justify-between py-3 items-center text-sm font-medium">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:mb-0">
        {/* Date Range Selector */}
        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-sm font-medium text-white hover:bg-transparent hover:text-white/90"
            >
              {formatDateRange()}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="p-0 w-auto" align="start">
            <Calendar
              mode="range"
              rangeFrom={startDate}
              rangeTo={endDate}
              onRangeChange={(from, to) => {
                const newStartDate = from ? new Date(from) : null;
                if (newStartDate) newStartDate.setHours(0, 0, 0, 0);

                const newEndDate = to ? new Date(to) : null;
                if (newEndDate) newEndDate.setHours(23, 59, 59, 999);

                // Handle state update based on selection phase
                if (newStartDate && !newEndDate) {
                  // First click: 'to' is null. Pass newStartDate for both to satisfy type.
                  // The Calendar component internally knows 'to' is null for rendering.
                  onDateRangeChange(newStartDate, newStartDate);
                } else if (newStartDate && newEndDate) {
                  // Second click: Both dates are valid. Update parent state fully.
                  onDateRangeChange(newStartDate, newEndDate);

                  // Close the popover only when the range is complete (second click)
                  setTimeout(() => {
                    setCalendarOpen(false);
                  }, 500);
                } else if (!newStartDate && !newEndDate) {
                  // Range reset case (e.g., clicking same day twice)
                  onDateRangeChange(startDate, endDate);
                }
              }}
              initialFocus
            />
          </PopoverContent>
        </Popover>

        {/* Quick Filter Buttons */}
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onQuickFilter(2)}
            className="h-7 px-2 text-white hover:bg-transparent hover:text-white/90"
          >
            {t('2 Days')}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => onQuickFilter(7)}
            className="h-7 px-2 text-white hover:bg-transparent hover:text-white/90"
          >
            {t('7 Days')}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => onQuickFilter(30)}
            className="h-7 px-2 text-white hover:bg-transparent hover:text-white/90"
          >
            {t('30 Days')}
          </Button>
        </div>
      </div>

      {/* Filters Dropdown */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="flex items-center gap-1 h-7 text-sm font-medium text-white hover:bg-transparent hover:text-white/90 p-0"
          >
            {t('Filters')}
            {activeFilters.length > 0 && (
              <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-semibold leading-none tabular-nums">
                {activeFilters.length}
              </span>
            )}
            <ChevronDown className="h-4 w-4 ml-1" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52 max-h-80 overflow-y-auto">
          {filterOptions.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.type}
              checked={activeFilters.includes(option.type)}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() =>
                onFiltersChange(toggleFilterSelection(activeFilters, option.type))
              }
              className="flex items-center gap-2"
            >
              <span className="flex items-center justify-center w-5">{option.icon}</span>
              <span>{t(option.labelKey)}</span>
            </DropdownMenuCheckboxItem>
          ))}
          {activeFilters.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault();
                  onFiltersChange([]);
                }}
                className="justify-center text-xs font-medium"
              >
                {t('Clear filters')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default FullLogFilter;
