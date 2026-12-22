// The stage's small chrome pieces: the plain media glyphs on the control bar and the one-line
// source credit, which sits off the map and opens to its full text on hover, focus, or tap.

import { useEffect, useId, useLayoutEffect, useState } from 'react';

/** GlyphProps holds what every media glyph takes. */
interface GlyphProps {
  /** size is the glyph's width and height in px. */
  size?: number;
}

/** PlayGlyph is the standard play triangle. */
export function PlayGlyph({ size = 18 }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.2v13.6a1 1 0 0 0 1.53.85l10.9-6.8a1 1 0 0 0 0-1.7L9.53 4.35A1 1 0 0 0 8 5.2z" />
    </svg>
  );
}

/** PauseGlyph is the standard pause bars. */
export function PauseGlyph({ size = 18 }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4.2" height="14" rx="1.2" />
      <rect x="13.8" y="5" width="4.2" height="14" rx="1.2" />
    </svg>
  );
}

/** SpeakerGlyphProps holds the speaker glyph's state. */
interface SpeakerGlyphProps extends GlyphProps {
  /** on draws sound waves when true and a cross when false. */
  on: boolean;
}

/** SpeakerGlyph is the standard speaker, with waves when sound is on and a cross when it is off. */
export function SpeakerGlyph({ on, size = 20 }: SpeakerGlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 9.3h3.3L11.6 5.4v13.2L6.8 14.7H3.5z" fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
      {on ? (
        <path d="M15 9.4a3.8 3.8 0 0 1 0 5.2M17.7 6.8a7.6 7.6 0 0 1 0 10.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      ) : (
        <path d="M15.6 9.6l4.8 4.8M20.4 9.6l-4.8 4.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      )}
    </svg>
  );
}

/** CreditLineProps holds the credit text and the stage's chrome measure. */
interface CreditLineProps {
  /** text is every source and license the ground and placements need credited. */
  text: string;
  /** onLayout measures the stage's chrome again, so labels clear the open credit. */
  onLayout: () => void;
  /** place is where the line sits: in the strip above the stage on phone and tablet, where the
   * full text opens over the stage, or at the top of the side panel on desk, where it opens in
   * place and pushes the panel down. */
  place: 'strip' | 'panel';
}

/** CreditLine shows the sources as one small line that ends in an ellipsis when it runs long, and
 * opens a card with the whole text on mouse hover, keyboard focus, or a tap. */
export function CreditLine({ text, onLayout, place }: CreditLineProps) {
  const id = useId();
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [keyed, setKeyed] = useState(false);
  const open = hover || pinned || keyed;
  useLayoutEffect(onLayout, [open, text, onLayout]);
  const shut = () => {
    setHover(false);
    setPinned(false);
    setKeyed(false);
  };
  // While open, Escape closes the card first. It listens ahead of the stage and marks the press
  // used, so the same press does not also leave the scene.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setHover(false);
      setPinned(false);
      setKeyed(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  return (
    <div className="flex min-w-0 flex-1">
      <div
        className={`pointer-events-auto relative flex min-w-0 max-w-full ${place === 'panel' ? 'flex-col' : ''}`}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setHover(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setHover(false);
        }}
      >
        {/* The button reaches past the line for a finger; only the line itself is chrome. */}
        <button
          type="button"
          data-ui
          data-credit
          aria-expanded={open}
          aria-controls={id}
          className="-my-3 flex min-w-0 max-w-full cursor-pointer rounded-md py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#f0d36a]/70"
          onClick={() => setPinned((v) => !v)}
          onFocus={(e) => setKeyed(e.currentTarget.matches(':focus-visible'))}
          onBlur={shut}
          >
          <span
            data-chrome=""
            className={`block min-w-0 truncate text-[10px] leading-4 transition-colors sm:text-[10.5px] ${open ? 'text-[#efe4c8]/85' : 'text-[#efe4c8]/55'}`}
          >
            <span className="mr-1.5 font-semibold uppercase tracking-[0.12em] text-[#efe4c8]/70">Sources</span>
            {text}
          </span>
        </button>
        {open && (
          <div
            id={id}
            role="note"
            data-ui
            data-chrome=""
            className={place === 'panel'
              ? 'mt-2 rounded-xl border border-white/10 bg-[#0a0c10] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#efe4c8]/85'
              : 'absolute right-0 top-full z-10 mt-2 w-[min(440px,calc(100vw-24px))] rounded-xl border border-white/10 bg-[#0a0c10]/90 px-3.5 py-2.5 text-[12px] leading-relaxed text-[#efe4c8]/85 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-md'}
            style={{ textShadow: 'none' }}
          >
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#efe4c8]/55">Sources</div>
            {text}
          </div>
        )}
      </div>
    </div>
  );
}
