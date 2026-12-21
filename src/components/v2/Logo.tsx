import React from 'react';
import { ICON_DOT, ICON_PATHS, ICON_VIEWBOX } from './logoPaths';

// The ClaimTrace logo (docs/design/ux-v2/claimtrace-logo-source.png). The mark is inline SVG so it
// stays sharp at every size; the wordmark is live text in the heading font so it is crisp and readable
// by screen readers. Full lockup on sign-in, icon + wordmark in the sidebar, icon only in the rail.

let uid = 0;
export function LogoIcon({ size = 40, title }: { size?: number; title?: string }) {
  const id = React.useMemo(() => `ctl${++uid}`, []);
  return (
    <svg className="v2-logo-icon" width={size} height={Math.round(size * 434 / 440)} viewBox={ICON_VIEWBOX} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="20" y1="400" x2="400" y2="40">
          <stop offset="0" stopColor="#1D4DFF" /><stop offset="0.55" stopColor="#1AA8F0" /><stop offset="1" stopColor="#20E8D6" />
        </linearGradient>
        <radialGradient id={`${id}d`}>
          <stop offset="0" stopColor="#FFFFFF" /><stop offset="0.35" stopColor="#E6FFFF" /><stop offset="0.6" stopColor="#3FE6F5" stopOpacity="0.55" /><stop offset="1" stopColor="#3FE6F5" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g fill={`url(#${id}g)`} fillRule="evenodd">{ICON_PATHS.map((d, i) => <path key={i} d={d} />)}</g>
      <circle cx={ICON_DOT.cx} cy={ICON_DOT.cy} r="34" fill={`url(#${id}d)`} />
      <circle cx={ICON_DOT.cx} cy={ICON_DOT.cy} r="11" fill="#FFFFFF" />
    </svg>
  );
}

export function Wordmark({ tagline = true }: { tagline?: boolean }) {
  return (
    <span className="v2-wordmark">
      <span className="v2-wordmark-name"><span className="v2-wm-claim">CLAIM</span><span className="v2-wm-trace">TRACE</span></span>
      {tagline && <span className="v2-wordmark-tag" aria-hidden="true">TRACE <i>•</i> DETECT <i>•</i> RECOVER</span>}
    </span>
  );
}

/** Icon, divider, wordmark and tagline, as on the sign-in screen. */
export function LogoLockup() {
  return (
    <span className="v2-lockup" role="img" aria-label="ClaimTrace. Trace, detect, recover.">
      <LogoIcon size={132} />
      <span className="v2-lockup-rule" aria-hidden="true" />
      <Wordmark />
    </span>
  );
}
