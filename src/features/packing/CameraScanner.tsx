import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

type Detector = {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
};
type DetectorClass = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

const wantedFormats = ['code_128', 'code_39', 'ean_13', 'itf', 'qr_code'];

function detectorClass() {
  return (window as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
}

/** Pembaca barcode bawaan browser, tersedia antara lain di Chrome Android. */
export function canScanWithCamera() {
  return (
    detectorClass() !== undefined &&
    navigator.mediaDevices?.getUserMedia !== undefined
  );
}

export function CameraScanner({
  onScan,
  onClose,
}: {
  onScan: (code: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const handleScan = useEffectEvent(onScan);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer = 0;

    async function start() {
      const Detector = detectorClass();
      const element = video.current;
      if (!Detector || !element) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      element.srcObject = stream;
      await element.play();
      const supported = await Detector.getSupportedFormats();
      const detector = new Detector({
        formats: wantedFormats.filter((format) => supported.includes(format)),
      });

      async function read() {
        if (stopped || !element) return;
        // Satu gambar bisa gagal dibaca saat kamera masih menyesuaikan fokus.
        const codes = await detector.detect(element).catch(() => []);
        if (stopped) return;
        if (codes[0]?.rawValue) handleScan(codes[0].rawValue);
        else timer = window.setTimeout(() => void read(), 200);
      }
      await read();
    }

    start().catch((reason: unknown) => {
      if (stopped) return;
      setError(
        reason instanceof DOMException && reason.name === 'NotAllowedError'
          ? 'Izin kamera ditolak. Izinkan kamera di pengaturan browser, atau ketik nomornya.'
          : 'Kamera tidak dapat dibuka. Ketik nomornya atau pakai alat scan.',
      );
    });

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="text-sm text-danger-foreground">
          {error}
        </p>
      ) : (
        <>
          <video
            ref={video}
            muted
            playsInline
            aria-label="Gambar kamera"
            className="aspect-video w-full max-w-lg rounded-lg bg-black object-cover"
          />
          <p className="text-sm text-muted-foreground">
            Arahkan kamera ke barcode sampai terbaca.
          </p>
        </>
      )}
      <Button type="button" variant="outline" onClick={onClose}>
        Tutup kamera
      </Button>
    </div>
  );
}
