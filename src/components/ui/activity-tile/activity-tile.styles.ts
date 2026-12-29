/**
 * Activity tile styles using TailwindCSS classes
 * Defines all visual variations of the activity tile component
 *
 * This follows the project's design system and is consistent with other UI components
 */
export const activityTileStyles = {
  base: "group transition-colors duration-200 cursor-pointer",
  container: "flex items-center justify-center px-6 py-3 overflow-hidden",
  
  // Button styles for each variant when used as a button
  button: {
    base: "min-h-24 relative cursor-pointer rounded-lg drop-shadow-lg overflow-hidden hover:transition-all duration-200",
    variants: {
      sleep: "",
      feed: "",
      diaper: "",
      note: "",
      bath: "",
      pump: "",
      play: "",
      timer: "",
      measurement: "",
      milestone: "",
      medicine: "",
      vaccine: "",
      food: "",
      default: ""
    }
  },

  iconContainer: {
    base: "flex-shrink-0 mt-1 items-center justify-center transition-transform duration-200 overflow-visible",
    variants: {
      sleep: "",
      feed: "",
      diaper: "",
      note: "",
      bath: "",
      pump: "",
      play: "",
      timer: "",
      measurement: "",
      milestone: "",
      medicine: "",
      vaccine: "",
      food: "",
      default: ""
    }
  },

  icon: {
    base: "h-6 w-6",
    variants: {
      sleep: "text-[var(--icon-sleep)]",
      feed: "text-[var(--icon-feed)]",
      diaper: "text-[var(--icon-diaper)]",
      note: "text-[var(--icon-note)]",
      bath: "text-[var(--icon-bath)]",
      pump: "text-[var(--icon-pump)]",
      play: "text-[var(--icon-play)]",
      timer: "text-[var(--icon-play)]",
      measurement: "text-[var(--icon-measurement)]",
      medicine: "text-[var(--icon-medicine)]",
      vaccine: "text-[var(--icon-vaccine)]",
      food: "text-[var(--icon-food)]",
      milestone: "text-[var(--icon-milestone)]",
      default: "text-text-muted"
    }
  },
  
  content: {
    base: "min-w-0 flex-1",
    typeContainer: "flex items-center gap-2 text-xs",
    typeLabel: "inline-flex items-center rounded-md bg-gray-50 px-2 py-0.5 text-xs font-medium text-gray-600 ring-1 ring-inset ring-gray-500/10",
    description: "text-gray-900"
  }
} as const;
