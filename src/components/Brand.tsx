import { useId } from 'react';

interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 44, className }: BrandMarkProps) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-label="BritonLauncher">
      <defs>
        <linearGradient id={`${id}-bg`} x1="6" y1="2" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF8E4F" />
          <stop offset="0.45" stopColor="#FF4D4D" />
          <stop offset="1" stopColor="#A41136" />
        </linearGradient>
        <radialGradient
          id={`${id}-hi`}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(16 10) rotate(48) scale(46 38)"
        >
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.38" />
          <stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-b`} x1="20" y1="14" x2="44" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFDF8" />
          <stop offset="1" stopColor="#FFE8D2" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${id}-bg)`} />
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${id}-hi)`} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="16.25" stroke="white" strokeOpacity="0.24" strokeWidth="1.5" />
      <path
        d="M18 14H38L46 22V25L42 30L48 36V43L41 50H18V14ZM27 22V30H34.5L39 26.5V25L35.5 22H27ZM27 36V43H36L40.5 39.5V38L36.5 36H27Z"
        fill={`url(#${id}-b)`}
        fillRule="evenodd"
      />
      <circle cx="47" cy="16" r="2.4" fill="#FFD98F" />
    </svg>
  );
}

export function BrandWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand-wordmark ${compact ? 'is-compact' : ''}`}>
      <BrandMark size={compact ? 34 : 46} />
      <div className="brand-wordmark-text">
        <span className="brand-wordmark-name">BRITON</span>
        {!compact && <span className="brand-wordmark-sub">LAUNCHER</span>}
      </div>
    </div>
  );
}
