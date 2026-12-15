// Snowballs at one's own avatar (Settings' account card), in the New Year
// decor, as on the phone (AvatarFun.kt): each click throws one from off to the
// lower right; it hits where clicked (the avatar flinches, snow sprays),
// sticks as a lump that slowly slides and drips; the tenth packs it in snow,
// and Santa's hand comes out from behind it and wipes it clean. The first
// time: «Snowball fight», and the wreaths to choose from; from then on the
// avatar wears its wreath, and a click picks it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { hasAchievement, unlockAndAnnounce, useAchievements } from "../session/achievements";
import {
  AVATAR_WREATHS,
  setAvatarWreath,
  setWreathPickerOpen,
  useAvatarWreath,
  useWreathPickerOpen,
  WREATH_PHOTO_SCALE,
  wreathSize,
  type AvatarWreath,
} from "../session/avatarWreath";
import "./AvatarFun.css";
import "./SubscriptionSheet.css";

type WreathKey = "none" | "pine" | "lights" | "frost" | "ribbon" | "reindeer" | "tangerine" | "elf" | "snowman";

const HITS_TO_COVER = 10;
const FLIGHT = 300;
const LUMP_LIFE = 10_000;
const WIPE_MS = 3200;
const REACH_MS = 800;

/** Santa's arm (avatar widths): the shoulder behind the avatar, the elbow past its right edge. */
const SHOULDER = { x: 0.55, y: 0.62 };
const ELBOW = { x: 1.15, y: 0.55 };
const FOREARM = 1.15;
const HAND_TOP = 0.08;
const HAND_BOTTOM = 0.95;
const START_ANGLE = -100;
const CRAWL = 1.55;
/** The wipe: down onto the face, three sweeps up and down it, back up beside it. */
const WIPE_ANGLES = [START_ANGLE, -126, -230, -126, -230, -126, -230, START_ANGLE];

const SNOW = "#FFFFFF";
const SHADE = "#CFE0F2";
const DEEP = "rgba(159, 184, 211,";

interface Ball { at: number; x: number; y: number; seed: number }
interface Lump { at: number; x: number; y: number; seed: number }
interface Flake { at: number; x: number; y: number; vx: number; vy: number; r: number; life: number; clump: boolean }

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

function handAt(angle: number) {
  const a = (angle * Math.PI) / 180;
  const up = -Math.sin(a);
  const reach = up > 0.01
    ? Math.min(FOREARM, (ELBOW.y - HAND_TOP) / up)
    : up < -0.01
      ? Math.min(FOREARM, (HAND_BOTTOM - ELBOW.y) / -up)
      : FOREARM;
  return { x: ELBOW.x + Math.cos(a) * reach, y: ELBOW.y + Math.sin(a) * reach };
}

/** The forearm's angle along the wipe, k 0..1: eased at each turn, as a wiper. */
function wipeAngle(k: number) {
  const segs = WIPE_ANGLES.length - 1;
  const x = Math.min(1, Math.max(0, k)) * segs;
  const i = Math.min(segs - 1, Math.floor(x));
  const e = (1 - Math.cos((x - i) * Math.PI)) / 2;
  return WIPE_ANGLES[i] + (WIPE_ANGLES[i + 1] - WIPE_ANGLES[i]) * e;
}

const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

function spray(at: number, x: number, y: number, seed: number): Flake[] {
  const r = rng(seed);
  // Back toward the thrower (from the lower right: up and left), fanned out.
  const back = Math.atan2(-0.6, -1);
  return Array.from({ length: 22 }, () => {
    const a = back + (r() - 0.5) * 2.6;
    const sp = 0.5 + r() * 1.1;
    return {
      at, x, y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.3,
      r: 0.008 + r() * 0.02, life: 650 + r() * 500, clump: r() < 0.3,
    };
  });
}

function crumbs(at: number, p: { x: number; y: number }): Flake[] {
  const r = rng(at | 0);
  return Array.from({ length: 3 }, () => ({
    at, x: p.x + (r() - 0.5) * 0.15, y: p.y + 0.05,
    vx: (r() - 0.5) * 0.4, vy: r() * 0.2,
    r: 0.01 + r() * 0.025, life: 700 + r() * 300, clump: r() < 0.5,
  }));
}

