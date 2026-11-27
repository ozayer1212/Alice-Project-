import React from 'react';

interface AliceLogoProps {
  size?: number;
  animated?: boolean;
}

export const AliceLogo: React.FC<AliceLogoProps> = ({ size = 36, animated = false }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="ALICE NEXUS Emblem"
      className={
        animated
          ? 'transition-transform duration-300 hover:scale-105 drop-shadow-[0_6px_14px_rgba(219,59,118,0.28)]'
          : 'drop-shadow-[0_3px_8px_rgba(139,92,246,0.22)]'
      }
    >
      <defs>
        <linearGradient id="aliceClayBody" x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--alice-surface)" />
          <stop offset="100%" stopColor="var(--alice-surface-elevated)" />
        </linearGradient>
        <linearGradient id="aliceCircuitGrad" x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--alice-accent)" />
          <stop offset="100%" stopColor="var(--alice-accent-2)" />
        </linearGradient>
        <linearGradient id="aliceSheen" x1="32" y1="4" x2="32" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* 3D Clay Squircle Base */}
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="18"
        fill="url(#aliceClayBody)"
        stroke="url(#aliceCircuitGrad)"
        strokeWidth="2.2"
      />
      {/* Top 3D Specular Sheen */}
      <rect x="7" y="6.5" width="50" height="22" rx="14" fill="url(#aliceSheen)" />

      {/* Cute Circuit Nodes */}
      <path
        d="M14 23H20M44 23H50M14 43H19L23 39M50 43H45L41 39"
        stroke="url(#aliceCircuitGrad)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.72"
      />
      <circle cx="13" cy="23" r="2.4" fill="var(--alice-accent)" />
      <circle cx="51" cy="23" r="2.4" fill="var(--alice-accent-2)" />
      <circle cx="13" cy="43" r="2.4" fill="var(--alice-accent-2)" />
      <circle cx="51" cy="43" r="2.4" fill="var(--alice-accent)" />

      {/* 3D Embossed Letter A */}
      <path
        d="M32 16.5L43.5 48.5H37.5L35.1 41.2H28.9L26.5 48.5H20.5L32 16.5Z"
        fill="rgba(0,0,0,0.12)"
      />
      <path
        d="M32 15L43.5 47H37.5L35.1 39.7H28.9L26.5 47H20.5L32 15ZM32 24.4L29.8 34.5H34.2L32 24.4Z"
        fill="url(#aliceCircuitGrad)"
      />
      {/* Cute 3D Gem Node */}
      <circle cx="32" cy="14" r="3" fill="var(--alice-accent-2)" />
      <circle cx="31.1" cy="13.1" r="1" fill="#ffffff" opacity="0.9" />
    </svg>
  );
};
