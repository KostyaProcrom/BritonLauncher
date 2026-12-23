import { useEffect, useRef } from 'react';
import { IdleAnimation, SkinViewer } from 'skinview3d';
import { useSkinDataUrl } from './Avatar';

interface SkinModelProps {
  name: string;
  className?: string;
  interactive?: boolean;
  zoom?: number;
  fov?: number;
  /** Base yaw in radians (0 = facing camera). */
  yaw?: number;
  sway?: boolean;
}

/**
 * 3D paper-doll of the selected account rendered with skinview3d.
 * When `interactive` is on the model can be rotated by dragging
 * (zoom and panning stay disabled so the page keeps scrolling naturally).
 */
export function SkinModel({
  name,
  className,
  interactive = false,
  zoom = 0.8,
  fov = 34,
  yaw = -0.42,
  sway = true,
}: SkinModelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dataUrl = useSkinDataUrl(name);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let viewer: SkinViewer | null = null;
    let observer: ResizeObserver | null = null;
    let disposed = false;

    try {
      const width = Math.max(60, Math.round(container.clientWidth));
      const height = Math.max(60, Math.round(container.clientHeight));
      viewer = new SkinViewer({
        canvas,
        width,
        height,
        skin: dataUrl,
        model: 'auto-detect',
        fov,
        zoom,
        enableControls: interactive,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      });
      const v = viewer;
      v.renderer.setClearColor(0x000000, 0);
      v.controls.enableZoom = false;
      v.controls.enablePan = false;
      v.controls.enableRotate = interactive;
      if (interactive) {
        v.controls.minPolarAngle = Math.PI * 0.28;
        v.controls.maxPolarAngle = Math.PI * 0.7;
      }
      v.playerObject.rotation.y = yaw;
      v.cameraLight.intensity = 1.1;

      const anim = new IdleAnimation();
      anim.speed = 0.72;
      if (!interactive && sway) {
        anim.addAnimation((player, progress) => {
          player.rotation.y = yaw + Math.sin(progress * 1.15) * 0.24;
        });
      }
      v.animation = anim;

      observer = new ResizeObserver((entries) => {
        if (disposed) return;
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 4 || rect.height < 4) return;
        v.width = Math.round(rect.width);
        v.height = Math.round(rect.height);
      });
      observer.observe(container);
    } catch {
      // WebGL is unavailable: keep the stage backdrop so the card still looks good.
      container.classList.add('skin-model-fallback');
    }

    return () => {
      disposed = true;
      observer?.disconnect();
      try {
        viewer?.dispose();
      } catch {
        /* ignore */
      }
    };
  }, [dataUrl, interactive, zoom, fov, yaw, sway]);

  return (
    <div ref={containerRef} className={`skin-model ${className || ''}`}>
      <canvas ref={canvasRef} />
    </div>
  );
}