function circle(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  c.fill();
}

/** Snow stuck on the photo (lumps, the cover), inside its circle; the wipe clears it. */
function drawStuck(c: CanvasRenderingContext2D, w: number, now: number, lumps: Lump[], cover: number, wiping: boolean, wipe: number) {
  for (const l of lumps) drawLump(c, w, l, now);
  if (cover > 0) {
    c.globalAlpha = cover;
    const g = c.createRadialGradient(w * 0.35, w * 0.3, 0, w * 0.35, w * 0.3, w * 0.75);
    g.addColorStop(0, SNOW);
    g.addColorStop(0.5, SNOW);
    g.addColorStop(0.8, SHADE);
    g.addColorStop(1, "rgb(159, 184, 211)");
    circle(c, w / 2, w / 2, w / 2, g);
    const r = rng(3);
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2;
      const d = w * 0.45 * Math.sqrt(r());
      circle(c, w / 2 + Math.cos(a) * d, w / 2 + Math.sin(a) * d, w * (0.015 + r() * 0.025), `${DEEP} 0.3)`);
    }
    c.globalAlpha = 1;
  }
  // Wiped clean where the hand has been: the forearm and hand sweep it off.
  if (wiping && wipe > 0) {
    c.save();
    c.globalCompositeOperation = "destination-out";
    c.strokeStyle = "#000";
    c.lineCap = "round";
    c.lineWidth = w * 0.3;
    const steps = Math.floor(wipe * 160);
    for (let i = 0; i <= steps; i++) {
      const h = handAt(wipeAngle(i / 160));
      c.beginPath();
      c.moveTo(ELBOW.x * w, ELBOW.y * w);
      c.lineTo(h.x * w, h.y * w);
      c.stroke();
      circle(c, h.x * w, h.y * w, w * 0.2, "#000");
    }
    c.restore();
  }
}

