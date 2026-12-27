import React, { useState } from 'react';
import { Button } from '@/src/components/ui/button';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';
import { TimelineFilterKey, TimelineFilterProps } from './types';
import { toggleFilterSelection } from './filterUtils';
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

const TimelineFilter = ({
  selectedDate,
  activeFilters,
  onDateChange,
  onDateSelection,
  onFiltersChange,
  enableBreastMilkTracking = true,
}: TimelineFilterProps) => {
  const { t } = useLocalization();

  // State for popover open/close
  const [calendarOpen, setCalendarOpen] = useState(false);

  // Define filter types and their Calm Sage colored icons
  const filterOptions: ReadonlyArray<{ type: TimelineFilterKey; icon: React.ReactNode; label: string }> = [
    { type: 'sleep', icon: <ActivityIcon type="sleep" size="xs" container={false} />, label: t('Sleep') },
    { type: 'feed', icon: <ActivityIcon type="feed" size="xs" container={false} />, label: t('Feed') },
    { type: 'diaper', icon: <ActivityIcon type="diaper" size="xs" container={false} />, label: t('Diaper') },
    { type: 'bath', icon: <ActivityIcon type="bath" size="xs" container={false} />, label: t('Bath') },
    { type: 'note', icon: <ActivityIcon type="note" size="xs" container={false} />, label: t('Note') },
    { type: 'pump', icon: <ActivityIcon type="pump" size="xs" container={false} />, label: t('Pump') },
    ...(enableBreastMilkTracking
      ? [{
          type: 'breast-milk-adjustment' as const,
          icon: <ArrowUpDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--icon-pump)' }} aria-hidden="true" />,
          label: t('Milk Adjust'),
        }]
      : []),
    { type: 'milestone', icon: <ActivityIcon type="milestone" size="xs" container={false} />, label: t('Milestone') },
    { type: 'measurement', icon: <ActivityIcon type="measurement" size="xs" container={false} />, label: t('Measurement') },
    { type: 'medicine', icon: <ActivityIcon type="medicine" size="xs" container={false} />, label: t('Medicine') },
    { type: 'play', icon: <ActivityIcon type="play" size="xs" container={false} />, label: t('Activity') },
    { type: 'vaccine', icon: <ActivityIcon type="vaccine" size="xs" container={false} />, label: t('Vaccine') },
    { type: 'food', icon: <ActivityIcon type="food" size="xs" container={false} />, label: t('Food') },
    { type: 'photo', icon: <ActivityIcon type="photo" size="xs" container={false} />, label: t('Photo') },
  ];

  return (
    <div className="flex justify-between px-6 py-3 items-center text-sm font-medium">
      <div className="flex items-center">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onDateChange(-1)}
          className="h-7 w-7 text-white hover:bg-transparent hover:text-white/90 p-0 -ml-2"
          aria-label={t("Previous day")}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>

        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-sm font-medium text-white hover:bg-transparent hover:text-white/90"
            >
              {selectedDate.toLocaleDateString('en-US', {
                month: '2-digit',
                day: '2-digit',
                year: 'numeric'
              })}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="p-0 w-auto" align="start">
            <Calendar
              selected={selectedDate}
              onSelect={(date) => {
                if (date) {
                  date.setHours(0, 0, 0, 0);
                  onDateSelection(date);
                  setCalendarOpen(false);
                }
              }}
              initialFocus
            />
          </PopoverContent>
        </Popover>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => onDateChange(1)}
          className="h-7 w-7 text-white hover:bg-transparent hover:text-white/90 p-0"
          aria-label={t("Next day")}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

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
              <span>{option.label}</span>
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

export default TimelineFilter;
