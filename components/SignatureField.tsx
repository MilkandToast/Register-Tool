"use client";

import type { RefObject } from "react";

// The signature box with Undo (last stroke) and Clear.
export function SignatureField({
  canvasRef,
  hasInk,
  undo,
  clear,
  disabled,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  hasInk: boolean;
  undo: () => void;
  clear: () => void;
  disabled: boolean;
}) {
  const link = "min-h-11 px-2 text-sm font-medium text-brand-600 hover:underline disabled:text-slate-400 disabled:no-underline";
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="label mb-0">Your signature</span>
        <div className="-mr-2 flex">
          <button type="button" onClick={undo} className={link} disabled={disabled || !hasInk}>Undo</button>
          <button type="button" onClick={clear} className={link} disabled={disabled || !hasInk}>Clear</button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className="h-56 w-full touch-none rounded-xl border-2 border-dashed border-slate-300 bg-white sm:h-48"
        aria-label="Signature pad. Sign with your finger, a stylus or the mouse."
      />
    </div>
  );
}
