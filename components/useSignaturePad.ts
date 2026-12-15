"use client";

import { useEffect, useRef, useState } from "react";
import SignaturePad from "signature_pad";
import { exportSignature, PEN_COLOR } from "@/lib/signature";

// A signature pad on a canvas that stays sharp when the window is resized.
export function useSignaturePad() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef<SignaturePad | null>(null);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const pad = new SignaturePad(canvas, { penColor: PEN_COLOR, minWidth: 1, maxWidth: 2.8 });
    padRef.current = pad;
    const onEnd = () => setHasInk(!pad.isEmpty());
    pad.addEventListener("endStroke", onEnd);

    const resize = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const data = pad.toData();
      canvas.width = canvas.offsetWidth * ratio;
      canvas.height = canvas.offsetHeight * ratio;
      canvas.getContext("2d")!.scale(ratio, ratio);
      pad.clear();
      pad.fromData(data);
    };
    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      pad.removeEventListener("endStroke", onEnd);
      pad.off();
    };
  }, []);

  function clear() {
    padRef.current?.clear();
    setHasInk(false);
  }

  // remove the last stroke only
  function undo() {
    const pad = padRef.current;
    if (!pad) return;
    const data = pad.toData();
    data.pop();
    pad.fromData(data);
    setHasInk(data.length > 0);
  }

  function isEmpty() {
    return !padRef.current || padRef.current.isEmpty();
  }

  // small cropped PNG of the signature
  function toBlob(): Promise<Blob> {
    return exportSignature(canvasRef.current!, padRef.current!.toData());
  }

  return { canvasRef, hasInk, clear, undo, isEmpty, toBlob };
}
