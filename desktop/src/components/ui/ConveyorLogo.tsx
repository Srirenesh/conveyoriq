import { useId } from 'react';
import { cn } from '@/components/ui/primitives';

export function ConveyorLogo({
  className,
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `ciq-bg-${uid}`;
  const railId = `ciq-rail-${uid}`;
  const sheenId = `ciq-sheen-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('select-none', className)}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#16223A" />
          <stop offset="100%" stopColor="#090F1D" />
        </linearGradient>
        <linearGradient id={railId} x1="12" y1="22" x2="52" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="55%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
        <linearGradient id={sheenId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="50%" stopColor="#93C5FD" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Precision bevelled housing */}
      <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#${bgId})`} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="13.25" stroke="#334155" strokeWidth="1.5" />

      {/* Subtle CAD reticle hairlines */}
      <path d="M12 18H52M12 48H52" stroke="#1E293B" strokeWidth="0.9" />
      <path d="M32 10V16M32 49V54" stroke="#1E293B" strokeWidth="0.9" />

      {/* Architectural C-beam & inclined conveyor silhouette */}
      <path
        d="M17 42L27 24H45"
        stroke={`url(#${railId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="13"
        y="37"
        width="38"
        height="11"
        rx="5.5"
        fill="#0F172A"
        stroke="#94A3B8"
        strokeWidth="2"
      />

      {/* Precision belt pitch line */}
      <line x1="22" y1="42.5" x2="42" y2="42.5" stroke="#3B82F6" strokeWidth="1.6" strokeLinecap="round" />

      {/* Tail & drive pulley hubs */}
      <g className={animated ? 'ciq-roller-spin origin-[19px_42.5px]' : undefined}>
        <circle cx="19" cy="42.5" r="3.2" fill="#0F172A" stroke="#60A5FA" strokeWidth="1.7" />
        <circle cx="19" cy="42.5" r="1" fill="#E2E8F0" />
      </g>
      <g className={animated ? 'ciq-roller-spin origin-[45px_42.5px]' : undefined}>
        <circle cx="45" cy="42.5" r="3.2" fill="#0F172A" stroke="#60A5FA" strokeWidth="1.7" />
        <circle cx="45" cy="42.5" r="1" fill="#E2E8F0" />
      </g>

      {/* Drive unit / engineering datum point */}
      <circle cx="45" cy="24" r="3.2" fill="#38BDF8" />
      <circle cx="45" cy="24" r="1.4" fill="#0F172A" />

      {/* Subtle glass metallic sheen overlay */}
      {animated && <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#${sheenId})`} className="ciq-sheen-fade" />}
    </svg>
  );
}
