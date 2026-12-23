import { useEffect, useMemo, useRef } from 'react';
import { useAppStore } from '../store';
import { getFallbackSkin, renderHeadToCanvas } from '../lib/skin';

/** Resolves the best available skin data URL (remote skin or hand-drawn fallback). */
export function useSkinDataUrl(name: string): string {
  const key = name.trim().toLowerCase();
  const cached = useAppStore((s) => s.skins[key]);
  const fetchSkin = useAppStore((s) => s.fetchSkin);
  const fallback = useMemo(() => getFallbackSkin(name), [name]);

  useEffect(() => {
    if (key) void fetchSkin(name);
  }, [key, name, fetchSkin]);

  return cached?.dataUrl || fallback;
}

interface SkinFaceProps {
  name: string;
  size?: number;
  radius?: number;
  className?: string;
}

/** Crisp pixel-art head avatar rendered from the skin texture. */
export function SkinFace({ name, size = 36, radius = 10, className }: SkinFaceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dataUrl = useSkinDataUrl(name);

  useEffect(() => {
    if (!canvasRef.current) return;
    return renderHeadToCanvas(canvasRef.current, dataUrl);
  }, [dataUrl]);

  return (
    <span
      className={`skin-face ${className || ''}`}
      style={{ width: size, height: size, borderRadius: radius }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} width={8} height={8} />
    </span>
  );
}
