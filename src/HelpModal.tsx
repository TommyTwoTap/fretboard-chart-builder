import React from 'react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
    >
      <div
        className="relative max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 text-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-4 flex items-start justify-between border-b border-slate-200 pb-3">
          <div>
            <h2 id="help-modal-title" className="text-xl font-bold text-slate-900">
              Help &amp; About: Fretboard Chart Builder
            </h2>
            <p className="text-sm text-slate-500">
              How to use the app and read Ted Greene–style chord diagrams
            </p>
          </div>
          <button
            onClick={onClose}
            className="ml-4 rounded-lg px-2.5 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close help"
          >
            ✕
          </button>
        </div>

        {/* Section 1: Reading Ted Greene Diagrams */}
        <section className="mb-6">
          <h3 className="mb-2 text-base font-bold text-slate-900">
            Reading Ted Greene Note Order (Symbols)
          </h3>
          <p className="mb-3 text-sm leading-relaxed text-slate-700">
            Ted Greene used geometric shapes on a single fretboard grid to show{' '}
            <strong>moving voices and the order in which notes are played</strong>. Play the
            shapes in the following sequence:
          </p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-lg font-bold text-white">
                ●
              </span>
              <div className="text-sm">
                <div className="font-bold text-slate-900">1st: Solid Dot (Circle)</div>
                <div className="text-slate-600">Play these notes first (the base chord).</div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-slate-900 text-lg font-bold text-slate-900">
                ✕
              </span>
              <div className="text-sm">
                <div className="font-bold text-slate-900">2nd: X</div>
                <div className="text-slate-600">Play second (moves from the dot on that string).</div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-slate-900 text-base font-bold text-slate-900">
                ▲
              </span>
              <div className="text-sm">
                <div className="font-bold text-slate-900">3rd: Triangle</div>
                <div className="text-slate-600">Play third (next melodic or harmonic move).</div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-slate-900 text-base font-bold text-slate-900">
                ■
              </span>
              <div className="text-sm">
                <div className="font-bold text-slate-900">4th: Square</div>
                <div className="text-slate-600">Play fourth (next resolution or extension).</div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3 sm:col-span-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
                  <polygon
                    points="12,3 18.5,12 12,21 5.5,12"
                    fill="none"
                    stroke="#D97706"
                    strokeWidth="2.2"
                  />
                </svg>
              </span>
              <div className="text-sm">
                <div className="font-bold text-amber-900">5th: Diamond (Star)</div>
                <div className="text-amber-800">
                  Optional fifth voice, alternate fingering, or final melodic move.
                </div>
              </div>
            </div>
          </div>

          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            <strong>Quick tip:</strong> If a string only has a dot (●), hold that note while the
            other voices move through <strong>X → ▲ → ■ → Diamond</strong>. If a string shows both
            a dot and another shape, play the dot first, then move your finger to the next shape in
            order.
          </p>
        </section>

        {/* Section 2: Using the App */}
        <section className="mb-6">
          <h3 className="mb-2 text-base font-bold text-slate-900">Using the App</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
            <li>
              <strong>Place notes:</strong> Select a symbol/shape (Dot, X, Triangle, Square, or
              Diamond) and tap any fret position on the grid to add or remove a note.
            </li>
            <li>
              <strong>Open &amp; muted strings:</strong> Use the area above the nut/top fret to mark
              open strings or strings that should not be played.
            </li>
            <li>
              <strong>Labels &amp; fret numbers:</strong> Set the starting fret and chord title so
              diagrams clearly show their position on the neck.
            </li>
            <li>
              <strong>Audio playback:</strong> Tap the play button to audition the chord or sequence
              using built-in Web Audio synthesis.
            </li>
          </ul>
        </section>

        {/* Section 3: iPad / Mobile Audio Tip */}
        <section className="mb-5">
          <h3 className="mb-2 text-base font-bold text-slate-900">No Sound on iPad or iPhone?</h3>
          <p className="text-sm leading-relaxed text-slate-700">
            On iPadOS and iOS, Web Audio follows the <strong>Silent Mode</strong> setting (even if
            YouTube or Spotify plays normally). Swipe down to open <strong>Control Center</strong>{' '}
            and make sure the <strong>Bell icon (Silent Mode)</strong> is turned <strong>off</strong>,
            then turn up your device volume.
          </p>
        </section>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 pt-3">
          <span className="text-xs text-slate-400">
            Fretboard Chart Builder · Built for guitarists &amp; educators
          </span>
          <button
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
