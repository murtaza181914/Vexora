import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Eye,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type { ChatAttachment } from '../types/vexora';

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onAttach: (attachment: ChatAttachment) => void;
  onOpenLiveVision?: () => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  onClose,
  onAttach,
  onOpenLiveVision,
}) => {
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [streamReady, setStreamReady] = useState(false);
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStreamReady(false);
  }, []);

  const startStream = useCallback(
    async (facing: 'user' | 'environment') => {
      stopTracks();
      setError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStreamReady(true);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Camera permission was denied or no camera device was found.'
        );
      }
    },
    [stopTracks]
  );

  useEffect(() => {
    if (!open) {
      stopTracks();
      setCapturedPhotoUrl(null);
      setError(null);
      return;
    }
    if (!capturedPhotoUrl) {
      void startStream(facingMode);
    }
    return () => {
      stopTracks();
    };
  }, [open, facingMode, startStream, stopTracks, capturedPhotoUrl]);

  if (!open) return null;

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    stopTracks();
    setCapturedPhotoUrl(dataUrl);
  };

  const handleConfirmPhoto = () => {
    if (!capturedPhotoUrl) return;
    const base64 = capturedPhotoUrl.split(',')[1] || '';
    const size = Math.round((base64.length * 3) / 4);
    onAttach({
      id: `cam-photo-${Date.now()}`,
      name: `camera-snapshot-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.jpg`,
      mimeType: 'image/jpeg',
      size,
      dataBase64: base64,
      previewUrl: capturedPhotoUrl,
    });
    onClose();
  };

  const handleRetake = () => {
    setCapturedPhotoUrl(null);
    void startStream(facingMode);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Camera Snapshot Studio"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] overflow-hidden shadow-2xl">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="inline-flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-white">
            <Camera className="h-3.5 w-3.5 text-cyan-500" />
            <span>Camera Snapshot</span>
          </div>

          <div className="flex items-center gap-2">
            {onOpenLiveVision && (
              <button
                type="button"
                onClick={() => {
                  stopTracks();
                  onClose();
                  onOpenLiveVision();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Live Vision</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close camera modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div className="relative aspect-video bg-black flex items-center justify-center">
          {capturedPhotoUrl ? (
            <img
              src={capturedPhotoUrl}
              alt="Captured camera snapshot"
              className="h-full w-full object-contain"
            />
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          )}

          {!capturedPhotoUrl && !error && !streamReady && (
            <p className="absolute text-xs text-slate-300">Starting camera...</p>
          )}
        </div>

        {error && (
          <div className="mx-5 mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Controls Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <button
            type="button"
            disabled={Boolean(capturedPhotoUrl)}
            onClick={() => setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 disabled:opacity-40 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Flip Camera</span>
          </button>

          <div className="flex items-center gap-2">
            {capturedPhotoUrl ? (
              <>
                <button
                  type="button"
                  onClick={handleRetake}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPhoto}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-md"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Attach Photo</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!streamReady}
                onClick={handleCapturePhoto}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md disabled:opacity-40 whitespace-nowrap"
              >
                <Camera className="h-4 w-4" />
                <span>Capture Snapshot</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
