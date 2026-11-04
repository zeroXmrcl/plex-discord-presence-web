// Full-screen WebGPU background from the "shaders" package (bundled at build
// time): amber ink (InkFlow) swirling on a near-black page. If WebGPU is
// missing or fails, the canvas stays invisible and the static CSS gradient
// behind it (.bg-fallback) is all you see.

const PRESET = {
  components: [
    {
      type: 'InkFlow',
      id: 'ink',
      props: {
        // Cycle mostly through warm amber, with a deeper orange and a pale
        // gold for variety.
        colorMode: 'custom',
        color1: '#EFAB2C',
        color2: '#E2701F',
        color3: '#FFD98A',
        colorSpeed: 0.35,
        radius: 0.25,
        force: 1,
        curl: 30,
        decay: 1.2,
        momentum: 0.75,
      },
    },
  ],
};

// The library's documented terminal error reasons (see ShaderOptions.onError).
const TERMINAL_ERRORS = new Set([
  'unsupported', 'no-adapter', 'no-device', 'init-failed', 'device-lost', 'out-of-memory',
  'gpu-error', 'render-failed', 'limit-exceeded', 'unrecoverable', 'rebuild_failed',
]);

// InkFlow only paints where the pointer moves. So that the page is alive
// without anyone touching it, an invisible "brush" drifts along a slow,
// never-repeating curve and feeds the shader the same mousemove events a real
// pointer would. When the visitor moves the mouse (or a finger), the brush
// hands over to them, and glides back to its curve after a few idle seconds.
function startAutoBrush() {
  let x = innerWidth / 2;
  let y = innerHeight / 2;
  let lastReal = -Infinity;
  let raf = 0;

  const onReal = (e) => {
    if (!e.isTrusted) return; // ignore our own synthetic events
    const p = e.touches ? e.touches[0] : e;
    if (!p) return;
    x = p.clientX;
    y = p.clientY;
    lastReal = performance.now();
  };
  addEventListener('mousemove', onReal, { passive: true });
  addEventListener('touchmove', onReal, { passive: true });

  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - lastReal < 2500) return; // the visitor is painting
    const t = now / 1000;
    const w = innerWidth;
    const h = innerHeight;
    // Sum of slow sines: a smooth, wandering path that covers the screen.
    const tx = w * (0.5 + 0.34 * Math.sin(t * 0.23) + 0.1 * Math.sin(t * 0.61 + 1.3));
    const ty = h * (0.5 + 0.3 * Math.sin(t * 0.31 + 0.7) + 0.1 * Math.cos(t * 0.53));
    x += (tx - x) * 0.04;
    y += (ty - y) * 0.04;
    dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

export async function startBackground(canvas, reducedMotion) {
  if (!canvas || !('gpu' in navigator)) return;

  let shader;
  let stopBrush = null;
  try {
    // Loaded on demand, so browsers without WebGPU never download it.
    const { createShader, isWebGPUSupported } = await import('shaders/js');
    if (!isWebGPUSupported()) return;

    shader = await createShader(canvas, PRESET, {
      disableTelemetry: true, // never send usage data to shaders.com
      onReady: () => {
        canvas.classList.add('is-ready');
        stopBrush = startAutoBrush();
        // Reduced motion: paint for a moment, then keep it as a still image.
        if (reducedMotion.matches) {
          setTimeout(() => { stopBrush?.(); shader?.pause(); }, 2500);
        }
      },
      onError: (reason) => {
        // Recoverable device losses rebuild themselves; on a terminal error
        // hide the canvas so the static gradient shows again.
        if (TERMINAL_ERRORS.has(reason)) {
          stopBrush?.();
          canvas.classList.remove('is-ready');
        }
      },
    });
  } catch {
    stopBrush?.();
    canvas.classList.remove('is-ready');
    return;
  }

  reducedMotion.addEventListener?.('change', (e) => {
    if (e.matches) {
      stopBrush?.();
      stopBrush = null;
      shader.pause();
    } else {
      shader.resume();
      stopBrush ??= startAutoBrush();
    }
  });
}
