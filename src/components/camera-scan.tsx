"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Scans a barcode with the phone's camera (for staff without a scanner machine). Reads the shop's labels (Code 128)
 * and phone boxes (Code 128 / EAN). Closes itself on the first good read.
 */
export function CameraScan({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);

  useEffect(() => {
    let controls: { stop: () => void } | null = null;
    let cancelled = false;
    (async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.EAN_13, BarcodeFormat.CODE_39, BarcodeFormat.QR_CODE]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 });
        if (cancelled || !video.current) return;
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          video.current,
          (result) => {
            if (!result || done.current) return;
            done.current = true;
            if (navigator.vibrate) navigator.vibrate(80);
            controls?.stop();
            onCode(result.getText());
          },
        );
      } catch (e) {
        const name = e instanceof Error ? e.name : "";
        setError(name === "NotAllowedError" ? "Camera permission was refused. Allow the camera for this site in the browser settings and try again."
          : name === "NotFoundError" ? "No camera found on this device." : "The camera could not start. Close other apps using the camera and try again.");
      }
    })();
    return () => { cancelled = true; controls?.stop(); };
  }, [onCode]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Scan with camera" className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="flex items-center justify-between p-4 text-white">
        <span className="font-semibold">Point the camera at the barcode</span>
        <button onClick={onClose} className="rounded-lg bg-white/15 px-3 py-2 text-sm font-semibold">Close</button>
      </div>
      <div className="relative flex-1">
        <video ref={video} className="h-full w-full object-cover" muted playsInline />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-32 w-[80%] max-w-md rounded-2xl border-4 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
        </div>
        {error && <div className="absolute inset-x-4 bottom-6 rounded-xl bg-white p-3 text-sm text-red-700">{error}</div>}
      </div>
      <p className="p-4 text-center text-xs text-white/70">Hold the phone steady, 10 to 20 cm away. Works with the shop labels and phone box barcodes.</p>
    </div>
  );
}
