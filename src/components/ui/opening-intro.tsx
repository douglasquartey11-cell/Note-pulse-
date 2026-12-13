"use client";

import { useEffect, useRef, useState } from "react";

const SESSION_KEY = "notepulse_intro_seen";
const DURATION_SECONDS = 3.6;

const NOTES = [
  "Neural circuits",
  "Synaptic plasticity",
  "Memory formation",
  "Active recall",
  "Spaced repetition",
  "Long-term memory",
  "Neuroscience",
] as const;

export function OpeningIntro() {
  const [phase, setPhase] = useState<"idle" | "playing" | "fading" | "done">(
    "idle"
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Respect reduced motion preference
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("done");
      return;
    }

    // Desktop app plays the identical native intro at 0ms launch before loading URL
    if (navigator.userAgent.includes("NotePulseDesktop")) {
      setPhase("done");
      return;
    }

    // Play once per browser session so in-app navigations stay instant
    try {
      if (window.sessionStorage.getItem(SESSION_KEY) === "1") {
        setPhase("done");
        return;
      }
      window.sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Storage blocked — play normally
    }

    setPhase("playing");
  }, []);

  useEffect(() => {
    if (phase !== "playing") return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setPhase("done");
      return;
    }

    let W = 0;
    let H = 0;
    let S = 1;
    let D = 1;
    let elapsed = 0;
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    let doneTimer: ReturnType<typeof setTimeout> | null = null;

    const clamp = (x: number) => Math.max(0, Math.min(1, x));
    const ease = (x: number) => {
      const c = clamp(x);
      return c * c * (3 - 2 * c);
    };
    const mix = (a: number, b: number, p: number) => a + (b - a) * p;

    const path = (points: Array<[number, number]>, close = false) => {
      ctx.beginPath();
      points.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (close) ctx.closePath();
    };

    const grad = (
      x: number,
      y: number,
      X: number,
      Y: number,
      colors: string[]
    ) => {
      const g = ctx.createLinearGradient(x, y, X, Y);
      colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
      return g;
    };

    const glow = (
      x: number,
      y: number,
      w: number,
      h: number,
      c: string,
      a: number
    ) => {
      ctx.save();
      ctx.globalAlpha *= clamp(a);
      ctx.translate(x, y);
      ctx.scale(w, h);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, c);
      g.addColorStop(1, `${c}00`);
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    };

    const line = (p: Array<[number, number]>, col: string | CanvasGradient, width = 1) => {
      path(p);
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      ctx.stroke();
    };

    const drawPage = (i: number, t: number, k: number) => {
      const j = i - 3;
      const depth = t * 1.2 - i * 0.21;
      const angle = j * 0.097 * (1 - k);
      const z = 1.1 + depth * 0.16;
      const spread = 1 - ease((t - 0.94) / 0.99);

      ctx.save();
      ctx.translate(
        j * 147 * spread * z,
        (-22 + 14 * j * j + Math.sin(t * 3 + i) * 13) * spread
      );
      ctx.rotate(angle - 0.14 * spread);
      ctx.transform((0.75 + 0.22 * Math.cos(j)) * z, -0.16 * j * spread, 0, z, 0, 0);
      ctx.globalAlpha =
        clamp((t + 0.12 - i * 0.027) * 4) *
        (1 - k) *
        (0.97 - Math.abs(j) * 0.13);

      ctx.beginPath();
      ctx.roundRect(-117, -155, 234, 310, 13);
      ctx.fillStyle = grad(-117, -155, 117, 155, [
        "#454681",
        "#1c1f49",
        "#0e1026",
      ]);
      ctx.fill();
      ctx.strokeStyle = grad(-117, -155, 117, 155, [
        "#e5eaff",
        "#7877db",
        "#3f446d",
        "#91f6f4",
      ]);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#babaff";
      ctx.font = "10px monospace";
      ctx.fillText(`BIO 201    /    0${i + 1}`, -94, -124);

      ctx.fillStyle = "#f6f6ff";
      ctx.font = "bold 17px 'Plus Jakarta Sans', Arial, sans-serif";
      ctx.fillText(NOTES[i], -94, -93, 193);

      for (let n = 0; n < 5; n++) {
        ctx.fillStyle = n === 2 ? "#9c95ff" : "#70769e";
        ctx.fillRect(-94, -73 + n * 11, 180 - (((i + n) * 37) % 62), 3);
      }

      for (let m = 0; m < 3; m++) {
        const p: Array<[number, number]> = [];
        for (let x = -94; x <= 94; x += 2) {
          p.push([
            x,
            37 + Math.sin(x * 0.044 + m * 0.8 + t * 2 + i) * 31 * Math.cos(x * 0.016),
          ]);
        }
        line(p, ["#6cfbe4", "#aaa2ff", "#7276ca"][m], 1.7);
      }

      line(
        [
          [-94, 82],
          [94, 82],
        ],
        "#72769d"
      );
      ctx.font = "10px monospace";
      ctx.fillStyle = "#bfc8f9";
      ctx.fillText(`FIG. 0${i + 1}   /   RESPONSE`, -94, 103);
      ctx.fillStyle = "#7678a9";
      ctx.fillRect(-94, 121, 122, 3);
      ctx.restore();
    };

    const draw = (t: number) => {
      const f = (a: number, b: number) => ease((t - a) / (b - a));
      const k = f(1.36, 2.07);
      const lock = f(2.22, 2.98);
      const burst = Math.exp(-Math.pow((t - 1.97) * 5, 2));
      const half = W / (2 * S);

      ctx.setTransform(D, 0, 0, D, 0, 0);
      ctx.fillStyle = "#060713";
      ctx.fillRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2);
      ctx.scale(S, S);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      glow(0, -28, 690, 455, "#4337ad", 0.45 + 0.33 * burst - 0.23 * lock);
      glow(-185, 55, 330, 230, "#186795", 0.22);
      glow(165, -72, 320, 235, "#7538d9", 0.19);

      for (let i = 0; i < 220; i++) {
        const a = i * 2.39996;
        const r =
          30 +
          ((i * 127) % 660) *
            (1 - 0.6 * f(1.1, 1.88) + 0.65 * f(1.88, 2.65));
        const x = Math.cos(a) * r * 1.6;
        const y = Math.sin(a) * r * 0.8;
        const v = 1 + 0.085 * burst;
        ctx.globalAlpha =
          (0.16 + 0.22 * (1 + Math.sin(i + t * 3))) * (1 - 0.65 * lock);
        line(
          [
            [x, y],
            [x * v + 0.6, y * v + 0.5],
          ],
          i % 3 ? "#c8c5ff" : "#71ffef",
          i % 5 ? 0.85 : 1.7
        );
      }
      ctx.globalAlpha = 1;

      if (k < 1) {
        ctx.save();
        const zoom = 2.15 - 1.25 * f(-0.22, 1.12);
        ctx.scale(zoom, zoom);
        ctx.translate(115 * (1 - f(0, 1.18)), 0);
        for (const i of [6, 0, 5, 1, 4, 2, 3]) drawPage(i, t, k);
        ctx.restore();
      }

      if (t > 0.68 && t < 2.4) {
        const x = mix(-half - 80, half + 280, clamp((t - 0.68) / 1.55));
        const wave = (u: number) =>
          Math.sin(u * 0.049) * Math.exp((-u * u) / 3700) * 102;
        const pts: Array<[number, number]> = [];
        for (let u = x - 680; u <= x; u += 2) pts.push([u, wave(u)]);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        line(
          pts,
          grad(x - 680, 0, x, 0, ["#735aff00", "#875aff", "#6cfff1", "#ffffff"]),
          3
        );
        glow(x, wave(x), 95, 9, "#40eeff", 0.85);
        glow(x, wave(x), 22, 22, "#7afffc", 1);
        glow(x, wave(x), 6, 6, "#ffffff", 1);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(-223 * lock, 0);
      const sc = 1.27 - 0.56 * lock;
      ctx.scale(sc, sc);
      const fold = f(1.54, 2.23);
      ctx.globalAlpha = f(1.45, 1.91);
      glow(0, 0, 170, 155, "#7262ff", 0.56);

      const panels: Array<[Array<[number, number]>, string[]]> = [
        [
          [
            [-70, -78],
            [-21, -54],
            [-21, 56],
            [-70, 80],
          ],
          ["#ffffff", "#93f5ff", "#4468f5", "#25236d"],
        ],
        [
          [
            [21, -56],
            [70, -80],
            [70, 78],
            [21, 54],
          ],
          ["#f6edff", "#bca2ff", "#7e5cff", "#37247e"],
        ],
        [
          [
            [-70, -78],
            [-21, -54],
            [70, 78],
            [21, 54],
          ],
          ["#e4feff", "#88ddff", "#9882ff", "#eadeff"],
        ],
      ];

      panels.forEach(([end, colors], i) => {
        const x = (i === 0 ? -1 : i === 1 ? 1 : 0) * 102;
        const base: Array<[number, number]> = [
          [x - 50, -78],
          [x + 50, -78],
          [x + 50, 78],
          [x - 50, 78],
        ];
        const p: Array<[number, number]> = end.map(([a, b], n) => [
          mix(base[n][0], a, fold),
          mix(base[n][1], b, fold),
        ]);
        path(p, true);
        ctx.fillStyle = grad(0, -80, 0, 80, colors);
        ctx.fill();
        ctx.strokeStyle = "#eeffffa6";
        ctx.lineWidth = 1;
        ctx.stroke();
      });
      ctx.restore();

      glow(0, 0, 535, 6, "#bdedff", burst);
      glow(0, 0, 210, 165, "#aac8ff", burst * 0.65);

      ctx.save();
      ctx.font = "bold 94px 'Plus Jakarta Sans', Arial, sans-serif";
      ctx.textBaseline = "alphabetic";
      const word = "NotePulse";
      const chars = [...word];
      const wordWidth = chars.reduce(
        (s, c) => s + ctx.measureText(c).width - 4,
        0
      );
      ctx.translate(-148, 0);
      ctx.scale(420 / wordWidth, 1);
      let pos = 0;
      chars.forEach((c, i) => {
        const q = f(2.32 + i * 0.045, 2.86 + i * 0.045);
        ctx.globalAlpha = q;
        ctx.fillStyle =
          i < 4 ? "#f7f8ff" : grad(0, -65, 0, 35, ["#dcd7ff", "#948aff"]);
        ctx.fillText(c, pos + 20 * (1 - q), 32 + 27 * (1 - q));
        pos += ctx.measureText(c).width - 4;
      });
      ctx.restore();
    };

    const resize = () => {
      D = Math.min(2, window.devicePixelRatio || 1);
      W = canvas.clientWidth || window.innerWidth;
      H = canvas.clientHeight || window.innerHeight;
      canvas.width = W * D;
      canvas.height = H * D;
      S = Math.min(W / 720, H / 560, 1.65);
      draw(elapsed);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        cancelAnimationFrame(rafRef.current);
        setPhase("fading");
        doneTimer = setTimeout(() => setPhase("done"), 360);
      }
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", onKeyDown);

    const start = performance.now();
    const tick = (now: number) => {
      elapsed = Math.min(DURATION_SECONDS, (now - start) / 1000);
      draw(elapsed);
      if (elapsed < DURATION_SECONDS) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fadeTimer = setTimeout(() => {
          setPhase("fading");
          doneTimer = setTimeout(() => setPhase("done"), 450);
        }, 120);
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafRef.current);
      if (fadeTimer) clearTimeout(fadeTimer);
      if (doneTimer) clearTimeout(doneTimer);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [phase]);

  if (phase === "idle" || phase === "done") return null;

  const handleSkip = () => {
    cancelAnimationFrame(rafRef.current);
    setPhase("fading");
    setTimeout(() => setPhase("done"), 320);
  };

  return (
    <div
      role="presentation"
      className={`fixed inset-0 z-[9999] bg-[#060713] transition-opacity duration-500 ${
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="NotePulse — illuminated lecture pages converge into a folded N with a pulse of light."
        className="block h-dvh w-screen"
      />
      <button
        type="button"
        onClick={handleSkip}
        className="fixed bottom-[max(5%,calc(1.5rem+env(safe-area-inset-bottom,0px)))] left-1/2 -translate-x-1/2 cursor-pointer whitespace-nowrap rounded-full border border-[#393d58] bg-[#101426]/90 px-5 py-2.5 text-[13px] font-medium tracking-[0.03em] text-[#dadffb] transition hover:bg-[#272c47] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7cc0ff]"
      >
        Skip intro
      </button>
    </div>
  );
}
