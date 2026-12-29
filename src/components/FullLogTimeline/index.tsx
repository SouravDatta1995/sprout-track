import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Settings } from '@prisma/client';
import { CardHeader } from '@/src/components/ui/card';
import SleepForm from '@/src/components/forms/SleepForm';
import FeedForm from '@/src/components/forms/FeedForm';
import DiaperForm from '@/src/components/forms/DiaperForm';
import NoteForm from '@/src/components/forms/NoteForm';
import BathForm from '@/src/components/forms/BathForm';
import PumpForm from '@/src/components/forms/PumpForm';
import MilestoneForm from '@/src/components/forms/MilestoneForm';
import MeasurementForm from '@/src/components/forms/MeasurementForm';
import GiveMedicineForm from '@/src/components/forms/GiveMedicineForm';
import ActivityForm from '@/src/components/forms/ActivityForm';
import VaccineForm from '@/src/components/forms/VaccineForm';
import FoodForm from '@/src/components/forms/FoodForm';
import PhotoForm from '@/src/components/forms/PhotoForm';
import { ActivityType, FullLogFilterKey, FullLogTimelineProps } from './full-log-timeline.types';
import FullLogFilter from './FullLogFilter';
import FullLogSearchBar from './FullLogSearchBar';
import FullLogActivityList from './FullLogActivityList';
import FullLogActivityDetails from './FullLogActivityDetails';
import FullLogExportButton from './FullLogExportButton';
import { getActivityEndpoint, getActivityTime } from '@/src/components/Timeline/utils';
import { isBreastMilkAdjustmentActivity, matchesAnyFilter } from '@/src/components/Timeline/filterUtils';
import { isFoodLogActivity } from '@/src/utils/foodLogUtils';
import { PumpLogResponse, MedicineLogResponse, BreastMilkAdjustmentResponse, PlayLogResponse, VaccineLogResponse, FoodLogResponse } from '@/app/api/types';
import { cn } from '@/src/lib/utils';
import styles from './full-log-timeline.styles';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { useEntryScores } from '@/src/hooks/useEntryScores';
import './full-log-timeline.css';

/**
 * FullLogTimeline Component
 * 
 * A comprehensive timeline view that displays activities over a date range
 * with filtering and pagination capabilities.
 */
