import React from 'react';

interface AutoLogoIconProps {
  className?: string;
}

/**
 * Sleek custom sports-sedan automotive SVG emblem.
 */
export const AutoLogoIcon: React.FC<AutoLogoIconProps> = ({ className = 'w-7 h-7' }) => {
  return (
    <svg
      viewBox="0 0 64 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      {/* Aerodynamic sports sedan body */}
      <path
        d="M6 25.5C6 22.8 7.6 20.6 10.6 19.6L17.5 17.2L24.8 11.4C26.5 10.1 28.6 9.5 30.8 9.5H41.8C44.5 9.5 47.1 10.6 48.9 12.6L53.8 18.1L57.2 19.2C58.9 19.8 60 21.3 60 23.1V26.2C60 27.5 58.9 28.5 57.6 28.5H54.2"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Bottom rocker & wheel arches */}
      <path
        d="M22.5 28.5H42.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M11 28.5H7.8C6.8 28.5 6 27.7 6 26.7V25.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      {/* Sleek side window silhouette */}
      <path
        d="M23.2 17.4L27.9 13.3C28.8 12.6 29.9 12.2 31.1 12.2H40.6C42.2 12.2 43.7 12.9 44.7 14.1L47.9 17.6H23.2Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Headlight & grille accent */}
      <path
        d="M54.5 22.2H58.2"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Front & Rear alloy wheels */}
      <circle cx="16.8" cy="28.5" r="5.2" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="16.8" cy="28.5" r="1.8" fill="currentColor" />
      <circle cx="48.3" cy="28.5" r="5.2" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="48.3" cy="28.5" r="1.8" fill="currentColor" />
    </svg>
  );
};
