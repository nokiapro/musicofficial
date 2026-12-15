import React, { useEffect, useRef } from 'react';
import { useMusic } from '../../context/MusicContext';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  opacity: number;
  spriteIndex: number;
  rotation: number;
  rotationSpeed: number;
}

interface SnowfallOverlayProps {
  /** Render inside a modal/container instead of full-window fixed overlay */
  contained?: boolean;
  /** CSS selector for the player bar whose top edge stops falling snow */
  stopSelector?: string;
  /** Optional z-index or positioning class override */
  className?: string;
}

interface StopBounds {
  top: number;
  left: number;
  right: number;
}

/**
 * Creates small offscreen sprites for soft radial snow particles and delicate crystal flakes.
 */
function createSnowSprites(): HTMLCanvasElement[] {
  const sprites: HTMLCanvasElement[] = [];

  // 0: Soft glowing powder snowflake
  const s0 = document.createElement('canvas');
  s0.width = 24;
  s0.height = 24;
  const ctx0 = s0.getContext('2d');
  if (ctx0) {
    const g = ctx0.createRadialGradient(12, 12, 0.5, 12, 12, 11);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    g.addColorStop(0.4, 'rgba(224, 242, 254, 0.78)');
    g.addColorStop(0.75, 'rgba(186, 230, 253, 0.25)');
    g.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx0.fillStyle = g;
    ctx0.beginPath();
    ctx0.arc(12, 12, 11, 0, Math.PI * 2);
    ctx0.fill();
  }
  sprites.push(s0);

  // 1: Crisp icy-blue snow particle
  const s1 = document.createElement('canvas');
  s1.width = 20;
  s1.height = 20;
  const ctx1 = s1.getContext('2d');
  if (ctx1) {
    const g = ctx1.createRadialGradient(10, 10, 0.4, 10, 10, 9);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.5, 'rgba(240, 249, 255, 0.65)');
    g.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx1.fillStyle = g;
    ctx1.beginPath();
    ctx1.arc(10, 10, 9, 0, Math.PI * 2);
    ctx1.fill();
  }
  sprites.push(s1);

  // 2: Delicate 6-branch ice crystal flake
  const s2 = document.createElement('canvas');
  s2.width = 32;
  s2.height = 32;
  const ctx2 = s2.getContext('2d');
  if (ctx2) {
    const g = ctx2.createRadialGradient(16, 16, 1, 16, 16, 14);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
    g.addColorStop(0.65, 'rgba(186, 230, 253, 0.14)');
    g.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx2.fillStyle = g;
    ctx2.beginPath();
    ctx2.arc(16, 16, 14, 0, Math.PI * 2);
    ctx2.fill();

    ctx2.save();
    ctx2.translate(16, 16);
    ctx2.strokeStyle = 'rgba(240, 249, 255, 0.92)';
    ctx2.lineWidth = 1.25;
    ctx2.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx2.save();
      ctx2.rotate((i * Math.PI) / 3);
      ctx2.beginPath();
      ctx2.moveTo(0, 0);
      ctx2.lineTo(0, -10.5);
      ctx2.moveTo(0, -6);
      ctx2.lineTo(-2.6, -8.3);
      ctx2.moveTo(0, -6);
      ctx2.lineTo(2.6, -8.3);
      ctx2.stroke();
      ctx2.restore();
    }
    ctx2.restore();
  }
  sprites.push(s2);

  return sprites;
}

