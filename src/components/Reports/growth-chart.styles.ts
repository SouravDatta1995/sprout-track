/**
 * Styles for the GrowthChart component — Calm Sage design tokens.
 */

export const growthChartStyles = {
  container: "flex flex-col space-y-4",

  controlsRow: "flex items-center justify-between gap-4 flex-wrap",

  buttonGroup: "flex flex-wrap gap-2 justify-start",
  button: "flex min-h-[44px] items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl border border-border bg-surface text-text hover:bg-surface-muted transition-colors",
  buttonActive: "bg-primary-soft border-primary text-primary hover:bg-primary-soft",

  zoomControls: "flex items-center gap-2 justify-end",
  zoomButton: "flex min-h-[40px] min-w-[40px] items-center justify-center p-2 rounded-xl border border-border bg-surface text-text-muted hover:bg-surface-muted hover:text-text transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
  zoomLabel: "text-sm text-text-muted min-w-[3rem] text-center tabular-nums",

  chartWrapper: "bg-surface rounded-2xl border border-border p-4 touch-none select-none",

  loadingContainer: "flex flex-col items-center justify-center py-12",
  loadingText: "mt-2 text-text-muted",

  errorContainer: "flex flex-col items-center justify-center py-8",
  errorText: "text-danger mb-2",

  emptyContainer: "flex flex-col items-center justify-center py-12",
  emptyText: "text-text-muted text-center",

  tooltip: "bg-surface border border-border rounded-xl shadow-lg p-3 text-text",
  tooltipLabel: "font-medium text-text mb-1",
  tooltipMeasurement: "text-xs font-semibold text-warn tabular-nums",
  tooltipPercentile: "text-primary font-medium mb-2 tabular-nums",
  tooltipPercentiles: "text-xs space-y-0.5 text-text-muted tabular-nums",

  measurementsList: "mt-4 bg-surface-muted/60 rounded-2xl border border-border p-4",
  measurementsTitle: "text-sm font-semibold text-text mb-3",
  measurementsGrid: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3",
  measurementItem: "bg-surface rounded-xl border border-border p-3",
  measurementValue: "text-lg font-bold text-text tabular-nums",
  measurementPercentile: "text-sm font-medium text-primary tabular-nums",
  measurementAge: "text-xs text-text-muted mt-1",
  measurementDate: "text-xs text-text-muted/80 tabular-nums",

  legendInfo: "text-center pt-2",
  legendText: "text-sm font-medium text-text",
  legendSubtext: "text-xs text-text-muted mt-1 max-w-lg mx-auto",

  noDataMessage: "text-center py-4 text-text-muted bg-surface-muted rounded-xl border border-border",
};
