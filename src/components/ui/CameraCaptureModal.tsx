import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2 } from 'lucide-react';
import {
  MAX_IMAGE_DIMENSION,
  preparePhotoFromSourceElement,
  type PreparedGarmentPhoto,
} from '../../utils/image';
import { ModalShell } from './ModalShell';

interface CameraCaptureModalProps {
  onCapture: (prepared: PreparedGarmentPhoto) => void;
  onClose: () => void;
}

export function CameraCaptureModal({ onCapture, onClose }: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string>('');
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(
          'Tu navegador no permite abrir la cámara en directo aquí. Usa "Subir desde galería" para tomar o elegir una foto.',
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setReady(true);
        }
      } catch {
        setError(
          'No se obtuvo permiso de cámara. Puedes otorgarlo en tu navegador o elegir una fotografía desde tu dispositivo.',
        );
      }
    }
    startCamera();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function handleSnap() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || capturing) return;
    setCapturing(true);
    try {
      const prepared = await preparePhotoFromSourceElement(
        video,
        video.videoWidth,
        video.videoHeight,
        MAX_IMAGE_DIMENSION,
      );
      streamRef.current?.getTracks().forEach((t) => t.stop());
      onCapture(prepared);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo capturar y optimizar la fotografía.',
      );
    } finally {
      setCapturing(false);
    }
  }

  return (
    <ModalShell title="Tomar fotografía" onClose={onClose}>
      {error ? (
        <div className="space-y-4 py-2">
          <p className="rounded-[14px] bg-[var(--cl-soft)] p-3.5 text-[13px] text-[var(--cl-ink)]">
            {error}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="cl-btn-sec min-h-[44px] w-full rounded-[14px] px-4 py-2.5 font-bold"
          >
            Volver
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-[18px] bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="aspect-[4/3] w-full object-cover"
            />
            {!ready && (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 p-4 text-center text-white"
              >
                <Loader2 className="h-6 w-6 animate-spin" />
                <p className="text-[12.5px] font-semibold">
                  Activando la cámara del dispositivo…
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={!ready || capturing}
            onClick={() => void handleSnap()}
            className="cl-grad flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] px-4 py-3 font-bold text-white disabled:opacity-50"
          >
            {capturing ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Camera className="h-5 w-5" />
            )}
            <span>
              {capturing
                ? 'Optimizando y comprimiendo captura…'
                : 'Capturar fotografía'}
            </span>
          </button>
        </div>
      )}
    </ModalShell>
  );
}