function drawLump(c: CanvasRenderingContext2D, w: number, l: Lump, now: number) {
  const age = now - l.at;
  const r = rng(l.seed);
  const k = Math.min(1, age / 140);
  const pop = 1 - (1 - k) * (1 - k);
  const slide = (age / LUMP_LIFE) ** 2 * w * 0.5;
  const fade = 1 - Math.min(1, Math.max(0, (age - LUMP_LIFE * 0.6) / (LUMP_LIFE * 0.4)));
  const cx = l.x * w;
  const cy = l.y * w + slide;
  const base = w * 0.14 * pop;
  if (base < 1) return;
  const n = 14;
  const radii = Array.from({ length: n }, () => base * (0.75 + r() * 0.45));
  const pt = (i: number) => {
    const a = (i * 2 * Math.PI) / n;
    return { x: cx + Math.cos(a) * radii[i % n] * 1.12, y: cy + Math.sin(a) * radii[i % n] * 0.9 };
  };
  const blob = new Path2D();
  const p0 = pt(0);
  const p1 = pt(1);
  blob.moveTo((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
  for (let i = 1; i <= n; i++) {
    const p = pt(i);
    const q = pt(i + 1);
    blob.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
  }
  blob.closePath();
  // Drips running down from its lower edge.
  for (let i = 0; i < 2; i++) {
    const dx = (r() - 0.5) * base * 1.1;
    const len = base * (0.4 + r() * 0.6) * Math.min(1, Math.max(0, (age - 600 * (i + 1)) / 3000));
    if (len > 0) {
      c.strokeStyle = `rgba(207, 224, 242, ${0.9 * fade})`;
      c.lineWidth = base * 0.22;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(cx + dx, cy + base * 0.6);
      c.lineTo(cx + dx, cy + base * 0.6 + len);
      c.stroke();
      circle(c, cx + dx, cy + base * 0.6 + len, base * 0.14, `rgba(255,255,255,${0.9 * fade})`);
    }
  }
  c.save();
  c.translate(base * 0.08, base * 0.12);
  c.fillStyle = `rgba(0,0,0,${0.22 * fade})`;
  c.fill(blob);
  c.restore();
  const g = c.createRadialGradient(cx - base * 0.3, cy - base * 0.35, 0, cx - base * 0.3, cy - base * 0.35, base * 1.5);
  g.addColorStop(0, SNOW);
  g.addColorStop(0.5, SNOW);
  g.addColorStop(1, SHADE);
  c.globalAlpha = fade;
  c.fillStyle = g;
  c.fill(blob);
  c.globalAlpha = 1;
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const d = base * 0.75 * Math.sqrt(r());
    circle(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, base * (0.05 + r() * 0.05), `${DEEP} ${0.35 * fade})`);
  }
  circle(c, cx - base * 0.35, cy - base * 0.4, base * 0.12, `rgba(255,255,255,${0.9 * fade})`);
}

/** Balls in flight, loose snow and the hand: on a canvas three avatars across, the avatar in its middle. */
function drawFree(
  c: CanvasRenderingContext2D, w: number, now: number,
  balls: Ball[], flakes: Flake[], hand: { angle: number; shift: number; sway: number; behind: boolean } | null,
) {
  c.save();
  c.translate(w, w);
  for (const f of flakes) {
    const s = (now - f.at) / 1000;
    if (s < 0) continue;
    const x = (f.x + f.vx * s) * w;
    const y = (f.y + f.vy * s + 1.8 * s * s) * w;
    const fade = 1 - Math.min(1, (now - f.at) / f.life);
    const radius = f.r * w;
    if (f.clump) {
      circle(c, x + radius * 0.2, y + radius * 0.25, radius, `rgba(207,224,242,${fade})`);
      circle(c, x, y, radius * 0.85, `rgba(255,255,255,${fade})`);
    } else {
      circle(c, x, y, radius, `rgba(255,255,255,${0.95 * fade})`);
    }
  }
  for (const b of balls) {
    const k = Math.min(1, Math.max(0, (now - b.at) / FLIGHT));
    const at = (kk: number) => {
      const fx = w * 1.9;
      const fy = w * 1.5;
      return { x: fx + (b.x * w - fx) * kk, y: fy + (b.y * w - fy) * kk - Math.sin(kk * Math.PI) * w * 0.4 };
    };
    const p = at(k);
    const radius = w * (0.12 - 0.035 * k);
    for (let i = 1; i <= 6; i++) {
      const q = at(Math.max(0, k - i * 0.05));
      circle(c, q.x, q.y, radius * (0.55 - i * 0.06), `rgba(255,255,255,${0.35 * (1 - i / 7)})`);
    }
    circle(c, p.x + radius * 0.18, p.y + radius * 0.22, radius, "rgba(0,0,0,0.18)");
    const g = c.createRadialGradient(p.x - radius * 0.35, p.y - radius * 0.4, 0, p.x - radius * 0.35, p.y - radius * 0.4, radius * 1.6);
    g.addColorStop(0, SNOW);
    g.addColorStop(0.5, SHADE);
    g.addColorStop(1, "rgb(159, 184, 211)");
    circle(c, p.x, p.y, radius, g);
  }
  if (hand) drawArm(c, w, hand.angle, hand.shift, hand.sway, hand.behind);
  c.restore();
}

/**
 * Santa's arm, the forearm at `angle`, moved `shift` avatar widths right (and
 * `sway` down). The upper arm is always behind the avatar (its circle and all
 * left of its middle); the forearm and hand too while `behind`.
 */
function drawArm(c: CanvasRenderingContext2D, w: number, angle: number, shift: number, sway: number, behind: boolean) {
  const mx = shift * w;
  const my = sway * w;
  const s = { x: SHOULDER.x * w + mx, y: SHOULDER.y * w + my };
  const e = { x: ELBOW.x * w + mx, y: ELBOW.y * w + my };
  const hp = handAt(angle);
  const h = { x: hp.x * w + mx, y: hp.y * w + my };
  const armW = w * 1.35;
  // "Behind": right of the avatar's middle and outside its circle.
  const right = new Path2D();
  right.rect(w / 2, -w * 4, w * 8, w * 9);
  const outsideCircle = new Path2D();
  outsideCircle.rect(-w * 4, -w * 4, w * 9, w * 9);
  outsideCircle.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2);
  const segment = (a: { x: number; y: number }, b: { x: number; y: number }, width: number, colour: string) => {
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.stroke();
  };
  const forearm = () => {
    const len = Math.hypot(h.x - e.x, h.y - e.y) || 1;
    const dir = { x: (h.x - e.x) / len, y: (h.y - e.y) / len };
    const wrist = { x: h.x - dir.x * armW * 0.07, y: h.y - dir.y * armW * 0.07 };
    segment(e, wrist, armW * 0.15, "#a81b2e");
    segment(e, wrist, armW * 0.12, "#d7263d");
    circle(c, wrist.x, wrist.y, armW * 0.085, "#ffffff");
    const side = { x: -dir.y, y: dir.x };
    for (const i of [-1, 0, 1]) {
      const tip = { x: h.x + dir.x * armW * 0.055 + side.x * armW * 0.032 * i, y: h.y + dir.y * armW * 0.055 + side.y * armW * 0.032 * i };
      circle(c, tip.x, tip.y, armW * 0.028, "#f6c9a5");
    }
    circle(c, h.x, h.y, armW * 0.062, "#f6c9a5");
  };
  // Behind the avatar: drawn only outside it.
  c.save();
  c.clip(right);
  c.clip(outsideCircle, "evenodd");
  segment(s, e, armW * 0.15, "#a81b2e");
  segment(s, e, armW * 0.12, "#d7263d");
  if (behind) forearm();
  c.restore();
  if (!behind) forearm();
}