export const SnowfallOverlay: React.FC<SnowfallOverlayProps> = ({
  contained = false,
  stopSelector = '[data-snow-stop="player"]',
  className,
}) => {
  const { isSnowEnabled } = useMusic();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isSnowEnabled) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const prefersReducedMotion = Boolean(reducedMotionQuery?.matches);

    const sprites = createSnowSprites();
    let width = 0;
    let height = 0;
    let containerLeft = 0;
    let containerTop = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let flakes: Snowflake[] = [];
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let stopBounds: StopBounds | null = null;
    let isCoveredByModal = false;

    const getTargetCount = (w: number) => {
      if (prefersReducedMotion) return w < 768 ? 12 : 20;
      if (w < 768) return 24;
      return Math.min(50, Math.max(36, Math.round(w / 34)));
    };

    const createFlake = (spawnAtTop: boolean, maxStartHeight?: number): Snowflake => {
      const depth = 0.25 + Math.random() * 0.75;
      const isCrystal = depth > 0.78 && Math.random() < 0.24;
      const radius = isCrystal
        ? 4.2 + Math.random() * 2.4
        : 1.3 + depth * 2.5 + Math.random() * 0.6;
      const usableHeight = Math.max(80, maxStartHeight ?? height);

      return {
        x: Math.random() * Math.max(1, width),
        y: spawnAtTop ? -12 - Math.random() * 60 : Math.random() * usableHeight,
        radius,
        speedY: 15 + depth * 20 + Math.random() * 4,
        speedX: 2.5 + Math.random() * 6.5,
        swayAmp: 8 + depth * 14,
        swayFreq: 0.35 + Math.random() * 0.55,
        swayPhase: Math.random() * Math.PI * 2,
        opacity: isCrystal ? 0.55 + Math.random() * 0.3 : 0.28 + depth * 0.52,
        spriteIndex: isCrystal ? 2 : Math.random() < 0.55 ? 0 : 1,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.45,
      };
    };

    const measureBounds = () => {
      const host = contained ? canvas.parentElement : null;
      if (host) {
        const hostRect = host.getBoundingClientRect();
        width = Math.max(1, Math.round(hostRect.width));
        height = Math.max(1, Math.round(hostRect.height));
        containerLeft = hostRect.left;
        containerTop = hostRect.top;
      } else {
        width = window.innerWidth;
        height = window.innerHeight;
        containerLeft = 0;
        containerTop = 0;
      }

      // Pause global snowfall while a full-screen modal player with its own snow layer is active
      if (!contained) {
        isCoveredByModal = Boolean(document.querySelector('[data-snow-modal-active="true"]'));
      } else {
        isCoveredByModal = false;
      }

      if (stopSelector) {
        const searchRoot: ParentNode = contained && canvas.parentElement ? canvas.parentElement : document;
        const stopEl = searchRoot.querySelector(stopSelector) as HTMLElement | null;
        if (stopEl) {
          const r = stopEl.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            stopBounds = {
              top: r.top - containerTop,
              left: r.left - containerLeft,
              right: r.right - containerLeft,
            };
          } else {
            stopBounds = null;
          }
        } else {
          stopBounds = null;
        }
      } else {
        stopBounds = null;
      }
    };

    const resize = () => {
      measureBounds();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const initialCap = stopBounds && stopBounds.top > 40 ? stopBounds.top : height;
      const target = getTargetCount(width);
      if (flakes.length === 0) {
        flakes = Array.from({ length: target }, () => createFlake(false, initialCap));
      } else if (flakes.length < target) {
        while (flakes.length < target) {
          flakes.push(createFlake(true, initialCap));
        }
      } else if (flakes.length > target) {
        flakes = flakes.slice(0, target);
      }
    };

    let lastMeasureAt = 0;

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (now - lastMeasureAt > 250) {
        lastMeasureAt = now;
        measureBounds();
      }

      if (isCoveredByModal) {
        ctx.clearRect(0, 0, width, height);
        if (!prefersReducedMotion && !document.hidden) {
          rafId = window.requestAnimationFrame(drawFrame);
        }
        return;
      }

      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        const hitsPlayerStop =
          stopBounds !== null &&
          f.x >= stopBounds.left - 2 &&
          f.x <= stopBounds.right + 2 &&
          stopBounds.top > 24;
        const maxY = hitsPlayerStop && stopBounds ? stopBounds.top : height;

        if (!prefersReducedMotion) {
          f.y += f.speedY * dt;
          f.x += f.speedX * dt + Math.cos(elapsed * f.swayFreq + f.swayPhase) * f.swayAmp * dt;
          f.rotation += f.rotationSpeed * dt;

          if (f.y >= maxY + (hitsPlayerStop ? 0 : 14)) {
            flakes[i] = createFlake(true, maxY);
            continue;
          }
          if (f.x > width + 20) f.x = -16;
          if (f.x < -20) f.x = width + 16;
        } else if (hitsPlayerStop && f.y >= maxY) {
          continue;
        }

        // Smooth fade at very top and gentle melt right on the player top rim / bottom edge
        let edgeFade = 1;
        if (f.y < 36) {
          edgeFade = Math.max(0, (f.y + 12) / 48);
        } else if (hitsPlayerStop) {
          if (f.y > maxY - 18) {
            edgeFade = Math.max(0, (maxY - f.y) / 18);
          }
        } else if (f.y > height - 26) {
          edgeFade = Math.max(0, (height - f.y + 8) / 34);
        }

        const alpha = f.opacity * edgeFade;
        if (alpha <= 0.01) continue;

        const sprite = sprites[f.spriteIndex];
        const drawSize = f.radius * 2.5;

        ctx.save();
        ctx.globalAlpha = alpha;
        if (f.spriteIndex === 2) {
          ctx.translate(f.x, f.y);
          ctx.rotate(f.rotation);
          ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        } else {
          ctx.drawImage(sprite, f.x - drawSize / 2, f.y - drawSize / 2, drawSize, drawSize);
        }
        ctx.restore();
      }

      if (!prefersReducedMotion && !document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        measureBounds();
        if (!prefersReducedMotion && !rafId) {
          lastTime = performance.now();
          rafId = window.requestAnimationFrame(drawFrame);
        }
      }
    };

    resize();
    lastTime = performance.now();
    if (prefersReducedMotion) {
      drawFrame(lastTime);
    } else {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    // Watch layout/modal/player appearance changes so snow stops & resumes accurately in real time
    const mutationObserver = new MutationObserver(() => {
      measureBounds();
      if (prefersReducedMotion) drawFrame(performance.now());
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-snow-stop', 'data-snow-modal-active'],
    });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        resize();
      });
      if (contained && canvas.parentElement) {
        resizeObserver.observe(canvas.parentElement);
      } else {
        resizeObserver.observe(document.body);
      }
    }

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isSnowEnabled, contained, stopSelector]);

  if (!isSnowEnabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`${contained ? 'absolute inset-0' : 'fixed inset-0'} pointer-events-none select-none ${
        className || 'z-[45]'
      }`}
    />
  );
};