const FullLogTimeline: React.FC<FullLogTimelineProps> = ({
  activities,
  onActivityDeleted,
  startDate,
  endDate,
  onDateRangeChange,
  babyId,
  isLoading: propIsLoading,
}) => {
  const { t } = useLocalization();
  const { userTimezone } = useTimezone();
  const entryScores = useEntryScores(startDate, endDate, activities.length, userTimezone);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<ActivityType | null>(null);
  const [activeFilters, setActiveFilters] = useState<FullLogFilterKey[]>([]);
  const [editModalType, setEditModalType] = useState<'sleep' | 'feed' | 'diaper' | 'note' | 'bath' | 'pump' | 'breast-milk-adjustment' | 'milestone' | 'measurement' | 'medicine' | 'play' | 'vaccine' | 'food' | 'photo' | null>(null);
  const [itemsPerPage, setItemsPerPage] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Fetch settings on component mount
  useEffect(() => {
    const fetchSettings = async () => {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch('/api/settings', {
        headers: {
          'Authorization': authToken ? `Bearer ${authToken}` : '',
        },
      });
      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          setSettings(data.data);
        }
      }
    };
    fetchSettings();
  }, []);

  // Handle quick filter for date ranges
  const handleQuickFilter = (days: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    setCurrentPage(1); // Reset to first page
    onDateRangeChange(start, end);
  };

  // Search function to check if activity matches search query
  const matchesSearch = useCallback((activity: ActivityType, query: string): boolean => {
    if (!query) return true;
    
    const searchLower = query.toLowerCase();
    
    // Check common fields
    if (activity.babyId && activity.babyId.toLowerCase().includes(searchLower)) return true;
    if (activity.caretakerName && activity.caretakerName.toLowerCase().includes(searchLower)) return true;
    
    // Type guards for different activity types
    const isSleepActivity = (act: any): act is { 
      duration: number; 
      type?: string; 
      location?: string; 
      quality?: string;
      notes?: string;
    } => {
      return 'duration' in act;
    };
    
    const isFeedActivity = (act: any): act is { 
      amount: number; 
      type?: string; 
      unitAbbr?: string; 
      side?: string; 
      food?: string;
      notes?: string;
      bottleType?: string;
    } => {
      // Food logs (issue #203) also carry an amount but are searched separately
      return 'amount' in act && !('foodId' in act);
    };
    
    const isDiaperActivity = (act: any): act is { 
      condition: string; 
      type?: string; 
      color?: string;
      notes?: string;
    } => {
      return 'condition' in act;
    };
    
    const isNoteActivity = (act: any): act is { 
      content: string; 
      category?: string;
    } => {
      return 'content' in act;
    };
    
    const isBathActivity = (act: any): act is { 
      soapUsed: boolean; 
      notes?: string;
    } => {
      return 'soapUsed' in act;
    };
    
    const isPumpActivity = (act: any): act is { 
      leftAmount?: number; 
      rightAmount?: number; 
      totalAmount?: number; 
      unit?: string; 
      notes?: string;
    } => {
      return 'leftAmount' in act || 'rightAmount' in act;
    };
    
    const isMilestoneActivity = (act: any): act is { 
      title: string; 
      category: string; 
      description?: string;
    } => {
      return 'title' in act && 'category' in act;
    };
    
    const isMeasurementActivity = (act: any): act is { 
      value: number; 
      unit: string; 
      type?: string; 
      notes?: string;
    } => {
      return 'value' in act && 'unit' in act;
    };
    
    const isMedicineActivity = (act: any): act is {
      doseAmount: number;
      medicineId: string;
      unitAbbr?: string;
      notes?: string;
      medicine?: { name?: string };
    } => {
      return 'doseAmount' in act && 'medicineId' in act;
    };
    
    // Check type-specific fields
    if (isSleepActivity(activity)) {
      if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
      if (activity.location && activity.location.toLowerCase().includes(searchLower)) return true;
      if (activity.quality && activity.quality.toLowerCase().includes(searchLower)) return true;
      if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
      return false;
    }
    
    if (isFeedActivity(activity)) {
      if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
      if (activity.amount && activity.amount.toString().includes(searchLower)) return true;
      if (activity.unitAbbr && activity.unitAbbr.toLowerCase().includes(searchLower)) return true;
      if (activity.side && activity.side.toLowerCase().includes(searchLower)) return true;
      if (activity.food && activity.food.toLowerCase().includes(searchLower)) return true;
      if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
      if (activity.bottleType && (activity.bottleType.toLowerCase().includes(searchLower) || t(activity.bottleType).toLowerCase().includes(searchLower))) return true;
      return false;
    }
    
    if (isDiaperActivity(activity)) {
      if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
      if (activity.condition && activity.condition.toLowerCase().includes(searchLower)) return true;
      if (activity.color && activity.color.toLowerCase().includes(searchLower)) return true;
      if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
      return false;
    }
    
    if (isNoteActivity(activity)) {
      if (activity.content && activity.content.toLowerCase().includes(searchLower)) return true;
      if (activity.category && activity.category.toLowerCase().includes(searchLower)) return true;
      return false;
    }
    
    if (isBathActivity(activity)) {
      if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
      return false;
    }
    
    if (isPumpActivity(activity)) {
      if (activity.leftAmount && activity.leftAmount.toString().includes(searchLower)) return true;
      if (activity.rightAmount && activity.rightAmount.toString().includes(searchLower)) return true;
      if (activity.totalAmount && activity.totalAmount.toString().includes(searchLower)) return true;
      if (activity.unit && activity.unit.toLowerCase().includes(searchLower)) return true;
      if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
      return false;
    }
    
    if (isMilestoneActivity(activity)) {
      if (activity.title && activity.title.toLowerCase().includes(searchLower)) return true;
      if (activity.category && activity.category.toLowerCase().includes(searchLower)) return true;
      if (activity.description && activity.description.toLowerCase().includes(searchLower)) return true;
      return false;
    }
    
    if (isMeasurementActivity(activity)) {
      if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
      if (activity.value && activity.value.toString().includes(searchLower)) return true;
      if (activity.unit && activity.unit.toLowerCase().includes(searchLower)) return true;
      if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
      return false;
    }
    
    if (isMedicineActivity(activity)) {
      if (activity.doseAmount && activity.doseAmount.toString().includes(searchLower)) return true;
      if (activity.unitAbbr && activity.unitAbbr.toLowerCase().includes(searchLower)) return true;
      if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
      if (activity.medicine && activity.medicine.name &&
          activity.medicine.name.toLowerCase().includes(searchLower)) return true;
      return false;
    }

    // Food log search (issue #203 / #247)
    if (isFoodLogActivity(activity)) {
      const act = activity as any;
      if (act.food?.name && act.food.name.toLowerCase().includes(searchLower)) return true;
      if (act.foodItems?.some((item: { name?: string }) => item.name?.toLowerCase().includes(searchLower))) return true;
      if (act.notes && act.notes.toLowerCase().includes(searchLower)) return true;
      if (act.reactionDescription && act.reactionDescription.toLowerCase().includes(searchLower)) return true;
      return false;
    }

    // Photo log search
    if ('photoLogId' in activity || (Array.isArray((activity as any).photos) && (activity as any).photos.length > 0)) {
      const act = activity as any;
      if (act.notes && act.notes.toLowerCase().includes(searchLower)) return true;
      if (act.photos?.some((photo: { caption?: string | null }) => photo.caption?.toLowerCase().includes(searchLower))) return true;
    }

    // Vaccine activity search
    if ('vaccineName' in activity) {
      const act = activity as any;
      if (act.vaccineName && act.vaccineName.toLowerCase().includes(searchLower)) return true;
      if (act.notes && act.notes.toLowerCase().includes(searchLower)) return true;
      if (act.administeredBy && act.administeredBy.toLowerCase().includes(searchLower)) return true;
      return false;
    }

    // Play activity search
    if ('activities' in activity && 'type' in activity) {
      const act = activity as any;
      if (act.type && act.type.toLowerCase().includes(searchLower)) return true;
      if (act.activities && act.activities.toLowerCase().includes(searchLower)) return true;
      if (act.location && act.location.toLowerCase().includes(searchLower)) return true;
      return false;
    }

    return false;
  }, [t]);

  const breastMilkTrackingEnabled = (settings as any)?.enableBreastMilkTracking ?? true;

  // Reset to page 1 whenever filters, search, or date range change so rows are never stranded off-page
  useEffect(() => {
    setCurrentPage(1);
  }, [activeFilters, searchQuery, startDate, endDate]);

  // Single source of truth for filtered + sorted activities (prevents list/pagination drift)
  const filteredSortedActivities = useMemo(() => {
    const baseActivities = !breastMilkTrackingEnabled
      ? activities.filter((activity) => !isBreastMilkAdjustmentActivity(activity))
      : activities;

    const typeFiltered = baseActivities.filter((activity) =>
      matchesAnyFilter(activity, activeFilters, { diaperMode: 'all' })
    );

    const searchFiltered = !searchQuery
      ? typeFiltered
      : typeFiltered.filter((activity) => matchesSearch(activity, searchQuery));

    return [...searchFiltered].sort((a, b) => {
      const timeA = new Date(getActivityTime(a));
      const timeB = new Date(getActivityTime(b));
      return timeB.getTime() - timeA.getTime();
    });
  }, [activities, activeFilters, searchQuery, matchesSearch, breastMilkTrackingEnabled]);

  const totalPages = useMemo(() => {
    if (itemsPerPage === 0) return 1;
    return Math.max(1, Math.ceil(filteredSortedActivities.length / itemsPerPage));
  }, [filteredSortedActivities.length, itemsPerPage]);

  const safePage = Math.min(currentPage, totalPages);

  const sortedActivities = useMemo(() => {
    if (itemsPerPage === 0) return filteredSortedActivities;
    const startIndex = (safePage - 1) * itemsPerPage;
    return filteredSortedActivities.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredSortedActivities, safePage, itemsPerPage]);

  // Handle activity deletion
  const handleDelete = async (activity: ActivityType) => {
    if (!confirm('Are you sure you want to delete this activity?')) return;

    const endpoint = getActivityEndpoint(activity);

    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/${endpoint}?id=${activity.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': authToken ? `Bearer ${authToken}` : '',
        },
      });

      if (response.ok) {
        setSelectedActivity(null);
        onActivityDeleted?.();
      }
    } catch (error) {
      console.error('Error deleting activity:', error);
    }
  };

  // Handle activity editing
  const handleEdit = (activity: ActivityType, type: 'sleep' | 'feed' | 'diaper' | 'note' | 'bath' | 'pump' | 'breast-milk-adjustment' | 'milestone' | 'measurement' | 'medicine' | 'play' | 'vaccine' | 'food' | 'photo') => {
    setSelectedActivity(activity);
    setEditModalType(type);
  };

  // Handle page change
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
  };

  // Handle items per page change
  const handleItemsPerPageChange = (count: number) => {
    setItemsPerPage(count);
    setCurrentPage(1); // Reset to first page
  };

  return (
    <div className={cn(styles.container, "full-log-timeline-container")}>
      {/* Header */}
      <CardHeader className="py-0 bg-gradient-to-r from-teal-600 to-teal-700 border-0 full-log-timeline-header">
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <FullLogFilter
              activeFilters={activeFilters}
              onFiltersChange={setActiveFilters}
              startDate={startDate}
              endDate={endDate}
              onDateRangeChange={onDateRangeChange}
              enableBreastMilkTracking={breastMilkTrackingEnabled}
              onQuickFilter={handleQuickFilter}
            />
          </div>
          {babyId && (
            <FullLogExportButton
              babyId={babyId}
              startDate={startDate}
              endDate={endDate}
              activeFilters={activeFilters}
            />
          )}
        </div>
      </CardHeader>

      {/* Search Bar */}
      <FullLogSearchBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      {/* Activity List */}
      <FullLogActivityList
        activities={sortedActivities}
        totalCount={filteredSortedActivities.length}
        settings={settings}
        isLoading={propIsLoading ?? isLoading}
        itemsPerPage={itemsPerPage}
        currentPage={safePage}
        totalPages={totalPages}
        onActivitySelect={setSelectedActivity}
        onPageChange={handlePageChange}
        onItemsPerPageChange={handleItemsPerPageChange}
        entryScores={entryScores}
      />

      {/* Activity Details */}
      <FullLogActivityDetails
        activity={selectedActivity}
        settings={settings}
        isOpen={!!selectedActivity}
        onClose={() => setSelectedActivity(null)}
        onDelete={handleDelete}
        onEdit={handleEdit}
      />

      {/* Edit Forms */}
      {selectedActivity && (
        <>
          <SleepForm
            isOpen={editModalType === 'sleep'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            isSleeping={false}
            onSleepToggle={() => {}}
            babyId={selectedActivity.babyId}
            initialTime={'startTime' in selectedActivity && selectedActivity.startTime ? String(selectedActivity.startTime) : getActivityTime(selectedActivity)}
            activity={'duration' in selectedActivity && 'type' in selectedActivity && !('activities' in selectedActivity) ? selectedActivity : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <FeedForm
            isOpen={editModalType === 'feed'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'time' in selectedActivity && selectedActivity.time ? String(selectedActivity.time) : getActivityTime(selectedActivity)}
            activity={'amount' in selectedActivity && 'type' in selectedActivity ? selectedActivity : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <DiaperForm
            isOpen={editModalType === 'diaper'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'time' in selectedActivity && selectedActivity.time ? String(selectedActivity.time) : getActivityTime(selectedActivity)}
            activity={'condition' in selectedActivity && 'type' in selectedActivity ? selectedActivity : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <NoteForm
            isOpen={editModalType === 'note'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'time' in selectedActivity && selectedActivity.time ? String(selectedActivity.time) : getActivityTime(selectedActivity)}
            activity={'content' in selectedActivity && 'time' in selectedActivity ? selectedActivity : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <BathForm
            isOpen={editModalType === 'bath'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'time' in selectedActivity && selectedActivity.time ? String(selectedActivity.time) : getActivityTime(selectedActivity)}
            activity={'soapUsed' in selectedActivity ? selectedActivity : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <PumpForm
            isOpen={editModalType === 'pump' || editModalType === 'breast-milk-adjustment'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'startTime' in selectedActivity && selectedActivity.startTime ? String(selectedActivity.startTime) : getActivityTime(selectedActivity)}
            activity={
              ('leftAmount' in selectedActivity || 'rightAmount' in selectedActivity) ?
                (selectedActivity as unknown as PumpLogResponse) :
                undefined
            }
            adjustmentActivity={
              editModalType === 'breast-milk-adjustment' && 'reason' in selectedActivity
                ? (selectedActivity as unknown as BreastMilkAdjustmentResponse)
                : undefined
            }
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <MilestoneForm
            isOpen={editModalType === 'milestone'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'date' in selectedActivity && selectedActivity.date ? String(selectedActivity.date) : getActivityTime(selectedActivity)}
            activity={'title' in selectedActivity && 'category' in selectedActivity ? selectedActivity : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <MeasurementForm
            isOpen={editModalType === 'measurement'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'date' in selectedActivity && selectedActivity.date ? String(selectedActivity.date) : getActivityTime(selectedActivity)}
            activity={'value' in selectedActivity && 'unit' in selectedActivity ? selectedActivity : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <GiveMedicineForm
            isOpen={editModalType === 'medicine'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'time' in selectedActivity && selectedActivity.time ? String(selectedActivity.time) : getActivityTime(selectedActivity)}
            activity={'doseAmount' in selectedActivity && 'medicineId' in selectedActivity ?
              (selectedActivity as unknown as MedicineLogResponse) : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <ActivityForm
            isOpen={editModalType === 'play'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'startTime' in selectedActivity && selectedActivity.startTime ? String(selectedActivity.startTime) : getActivityTime(selectedActivity)}
            activity={'activities' in selectedActivity && 'type' in selectedActivity ?
              (selectedActivity as unknown as PlayLogResponse) : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <VaccineForm
            isOpen={editModalType === 'vaccine'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'time' in selectedActivity && selectedActivity.time ? String(selectedActivity.time) : getActivityTime(selectedActivity)}
            activity={'vaccineName' in selectedActivity ? (selectedActivity as unknown as VaccineLogResponse) : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <FoodForm
            isOpen={editModalType === 'food'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={'time' in selectedActivity && selectedActivity.time ? String(selectedActivity.time) : getActivityTime(selectedActivity)}
            activity={isFoodLogActivity(selectedActivity) ? (selectedActivity as unknown as FoodLogResponse) : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
          <PhotoForm
            isOpen={editModalType === 'photo'}
            onClose={() => {
              setEditModalType(null);
              setSelectedActivity(null);
            }}
            babyId={selectedActivity.babyId}
            initialTime={getActivityTime(selectedActivity)}
            activity={'photoLogId' in selectedActivity ? { photoLogId: (selectedActivity as any).photoLogId } : undefined}
            onSuccess={() => {
              setEditModalType(null);
              setSelectedActivity(null);
              onActivityDeleted?.();
            }}
          />
        </>
      )}
    </div>
  );
};

export default FullLogTimeline;
