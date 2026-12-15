// Fireworks over Home, as on the phone (TitleFireworks.kt): the "ToBeVPN"
// title clicked by anyone without a New Year secret of their own. Each click
// sends up a volley of rockets from the bottom; each bursts into a coloured
// ball of sparks that drift down and fade. At most three volleys in the sky
// at once (more clicks are let go, to spare the computer); all three at once
// earn «Fireworks salvo». Drawn over everything, taking no clicks.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { unlockAndAnnounce } from "../session/achievements";
import { markFireworksFound } from "../session/season";

const ROCKETS = 9;
const ROCKET_GAP = 0.42;
const RISE = 0.9;
const SPARK_LIFE = 3.0;
const SPARKS = 110;
const DRAG = 1.2;
const MAX_VOLLEYS = 3;
const SHOW_LENGTH = (ROCKETS - 1) * ROCKET_GAP + RISE + SPARK_LIFE;

const PALETTE = ["#FFD54F", "#FF5252", "#69F0AE", "#40C4FF", "#E040FB", "#FFAB40", "#FFFFFF"];

interface Volley {
  /** When it went up (s, performance clock). */
  at: number;
  seed: number;
}

let volleys: Volley[] = [];
let nextSeed = 1;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const nowS = () => performance.now() / 1000;

/** Some volley still in the sky. */
export function fireworksActive(): boolean {
  return volleys.length > 0;
}

/** One more volley, unless three are up already. */
export function launchFireworks(): void {
  const now = nowS();
  volleys = volleys.filter((v) => now - v.at <= SHOW_LENGTH);
  if (volleys.length >= MAX_VOLLEYS) return;
  volleys = [...volleys, { at: now, seed: nextSeed++ }];
  markFireworksFound();
  // A cannonade: «Fireworks salvo».
  if (volleys.length === MAX_VOLLEYS) unlockAndAnnounce("salute");
  notify();
}

function useVolleys(): Volley[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => volleys,
    () => [],
  );
}

/** A small seeded generator (the same volley every frame). */
function rng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x100000000;
  };
}

function withAlpha(hex: string, a: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a))})`;
}

function drawVolley(c: CanvasRenderingContext2D, w: number, h: number, dp: number, t: number, seed: number) {
  const r = rng(seed * 7919);
  const unit = Math.min(w, h);
  for (let i = 0; i < ROCKETS; i++) {
    // Where it starts, where it bursts, its colours: fixed for the volley.
    const x0 = w * (0.15 + r() * 0.7);
    const x1 = x0 + w * (r() - 0.5) * 0.18;
    const y1 = h * (0.16 + r() * 0.3);
    const main = PALETTE[Math.floor(r() * PALETTE.length)];
    const second = PALETTE[Math.floor(r() * PALETTE.length)];
    const power = unit * (0.6 + r() * 0.25);
    const sparkSeed = Math.floor(r() * 0xffffffff);
    const lt = t - i * ROCKET_GAP;
    if (lt < 0) continue;
    if (lt < RISE) {
      // The rocket climbing, slowing near the top, a fading trail.
      const k = lt / RISE;
      const e = 1 - (1 - k) * (1 - k);
      const px = x0 + (x1 - x0) * e;
      const py = h + 10 - (h + 10 - y1) * e;
      const kp = Math.max(0, k - 0.12);
      const pe = 1 - (1 - kp) * (1 - kp);
      const qx = x0 + (x1 - x0) * pe;
      const qy = h + 10 - (h + 10 - y1) * pe;
      const trail = c.createLinearGradient(qx, qy, px, py);
      trail.addColorStop(0, "rgba(255, 233, 176, 0)");
      trail.addColorStop(1, "rgba(255, 233, 176, 1)");
      c.strokeStyle = trail;
      c.lineWidth = 3.5 * dp;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(qx, qy);
      c.lineTo(px, py);
      c.stroke();
      c.fillStyle = "#FFFFFF";
      c.beginPath();
      c.arc(px, py, 3.5 * dp, 0, Math.PI * 2);
      c.fill();
      continue;
    }
    const st = lt - RISE;
    if (st > SPARK_LIFE) continue;
    // A flash at the burst.
    if (st < 0.4) {
      const f = 1 - st / 0.4;
      const flash = c.createRadialGradient(x1, y1, 0, x1, y1, unit * 0.3);
      flash.addColorStop(0, withAlpha(main, 0.6 * f));
      flash.addColorStop(1, withAlpha(main, 0));
      c.fillStyle = flash;
      c.beginPath();
      c.arc(x1, y1, unit * 0.3, 0, Math.PI * 2);
      c.fill();
    }
    const sr = rng(sparkSeed);
    const life = st / SPARK_LIFE;
    const fade = Math.max(0, Math.min(1, 1 - life * life));
    c.lineCap = "round";
    for (let j = 0; j < SPARKS; j++) {
      const ang = ((j + sr() * 0.6) / SPARKS) * Math.PI * 2;
      const speed = power * (0.55 + sr() * 0.45);
      const colour = j % 3 === 0 ? second : main;
      const tw = sr() * 6.28;
      const at = (s: number): [number, number] => {
        const go = (1 - Math.exp(-DRAG * s)) / DRAG;
        const fall = 0.22 * unit * (s - go);
        return [x1 + Math.cos(ang) * speed * go, y1 + Math.sin(ang) * speed * go + fall];
      };
      const [x, y] = at(st);
      const [tx, ty] = at(Math.max(0, st - 0.09));
      // Fading out, twinkling towards the end.
      const twinkle = life > 0.5 ? 0.5 + 0.5 * Math.sin(st * 30 + tw) : 1;
      const a = fade * twinkle;
      c.strokeStyle = withAlpha(colour, 0.6 * a);
      c.lineWidth = 3.2 * dp;
      c.beginPath();
      c.moveTo(tx, ty);
      c.lineTo(x, y);
      c.stroke();
      c.fillStyle = withAlpha(colour, a);
      c.beginPath();
      c.arc(x, y, 2.8 * dp * (1 - 0.4 * life), 0, Math.PI * 2);
      c.fill();
    }
  }
}

/** The sky over the window while any volley is up. */
export function TitleFireworksLayer() {
  const list = useVolleys();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const active = list.length > 0;
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const tick = () => {
      const canvas = canvasRef.current;
      const now = nowS();
      const live = volleys.filter((v) => now - v.at <= SHOW_LENGTH);
      if (live.length !== volleys.length) {
        volleys = live;
        notify();
      }
      if (canvas) {
        const ratio = window.devicePixelRatio || 1;
        const w = Math.round(window.innerWidth * ratio);
        const h = Math.round(window.innerHeight * ratio);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const c = canvas.getContext("2d");
        if (c) {
          c.clearRect(0, 0, w, h);
          for (const v of live) drawVolley(c, w, h, ratio, now - v.at, v.seed);
        }
      }
      if (live.length > 0) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [active]);
  if (!active) return null;
  return createPortal(<canvas ref={canvasRef} className="title-fireworks" aria-hidden="true" />, document.body);
}
