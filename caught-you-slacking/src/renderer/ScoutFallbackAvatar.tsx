import React from 'react';
import type { ScoutAnimationState } from '../shared/scout_animation.js';

interface ScoutFallbackAvatarProps {
  state: ScoutAnimationState;
  size?: number;
  className?: string;
}

export function ScoutFallbackAvatar({ state, size = 100, className = '' }: ScoutFallbackAvatarProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`scout-svg-avatar ${className} state-${state}`}
      role="img"
      aria-label={`Scout avatar expressing ${state}`}
    >
      <defs>
        <radialGradient id="scoutCoat" cx="50%" cy="40%" r="55%">
          <stop offset="0%" stopColor="#F5BF65" />
          <stop offset="70%" stopColor="#E29F41" />
          <stop offset="100%" stopColor="#C68028" />
        </radialGradient>
        <linearGradient id="scoutEar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#D48B30" />
          <stop offset="100%" stopColor="#A86117" />
        </linearGradient>
        <linearGradient id="scoutBandana" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#4A6572" />
          <stop offset="100%" stopColor="#344955" />
        </linearGradient>
      </defs>

      {/* Background soft glow circle */}
      <circle cx="60" cy="60" r="54" fill="#202442" stroke="#3E456C" strokeWidth="2" />

      {/* Left Ear */}
      <path
        d={state === 'curious' ? 'M24 38 C18 20 32 12 40 28 C42 42 28 56 24 38 Z' : 'M28 42 C18 36 14 62 26 74 C34 70 38 52 28 42 Z'}
        fill="url(#scoutEar)"
      />

      {/* Right Ear */}
      <path
        d={state === 'celebration' ? 'M92 42 C104 28 108 52 98 70 C90 68 84 52 92 42 Z' : 'M92 42 C102 36 106 62 94 74 C86 70 82 52 92 42 Z'}
        fill="url(#scoutEar)"
      />

      {/* Head Base */}
      <ellipse cx="60" cy="58" rx="36" ry="32" fill="url(#scoutCoat)" />

      {/* Muzzle / Cheeks */}
      <ellipse cx="60" cy="68" rx="20" ry="14" fill="#FCE9C7" />

      {/* Bandana Collar */}
      <path d="M40 85 L60 102 L80 85 C74 90 46 90 40 85 Z" fill="url(#scoutBandana)" />
      <circle cx="60" cy="91" r="3.5" fill="#F4D27C" />

      {/* Nose */}
      <path d="M55 64 C55 61 65 61 65 64 C65 67 61 70 60 70 C59 70 55 67 55 64 Z" fill="#2C1D18" />

      {/* Facial Features per State */}
      {state === 'happy' && (
        <>
          {/* Happy Eyes (^ ^) */}
          <path d="M44 54 Q49 48 54 54" stroke="#2C1D18" strokeWidth="3" strokeLinecap="round" fill="none" />
          <path d="M66 54 Q71 48 76 54" stroke="#2C1D18" strokeWidth="3" strokeLinecap="round" fill="none" />
          {/* Friendly Smile */}
          <path d="M53 71 Q60 77 67 71" stroke="#2C1D18" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          {/* Cheerful Blush */}
          <circle cx="39" cy="64" r="5" fill="#FF8A8A" opacity="0.35" />
          <circle cx="81" cy="64" r="5" fill="#FF8A8A" opacity="0.35" />
        </>
      )}

      {state === 'focused' && (
        <>
          {/* Focused Determined Eyes */}
          <circle cx="49" cy="52" r="5" fill="#2C1D18" />
          <circle cx="71" cy="52" r="5" fill="#2C1D18" />
          <circle cx="50.5" cy="50.5" r="1.8" fill="#FFFFFF" />
          <circle cx="72.5" cy="50.5" r="1.8" fill="#FFFFFF" />
          {/* Focused Brows */}
          <path d="M43 45 L54 48" stroke="#7A4C1B" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M77 45 L66 48" stroke="#7A4C1B" strokeWidth="2.5" strokeLinecap="round" />
          {/* Subtle glasses/rim */}
          <rect x="42" y="46" width="14" height="11" rx="3" stroke="#F4D27C" strokeWidth="1.5" fill="none" opacity="0.8" />
          <rect x="64" y="46" width="14" height="11" rx="3" stroke="#F4D27C" strokeWidth="1.5" fill="none" opacity="0.8" />
          <line x1="56" y1="51" x2="64" y2="51" stroke="#F4D27C" strokeWidth="1.5" opacity="0.8" />
          {/* Determined small mouth */}
          <path d="M56 72 L64 72" stroke="#2C1D18" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}

      {state === 'curious' && (
        <>
          {/* Inquisitive wide eyes (one slightly bigger) */}
          <circle cx="48" cy="52" r="6" fill="#2C1D18" />
          <circle cx="72" cy="51" r="5" fill="#2C1D18" />
          <circle cx="46.5" cy="50" r="2" fill="#FFFFFF" />
          <circle cx="70.5" cy="49.5" r="1.5" fill="#FFFFFF" />
          {/* Raised brow */}
          <path d="M43 43 Q48 40 54 44" stroke="#7A4C1B" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          {/* Little question mouth */}
          <path d="M57 71 Q61 74 64 71" stroke="#2C1D18" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </>
      )}

      {state === 'concerned' && (
        <>
          {/* Caring concerned eyes */}
          <circle cx="49" cy="53" r="4.5" fill="#2C1D18" />
          <circle cx="71" cy="53" r="4.5" fill="#2C1D18" />
          <circle cx="50" cy="51.5" r="1.5" fill="#FFFFFF" />
          <circle cx="72" cy="51.5" r="1.5" fill="#FFFFFF" />
          {/* Worried / empathetic brows */}
          <path d="M44 47 Q49 44 54 47" stroke="#7A4C1B" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          <path d="M66 47 Q71 44 76 47" stroke="#7A4C1B" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          {/* Soft small mouth */}
          <path d="M56 73 Q60 71 64 73" stroke="#2C1D18" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </>
      )}

      {state === 'resting' && (
        <>
          {/* Sleeping eyes (~ ~) */}
          <path d="M44 54 Q49 57 54 54" stroke="#2C1D18" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          <path d="M66 54 Q71 57 76 54" stroke="#2C1D18" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          {/* Peaceful smile */}
          <path d="M55 71 Q60 74 65 71" stroke="#2C1D18" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          {/* Little Zzz floating */}
          <text x="82" y="38" fill="#F4D27C" fontSize="11" fontWeight="bold" fontFamily="sans-serif">z</text>
          <text x="91" y="28" fill="#F4D27C" fontSize="13" fontWeight="bold" fontFamily="sans-serif">Z</text>
        </>
      )}

      {state === 'encouraging' && (
        <>
          {/* Confident wink */}
          <path d="M44 53 Q49 48 54 53" stroke="#2C1D18" strokeWidth="3" strokeLinecap="round" fill="none" />
          <circle cx="71" cy="52" r="5" fill="#2C1D18" />
          <circle cx="72.5" cy="50.5" r="1.8" fill="#FFFFFF" />
          {/* Warm smile */}
          <path d="M53 70 Q60 76 67 70" stroke="#2C1D18" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          <circle cx="79" cy="63" r="4.5" fill="#FF8A8A" opacity="0.3" />
        </>
      )}

      {state === 'celebration' && (
        <>
          {/* Sparkling eyes */}
          <path d="M44 53 Q49 46 54 53" stroke="#2C1D18" strokeWidth="3" strokeLinecap="round" fill="none" />
          <path d="M66 53 Q71 46 76 53" stroke="#2C1D18" strokeWidth="3" strokeLinecap="round" fill="none" />
          {/* Wide joyful mouth */}
          <path d="M52 70 Q60 80 68 70 Z" fill="#E26D6D" stroke="#2C1D18" strokeWidth="2" strokeLinejoin="round" />
          {/* Cheerful blush */}
          <circle cx="38" cy="63" r="5" fill="#FF8A8A" opacity="0.45" />
          <circle cx="82" cy="63" r="5" fill="#FF8A8A" opacity="0.45" />
          {/* Confetti stars */}
          <path d="M22 25 L24 20 L26 25 L31 27 L26 29 L24 34 L22 29 L17 27 Z" fill="#F4D27C" />
          <path d="M96 22 L98 18 L100 22 L104 24 L100 26 L98 30 L96 26 L92 24 Z" fill="#FFD700" />
        </>
      )}

      {state === 'idle' && (
        <>
          {/* Calm gentle open eyes */}
          <circle cx="49" cy="52" r="4.5" fill="#2C1D18" />
          <circle cx="71" cy="52" r="4.5" fill="#2C1D18" />
          <circle cx="50" cy="50.5" r="1.5" fill="#FFFFFF" />
          <circle cx="72" cy="50.5" r="1.5" fill="#FFFFFF" />
          {/* Relaxed gentle smile */}
          <path d="M54 71 Q60 75 66 71" stroke="#2C1D18" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </>
      )}
    </svg>
  );
}