/** The avatar with snowballs (before the achievement) or in its wreath (after). */
export default function AvatarFun({ active, children }: { active: boolean; children: ReactNode }) {
  const achievements = useAchievements();
  if (!active) return <>{children}</>;
  if (achievements.some((a) => a.id === "snowball")) return <WreathedAvatar>{children}</WreathedAvatar>;
  return <SnowballAvatar>{children}</SnowballAvatar>;
}

function SnowballAvatar({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const stuckRef = useRef<HTMLCanvasElement | null>(null);
  const freeRef = useRef<HTMLCanvasElement | null>(null);
  const state = useRef({
    balls: [] as Ball[], lumps: [] as Lump[], flakes: [] as Flake[],
    hits: 0, busy: false, cover: 0, wiping: false, wipe: 0,
    hand: null as { angle: number; shift: number; sway: number; behind: boolean } | null,
  });
  const frame = useRef<number | null>(null);
  const [flinch, setFlinch] = useState<{ dir: number; key: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    // Set on every mount: React mounts twice in development, and a flag left
    // false by the first unmount skipped the whole cover-and-wipe at once.
    alive.current = true;
    return () => {
      alive.current = false;
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, []);

  const tick = () => {
    frame.current = null;
    const st = state.current;
    const box = boxRef.current;
    const stuck = stuckRef.current;
    const free = freeRef.current;
    if (!box || !stuck || !free) return;
    const now = performance.now();
    for (const b of st.balls.filter((b) => now - b.at >= FLIGHT)) {
      st.balls = st.balls.filter((x) => x !== b);
      st.lumps.push({ at: now, x: b.x, y: b.y, seed: b.seed });
      st.flakes.push(...spray(now, b.x, b.y, b.seed));
    }
    st.lumps = st.lumps.filter((l) => now - l.at <= LUMP_LIFE);
    st.flakes = st.flakes.filter((f) => now - f.at <= f.life);
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(box.clientWidth * ratio);
    for (const [canvas, size] of [[stuck, w], [free, w * 3]] as const) {
      if (canvas.width !== size) {
        canvas.width = size;
        canvas.height = size;
      }
    }
    const sc = stuck.getContext("2d");
    const fc = free.getContext("2d");
    if (!sc || !fc) return;
    sc.clearRect(0, 0, w, w);
    fc.clearRect(0, 0, w * 3, w * 3);
    drawStuck(sc, w, now, st.lumps, st.cover, st.wiping, st.wipe);
    drawFree(fc, w, now, st.balls, st.flakes, st.hand);
    const busy = st.balls.length + st.lumps.length + st.flakes.length > 0 || st.busy;
    if (busy) frame.current = window.requestAnimationFrame(tick);
  };
  const run = () => {
    if (frame.current === null) frame.current = window.requestAnimationFrame(tick);
  };

  /** Animates `set` from 0..1 over ms (eased), then resolves. */
  const animate = (ms: number, set: (k: number) => void) =>
    new Promise<void>((resolve) => {
      const start = performance.now();
      const step = () => {
        if (!alive.current) return resolve();
        const k = Math.min(1, (performance.now() - start) / ms);
        set(k);
        run();
        if (k < 1) window.requestAnimationFrame(step);
        else resolve();
      };
      window.requestAnimationFrame(step);
    });
  const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const cleanUp = async () => {
    const st = state.current;
    await wait(FLIGHT + 150);
    await animate(450, (k) => { st.cover = k; });
    await wait(450);
    // Crawling out from behind the avatar.
    await animate(REACH_MS, (k) => {
      const e = ease(k);
      st.hand = { angle: START_ANGLE, shift: -(1 - e) * CRAWL, sway: Math.sin(e * Math.PI * 3) * 0.02 * (1 - e), behind: true };
    });
    await wait(100);
    st.wiping = true;
    let lastCrumb = 0;
    await animate(WIPE_MS, (k) => {
      st.wipe = ease(k);
      st.hand = { angle: wipeAngle(st.wipe), shift: 0, sway: 0, behind: false };
      const now = performance.now();
      if (st.wipe > 0.08 && st.wipe < 0.92 && now - lastCrumb > 80) {
        lastCrumb = now;
        st.flakes.push(...crumbs(now, handAt(wipeAngle(st.wipe))));
      }
    });
    // All wiped: the snow goes now, before the wiping stops being drawn.
    st.lumps = [];
    st.cover = 0;
    st.wiping = false;
    st.wipe = 0;
    // Crawling back behind the avatar.
    await animate(REACH_MS, (k) => {
      const e = 1 - ease(k);
      st.hand = { angle: START_ANGLE, shift: -(1 - e) * CRAWL, sway: 0, behind: true };
    });
    st.hand = null;
    await wait(450);
    st.hits = 0;
    st.busy = false;
    run();
    // The first time: the achievement, then the wreaths to choose from.
    if (!hasAchievement("snowball") && unlockAndAnnounce("snowball")) {
      window.setTimeout(() => setWreathPickerOpen(true), 1800);
    }
  };

  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const st = state.current;
    const box = boxRef.current;
    if (st.busy || !box) return;
    const rect = box.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    st.balls.push({ at: performance.now(), x, y, seed: Math.floor(Math.random() * 0x7fffffff) });
    run();
    window.setTimeout(() => {
      if (alive.current) setFlinch({ dir: x < 0.5 ? 1 : -1, key: performance.now() });
    }, FLIGHT);
    st.hits += 1;
    if (st.hits >= HITS_TO_COVER) {
      st.busy = true;
      void cleanUp();
    }
  };

  return (
    <div className="avatar-fun" ref={boxRef} onClick={onClick} onDragStart={(e) => e.preventDefault()}>
      <div
        key={flinch?.key}
        className={`avatar-fun__face ${flinch ? "avatar-fun__face--flinch" : ""}`}
        style={{ ["--flinch-dir" as string]: String(flinch?.dir ?? 0) }}
      >
        {children}
        <canvas ref={stuckRef} className="avatar-fun__stuck" aria-hidden="true" />
      </div>
      <canvas ref={freeRef} className="avatar-fun__free" aria-hidden="true" />
    </div>
  );
}

/** The photo shrunk into the wreath's ring, the wreath over it; a click picks the wreath. */
function WreathFrame({ wreath, children }: { wreath: AvatarWreath | null; children: ReactNode }) {
  if (!wreath) return <>{children}</>;
  const box = wreathSize(wreath) * 100;
  return (
    <div className="avatar-wreath">
      <div className="avatar-wreath__photo" style={{ transform: `scale(${WREATH_PHOTO_SCALE})` }}>{children}</div>
      <img
        src={wreath.image}
        alt=""
        className="avatar-wreath__image"
        draggable={false}
        style={{
          width: `${box * (1 - wreath.left - wreath.right)}%`,
          height: `${box * (1 - wreath.top - wreath.bottom)}%`,
          // Its middle off the avatar's by what it has more on one side (in
          // the avatar's widths, as on the phone: not in its own size).
          left: `${50 + box * ((wreath.left - wreath.right) / 2)}%`,
          top: `${50 + box * ((wreath.top - wreath.bottom) / 2)}%`,
          transform: "translate(-50%, -50%)",
        }}
      />
    </div>
  );
}

/** How far a wreath's picture reaches above and below the avatar (in its widths): antlers, a hat, a head. */
export function wreathOverhang(wreath: AvatarWreath | null): { above: number; below: number } {
  if (!wreath) return { above: 0, below: 0 };
  const box = wreathSize(wreath);
  const top = box / 2 - box * wreath.top; // above the avatar's middle
  const bottom = box / 2 - box * wreath.bottom; // below it
  return { above: Math.max(0, top - 0.5), below: Math.max(0, bottom - 0.5) };
}

function WreathedAvatar({ children }: { children: ReactNode }) {
  const wreath = useAvatarWreath();
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(() => setSize(box.clientWidth));
    observer.observe(box);
    setSize(box.clientWidth);
    return () => observer.disconnect();
  }, []);
  // Room above and below for what the wreath has past the avatar: the block
  // grows to hold it (smoothly as wreaths change), as on the phone, so it is
  // never cut off by the card's edge.
  const { above, below } = wreathOverhang(wreath);
  return (
    <div
      ref={ref}
      className="avatar-fun avatar-fun--wreathed"
      style={{ marginTop: above * size, marginBottom: below * size }}
      onClick={() => setWreathPickerOpen(true)}
      onDragStart={(e) => e.preventDefault()}
    >
      <WreathFrame wreath={wreath}>{children}</WreathFrame>
    </div>
  );
}

