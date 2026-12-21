import React from 'react';

interface VaultSafeIconProps {
  className?: string;
}

/**
 * Unmistakable vault / safe icon (metal safe door, combination dial wheel, hinges, and feet).
 */
export const VaultSafeIcon: React.FC<VaultSafeIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* Safe outer body */}
    <rect x="3" y="4" width="18" height="15" rx="2.5" />
    {/* Safe feet */}
    <path d="M6 19v2M18 19v2" />
    {/* Side hinges */}
    <path d="M3 8.5h1.5M3 14.5h1.5" />
    {/* Combination wheel / dial */}
    <circle cx="13" cy="11.5" r="3.6" />
    <circle cx="13" cy="11.5" r="1" fill="currentColor" stroke="none" />
    <path d="M13 7.9v1.5M13 13.6v1.5M9.4 11.5h1.5M15.1 11.5h1.5" />
  </svg>
);
