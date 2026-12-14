/** Line icons drawn with currentColor. Decorative: buttons carry their own labels. */
const P = { width: 22, height: 22, viewBox: '0 0 22 22', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const ScoresIcon = () => (
  <svg {...P}>
    <path d="M4 19v-6M11 19V4M18 19v-10" />
  </svg>
);
export const MenuIcon = () => (
  <svg {...P}>
    <circle cx="4" cy="11" r="2" fill="currentColor" stroke="none" />
    <circle cx="11" cy="11" r="2" fill="currentColor" stroke="none" />
    <circle cx="18" cy="11" r="2" fill="currentColor" stroke="none" />
  </svg>
);
export const CloseIcon = () => (
  <svg {...P}>
    <path d="M5 5l12 12M17 5L5 17" />
  </svg>
);
export const ChevronRight = () => (
  <svg {...P}>
    <path d="M8 4l7 7-7 7" />
  </svg>
);
export const ChevronLeft = () => (
  <svg {...P}>
    <path d="M14 4l-7 7 7 7" />
  </svg>
);
export const XIcon = () => (
  <svg {...P}>
    <path d="M6 6l10 10M16 6L6 16" />
  </svg>
);
export const HelpIcon = () => (
  <svg {...P}>
    <circle cx="11" cy="11" r="9" />
    <path d="M8.5 8.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.7" />
    <circle cx="11" cy="16" r=".6" fill="currentColor" />
  </svg>
);
export const SoundIcon = () => (
  <svg {...P}>
    <path d="M3 8h4l5-4v14l-5-4H3z" />
    <path d="M15.5 8.5a4 4 0 0 1 0 5" />
  </svg>
);
export const GlobeIcon = () => (
  <svg {...P}>
    <circle cx="11" cy="11" r="9" />
    <path d="M2 11h18M11 2c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z" />
  </svg>
);
export const CheckIcon = () => (
  <svg {...P}>
    <path d="M4 11.5l4.5 4.5L18 6" />
  </svg>
);
export const OfflineIcon = () => (
  <svg {...P} width={14} height={14}>
    <path d="M2 2l18 18M5 9a10 10 0 0 1 4-2M17 9a10 10 0 0 0-3-1.8M8 13a5 5 0 0 1 6 0" />
    <circle cx="11" cy="17" r="1" fill="currentColor" />
  </svg>
);
export const PlusIcon = () => (
  <svg {...P}>
    <path d="M11 4v14M4 11h14" />
  </svg>
);
export const MinusIcon = () => (
  <svg {...P}>
    <path d="M4 11h14" />
  </svg>
);
export const CopyIcon = () => (
  <svg {...P}>
    <rect x="7" y="7" width="11" height="11" rx="2" />
    <path d="M4 14V5a1 1 0 0 1 1-1h9" />
  </svg>
);
export const ShareIcon = () => (
  <svg {...P}>
    <path d="M11 3v11M7 7l4-4 4 4M5 11v7a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-7" />
  </svg>
);
export const CrownIcon = () => (
  <svg {...P} width={16} height={16}>
    <path d="M3 16h16M4 14L3 6l5 4 3-6 3 6 5-4-1 8z" />
  </svg>
);