/**
 * The wreaths to choose from, as on the phone: the same sheet as the
 * subscription's on Home, sliding up over a fading scrim; none, then the
 * wreaths, five to a row, each on the avatar's outline. A pick keeps it open
 * (to try them on); the cross, the scrim or Escape slides it away.
 */
export function WreathPicker() {
  const open = useWreathPickerOpen();
  const current = useAvatarWreath();
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, 420);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWreathPickerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!mounted) return null;
  const choices: (AvatarWreath | null)[] = [null, ...AVATAR_WREATHS];
  const rows: (AvatarWreath | null)[][] = [];
  for (let i = 0; i < choices.length; i += 5) rows.push(choices.slice(i, i + 5));
  const close = () => setWreathPickerOpen(false);
  return createPortal(
    <div className={`sub-sheet-overlay ${closing ? "sub-sheet-overlay--closing" : ""}`} onClick={close}>
      <div className={`sub-sheet wreath-sheet ${closing ? "sub-sheet--closing" : ""}`} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="sub-sheet__close" onClick={close} aria-label={t("achievements_close")}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div className="wreath-sheet__content">
          <div className="wreath-sheet__title">{t("avatar_wreath_title")}</div>
          {rows.map((row, r) => (
            <div key={r} className="wreath-sheet__row">
              {row.map((w) => {
                const selected = (current?.key ?? null) === (w?.key ?? null);
                return (
                  <button
                    key={w?.key ?? "none"}
                    type="button"
                    className={`wreath-tile ${selected ? "wreath-tile--on" : ""}`}
                    onClick={() => setAvatarWreath(w?.key ?? null)}
                  >
                    <span className="wreath-tile__box">
                      {w ? (
                        <span className="wreath-tile__avatar">
                          <WreathFrame wreath={w}>
                            <span className="wreath-tile__blank" />
                          </WreathFrame>
                        </span>
                      ) : (
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M5.6 5.6l12.8 12.8" />
                        </svg>
                      )}
                    </span>
                    <span className="wreath-tile__title">{t(`avatar_wreath_${(w?.key ?? "none") as WreathKey}`)}</span>
                  </button>
                );
              })}
              {/* The last row's tiles in the same columns. */}
              {Array.from({ length: 5 - row.length }, (_, k) => (
                <span key={`gap${k}`} className="wreath-tile wreath-tile--gap" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
