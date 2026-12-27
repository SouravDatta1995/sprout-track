/**
 * Styles for the Reports component — Calm Sage design tokens.
 */

export const styles = {
  container: "flex flex-col min-h-full bg-canvas text-text",

  header: "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 border-b border-border bg-surface",
  headerTitle: "text-lg font-semibold text-text",

  dateRangeContainer: "flex flex-col sm:flex-row items-start sm:items-center gap-2",
  dateRangeLabel: "text-sm font-medium text-text-muted",
  dateRangeButton: "flex min-h-[44px] items-center gap-2 px-3 py-2 text-sm font-medium text-text bg-surface border border-border rounded-xl hover:bg-surface-muted transition-colors tabular-nums",
  dateRangeIcon: "h-4 w-4 text-text-muted",

  tabContainer: "px-4 pt-4 bg-canvas",
  tabContent: "flex-1 overflow-y-auto p-4",

  loadingContainer: "flex flex-col items-center justify-center py-12",
  loadingText: "mt-2 text-text-muted",

  errorContainer: "flex flex-col items-center justify-center py-8",
  errorText: "text-danger mb-2",

  emptyContainer: "flex flex-col items-center justify-center py-12",
  emptyText: "text-text-muted text-center",

  statsGrid: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4",

  statCard: "p-4 rounded-2xl bg-surface border border-border shadow-xs",
  statCardIcon: "h-5 w-5 mb-2",
  statCardValue: "text-2xl font-bold text-text tabular-nums",
  statCardLabel: "text-sm text-text-muted mt-1",
  statCardSubLabel: "text-xs text-text-muted mt-0.5 tabular-nums",

  accordionSection: "mb-4",
  accordionTrigger: "flex min-h-[44px] items-center gap-2 w-full py-3 px-4 text-left font-medium text-text hover:bg-surface-muted rounded-xl transition-colors",
  accordionTriggerIcon: "h-5 w-5 text-text-muted",
  accordionContent: "pt-2 pb-4 px-4",

  sectionTitle: "text-sm font-semibold text-text mb-3 flex items-center gap-2",
  sectionTitleIcon: "h-4 w-4",

  locationList: "space-y-2",
  locationItem: "flex items-center justify-between py-2.5 px-3 rounded-xl bg-surface border border-border",
  locationName: "text-sm font-medium text-text",
  locationCount: "text-sm text-text-muted tabular-nums",

  medicineList: "space-y-2",
  medicineItem: "flex items-center justify-between py-2.5 px-3 rounded-xl bg-surface border border-border",
  medicineName: "text-sm font-medium text-text",
  medicineDetails: "text-sm text-text-muted tabular-nums",

  placeholderContainer: "flex flex-col items-center justify-center py-16",
  placeholderIcon: "h-16 w-16 text-text-muted/50 mb-4",
  placeholderTitle: "text-lg font-medium text-text mb-2",
  placeholderText: "text-sm text-text-muted text-center max-w-md",

  calendarPopover: "p-0 w-auto",

  noBabyContainer: "flex flex-col items-center justify-center py-16",
  noBabyIcon: "h-16 w-16 text-text-muted/50 mb-4",
  noBabyText: "text-lg font-medium text-text-muted",
};

export const activityChartStyles = {
  container: "w-full flex flex-col",
  scrollArea: "relative w-full overflow-auto pb-4 px-2",
  daysRow: "inline-flex flex-row gap-4 items-start",
  dayColumn: "flex-shrink-0 flex flex-col items-stretch",
  dayHeader: "mb-2 text-center sticky top-0 bg-canvas z-10 py-1",
  dayLabel: "text-xs font-medium text-text-muted",
  dayChartWrapper: "relative border border-border rounded-xl bg-surface",
  grid: "absolute inset-0 flex flex-col",
  gridRow: "flex-1 border-t border-border/50",
  gridRowHour: "border-t-2 border-border",
  gridRowHalfHour: "border-t border-border/60",
  eventsLayer: "absolute inset-1",
  eventBlock: "absolute right-1 rounded-md shadow-xs cursor-pointer opacity-90 hover:opacity-100 transition-opacity duration-150 focus:outline-none",
  tooltip: "absolute z-30 -translate-y-1/2 translate-x-2 max-w-xs rounded-xl border border-border bg-surface px-3 py-2 shadow-lg text-text",
  tooltipTitle: "text-xs font-semibold text-text mb-1",
  tooltipBody: "space-y-0.5 text-text-muted",
};

export const tabStyles = {
  tabContainer: "flex flex-row border-b border-border overflow-x-auto scrollbar-hide -webkit-overflow-scrolling-touch",
  tabButton: "flex min-h-[44px] items-center gap-2 py-2.5 px-4 mx-1 text-sm font-medium text-text-muted hover:text-text hover:bg-surface-muted transition-colors focus:outline-none focus:ring-0 rounded-t-xl border-b-2 border-transparent whitespace-nowrap",
  tabButtonActive: "text-primary bg-primary-soft border-b-primary hover:text-primary",
  tabIcon: "h-4 w-4 flex-shrink-0",
};
