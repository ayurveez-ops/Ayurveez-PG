import React from 'react';

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="36" height="36" rx="9" fill="#0F172A" />
      <path
        d="M18 7.5L26.5 27.5H22.1L20.3 23H15.7L13.9 27.5H9.5L18 7.5ZM18 13.7L16.7 19.6H19.3L18 13.7Z"
        fill="#FFFFFF"
      />
      <rect x="11" y="25.2" width="14" height="2.3" rx="1.15" fill="#4F46E5" />
    </svg>
  );
}

export function StatusDotLabel({
  label,
  dotColor,
  textClass
}: {
  label: string;
  dotColor: string;
  textClass: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${textClass}`}>
      <span
        className="inline-block h-1.5 w-1.5 rounded-full shrink-0"
        style={{ backgroundColor: dotColor }}
      />
      {label}
    </span>
  );
}
