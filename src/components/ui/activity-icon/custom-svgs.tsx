import React from 'react';

interface SvgIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
  strokeWidth?: number | string;
}

export function BottleIcon({
  size = 24,
  strokeWidth = 1.75,
  ...props
}: SvgIconProps): React.ReactElement {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M9.5 3h5" />
      <path d="M10.5 3v2.5L7.5 9v10a2 2 0 0 0 2 2h5a2 2 0 0 0 2-2V9l-3-3.5V3" />
      <path d="M7.5 13h9" />
      <path d="M12.5 16h2" />
    </svg>
  );
}

export function DiaperIcon({
  size = 24,
  strokeWidth = 1.75,
  ...props
}: SvgIconProps): React.ReactElement {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M4 6.5h16v3c0 5-3.5 9-8 9s-8-4-8-9v-3Z" />
      <path d="M4 10h3.5A4.5 4.5 0 0 1 12 14.5v4" />
      <path d="M20 10h-3.5A4.5 4.5 0 0 0 12 14.5v4" />
      <path d="M7.5 6.5V5" />
      <path d="M16.5 6.5V5" />
    </svg>
  );
}

export function BreastPumpIcon({
  size = 24,
  strokeWidth = 1.75,
  ...props
}: SvgIconProps): React.ReactElement {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <circle cx="12" cy="7.5" r="3.5" />
      <path d="M12 11v3" />
      <path d="M8.5 14h7l1 5.5a1.5 1.5 0 0 1-1.48 1.75H8.98A1.5 1.5 0 0 1 7.5 19.5l1-5.5Z" />
      <path d="M10.5 17.5h3" />
    </svg>
  );
}
