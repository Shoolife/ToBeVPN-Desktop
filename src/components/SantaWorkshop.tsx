import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { newYearPartEnabled } from "../session/season";
import { createPortal } from "react-dom";
import { unlockThiefAchievement } from "../session/achievements";
import ThiefBadge from "./ThiefBadge";
import { getSavedLang, t, tf } from "../i18n";
import { nextNewYear } from "../session/season";
import { serverNow } from "../session/serverTime";
import "./SantaWorkshop.css";

/**
 * Santa's workshop, opened from the New Year countdown: a little animated
 * scene (see runWorkshop), how
 * far along the presents for ToBeVPN users are (by the day of December),
 * a hint that something waits under the tree, and the live countdown.
 */
export default function SantaWorkshop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The note about the thief shows when he has been scared off, and folds
  // away again a while later unless he is scared again.
  const [noteOpen, setNoteOpen] = useState(false);
  const [achievement, setAchievement] = useState(false);
  // Its height, measured, so it unfolds by animating a real height (the
  // app's WebKit does not animate grid rows, which made it jump).
  const noteRef = useRef<HTMLDivElement>(null);
  const [noteHeight, setNoteHeight] = useState(0);
  useLayoutEffect(() => {
    const note = noteRef.current;
    if (!note) return;
    const measure = () => setNoteHeight(note.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(note);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let timer = 0;
    const achievementTimers: number[] = [];
    const scared = () => {
      setNoteOpen(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNoteOpen(false), THIEF_NOTE_SHOWN_MS);
      // The first scare earns an achievement: shown once the note has
      // unfolded below, from the top, then gone again.
      if (unlockThiefAchievement()) {
        achievementTimers.push(window.setTimeout(() => setAchievement(true), ACHIEVEMENT_AFTER_NOTE_MS));
        achievementTimers.push(
          window.setTimeout(() => setAchievement(false), ACHIEVEMENT_AFTER_NOTE_MS + ACHIEVEMENT_SHOWN_MS),
        );
      }
    };
    const stop = runWorkshop(canvas, scared);
    return () => {
      window.clearTimeout(timer);
      achievementTimers.forEach((id) => window.clearTimeout(id));
      stop();
    };
  }, []);
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(serverNow()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const target = nextNewYear(now);
  const left = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const days = Math.floor(left / 86400);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(Math.floor((left % 86400) / 3600))}:${pad(Math.floor((left % 3600) / 60))}:${pad(left % 60)}`;
  // Through December the presents get ready: from a few per cent on the
  // 1st to all but done on the 31st.
  const start = new Date(target.getFullYear() - 1, 11, 1).getTime();
  const share = (now.getTime() - start) / (target.getTime() - start);
  const ready = Math.min(99, Math.max(3, Math.round(share * 100)));

  return (
    <div className="santa-workshop">
      <canvas ref={canvasRef} className="santa-workshop__scene" aria-hidden="true" />

      <div className="santa-workshop__title">{t("santa_workshop_title")}</div>
      <div className="santa-workshop__progress" role="progressbar" aria-valuenow={ready} aria-valuemin={0} aria-valuemax={100}>
        <div className="santa-workshop__progress-fill" style={{ width: `${ready}%` }} />
      </div>
      <div className="santa-workshop__ready">{tf("santa_workshop_ready", ready)}</div>
      <div className="santa-workshop__text">{t("santa_workshop_text")}</div>
      <div
        className={`santa-workshop__thief-reveal ${noteOpen ? "santa-workshop__thief-reveal--open" : ""}`}
        style={{ height: noteOpen ? noteHeight : 0 }}
      >
        <div className="santa-workshop__thief-inner" ref={noteRef}>
          <div className="santa-workshop__thief">
            <span aria-hidden="true">👀</span>
            <span>{t("santa_workshop_thief")}</span>
          </div>
        </div>
      </div>
      <div className="santa-workshop__countdown">
        <span>{daysLabel(days)}</span>
        <span className="santa-workshop__clock">{clock}</span>
      </div>
      {createPortal(
        // The achievement just earned: the same card as in the achievements'
        // list (Settings), sliding in from the top.
        <div
          className={`newyear-achievement achievements-list__item ${achievement && newYearPartEnabled("achievements_shown") ? "newyear-achievement--shown" : ""}`}
          role="status"
          aria-live="polite"
        >
          <ThiefBadge size={38} />
          <span className="achievements-list__copy">
            <span className="achievements-list__title">{t("achievement_thief_title")}</span>
            <span className="achievements-list__text">{t("achievement_thief_text")}</span>
          </span>
        </div>,
        document.body,
      )}
    </div>
  );
}

const ACHIEVEMENT_AFTER_NOTE_MS = 900;
const ACHIEVEMENT_SHOWN_MS = 4500;


function daysLabel(days: number): string {
  if (getSavedLang() !== "ru") return days === 1 ? "1 day" : `${days} days`;
  const tens = days % 100;
  const ones = days % 10;
  const word = tens >= 11 && tens <= 14 ? "дней" : ones === 1 ? "день" : ones >= 2 && ones <= 4 ? "дня" : "дней";
  return `${days} ${word}`;
}

// ------------------------------------------------------------- the scene ---

const THIEF_NOTE_SHOWN_MS = 9_000;

const W = 340;
const H = 180;
/** One cycle: the belt moves a box on by one place, then stands while the
 *  press wraps the box under it. */
const MOVE = 1.15;
const CYCLE = 2.3;
const PRESS_DOWN = 1.35; // s into the cycle: the press starts down
const PRESS_HIT = 1.55; // it touches the box: wrapped, sparkles
const PRESS_UP = 1.85; // back up by CYCLE
const SPACING = 64; // between boxes on the belt
const BELT_Y = 128; // the belt's top
const BELT_LEFT = 14;
const BELT_RIGHT = 252;
const STATION_X = 150;
const SACK_X = 292;
/** The window (the thief looks in at it). */
const WIN_X = 22;
const WIN_Y = 16;
const WIN_W = 64;
const WIN_H = 54;
const SACK_TOP = 118;
const GRAVITY = 900;
/** The sleigh's visit to take a full sack (s from the last present in). */
const PICKUP_ARRIVE = 1.4; // the sleigh glides in and slows over the sack
const PICKUP_GRAB = 2.2; // the rope goes down, takes up the slack
const PICKUP_LIFT = 3.0; // the sack comes up gently, swinging
const PICKUP_NEW_SACK = 4.6; // gone off to the top left
const PICKUP_END = 5.6; // a new sack has dropped in and settled
const ROPE = 46;

/** Where the sleigh is during its visit: in from the top right, a dip
 *  over the sack, then off to the top left with it. */
function sleighAt(time: number): { x: number; y: number; tilt: number } {
  const HOVER_Y = 52;
  if (time < 0) return { x: W + 90, y: -40, tilt: 0 };
  if (time < PICKUP_ARRIVE) {
    // In on a long curve, slowing as it comes over the sack.
    const u = 1 - (1 - time / PICKUP_ARRIVE) ** 3;
    return {
      x: W + 90 + (SACK_X - W - 90) * u,
      y: -30 + (HOVER_Y + 30) * u - Math.sin(u * Math.PI) * 14,
      tilt: 0.2 * (1 - u),
    };
  }
  if (time < PICKUP_LIFT) {
    // Hovering, bobbing gently.
    return { x: SACK_X, y: HOVER_Y + Math.sin((time - PICKUP_ARRIVE) * 5) * 2, tilt: Math.sin((time - PICKUP_ARRIVE) * 3) * 0.03 };
  }
  // Away to the top left, speeding up.
  const u = (time - PICKUP_LIFT) / (PICKUP_NEW_SACK - PICKUP_LIFT);
  const e = u * u;
  return { x: SACK_X + (-140 - SACK_X) * e, y: HOVER_Y - 120 * e * e + Math.sin(u * Math.PI) * 6, tilt: -0.28 * Math.min(1, u * 2) };
}

/** Falls and bounces to rest (u from 0 to 1). */
function bounce(u: number): number {
  if (u < 0.55) return (u / 0.55) ** 2;
  if (u < 0.8) {
    const v = (u - 0.675) / 0.125;
    return 1 - 0.12 * (1 - v * v);
  }
  const v = (u - 0.9) / 0.1;
  return 1 - 0.03 * (1 - v * v);
}

/** Where the presents settle in the sack's mouth (from the rim's middle;
 *  y is a present's bottom, below the rim is hidden by the sack's front). */
const PILE_SLOTS = [
  { x: 0, y: 10, angle: 0.06, scale: 0.8 },
  { x: -12, y: 12, angle: -0.24, scale: 0.72 },
  { x: 12, y: 12, angle: 0.28, scale: 0.72 },
  { x: -6, y: 0, angle: -0.14, scale: 0.66 },
  { x: 7, y: -1, angle: 0.2, scale: 0.64 },
];

const PAPERS = ["#d7263d", "#1f8a45", "#2f6fdb", "#e5a000", "#8e44ad"];

interface Faller {
  /** Which box (its cycle number). */
  id: number;
  paper: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  /** Inside the sack's mouth: drawn behind its front. */
  inside: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

/** Smooth start and stop for the belt's move. */
function ease(t: number) {
  return t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
}

/** The places on the belt where boxes stand while it stops (the third is
 *  under the press). */
const REST_FIRST = STATION_X - 2 * SPACING;
const paperOf = (id: number) => PAPERS[((id % PAPERS.length) + PAPERS.length) % PAPERS.length];

/**
 * Runs the scene on the canvas until the returned stop function is called.
 * Everything on the belt follows from one clock: in cycle n the belt moves
 * every box one place on (smoothly), then stands while the press comes
 * down on the box under it, which is wrapped at the moment it is touched.
 * Box k stands at place n − k; so where each box is, and whether it is
 * wrapped, is worked out each frame, never missed. A present carried past
 * the end leaves the belt with the belt's speed and flies (gravity, spin) on
 * the arc that drops it in the sack's mouth; it falls in behind the sack's
 * front onto the heap inside, which grows and shows at the top, and the
 * sack gives a little.
 */
function runWorkshop(canvas: HTMLCanvasElement, onScared: () => void): () => void {
  const c = canvas.getContext("2d");
  if (!c) return () => {};
  // The pointer over the scene, in its units.
  let pointer: { x: number; y: number } | null = null;
  const onMove = (event: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer = { x: ((event.clientX - r.left) / r.width) * W, y: ((event.clientY - r.top) / r.height) * H };
  };
  const onLeave = () => {
    pointer = null;
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const fallers: Faller[] = [];
  const launched = new Set<number>();
  const sparked = new Set<number>();
  const sparks: Spark[] = [];
  // The sack fills (and bulges) with every present; full, it is taken away
  // by Santa's sleigh and a new one drops in.
  const SACK_FULL = 5;
  let fill = 0;
  /** Presents in the sack, each where it settled (on the ones below). */
  const pile: Array<{ dx: number; angle: number; paper: string }> = [];
  // The thief outside the window: hidden, rising to peek, peeking in (his
  // eyes on the boxes), ducking when the pointer comes near.
  type ThiefState = "hidden" | "rising" | "peeking" | "leaving" | "ducking";
  let thief: ThiefState = "hidden";
  let thiefSince = 0;
  let thiefWait = 2.5;
  let thiefRise = 0;
  /** How far up he was when he started to duck. */
  let duckFrom = 0;
  /** Cartoon squash and stretch (1 = none; > 1 taller) and wide eyes. */
  let thiefStretch = 1;
  /** Sideways (px): he leaves off to the right, past the frame. */
  let thiefShift = 0;
  let thiefStartled = 0;
  // The belt's own clock: it stands while the sleigh takes the full sack.
  let beltTime = 0;
  let pickupAt = -1;
  let sackSquash = 0;
  const flakes = Array.from({ length: 14 }, (_, k) => ({ x: 26 + ((k * 37) % 60), y: 18 + ((k * 23) % 50), v: 8 + (k % 5) * 3 }));
  let last = performance.now();
  let t0 = last;
  let frame = 0;
  const BOX_W = 26;
  const BOX_H = 22;
  const MOUTH_Y = SACK_TOP + 6;
  const heapTop = () => SACK_TOP + 2 + (PILE_SLOTS[Math.min(pile.length, PILE_SLOTS.length - 1)].y - 22 * PILE_SLOTS[Math.min(pile.length, PILE_SLOTS.length - 1)].scale);

  const step = (now: number) => {
    // The scene's clock stops while frames do (the window hidden, the
    // dialog behind something): no rush to catch up when they resume.
    if (now - last > 250) t0 += now - last - 16;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = (now - t0) / 1000;
    // The belt waits while the sleigh is taking the full sack away.
    if (!(pickupAt >= 0 && t - pickupAt < PICKUP_END)) beltTime += dt;
    const n = Math.floor(beltTime / CYCLE);
    const phase = beltTime - n * CYCLE;
    const move = ease(phase / MOVE);

    // Boxes on the belt: box k at place n − k (+ the move under way).
    const onBelt: Array<{ id: number; x: number; wrapped: boolean; alpha: number }> = [];
    for (let place = -1; place <= 4; place += 1) {
      const id = n - place;
      // Place p is where it stands once this cycle's move is done; while
      // the belt moves it comes from the place before.
      const x = REST_FIRST + (place - 1 + move) * SPACING;
      if (x > BELT_RIGHT - 2) {
        // Off the end: launch it once, with the belt's speed, on the arc
        // into the sack's mouth.
        if (!launched.has(id)) {
          launched.add(id);
          const speed = ((ease((phase + 0.01) / MOVE) - ease((phase - 0.01) / MOVE)) / 0.02) * SPACING;
          const vy = -30;
          const drop = MOUTH_Y - BELT_Y;
          const time = (-vy + Math.sqrt(vy * vy + 2 * GRAVITY * drop)) / GRAVITY;
          fallers.push({
            id,
            paper: paperOf(id),
            x,
            y: BELT_Y,
            vx: Math.max(speed * 0.6, (SACK_X - x) / time),
            vy,
            angle: 0,
            spin: 2.6,
            inside: false,
          });
        }
        continue;
      }
      if (x < BELT_LEFT - 4) continue;
      // Wrapped once the press has touched it (at place 2) and ever after.
      const wrapped = place > 2 || (place === 2 && phase >= PRESS_HIT);
      if (place === 2 && phase >= PRESS_HIT && !sparked.has(id)) {
        sparked.add(id);
        for (let k = 0; k < 16; k += 1) {
          const a = (k / 16) * Math.PI * 2;
          sparks.push({
            x: STATION_X + Math.cos(a) * 10,
            y: BELT_Y - BOX_H / 2 + Math.sin(a) * 8,
            vx: Math.cos(a) * (45 + (k % 3) * 25),
            vy: Math.sin(a) * (35 + (k % 4) * 15) - 25,
            life: 0.55 + (k % 3) * 0.12,
            color: ["#ffd23a", "#ffffff", "#ff9ec0", "#9fe7ff"][k % 4],
          });
        }
      }
      // A new box fades in at the start of the belt.
      const alpha = place === 0 ? Math.min(1, move * 3 + (phase > MOVE ? 1 : 0)) : place < 0 ? 0 : 1;
      onBelt.push({ id, x, wrapped, alpha });
    }

    for (const f of fallers) {
      f.vy += GRAVITY * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.angle += f.spin * dt;
      if (!f.inside && f.y > MOUTH_Y - 6) f.inside = true;
    }
    // Landed on the heap inside: part of it now.
    for (let k = fallers.length - 1; k >= 0; k -= 1) {
      const f = fallers[k];
      if (f.inside && f.y >= heapTop()) {
        pile.push({ dx: f.x - SACK_X, angle: f.angle % (Math.PI / 2), paper: f.paper });
        fallers.splice(k, 1);
        sackSquash = 1;
        fill += 1;
        if (fill >= SACK_FULL && pickupAt < 0) pickupAt = t;
      }
    }
    for (const spark of sparks) {
      spark.vy += 140 * dt;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.life -= dt;
    }
    for (let k = sparks.length - 1; k >= 0; k -= 1) if (sparks[k].life <= 0) sparks.splice(k, 1);
    sackSquash = Math.max(0, sackSquash - dt * 3.5);
    for (const fl of flakes) {
      fl.y += fl.v * dt;
      fl.x += Math.sin(t * 1.3 + fl.v) * 4 * dt;
      if (fl.y > 70) fl.y = 16;
    }

    // The thief.
    const near = pointer !== null && pointer.x > WIN_X - 14 && pointer.x < WIN_X + WIN_W + 14 && pointer.y > WIN_Y - 14 && pointer.y < WIN_Y + WIN_H + 30;
    const setThief = (state: ThiefState) => {
      if (state === "ducking") duckFrom = thiefRise;
      thief = state;
      thiefSince = t;
    };
    if ((thief === "rising" || thief === "peeking" || thief === "leaving") && near) {
      setThief("ducking");
    }
    if (thief === "rising" || thief === "peeking") thiefShift = 0;
    if (thief === "hidden" && t - thiefSince > thiefWait && !near) setThief("rising");
    // Read after any change above, so a duck or a rise starts from zero.
    const since = t - thiefSince;
    if (thief === "rising") {
      // Coming up as in a cartoon: first only the tips of his ears, a look
      // round, then the head slides up, stretching a little, overshoots and
      // settles with a squash.
      thiefStartled = 0;
      if (since < 0.5) {
        thiefRise = 0.3 * ease(since / 0.5);
        thiefStretch = 1;
      } else if (since < 0.9) {
        thiefRise = 0.3 + Math.sin((since - 0.5) * 18) * 0.015;
        thiefStretch = 1;
      } else if (since < 1.45) {
        const u = (since - 0.9) / 0.55;
        thiefRise = 0.3 + 0.82 * ease(u);
        thiefStretch = 1 + 0.18 * Math.sin(u * Math.PI);
      } else if (since < 1.75) {
        const u = (since - 1.45) / 0.3;
        thiefRise = 1.12 - 0.12 * ease(u);
        thiefStretch = 1 - 0.12 * Math.sin(u * Math.PI);
      } else {
        thiefRise = 1;
        thiefStretch = 1;
        setThief("peeking");
      }
    }
    if (thief === "peeking") {
      thiefRise = 1 + Math.sin(since * 2.2) * 0.03;
      thiefStretch = 1;
    }
    if (thief === "peeking" && since > 4 + (n % 3)) {
      duckFrom = thiefRise;
      setThief("leaving");
    }
    if (thief === "leaving") {
      // (Its own clock: it may have begun this very frame.)
      const since = t - thiefSince;
      // Going on his own, off to the right: a look that way, a little
      // crouch, then away in hops, leaning into it, past the frame.
      const LOOK = 0.35;
      const CROUCH = 0.2;
      const GO = 0.9;
      thiefRise = duckFrom;
      if (since < LOOK) {
        thiefShift = 0;
        thiefStretch = 1;
      } else if (since < LOOK + CROUCH) {
        const u = (since - LOOK) / CROUCH;
        thiefShift = -3 * Math.sin(u * Math.PI * 0.5);
        thiefStretch = 1 - 0.14 * Math.sin(u * Math.PI * 0.5);
      } else {
        const u = Math.min(1, (since - LOOK - CROUCH) / GO);
        thiefShift = -3 + 70 * u * u;
        thiefStretch = 1 + 0.08 * Math.abs(Math.sin(u * Math.PI * 3));
        thiefRise = duckFrom + 0.12 * Math.abs(Math.sin(u * Math.PI * 3));
        if (u >= 1) {
          thiefRise = 0;
          thiefShift = 0;
          setThief("hidden");
          thiefWait = 2.5 + ((n * 7) % 5);
        }
      }
    }
    if (thief === "ducking") {
      const since = t - thiefSince;
      // As in a cartoon: startled, he jumps up a little (squashed, eyes
      // wide), then drops out of sight, stretched.
      const JUMP = 0.22;
      const DROP = 0.6;
      if (since < JUMP) {
        const u = since / JUMP;
        thiefRise = duckFrom + Math.sin(u * Math.PI * 0.5) * 0.18;
        thiefStretch = 1 - 0.18 * Math.sin(u * Math.PI);
        thiefStartled = 1;
      } else if (since < JUMP + DROP) {
        const u = (since - JUMP) / DROP;
        thiefRise = (duckFrom + 0.18) * (1 - u * u);
        thiefStretch = 1 + 0.35 * Math.sin(u * Math.PI);
        thiefStartled = 1;
      } else {
        thiefRise = 0;
      }
      if (since >= JUMP + DROP) {
        // Out of sight now: then the note about him may unfold.
        onScared();
        setThief("hidden");
        thiefWait = 2.5 + ((n * 7) % 5);
      }
    }

    // The sleigh's visit: a new, empty sack once the full one is gone.
    if (pickupAt >= 0 && t - pickupAt > PICKUP_NEW_SACK && fill >= SACK_FULL) {
      fill = 0;
      pile.length = 0;
    }
    if (pickupAt >= 0 && t - pickupAt > PICKUP_END) pickupAt = -1;

    draw(t, phase, n * SPACING + move * SPACING, onBelt);
    if (!still) frame = requestAnimationFrame(step);
  };

  const drawBox = (
    x: number,
    y: number,
    angle: number,
    wrapped: boolean,
    paperColor: string,
    alpha: number,
    shadow: boolean,
    scale = 1,
  ) => {
    const w = BOX_W;
    const h = BOX_H;
    c.save();
    c.globalAlpha = alpha;
    c.translate(x, y);
    c.rotate(angle);
    c.scale(scale, scale);
    if (shadow) {
      c.fillStyle = "rgba(0, 0, 0, 0.3)";
      c.fillRect(-w / 2 + 2, -1.5, w, 2);
    }
    if (!wrapped) {
      const kraft = c.createLinearGradient(0, -h, 0, 0);
      kraft.addColorStop(0, "#d9b285");
      kraft.addColorStop(1, "#b08455");
      c.fillStyle = kraft;
      c.fillRect(-w / 2, -h, w, h);
      c.fillStyle = "rgba(255, 255, 255, 0.3)";
      c.fillRect(-w / 2, -h, w, 3);
      c.fillStyle = "rgba(120, 80, 40, 0.5)";
      c.fillRect(-1.5, -h, 3, h);
    } else {
      const paper = c.createLinearGradient(-w / 2, -h, w / 2, 0);
      paper.addColorStop(0, paperColor);
      paper.addColorStop(1, shade(paperColor, 0.7));
      c.fillStyle = paper;
      c.fillRect(-w / 2, -h, w, h);
      c.fillStyle = "rgba(255, 255, 255, 0.3)";
      for (let k = 0; k < 6; k += 1) {
        c.beginPath();
        c.arc(-w / 2 + 5 + (k % 3) * 8, -h + 6 + Math.floor(k / 3) * 10, 1.3, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = "#ffd23a";
      c.fillRect(-2, -h, 4, h);
      c.fillRect(-w / 2, -h / 2 - 2, w, 4);
      c.strokeStyle = "#ffd23a";
      c.lineWidth = 2.6;
      c.lineJoin = "round";
      c.beginPath();
      c.moveTo(0, -h);
      c.bezierCurveTo(-9, -h - 9, -12, -h - 1, -1, -h);
      c.moveTo(0, -h);
      c.bezierCurveTo(9, -h - 9, 12, -h - 1, 1, -h);
      c.stroke();
      c.fillStyle = "#ffe48a";
      c.beginPath();
      c.arc(0, -h, 2.2, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  };

  const sackPath = () => {
    c.beginPath();
    c.moveTo(-32, 0);
    c.bezierCurveTo(-40, -24, -30, -40, -20, -44);
    c.lineTo(20, -44);
    c.bezierCurveTo(30, -40, 40, -24, 32, 0);
    c.closePath();
  };

  const draw = (t: number, phase: number, belt: number, onBelt: Array<{ id: number; x: number; wrapped: boolean; alpha: number }>) => {
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, W, H);
    c.save();
    c.beginPath();
    c.rect(0, 0, W, H);
    c.clip();
    const wall = c.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, "#3a2418");
    wall.addColorStop(1, "#24160f");
    c.fillStyle = wall;
    c.fillRect(0, 0, W, H);
    c.strokeStyle = "rgba(0, 0, 0, 0.18)";
    c.lineWidth = 1;
    for (let y = 22; y < 150; y += 22) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
    }
    const lamp = c.createRadialGradient(170, 40, 10, 170, 60, 200);
    lamp.addColorStop(0, "rgba(255, 190, 110, 0.28)");
    lamp.addColorStop(1, "rgba(255, 190, 110, 0)");
    c.fillStyle = lamp;
    c.fillRect(0, 0, W, H);

    // Window, night, snow.
    c.fillStyle = "#0c1a2c";
    c.fillRect(22, 16, 64, 54);
    c.save();
    c.beginPath();
    c.rect(22, 16, 64, 54);
    c.clip();
    c.fillStyle = "#e9eef5";
    c.fillRect(22, 62, 64, 8);
    for (const fl of flakes) {
      c.globalAlpha = 0.85;
      c.beginPath();
      c.arc(fl.x, fl.y, 1.2, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.restore();
    // The thief, outside, then the glass and the frame in front of him.
    drawThief(t, onBelt);
    const glass = c.createLinearGradient(22, 16, 86, 70);
    glass.addColorStop(0, "rgba(255, 255, 255, 0.10)");
    glass.addColorStop(0.45, "rgba(255, 255, 255, 0.02)");
    glass.addColorStop(0.5, "rgba(255, 255, 255, 0.12)");
    glass.addColorStop(0.56, "rgba(255, 255, 255, 0.02)");
    glass.addColorStop(1, "rgba(255, 255, 255, 0.06)");
    c.fillStyle = glass;
    c.fillRect(22, 16, 64, 54);
    c.strokeStyle = "#7a5236";
    c.lineWidth = 4;
    c.strokeRect(22, 16, 64, 54);
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(54, 16);
    c.lineTo(54, 70);
    c.moveTo(22, 43);
    c.lineTo(86, 43);
    c.stroke();

    // Garland, twinkling.
    c.strokeStyle = "#2d5a38";
    c.lineWidth = 1.4;
    c.beginPath();
    for (let x = 0; x <= W; x += 4) {
      const y = 8 + Math.abs(Math.sin((x / W) * Math.PI * 3)) * 10;
      if (x === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
    for (let k = 0; k < 15; k += 1) {
      const x = 12 + k * 22.5;
      const y = 8 + Math.abs(Math.sin((x / W) * Math.PI * 3)) * 10 + 3;
      const color = ["#ff5a5f", "#ffc94d", "#46d27a", "#58b6ff"][k % 4];
      const glow = 0.55 + 0.45 * Math.sin(t * 2.2 + k * 1.7);
      const halo = c.createRadialGradient(x, y, 0, x, y, 9);
      halo.addColorStop(0, color + "88");
      halo.addColorStop(1, color + "00");
      c.globalAlpha = glow;
      c.fillStyle = halo;
      c.beginPath();
      c.arc(x, y, 9, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
      c.fillStyle = color;
      c.beginPath();
      c.ellipse(x, y, 2.2, 3, 0, 0, Math.PI * 2);
      c.fill();
    }

    // The press: its plate comes down exactly onto the top of the box
    // standing under it, holds, goes back up.
    const BOX_TOP = BELT_Y - BOX_H;
    const PLATE = 7;
    const UP = 66;
    const DOWN = BOX_TOP - PLATE;
    const down =
      phase < PRESS_DOWN
        ? 0
        : phase < PRESS_HIT
          ? ease((phase - PRESS_DOWN) / (PRESS_HIT - PRESS_DOWN))
          : phase < PRESS_HIT + 0.1
            ? 1
            : phase < PRESS_UP
              ? 1 - ease((phase - PRESS_HIT - 0.1) / (PRESS_UP - PRESS_HIT - 0.1))
              : 0;
    const plateY = UP + (DOWN - UP) * down;
    c.fillStyle = "#5b636c";
    c.fillRect(STATION_X - 3, 60, 6, plateY - 60 + 1);
    const steel = c.createLinearGradient(STATION_X - 16, 0, STATION_X + 16, 0);
    steel.addColorStop(0, "#9aa3ad");
    steel.addColorStop(0.5, "#e3e8ee");
    steel.addColorStop(1, "#8a949f");
    c.fillStyle = steel;
    c.fillRect(STATION_X - 16, plateY, 32, PLATE);
    const body = c.createLinearGradient(0, 30, 0, 64);
    body.addColorStop(0, "#e5404a");
    body.addColorStop(1, "#a3121f");
    c.fillStyle = body;
    c.fillRect(STATION_X - 30, 30, 60, 32);
    c.fillStyle = "rgba(255, 255, 255, 0.18)";
    c.fillRect(STATION_X - 30, 30, 60, 7);
    c.fillStyle = "#f6f1e8";
    c.fillRect(STATION_X - 22, 41, 26, 13);
    c.fillStyle = "#c8202f";
    c.font = "700 8px system-ui, sans-serif";
    c.textAlign = "center";
    c.fillText("VPN", STATION_X - 9, 50.5);
    const lit = phase > PRESS_HIT - 0.05 && phase < PRESS_UP;
    const lampGlow = c.createRadialGradient(STATION_X + 16, 47, 0, STATION_X + 16, 47, 14);
    lampGlow.addColorStop(0, lit ? "rgba(255, 220, 80, 0.9)" : "rgba(255, 220, 80, 0.15)");
    lampGlow.addColorStop(1, "rgba(255, 220, 80, 0)");
    c.fillStyle = lampGlow;
    c.beginPath();
    c.arc(STATION_X + 16, 47, 14, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = lit ? "#ffe066" : "#8a6a1a";
    c.beginPath();
    c.arc(STATION_X + 16, 47, 4, 0, Math.PI * 2);
    c.fill();

    // Belt, treads moving with it, rollers turning.
    c.fillStyle = "#2b2f35";
    c.fillRect(BELT_LEFT - 8, BELT_Y, BELT_RIGHT - BELT_LEFT + 16, 10);
    c.strokeStyle = "rgba(255, 255, 255, 0.12)";
    c.lineWidth = 1.5;
    for (let x = BELT_LEFT - 8 + (belt % 10); x < BELT_RIGHT + 8; x += 10) {
      c.beginPath();
      c.moveTo(x, BELT_Y + 1.5);
      c.lineTo(x, BELT_Y + 8.5);
      c.stroke();
    }
    for (const rx of [BELT_LEFT - 1, BELT_RIGHT + 1]) {
      c.fillStyle = "#1c1f23";
      c.beginPath();
      c.arc(rx, BELT_Y + 5, 6.5, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "#7d8792";
      c.lineWidth = 1.4;
      const a = belt / 6.5;
      c.beginPath();
      c.moveTo(rx - Math.cos(a) * 4.5, BELT_Y + 5 - Math.sin(a) * 4.5);
      c.lineTo(rx + Math.cos(a) * 4.5, BELT_Y + 5 + Math.sin(a) * 4.5);
      c.stroke();
    }
    c.fillStyle = "#4a3022";
    c.fillRect(BELT_LEFT + 10, BELT_Y + 10, 6, 40);
    c.fillRect(BELT_RIGHT - 16, BELT_Y + 10, 6, 40);
    c.fillStyle = "#1c120c";
    c.fillRect(0, 160, W, 20);

    for (const box of onBelt) drawBox(box.x, BELT_Y, 0, box.wrapped, paperOf(box.id), box.alpha, true);

    // The sack: where it is (taken up by the sleigh, or dropping in new),
    // how full; its back and mouth, the presents falling in, its front.
    const visit = pickupAt >= 0 ? t - pickupAt : -1;
    const sleigh = sleighAt(visit);
    let sackX = SACK_X;
    let sackY = 162;
    let sackSwing = 0;
    if (visit >= PICKUP_GRAB && visit < PICKUP_NEW_SACK) {
      // Taken up: it rises to hang under the sleigh, swinging (a damped
      // pendulum) as it is lifted and carried.
      const lift = ease((visit - PICKUP_GRAB) / (PICKUP_LIFT - PICKUP_GRAB));
      const hangY = sleigh.y + ROPE + 44;
      sackX = SACK_X + (sleigh.x - SACK_X) * lift;
      sackY = 162 + (hangY - 162) * lift;
      const swingT = visit - PICKUP_GRAB;
      sackSwing = Math.sin(swingT * 4.2) * 0.22 * Math.exp(-swingT * 0.6) * lift;
    } else if (visit >= PICKUP_NEW_SACK) {
      // The new one comes down and bounces to rest.
      const u = Math.min(1, (visit - PICKUP_NEW_SACK) / (PICKUP_END - PICKUP_NEW_SACK));
      sackY = 162 - (1 - bounce(u)) * 130;
    }
    const bulge = 1 + Math.min(fill, SACK_FULL) * 0.05;
    const squash = Math.sin(sackSquash * Math.PI) * 0.06;
    const sackShape = (front: boolean) => {
      c.save();
      c.translate(sackX, sackY - 44 * bulge);
      c.rotate(sackSwing);
      c.translate(0, 44 * bulge);
      c.scale(bulge * (1 + squash), bulge * (1 - squash));
      if (!front) {
        c.fillStyle = "#6e0b17";
        c.beginPath();
        c.ellipse(0, -44, 21, 6, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#2a0509";
        c.beginPath();
        c.ellipse(0, -44, 17, 4, 0, 0, Math.PI * 2);
        c.fill();
      } else {
        const sack = c.createRadialGradient(-8, -30, 4, 0, -20, 46);
        sack.addColorStop(0, "#e2434f");
        sack.addColorStop(1, "#7d0d1a");
        c.fillStyle = sack;
        sackPath();
        c.fill();
        c.strokeStyle = "rgba(0, 0, 0, 0.25)";
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(-10, -40);
        c.quadraticCurveTo(-16, -20, -12, 0);
        c.moveTo(12, -40);
        c.quadraticCurveTo(18, -22, 14, 0);
        c.stroke();
        c.strokeStyle = "#f6f1e8";
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(-18, -38);
        c.quadraticCurveTo(0, -32, 18, -38);
        c.stroke();
      }
      c.restore();
    };
    // The rope from the sleigh down to the sack's neck.
    if (visit > PICKUP_ARRIVE && visit < PICKUP_NEW_SACK) {
      const down = Math.min(1, (visit - PICKUP_ARRIVE) / (PICKUP_GRAB - PICKUP_ARRIVE));
      const neckX = sackX + Math.sin(sackSwing) * 0;
      const neckY = sackY - 44 * bulge;
      const endY = visit < PICKUP_GRAB ? sleigh.y + 6 + (neckY - sleigh.y - 6) * ease(down) : neckY;
      const endX = visit < PICKUP_GRAB ? sleigh.x + (neckX - sleigh.x) * ease(down) : neckX;
      // Slack until the sack takes the weight.
      const slack = visit < PICKUP_GRAB ? 6 * (1 - down) : visit < PICKUP_LIFT ? 3 * (1 - (visit - PICKUP_GRAB) / (PICKUP_LIFT - PICKUP_GRAB)) : 0;
      c.strokeStyle = "#c49a6c";
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(sleigh.x, sleigh.y + 6);
      c.quadraticCurveTo((sleigh.x + endX) / 2 + slack, (sleigh.y + 6 + endY) / 2, endX, endY);
      c.stroke();
    }
    sackShape(false);
    // The presents in it, heaped: the top ones show over the rim.
    // Packed into the sack's mouth as in a real one: three side by side
    // low in it, two on them, tilted every which way; the rim (the sack's
    // front, drawn next) hides their lower parts.
    c.save();
    c.translate(sackX, sackY - 44 * bulge);
    c.rotate(sackSwing);
    pile.forEach((item, k) => {
      const slot = PILE_SLOTS[k % PILE_SLOTS.length];
      drawBox(slot.x, slot.y, slot.angle, true, item.paper, 1, false, slot.scale);
    });
    c.restore();
    for (const f of fallers) drawBox(f.x, f.y, f.angle, true, f.paper, 1, false);
    sackShape(true);
    if (visit >= 0 && visit < PICKUP_END) drawSleigh(sleigh.x, sleigh.y, sleigh.tilt, t);

    // Sparkles.
    for (const spark of sparks) {
      c.globalAlpha = Math.min(1, spark.life * 2);
      c.fillStyle = spark.color;
      const r = 1.8;
      c.beginPath();
      c.moveTo(spark.x, spark.y - r * 2);
      c.lineTo(spark.x + r * 0.6, spark.y - r * 0.6);
      c.lineTo(spark.x + r * 2, spark.y);
      c.lineTo(spark.x + r * 0.6, spark.y + r * 0.6);
      c.lineTo(spark.x, spark.y + r * 2);
      c.lineTo(spark.x - r * 0.6, spark.y + r * 0.6);
      c.lineTo(spark.x - r * 2, spark.y);
      c.lineTo(spark.x - r * 0.6, spark.y - r * 0.6);
      c.closePath();
      c.fill();
    }
    c.globalAlpha = 1;
    c.restore();
  };

  /**
   * The green thief (our own little imp, not anyone's famous character):
   * a furry green head with pointed ears, yellow eyes watching the boxes, a
   * sly grin; peeking in over the window's sill from outside.
   */
  const drawThief = (t: number, onBelt: Array<{ id: number; x: number; wrapped: boolean; alpha: number }>) => {
    if (thiefRise <= 0) return;
    const cx = WIN_X + WIN_W / 2 + thiefShift;
    const sill = WIN_Y + WIN_H;
    const headY = sill + 18 - thiefRise * 30;
    c.save();
    c.beginPath();
    c.rect(WIN_X, WIN_Y, WIN_W, WIN_H);
    c.clip();
    // Squash and stretch about the bottom of his head.
    c.translate(cx, headY + 15);
    c.scale(1 / Math.sqrt(thiefStretch), thiefStretch);
    c.translate(-cx, -(headY + 15));
    c.fillStyle = "#3f9b3a";
    c.beginPath();
    c.moveTo(cx - 14, headY - 4);
    c.lineTo(cx - 24, headY - 16);
    c.lineTo(cx - 10, headY - 11);
    c.closePath();
    c.moveTo(cx + 14, headY - 4);
    c.lineTo(cx + 24, headY - 16);
    c.lineTo(cx + 10, headY - 11);
    c.closePath();
    c.fill();
    const fur = c.createRadialGradient(cx - 4, headY - 6, 2, cx, headY, 17);
    fur.addColorStop(0, "#6ccf5a");
    fur.addColorStop(1, "#2f7d2c");
    c.fillStyle = fur;
    c.beginPath();
    for (let k = 0; k <= 20; k += 1) {
      const a = (k / 20) * Math.PI * 2;
      const r = 15 + (k % 2) * 1.6;
      const px = cx + Math.cos(a) * r;
      const py = headY + Math.sin(a) * r * 0.92;
      if (k === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.fill();
    const target = onBelt.reduce((best, b) => (Math.abs(b.x - cx) < Math.abs(best - cx) ? b.x : best), cx + 40);
    // Leaving, he looks the way he goes.
    const look = thief === "leaving" ? 1.8 : Math.max(-1.6, Math.min(1.6, (target - cx) / 30));
    const blink = thiefStartled > 0 ? 1 : t % 3.1 < 0.12 ? 0.2 : 1;
    const wide = 1 + thiefStartled * 0.45;
    for (const ex of [-6, 6]) {
      c.fillStyle = "#ffe14d";
      c.beginPath();
      c.ellipse(cx + ex, headY - 3, 4.2 * wide, 3.4 * blink * wide, ex < 0 ? 0.25 : -0.25, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#2a1a05";
      c.beginPath();
      c.arc(cx + ex + look, headY - 2.5, 1.5 * blink, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = "#1f4f1c";
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(cx - 10, headY - 9);
    c.lineTo(cx - 3, headY - 6.5);
    c.moveTo(cx + 10, headY - 9);
    c.lineTo(cx + 3, headY - 6.5);
    c.stroke();
    c.strokeStyle = "#173d15";
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(cx - 8, headY + 4);
    c.quadraticCurveTo(cx, headY + 10, cx + 9, headY + 3);
    c.stroke();
    c.fillStyle = "#f6f1e8";
    c.fillRect(cx - 3, headY + 6, 2, 2);
    c.fillRect(cx + 2, headY + 6, 2, 2);
    c.restore();
  };

  /** Santa's sleigh with a reindeer in front, facing left. */
  const drawSleigh = (x: number, y: number, tilt: number, t: number) => {
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    // The reindeer ahead, harnessed.
    c.strokeStyle = "#c49a6c";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-14, -4);
    c.lineTo(-36, -8);
    c.stroke();
    const run = Math.sin(t * 14) * 3;
    c.fillStyle = "#8a5a36";
    c.beginPath();
    c.ellipse(-44, -8, 11, 6, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#8a5a36";
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(-50, -4);
    c.lineTo(-53, 3 + run);
    c.moveTo(-38, -4);
    c.lineTo(-35, 3 - run);
    c.stroke();
    c.beginPath();
    c.ellipse(-56, -15, 5, 4, -0.3, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#5a3a20";
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(-55, -19);
    c.lineTo(-52, -26);
    c.lineTo(-49, -27);
    c.moveTo(-53, -23);
    c.lineTo(-56, -26);
    c.stroke();
    // The red nose, glowing.
    const nose = c.createRadialGradient(-61, -14, 0, -61, -14, 7);
    nose.addColorStop(0, "rgba(255, 70, 70, 0.9)");
    nose.addColorStop(1, "rgba(255, 70, 70, 0)");
    c.fillStyle = nose;
    c.beginPath();
    c.arc(-61, -14, 7, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ff3b3b";
    c.beginPath();
    c.arc(-61, -14, 1.8, 0, Math.PI * 2);
    c.fill();
    // The sleigh.
    c.fillStyle = "#c8202f";
    c.beginPath();
    c.moveTo(-16, -12);
    c.lineTo(16, -14);
    c.quadraticCurveTo(22, -14, 20, -4);
    c.lineTo(-12, 0);
    c.quadraticCurveTo(-18, -2, -16, -12);
    c.fill();
    c.strokeStyle = "#ffd23a";
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-18, 4);
    c.lineTo(18, 2);
    c.quadraticCurveTo(26, 1, 24, -6);
    c.stroke();
    // Santa: red coat, white trim, beard, hat.
    c.fillStyle = "#d7263d";
    c.beginPath();
    c.ellipse(4, -18, 7, 8, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#f3d1b5";
    c.beginPath();
    c.arc(2, -28, 4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.ellipse(1, -25, 4.5, 3.5, 0, 0, Math.PI);
    c.fill();
    c.fillStyle = "#d7263d";
    c.beginPath();
    c.moveTo(-2, -31);
    c.quadraticCurveTo(4, -40, 10, -33);
    c.lineTo(6, -30);
    c.closePath();
    c.fill();
    c.fillStyle = "#ffffff";
    c.fillRect(-2.5, -32, 9, 2.2);
    c.beginPath();
    c.arc(10.5, -33, 1.6, 0, Math.PI * 2);
    c.fill();
    c.restore();
    // A trail of sparkles behind.
    for (let k = 0; k < 6; k += 1) {
      c.globalAlpha = 0.6 - k * 0.09;
      c.fillStyle = "#ffe48a";
      c.beginPath();
      c.arc(x + 26 + k * 9, y + 2 + Math.sin(t * 6 + k) * 2, 1.4, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  };

  frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerleave", onLeave);
  };
}

/** A colour darkened to `factor` of itself. */
function shade(hex: string, factor: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * factor);
  const g = Math.round(((n >> 8) & 255) * factor);
  const b = Math.round((n & 255) * factor);
  return `rgb(${r}, ${g}, ${b})`;
}
