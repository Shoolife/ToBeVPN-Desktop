import { useEffect, useRef, useState } from "react";
import snowWasmUrl from "../snow/snow.wasm?url";
import { hasAchievement, unlockAndAnnounce } from "../session/achievements";
import { ButtonOutfit } from "./buttonOutfit";
import { NEW_YEAR_FRESH_EVENT, newYearButtonWear, newYearPartEnabled } from "../session/season";
import "./Snowfall.css";

/*
 * Snow for the New Year decor. The physics run in WebAssembly (snow/,
 * Rust: flakes in three depths, wind gusts, the pointer's wake, drifts that
 * build on the cards and the power button, slide, spill over edges, thaw,
 * and fall off a card that moves). This component feeds it the screen's
 * surfaces and the pointer each frame and draws what it returns:
 *   - the far layer on a canvas behind the content, so it passes behind cards;
 *   - the nearer layers, powder and drifts on a canvas over the content.
 * Flakes are a pre-rendered soft dot; nothing is drawn while the window is
 * hidden, and nothing at all when the system asks for reduced motion.
 */

interface SnowExports {
  memory: WebAssembly.Memory;
  snow_init(width: number, height: number, seed: number): void;
  snow_resize(width: number, height: number): void;
  snow_density(count: number): void;
  snow_surface(index: number, shape: number, a: number, b: number, c: number, maxHeight: number, radius: number): void;
  snow_surface_count(count: number): void;
  snow_pointer(x: number, y: number, vx: number, vy: number, active: number): void;
  snow_step(dt: number): void;
  snow_particles_ptr(): number;
  snow_particles_count(): number;
  snow_pile_ptr(index: number): number;
  snow_pile_count(index: number): number;
  snow_truck_ptr(): number;
  snow_surface_hide(index: number): void;
  snow_calm(seconds: number): void;
  snow_scratch(length: number): number;
  snow_surface_load(index: number, length: number): void;
  snow_surface_heights_ptr(index: number): number;
  snow_surface_len(index: number): number;
  snow_surface_shape(index: number): number;
  snow_call_truck(): void;
  snow_shake(index: number, share: number): void;
}

/** «Snow clearer» (as on the phone): checked a few times a second. */
const SWEEP_CHECK_MS = 300;
/** At least this many cards on screen (the power button does not count). */
const SWEEP_MIN_BLOCKS = 3;
/** The snow on all the blocks together (mean depths, px) worth sweeping: a few minutes of snowfall. */
const SWEEP_LOADED = 3;
/** Swept: at most this share of the most snow left on them all together… */
const SWEEP_CLEAN_SHARE = 0.25;
/** …each block having lost at least half of its own… */
const SWEEP_BLOCK_LEFT_SHARE = 0.5;
/** …unless it only ever held a dusting (px). */
const SWEEP_BLOCK_FRESH = 0.3;

/** The surfaces' places re-read from the page at least this often (ms)… */
const MEASURE_EVERY_MS = 250;
/** …and every frame for this long after a scroll, a press or a resize. */
const MEASURE_AFTER_EVENT_MS = 600;
/** Not the focused window: the snow drawn at half the frame rate. */
const UNFOCUSED_FRAME_MS = 32;

const PARTICLE_STRIDE = 7;
const PILE_STRIDE = 3;
/** One falling flake per this many square CSS pixels. */
const AREA_PER_FLAKE = 2400;
const MIN_FLAKES = 50;
const MAX_FLAKES = 280;
const SPRITE = 64;

let modulePromise: Promise<WebAssembly.Module> | null = null;

/**
 * The running simulation outlives the Home screen: leaving it and coming
 * back finds the same drifts, the snow going on from where it was. Only
 * quitting the app (or turning the decor on afresh) starts it afresh.
 */
let shared: { snow: SnowExports; leftAt: number | null } | null = null;
/** The snow has been shown once this run: from then on it is simply there
 *  on Home (it fades in only the first time). */
let shownOnce = false;

/**
 * Away from Home the snow goes on: the simulation keeps stepping in real
 * time (small steps, a few at a time, so nothing stalls), the snow falling
 * onto the same cards; back on Home it is just as it now is.
 */
let awayTimer: number | null = null;
let awayLast = 0;

function stopAway(): void {
  if (awayTimer !== null) window.clearInterval(awayTimer);
  awayTimer = null;
}

function startAway(): void {
  stopAway();
  awayLast = performance.now();
  awayTimer = window.setInterval(() => {
    const snow = shared?.snow;
    if (!snow) return stopAway();
    const now = performance.now();
    // At most half a second at once (a throttled window catches up gently).
    let due = Math.min(0.5, (now - awayLast) / 1000);
    awayLast = now;
    if (!newYearPartEnabled("snow")) return;
    while (due > 0) {
      const dt = Math.min(1 / 30, due);
      snow.snow_step(dt);
      due -= dt;
    }
  }, 33);
}
let sharedLoading: Promise<SnowExports> | null = null;
let restored = false;

// The decor turned on afresh (see setNewYearDecorEnabled): drop the running
// simulation, so the next screen starts with the first flakes falling onto
// bare ground.
window.addEventListener(NEW_YEAR_FRESH_EVENT, () => {
  shownOnce = false;
  stopAway();
  shared = null;
  sharedLoading = null;
  restored = false;
});
/**
 * During a screen transition the Home screen can be on the page twice (the
 * one leaving and the one coming). Only the newest one runs the snow; the
 * other just keeps its last frame.
 */
let owner: object | null = null;

/**
 * The drifts are also saved, so they are still there after the app is
 * closed and opened again: each surface slot's cells (see feedSurfaces),
 * with when they were saved. Older than a week, they are dropped.
 */
// Snow is not kept from one run to the next (as on the phone): drop what
// earlier versions saved.
try {
  localStorage.removeItem("tobevpn_snow_drifts");
} catch {
  // No storage: nothing saved.
}

/** The compiled module, fetched once per run. */
function loadModule(): Promise<WebAssembly.Module> {
  modulePromise ??= fetch(snowWasmUrl)
    .then((response) => response.arrayBuffer())
    .then((bytes) => WebAssembly.compile(bytes));
  return modulePromise;
}

/** The light theme's flake: a white core with a cool blue rim (plain white
 *  vanishes on it, and grey-blue flakes looked like dust). */
function makeLightSprites(): HTMLCanvasElement[] {
  const dot = document.createElement("canvas");
  dot.width = SPRITE;
  dot.height = SPRITE;
  const context = dot.getContext("2d")!;
  const glow = context.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  glow.addColorStop(0, "rgba(255, 255, 255, 1)");
  glow.addColorStop(0.32, "rgba(255, 255, 255, 0.95)");
  glow.addColorStop(0.5, "rgba(143, 180, 220, 0.69)");
  glow.addColorStop(0.72, "rgba(143, 180, 220, 0.25)");
  glow.addColorStop(1, "rgba(143, 180, 220, 0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, SPRITE, SPRITE);
  return [dot];
}

/** A soft round flake in the given colour (the only shape drawn). */
function makeSprites(rgb: string): HTMLCanvasElement[] {
  const dot = document.createElement("canvas");
  dot.width = SPRITE;
  dot.height = SPRITE;
  const context = dot.getContext("2d")!;
  const glow = context.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  glow.addColorStop(0, `rgba(${rgb}, 1)`);
  glow.addColorStop(0.35, `rgba(${rgb}, 0.85)`);
  glow.addColorStop(0.7, `rgba(${rgb}, 0.18)`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  context.fillStyle = glow;
  context.fillRect(0, 0, SPRITE, SPRITE);
  return [dot];
}

/** What the snow module reports about the snowplough each frame. */
interface TruckState {
  wheel: number;
  boxSnow: number;
  cabSnow: number;
  /** Body on its springs: radians (nose up positive) and px (up positive). */
  pitch: number;
  lift: number;
  throttle: number;
  /** The loader: body fill (0..1), snow on the belt and in the hopper. */
  bodyFill: number;
  belt: number;
  hopper: number;
}

const TRUCK_ORANGE_TOP = "#f58a1f";
const TRUCK_ORANGE_BOTTOM = "#c85a08";

/** A drift lying on a flat roof from `left` to `right`, `depth` px deep. */
function roofDrift(c: CanvasRenderingContext2D, left: number, right: number, roof: number, depth: number) {
  const snow = c.createLinearGradient(0, roof - depth, 0, roof);
  snow.addColorStop(0, "#ffffff");
  snow.addColorStop(1, "#c9d7e8");
  c.fillStyle = snow;
  c.beginPath();
  c.moveTo(left - 0.8, roof + 0.6);
  c.quadraticCurveTo(left, roof - depth * 0.9, left + (right - left) * 0.3, roof - depth);
  c.quadraticCurveTo((left + right) / 2, roof - depth * 1.12, left + (right - left) * 0.7, roof - depth);
  c.quadraticCurveTo(right, roof - depth * 0.9, right + 0.8, roof + 0.6);
  c.closePath();
  c.fill();
}

/** A truck wheel at (x, y): tyre with tread, steel rim, nuts; turned by `turn`. */
function drawWheel(c: CanvasRenderingContext2D, x: number, y: number, turn: number) {
  const r = 8.5;
  const tyre = c.createRadialGradient(x - 2, y - 2, 1, x, y, r);
  tyre.addColorStop(0, "#3a3c3f");
  tyre.addColorStop(0.75, "#1b1c1e");
  tyre.addColorStop(1, "#0e0f10");
  c.fillStyle = tyre;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  // Tread blocks round the edge.
  c.strokeStyle = "rgba(0, 0, 0, 0.75)";
  c.lineWidth = 1.1;
  for (let k = 0; k < 14; k += 1) {
    const angle = turn + (k * Math.PI * 2) / 14;
    c.beginPath();
    c.moveTo(x + Math.cos(angle) * (r - 1.6), y + Math.sin(angle) * (r - 1.6));
    c.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
    c.stroke();
  }
  const rim = c.createLinearGradient(x - 5, y - 5, x + 5, y + 5);
  rim.addColorStop(0, "#c9d0d7");
  rim.addColorStop(1, "#6d757e");
  c.fillStyle = rim;
  c.beginPath();
  c.arc(x, y, 4.6, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#4b525a";
  c.beginPath();
  c.arc(x, y, 1.7, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#2f3439";
  for (let k = 0; k < 6; k += 1) {
    const angle = turn + (k * Math.PI) / 3;
    c.beginPath();
    c.arc(x + Math.cos(angle) * 3.1, y + Math.sin(angle) * 3.1, 0.55, 0, Math.PI * 2);
    c.fill();
  }
}

/**
 * The dump truck that takes the snow away, drawn facing right with its
 * wheels on y = 0 (the caller flips it for driving left). The wheels stay on
 * the ground; the body above them rides on its springs (pitch and lift from
 * the snow module, which also reports the snow lying on its roofs). Orange
 * cab and tipper body, black chassis and mudguards, exhaust stack, a steel
 * moldboard on push arms with marker poles, headlight and a yellow rotating
 * beacon, and for
 * New Year a fir tree in the body, a garland and a wreath.
 */
function drawDumpTruck(c: CanvasRenderingContext2D, truck: TruckState, time: number) {
  const axles = [-33, -15, 21];

  // Shadow on the ground.
  const shadow = c.createRadialGradient(-6, 0, 4, -6, 0, 62);
  shadow.addColorStop(0, "rgba(0, 0, 0, 0.45)");
  shadow.addColorStop(1, "rgba(0, 0, 0, 0)");
  c.fillStyle = shadow;
  c.beginPath();
  c.ellipse(-4, -0.5, 60, 3.6, 0, 0, Math.PI * 2);
  c.fill();

  // Everything sprung: rotate about the rear axles, lift on the springs.
  c.save();
  c.translate(-24, -8.5 - truck.lift);
  c.rotate(-truck.pitch);
  c.translate(24, 8.5);

  // Chassis frame and rear spreader.
  c.fillStyle = "#1f2124";
  c.fillRect(-50, -18, 86, 5);
  c.fillStyle = "#2a2d31";
  c.fillRect(-55, -21, 6, 8);

  // Tipper body: orange, ribbed, with a rim.
  const body = c.createLinearGradient(0, -39, 0, -16);
  body.addColorStop(0, TRUCK_ORANGE_TOP);
  body.addColorStop(1, TRUCK_ORANGE_BOTTOM);
  c.fillStyle = body;
  c.fillRect(-50, -39, 47, 22);
  c.fillStyle = "rgba(0, 0, 0, 0.18)";
  for (let rx = -45; rx < -4; rx += 8) {
    c.fillRect(rx, -37, 1.4, 19);
  }
  c.fillStyle = "#ffb35c";
  c.fillRect(-50, -39.5, 47, 1.6);
  c.fillStyle = "rgba(0, 0, 0, 0.25)";
  c.fillRect(-50, -18.5, 47, 1.5);
  // Tail light.
  c.fillStyle = "#d71f2b";
  c.fillRect(-51, -23, 2, 3);

  // The load: snow heaped in the body, higher the fuller it is (and what
  // fell on it from the sky).
  const heap = Math.min(20, truck.bodyFill * 18 + Math.sqrt(Math.max(0, truck.boxSnow)) * 0.6);
  roofDrift(c, -50, -3, -39.5, 0.8 + heap);

  // New Year: a small fir tree on the body's back corner.
  c.fillStyle = "#3a3d41";
  c.fillRect(-49.5, -47, 1.4, 9);
  for (const [w, top, bottom] of [[6.5, -53, -45.5], [5, -57, -51], [3.5, -60.5, -55]]) {
    c.fillStyle = "#1c6e35";
    c.beginPath();
    c.moveTo(-48.8, top);
    c.lineTo(-48.8 + w, bottom);
    c.lineTo(-48.8 - w, bottom);
    c.closePath();
    c.fill();
  }
  for (const [bx, by, color] of [[-51, -47, "#ff4d55"], [-46.5, -50, "#ffc94d"], [-49.5, -54, "#4fc3f7"]] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(bx, by, 0.9, 0, Math.PI * 2);
    c.fill();
  }
  const starGlow = c.createRadialGradient(-48.8, -62, 0, -48.8, -62, 6);
  starGlow.addColorStop(0, "rgba(255, 214, 90, 0.55)");
  starGlow.addColorStop(1, "rgba(255, 214, 90, 0)");
  c.fillStyle = starGlow;
  c.beginPath();
  c.arc(-48.8, -62, 6, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffd23a";
  c.beginPath();
  for (let k = 0; k < 10; k += 1) {
    const radius = k % 2 === 0 ? 2.4 : 1.05;
    const angle = -Math.PI / 2 + (k * Math.PI) / 5;
    c.lineTo(-48.8 + Math.cos(angle) * radius, -62 + Math.sin(angle) * radius);
  }
  c.closePath();
  c.fill();

  // Exhaust stack behind the cab.
  const chrome = c.createLinearGradient(-4.5, 0, -1.5, 0);
  chrome.addColorStop(0, "#7c858e");
  chrome.addColorStop(0.5, "#e3e8ee");
  chrome.addColorStop(1, "#6a737c");
  c.fillStyle = chrome;
  c.fillRect(-4.5, -53, 3, 37);
  c.fillStyle = "#30353a";
  c.fillRect(-5, -54, 4, 1.6);

  // Cab: roof, windscreen, bonnet.
  const cab = c.createLinearGradient(0, -46, 0, -14);
  cab.addColorStop(0, TRUCK_ORANGE_TOP);
  cab.addColorStop(1, TRUCK_ORANGE_BOTTOM);
  c.fillStyle = cab;
  c.beginPath();
  c.moveTo(-1.5, -14);
  c.lineTo(-1.5, -43.5);
  c.quadraticCurveTo(-1.5, -46.2, 1.5, -46.2);
  c.lineTo(19, -46.2);
  c.lineTo(27, -31.5);
  c.lineTo(32.5, -30.2);
  c.quadraticCurveTo(35.3, -29.6, 35.3, -26.5);
  c.lineTo(35.3, -15);
  c.closePath();
  c.fill();
  // Shading along the lower edge, highlight along the roof.
  c.fillStyle = "rgba(0, 0, 0, 0.2)";
  c.fillRect(-1.5, -18, 36.8, 4);
  c.fillStyle = "rgba(255, 255, 255, 0.25)";
  c.fillRect(1.5, -46.2, 17, 1);
  // Side window with its frame and a glint.
  c.fillStyle = "#1a2530";
  c.beginPath();
  c.moveTo(3.5, -43.5);
  c.lineTo(18, -43.5);
  c.lineTo(24.5, -32.5);
  c.lineTo(3.5, -32.5);
  c.closePath();
  c.fill();
  c.fillStyle = "rgba(170, 200, 230, 0.22)";
  c.beginPath();
  c.moveTo(7, -43.5);
  c.lineTo(11.5, -43.5);
  c.lineTo(6, -32.5);
  c.lineTo(3.5, -32.5);
  c.lineTo(3.5, -37);
  c.closePath();
  c.fill();
  // Door: seam, handle, step.
  c.strokeStyle = "rgba(0, 0, 0, 0.35)";
  c.lineWidth = 0.7;
  c.beginPath();
  c.moveTo(2, -16);
  c.lineTo(2, -44);
  c.moveTo(25.5, -31);
  c.lineTo(25.5, -16);
  c.stroke();
  c.fillStyle = "#3a3d41";
  c.fillRect(16, -29.5, 4, 1.2);
  c.fillStyle = "#26282b";
  c.fillRect(5, -14.5, 10, 2);
  // Wreath on the door.
  c.strokeStyle = "#1c6e35";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(11, -24, 3.3, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = "#d7263d";
  c.beginPath();
  c.ellipse(9.8, -20.8, 1.3, 0.8, -0.4, 0, Math.PI * 2);
  c.ellipse(12.2, -20.8, 1.3, 0.8, 0.4, 0, Math.PI * 2);
  c.fill();
  // Mirror on its arm.
  c.strokeStyle = "#202224";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(24, -37);
  c.lineTo(28.5, -40);
  c.stroke();
  c.fillStyle = "#202224";
  c.fillRect(28, -45, 2.4, 6.5);
  // Grille and bumper.
  c.fillStyle = "#24272a";
  c.fillRect(33.5, -27, 1.8, 9);
  c.fillStyle = "#3b3f44";
  c.fillRect(32, -17, 6, 4);
  // Snow on the cab roof.
  roofDrift(c, 0, 19, -46.2, Math.min(6, 0.8 + Math.sqrt(Math.max(0, truck.cabSnow)) * 0.85));

  // Yellow rotating beacon on the roof: a mirror turns round the lamp, so
  // it flashes in short bright sweeps, its light sweeping over the snow.
  const sweep = (time * 1.6) % 1;
  const flash = Math.pow(Math.max(0, Math.cos(sweep * Math.PI * 2)), 4);
  c.fillStyle = "#2b2d30";
  c.fillRect(6, -48.6, 9, 2.4);
  const lens = c.createLinearGradient(7.5, 0, 13.5, 0);
  lens.addColorStop(0, `rgba(255, 196, 0, ${0.65 + flash * 0.35})`);
  lens.addColorStop(Math.min(0.95, Math.max(0.05, sweep)), `rgba(255, 250, 190, ${0.75 + flash * 0.25})`);
  lens.addColorStop(1, `rgba(255, 180, 0, ${0.65 + flash * 0.35})`);
  c.fillStyle = lens;
  c.beginPath();
  c.roundRect(7.5, -54, 6, 5.6, [2.6, 2.6, 0.6, 0.6]);
  c.fill();
  const beacon = c.createRadialGradient(10.5, -51.5, 0, 10.5, -51.5, 26);
  beacon.addColorStop(0, `rgba(255, 205, 40, ${0.15 + 0.5 * flash})`);
  beacon.addColorStop(0.4, `rgba(255, 190, 20, ${0.12 * flash})`);
  beacon.addColorStop(1, "rgba(255, 190, 20, 0)");
  c.fillStyle = beacon;
  c.beginPath();
  c.arc(10.5, -51.5, 26, 0, Math.PI * 2);
  c.fill();

  // Garland along the body's rim and the cab's roof, blinking in turn.
  const bulbs: Array<[number, number]> = [];
  for (let k = 0; k <= 9; k += 1) {
    const t = k / 9;
    bulbs.push([-50 + t * 47, -39 + Math.sin(t * Math.PI) * 2]);
  }
  for (let k = 0; k <= 4; k += 1) {
    const t = k / 4;
    bulbs.push([0 + t * 19, -46 + Math.sin(t * Math.PI) * 1.5]);
  }
  c.strokeStyle = "rgba(20, 20, 20, 0.8)";
  c.lineWidth = 0.5;
  c.beginPath();
  bulbs.forEach(([bx, by], k) => (k === 0 ? c.moveTo(bx, by) : c.lineTo(bx, by)));
  c.stroke();
  const colors = ["#ff4d55", "#ffc94d", "#3fd06a", "#4fc3f7"];
  bulbs.forEach(([bx, by], k) => {
    const lit = (Math.sin(time * 4 + k * 1.3) + 1) / 2;
    c.fillStyle = colors[k % colors.length];
    c.globalAlpha = 0.4 + lit * 0.6;
    c.beginPath();
    c.arc(bx, by + 1.2, 1.2, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = lit * 0.3;
    c.beginPath();
    c.arc(bx, by + 1.2, 3.2, 0, Math.PI * 2);
    c.fill();
  });
  c.globalAlpha = 1;

  // Headlight.
  c.fillStyle = "#fff6c8";
  c.fillRect(34, -25, 1.8, 3.4);
  c.restore();

  // Mudguards over the wheels, then the wheels (unsprung, on the ground).
  c.save();
  c.translate(0, -truck.lift * 0.3);
  c.strokeStyle = "#141516";
  c.lineWidth = 2.6;
  for (const [from, to] of [[-44, -4], [10, 32]]) {
    c.beginPath();
    c.moveTo(from, -9);
    c.quadraticCurveTo((from + to) / 2, -22.5, to, -9);
    c.stroke();
  }
  c.restore();
  for (const wx of axles) {
    drawWheel(c, wx, -8.5, truck.wheel);
  }
}

/** Where the dump truck rides behind the loader, and the boom's two ends. */
const DUMP_TRUCK_AT = -95;
const BOOM_FOOT: [number, number] = [40, -6];
const BOOM_HEAD: [number, number] = [-116, -66];

/**
 * The gathering-arm snow loader, drawn facing right with its wheels on y = 0:
 * a low orange tractor with a small glazed cab; in front a wide steel feeder
 * apron on the ground with two gathering arms that claw the snow in, turn
 * about; from the apron a long conveyor boom rises back over the loader and
 * past it, dropping the snow into the dump truck following underneath.
 */
function drawLoader(c: CanvasRenderingContext2D, truck: TruckState, time: number) {
  const [fx, fy] = BOOM_FOOT;
  const [hx, hy] = BOOM_HEAD;

  // The boom (behind the cab, which sits beside it): a truss with the belt
  // on top and snow riding it.
  c.save();
  c.lineCap = "round";
  const nx = -(hy - fy);
  const ny = hx - fx;
  const length = Math.hypot(nx, ny);
  const ox = (nx / length) * 4;
  const oy = (ny / length) * 4;
  c.strokeStyle = TRUCK_ORANGE_BOTTOM;
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(fx, fy);
  c.lineTo(hx, hy);
  c.moveTo(fx - ox, fy - oy);
  c.lineTo(hx - ox, hy - oy);
  c.stroke();
  c.lineWidth = 0.8;
  c.beginPath();
  for (let k = 0; k <= 14; k += 1) {
    const t = k / 14;
    const x = fx + (hx - fx) * t;
    const y = fy + (hy - fy) * t;
    const t2 = Math.min(1, (k + 1) / 14);
    const x2 = fx + (hx - fx) * t2;
    const y2 = fy + (hy - fy) * t2;
    c.moveTo(x, y);
    c.lineTo(x - ox, y - oy);
    if (k < 14) c.lineTo(x2, y2);
  }
  c.stroke();
  // Belt along the top chord.
  c.strokeStyle = "#1d1f22";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(fx + ox * 0.35, fy + oy * 0.35);
  c.lineTo(hx + ox * 0.35, hy + oy * 0.35);
  c.stroke();
  if (truck.belt > 0.3) {
    c.strokeStyle = "#eef3f9";
    c.lineWidth = Math.min(3.4, 1 + truck.belt * 0.09);
    c.setLineDash([5, 1.6, 3, 1.2]);
    c.lineDashOffset = -time * 55;
    c.beginPath();
    c.moveTo(fx + ox * 0.9, fy + oy * 0.9);
    c.lineTo(hx + ox * 0.9, hy + oy * 0.9);
    c.stroke();
    c.setLineDash([]);
    // Off the head end it pours down into the body.
    for (let k = 0; k < 6; k += 1) {
      const fall = (time * 2.4 + k / 6) % 1;
      c.fillStyle = `rgba(242, 246, 251, ${1 - fall * 0.55})`;
      c.beginPath();
      c.arc(hx - 2 - fall * 2 + (k % 2) * 1.5, hy + 3 + fall * 22, 1.7 - fall * 0.6, 0, Math.PI * 2);
      c.fill();
    }
  }
  // Head pulley with its hood, and the props holding the boom up.
  c.fillStyle = "#3b3f44";
  c.beginPath();
  c.arc(hx, hy, 3, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = TRUCK_ORANGE_TOP;
  c.beginPath();
  c.moveTo(hx - 5, hy - 1);
  c.quadraticCurveTo(hx, hy - 7, hx + 6, hy - 2);
  c.lineTo(hx + 5, hy + 1);
  c.closePath();
  c.fill();
  c.strokeStyle = "#2a2d31";
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(-8, -16);
  c.lineTo(-14, -34);
  c.stroke();
  c.restore();

  // Shadow.
  const shadow = c.createRadialGradient(18, 0, 3, 18, 0, 42);
  shadow.addColorStop(0, "rgba(0, 0, 0, 0.45)");
  shadow.addColorStop(1, "rgba(0, 0, 0, 0)");
  c.fillStyle = shadow;
  c.beginPath();
  c.ellipse(20, -0.5, 40, 3, 0, 0, Math.PI * 2);
  c.fill();

  // Sprung part.
  c.save();
  c.translate(8, -7 - truck.lift);
  c.rotate(-truck.pitch);
  c.translate(-8, 7);

  // Low chassis, engine hood at the back with its exhaust.
  const body = c.createLinearGradient(0, -22, 0, -7);
  body.addColorStop(0, TRUCK_ORANGE_TOP);
  body.addColorStop(1, TRUCK_ORANGE_BOTTOM);
  c.fillStyle = body;
  c.beginPath();
  c.roundRect(-16, -22, 52, 14, 2.5);
  c.fill();
  c.fillStyle = "rgba(0, 0, 0, 0.22)";
  c.fillRect(-16, -11, 52, 3);
  c.fillStyle = "#26282b";
  for (let gx = -13; gx < -3; gx += 2.4) c.fillRect(gx, -20, 1.2, 7);
  const chrome = c.createLinearGradient(-11, 0, -8.5, 0);
  chrome.addColorStop(0, "#7c858e");
  chrome.addColorStop(0.5, "#e3e8ee");
  chrome.addColorStop(1, "#6a737c");
  c.fillStyle = chrome;
  c.fillRect(-11, -36, 2.5, 14);

  // Glazed cab with a roof, beacon and work lights.
  c.fillStyle = "#2b2e32";
  c.beginPath();
  c.roundRect(4, -44, 20, 23, 2);
  c.fill();
  c.fillStyle = "#1a2530";
  c.fillRect(6, -41.5, 7.5, 18);
  c.fillRect(15, -41.5, 7.5, 18);
  c.fillStyle = "rgba(170, 200, 230, 0.25)";
  c.beginPath();
  c.moveTo(8, -41.5);
  c.lineTo(11, -41.5);
  c.lineTo(7.5, -30);
  c.lineTo(6, -30);
  c.closePath();
  c.fill();
  c.fillStyle = TRUCK_ORANGE_TOP;
  c.fillRect(2.5, -46.5, 23, 3);
  roofDrift(c, 3, 25, -46.5, Math.min(5, 0.8 + Math.sqrt(Math.max(0, truck.cabSnow)) * 0.8));
  const sweep = (time * 1.6) % 1;
  const flash = Math.pow(Math.max(0, Math.cos(sweep * Math.PI * 2)), 4);
  c.fillStyle = `rgba(255, 196, 0, ${0.65 + flash * 0.35})`;
  c.beginPath();
  c.roundRect(12, -51.5, 5, 5, [2.3, 2.3, 0.6, 0.6]);
  c.fill();
  const beacon = c.createRadialGradient(14.5, -49, 0, 14.5, -49, 24);
  beacon.addColorStop(0, `rgba(255, 205, 40, ${0.15 + 0.5 * flash})`);
  beacon.addColorStop(0.4, `rgba(255, 190, 20, ${0.12 * flash})`);
  beacon.addColorStop(1, "rgba(255, 190, 20, 0)");
  c.fillStyle = beacon;
  c.beginPath();
  c.arc(14.5, -49, 24, 0, Math.PI * 2);
  c.fill();
  // Garland along the cab roof and a wreath on the hood.
  const colors = ["#ff4d55", "#ffc94d", "#3fd06a", "#4fc3f7"];
  for (let k = 0; k <= 6; k += 1) {
    const lit = (Math.sin(time * 4 + k * 1.3) + 1) / 2;
    c.fillStyle = colors[k % colors.length];
    c.globalAlpha = 0.4 + lit * 0.6;
    c.beginPath();
    c.arc(3.5 + k * 3.5, -43 + Math.sin((k / 6) * Math.PI) * 1.2, 1, 0, Math.PI * 2);
    c.fill();
  }
  c.globalAlpha = 1;
  c.strokeStyle = "#1c6e35";
  c.lineWidth = 1.8;
  c.beginPath();
  c.arc(30, -15.5, 3, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = "#d7263d";
  c.beginPath();
  c.ellipse(29, -12.6, 1.1, 0.7, -0.4, 0, Math.PI * 2);
  c.ellipse(31, -12.6, 1.1, 0.7, 0.4, 0, Math.PI * 2);
  c.fill();
  // Headlight and its beam.
  c.fillStyle = "#fff6c8";
  c.fillRect(35, -20, 1.6, 3);
  const beam = c.createLinearGradient(37, 0, 100, 0);
  beam.addColorStop(0, "rgba(255, 246, 200, 0.26)");
  beam.addColorStop(1, "rgba(255, 246, 200, 0)");
  c.fillStyle = beam;
  c.beginPath();
  c.moveTo(37, -19);
  c.lineTo(100, -27);
  c.lineTo(100, -2);
  c.closePath();
  c.fill();
  c.restore();

  // The feeder apron: a wide steel plate sloping to the ground in front,
  // snow lying on it while the conveyor catches up.
  const steel = c.createLinearGradient(34, -12, 54, 0);
  steel.addColorStop(0, "#7f8994");
  steel.addColorStop(0.5, "#dfe5ec");
  steel.addColorStop(1, "#8a949f");
  c.fillStyle = steel;
  c.beginPath();
  c.moveTo(33, -12);
  c.lineTo(38, -12);
  c.lineTo(54, 0);
  c.lineTo(33, 0);
  c.closePath();
  c.fill();
  c.fillStyle = "#3a4047";
  c.fillRect(50, -1.4, 4.5, 1.4);
  if (truck.hopper > 0.5) {
    roofDrift(c, 37, 50, -3, Math.min(9, 1 + truck.hopper * 0.2));
  }
  // The two gathering arms: each sweeps forward low over the apron, claws
  // the snow back and lifts away, out of step with the other.
  for (let k = 0; k < 2; k += 1) {
    const phase = time * 4.2 + k * Math.PI;
    const tipX = 46 + Math.cos(phase) * 6;
    const tipY = -6 + Math.sin(phase) * 3.4;
    const elbowX = 40 + Math.cos(phase) * 2;
    const elbowY = -11 + Math.sin(phase) * 1.2;
    c.strokeStyle = k === 0 ? "#ffb000" : "#b57a00";
    c.lineWidth = k === 0 ? 2 : 1.6;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(37, -10);
    c.lineTo(elbowX, elbowY);
    c.lineTo(tipX, tipY);
    c.lineTo(tipX - 1.8, tipY + 2);
    c.stroke();
  }
  c.lineCap = "butt";

  // Wheels.
  for (const wx of [-6, 24]) {
    drawWheel(c, wx, -7, truck.wheel * (8.5 / 7));
  }
}

/** The pair: the dump truck behind, the loader in front, the boom between. */
function drawConvoy(c: CanvasRenderingContext2D, truck: TruckState, time: number) {
  c.save();
  c.translate(DUMP_TRUCK_AT, 0);
  drawDumpTruck(c, { ...truck, pitch: truck.pitch * 0.4, lift: truck.lift * 0.6 }, time);
  c.restore();
  drawLoader(c, truck, time);
}

interface Props {
  /** The element whose cards and power button collect snow. */
  hostRef: React.RefObject<HTMLElement | null>;
}

export default function Snowfall({ hostRef }: Props) {
  const backRef = useRef<HTMLCanvasElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);
  // Fades in the first time only; back on Home it is simply there.
  const [appear] = useState(() => !shownOnce);
  useEffect(() => {
    shownOnce = true;
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const back = backRef.current;
    const front = frontRef.current;
    if (!host || !back || !front) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const backContext = back.getContext("2d");
    const frontContext = front.getContext("2d");
    if (!backContext || !frontContext) return;

    let disposed = false;
    let frame = 0;
    let snow: SnowExports | null = null;
    /** The power button was clicked: shake its snow off on the next step. */
    let jolt = false;
    let width = 0;
    let height = 0;
    let ratio = 1;
    let density = 0;
    let slowFrames = 0;
    let lastTime = 0;
    let sprites: HTMLCanvasElement[] = [];
    let spritesTheme = "";
    // The snowplough's exhaust (only drawn, no physics).
    let smoke: Array<{ x: number; y: number; vx: number; vy: number; age: number; life: number; dark: number }> = [];
    let smokeDue = 0;
    let lastSmokeAt = 0;
    let shownBoxSnow = 0;
    // The hat and scarf on the power button.
    const outfit = new ButtonOutfit();
    let shownCabSnow = 0;
    const pointer = { x: 0, y: 0, vx: 0, vy: 0, active: false, at: 0 };

    const resize = () => {
      const rect = host.getBoundingClientRect();
      ratio = window.devicePixelRatio || 1;
      width = rect.width;
      height = rect.height;
      for (const canvas of [back, front]) {
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
      }
      if (snow) {
        snow.snow_resize(width, height);
        const wanted = Math.round(Math.min(MAX_FLAKES, Math.max(MIN_FLAKES, (width * height) / AREA_PER_FLAKE)));
        density = density ? Math.min(density, wanted) : wanted;
        snow.snow_density(density);
      }
    };

    /** Cards (their tops), the power button (its dome) and the window's bottom. */
    /**
     * Each surface keeps its own slot, so its snow stays with it: 0 the
     * power button, 1 the window's bottom, 2… the cards in page order. One
     * out of sight is hidden, its snow kept for when it comes back.
     */
    // The cards on screen this frame (for «Snow clearer»; not the button's dome).
    let shownRaised: number[] = [];
    /**
     * Where the surfaces are, measured from the page only when it may have
     * moved (a scroll, a press, a resize: for a moment after each) and a few
     * times a second besides; every other frame reuses it. Reading the
     * layout (and above all each card's computed style) every frame kept the
     * page's engine busy and its memory churning.
     */
    interface SurfaceBox { slot: number; shape: number; a: number; b: number; c: number; max: number; radius: number }
    let measured: { boxes: SurfaceBox[]; count: number } | null = null;
    let measuredAt = 0;
    let measureUntil = 0;
    let radii = new WeakMap<HTMLElement, number>();
    const remeasure = () => {
      measureUntil = performance.now() + MEASURE_AFTER_EVENT_MS;
    };
    const measureSurfaces = (): { boxes: SurfaceBox[]; count: number } => {
      const boxes: SurfaceBox[] = [];
      const origin = host.getBoundingClientRect();
      // The power button's dome takes a snow cap, unless a hat sits on it
      // (the scarf leaves its top bare). Its box includes its CSS scale,
      // so the cap shrinks with it when it is pressed.
      const power = host.querySelector<HTMLElement>(".home-power");
      const powerBox = power?.getBoundingClientRect();
      const hatOn = newYearPartEnabled("outfit") && newYearButtonWear() !== "scarf";
      if (!hatOn && powerBox && powerBox.width > 0) {
        boxes.push({
          slot: 0,
          shape: 1,
          a: powerBox.left - origin.left + powerBox.width / 2,
          b: powerBox.top - origin.top + powerBox.height / 2,
          c: powerBox.width / 2,
          max: 9,
          radius: 0,
        });
      }
      const viewport = host.querySelector<HTMLElement>(".home-content");
      const visibleTop = viewport ? viewport.getBoundingClientRect().top - origin.top : 0;
      const cards = host.querySelectorAll<HTMLElement>(".home-card");
      cards.forEach((card, k) => {
        const r = card.getBoundingClientRect();
        const top = r.top - origin.top;
        if (r.width <= 0 || top < visibleTop || top > height) return;
        // The card's corner radius (its style read once), in the same
        // (scaled) pixels as its box.
        let own = radii.get(card);
        if (own === undefined) {
          own = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
          radii.set(card, own);
        }
        const scale = card.offsetWidth > 0 ? r.width / card.offsetWidth : 1;
        boxes.push({ slot: 2 + k, shape: 0, a: r.left - origin.left, b: top, c: r.width, max: 12, radius: own * scale });
      });
      return { boxes, count: 2 + cards.length };
    };
    const feedSurfaces = (snowApi: SnowExports) => {
      const now = performance.now();
      if (!measured || now < measureUntil || now - measuredAt > MEASURE_EVERY_MS) {
        measured = measureSurfaces();
        measuredAt = now;
      }
      shownRaised = [];
      const shown = new Set<number>();
      for (const box of measured.boxes) {
        snowApi.snow_surface(box.slot, box.shape, box.a, box.b, box.c, box.max, box.radius);
        shown.add(box.slot);
        // «Snow clearer» counts the cards only, not the power button.
        if (box.slot >= 2) shownRaised.push(box.slot);
      }
      if (!shown.has(0)) snowApi.snow_surface_hide(0);
      snowApi.snow_surface(1, 2, 0, height, width, 22, 0);
      for (let slot = 2; slot < measured.count; slot += 1) if (!shown.has(slot)) snowApi.snow_surface_hide(slot);
      snowApi.snow_surface_count(measured.count);
      return measured.count;
    };

    // «Snow clearer»: the blocks on screen had a fair fall of snow, then most
    // of it was swept off all of them (the pointer, the button). Fresh flakes
    // keep landing, so "clean" is relative to what lay there.
    let sweepDone = hasAchievement("sweep");
    let sweepPeak = 0;
    let sweepBlocks = "";
    const sweepBlockPeak = new Map<number, number>();
    let sweepCheckedAt = 0;
    const meanSnow = (snowApi: SnowExports, slot: number) => {
      const n = snowApi.snow_surface_len(slot);
      if (n <= 0) return 0;
      const cells = new Float32Array(snowApi.memory.buffer, snowApi.snow_surface_heights_ptr(slot), n);
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += cells[i];
      return sum / n;
    };
    const checkSweep = (snowApi: SnowExports, now: number) => {
      if (sweepDone || now - sweepCheckedAt < SWEEP_CHECK_MS) return;
      sweepCheckedAt = now;
      if (shownRaised.length < SWEEP_MIN_BLOCKS) return;
      // Other blocks on screen (scrolled, resized): counted afresh.
      const blocks = shownRaised.join(",");
      if (blocks !== sweepBlocks) {
        sweepBlocks = blocks;
        sweepPeak = 0;
        sweepBlockPeak.clear();
      }
      let total = 0;
      // Every block swept at least by half (none skipped), not to bare.
      let everyTouched = true;
      for (const slot of shownRaised) {
        const mean = meanSnow(snowApi, slot);
        total += mean;
        const peak = Math.max(sweepBlockPeak.get(slot) ?? 0, mean);
        sweepBlockPeak.set(slot, peak);
        if (mean > peak * SWEEP_BLOCK_LEFT_SHARE && mean > SWEEP_BLOCK_FRESH) everyTouched = false;
      }
      sweepPeak = Math.max(sweepPeak, total);
      if (sweepPeak >= SWEEP_LOADED && total <= sweepPeak * SWEEP_CLEAN_SHARE && everyTouched) {
        sweepDone = true;
        unlockAndAnnounce("sweep");
      }
    };

    const ensureSprites = () => {
      const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
      if (theme !== spritesTheme) {
        spritesTheme = theme;
        sprites = theme === "light" ? makeLightSprites() : makeSprites("255, 255, 255");
      }
    };

    const drawPiles = (snowApi: SnowExports, surfaces: number, buffer: ArrayBuffer) => {
      const c = frontContext;
      for (let s = 0; s < surfaces; s += 1) {
        const count = snowApi.snow_pile_count(s);
        if (count < 2) continue;
        const cells = new Float32Array(buffer, snowApi.snow_pile_ptr(s), count * PILE_STRIDE);
        // Runs of cells that hold snow, each drawn as one smooth drift.
        let start = -1;
        for (let i = 0; i <= count; i += 1) {
          const deep = i < count && cells[i * 3 + 2] - cells[i * 3 + 1] > 0.06;
          if (deep && start < 0) start = i;
          if (!deep && start >= 0) {
            if (i - start >= 3) drawDrift(c, cells, start, i - 1);
            start = -1;
          }
        }
      }
    };

    const driftFills = new Map<string, CanvasGradient>();
    const drawDrift = (c: CanvasRenderingContext2D, cells: Float32Array, from: number, to: number) => {
      const x = (i: number) => cells[i * 3];
      // Light theme (as on the phone): the snow sits on the card's border,
      // never over it, so the border stays whole, round the corners too.
      const light = document.documentElement.dataset.theme === "light";
      const lift = light ? 0.5 : 0;
      const base = (i: number) => cells[i * 3 + 2] - lift;
      const top = (i: number) => Math.min(cells[i * 3 + 1], base(i));
      let highest = Infinity;
      let lowest = -Infinity;
      for (let i = from; i <= to; i += 1) {
        highest = Math.min(highest, top(i));
        lowest = Math.max(lowest, base(i));
      }
      // The drift's ends meet the surface: no walls where it thins out.
      const path = new Path2D();
      path.moveTo(x(from) - 1, base(from));
      for (let i = from; i < to; i += 1) {
        const mx = (x(i) + x(i + 1)) / 2;
        const my = (top(i) + top(i + 1)) / 2;
        path.quadraticCurveTo(x(i), top(i), mx, my);
      }
      path.lineTo(x(to) + 1, base(to));
      const under = light ? 0 : 0.6;
      for (let i = to; i >= from; i -= 1) path.lineTo(x(i), base(i) + under);
      path.closePath();

      if (!light) {
        c.save();
        c.translate(0, 1.6);
        c.fillStyle = "rgba(0, 0, 0, 0.22)";
        c.fill(path);
        c.restore();
      }
      // The drifts hardly move from frame to frame: their gradients are kept
      // (by whole pixels) rather than made anew each frame.
      const key = `${light ? 1 : 0}|${Math.round(highest)}|${Math.round(lowest)}`;
      let fill = driftFills.get(key);
      if (!fill) {
        if (driftFills.size > 256) driftFills.clear();
        fill = c.createLinearGradient(0, Math.round(highest), 0, Math.round(lowest) + 1);
        if (light) {
          fill.addColorStop(0, "#f6fafe");
          fill.addColorStop(0.5, "#e9f1fa");
          fill.addColorStop(1, "#d3e3f4");
        } else {
          fill.addColorStop(0, "#ffffff");
          fill.addColorStop(0.55, "#f1f6fc");
          fill.addColorStop(1, "#c3d2e4");
        }
        driftFills.set(key, fill);
      }
      c.fillStyle = fill;
      c.fill(path);
      if (!light) {
        c.strokeStyle = "rgba(255, 255, 255, 0.9)";
        c.lineWidth = 0.8;
        c.beginPath();
        c.moveTo(x(from), top(from));
        for (let i = from; i < to; i += 1) {
          c.quadraticCurveTo(x(i), top(i), (x(i) + x(i + 1)) / 2, (top(i) + top(i + 1)) / 2);
        }
        c.stroke();
      } else {
        // Its outline only where it lies as a layer, coming down to the card
        // at both ends; where it thins out (the ends, the corners' slopes) no
        // second line runs along the border. A white glint just inside.
        const crest = new Path2D();
        let open = false;
        for (let i = from; i < to; i += 1) {
          const deep = base(i) - top(i) > 0.7 && base(i + 1) - top(i + 1) > 0.7;
          if (deep) {
            if (!open) {
              crest.moveTo(x(i) - 2.5, base(i));
              crest.quadraticCurveTo(x(i) - 0.5, base(i), x(i), top(i));
              open = true;
            }
            crest.quadraticCurveTo(x(i), top(i), (x(i) + x(i + 1)) / 2, (top(i) + top(i + 1)) / 2);
          } else if (open) {
            crest.quadraticCurveTo(x(i) + 0.5, base(i), x(i) + 2.5, base(i));
            open = false;
          }
        }
        if (open) crest.quadraticCurveTo(x(to) + 0.5, base(to), x(to) + 2.5, base(to));
        c.strokeStyle = "rgba(143, 180, 220, 0.7)";
        c.lineWidth = 1;
        c.stroke(crest);
        c.save();
        c.translate(0, 0.9);
        c.strokeStyle = "rgba(255, 255, 255, 0.9)";
        c.lineWidth = 0.8;
        c.stroke(crest);
        c.restore();
      }
      // Glints: here and there a crystal on the drift catches the light,
      // each in its own rhythm.
      const now = performance.now() / 1000;
      for (let i = from + 2; i < to - 1; i += 1) {
        const hash = ((Math.round(x(i)) * 2654435761) >>> 0) % 1000;
        if (hash > 70 || base(i) - top(i) < 1.6) continue;
        const shine = Math.sin(now * (1.2 + hash / 90) + hash) ;
        if (shine < 0.6) continue;
        const strength = (shine - 0.6) / 0.4;
        c.globalAlpha = strength * 0.9;
        const d = 2.4 + strength * 2.2;
        c.drawImage(sprites[0], x(i) - d / 2, top(i) + 1.2 - d / 2, d, d);
      }
      c.globalAlpha = 1;
    };

    const draw = (snowApi: SnowExports, surfaces: number) => {
      ensureSprites();
      const buffer = snowApi.memory.buffer;
      const count = snowApi.snow_particles_count();
      const particles = new Float32Array(buffer, snowApi.snow_particles_ptr(), count * PARTICLE_STRIDE);
      for (const c of [backContext, frontContext]) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, back.width, back.height);
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      // Each part can be turned off on its own in Settings.
      const snowOn = newYearPartEnabled("snow");
      const outfitOn = newYearPartEnabled("outfit");
      if (snowOn) drawPiles(snowApi, surfaces, buffer);
      // The scarf on the power button, before the flakes: it is on the
      // button, so the near flakes fall in front of it.
      const origin = host.getBoundingClientRect();
      const power = host.querySelector<HTMLElement>(".home-power");
      const powerBox = power?.getBoundingClientRect();
      if (outfitOn && powerBox && powerBox.width > 0) {
        outfit.step({
          cx: powerBox.left - origin.left + powerBox.width / 2,
          cy: powerBox.top - origin.top + powerBox.height / 2,
          r: powerBox.width / 2,
        });
        outfit.draw(frontContext, newYearButtonWear());
      }
      for (let i = 0; snowOn && i < count; i += 1) {
        const o = i * PARTICLE_STRIDE;
        const x = particles[o];
        const y = particles[o + 1];
        const size = particles[o + 2];
        const alpha = particles[o + 3];
        if (alpha <= 0.01 || y < -20 || y > height + 20 || x < -20 || x > width + 20) continue;
        const c = particles[o + 6] === 0 ? backContext : frontContext;
        c.globalAlpha = alpha;
        const d = size * 2.6;
        c.drawImage(sprites[0], x - d / 2, y - d / 2, d, d);
      }
      backContext.globalAlpha = 1;
      frontContext.globalAlpha = 1;
      const truck = new Float32Array(buffer, snowApi.snow_truck_ptr(), 15);
      const now = performance.now() / 1000;
      const frameDt = lastSmokeAt ? Math.min(0.05, now - lastSmokeAt) : 0;
      lastSmokeAt = now;
      if (snowOn && truck[0]) {
        // Exhaust: puffs from the stack, more and darker as it labours,
        // left behind as it drives.
        const [, tx, floorY, dir] = truck;
        smokeDue += frameDt * (5 + truck[11] * 16);
        while (smokeDue >= 1) {
          smokeDue -= 1;
          // From the dump truck's stack and the loader's, in turn.
          const fromTruck = Math.random() < 0.5;
          smoke.push({
            x: tx + dir * (fromTruck ? DUMP_TRUCK_AT - 3 : -9.75),
            y: floorY - (fromTruck ? 54 : 37) - truck[9],
            vx: -dir * (6 + Math.random() * 8),
            vy: -(14 + truck[11] * 22 + Math.random() * 6),
            age: 0,
            life: 1.2 + Math.random() * 0.8,
            dark: truck[11],
          });
        }
      }
      for (const puff of smoke) {
        puff.age += frameDt;
        puff.x += puff.vx * frameDt;
        puff.y += puff.vy * frameDt;
        puff.vy *= 1 - 0.8 * frameDt;
      }
      smoke = smoke.filter((puff) => puff.age < puff.life);
      for (const puff of smoke) {
        const t = puff.age / puff.life;
        const radius = 2 + t * 9;
        const shade = Math.round(150 - puff.dark * 60);
        const gradient = frontContext.createRadialGradient(puff.x, puff.y, 0, puff.x, puff.y, radius);
        gradient.addColorStop(0, `rgba(${shade}, ${shade}, ${shade + 4}, ${(1 - t) * (0.18 + puff.dark * 0.22)})`);
        gradient.addColorStop(1, `rgba(${shade}, ${shade}, ${shade + 4}, 0)`);
        frontContext.fillStyle = gradient;
        frontContext.beginPath();
        frontContext.arc(puff.x, puff.y, radius, 0, Math.PI * 2);
        frontContext.fill();
      }
      if (snowOn && truck[0]) {
        // The snow on its roofs changes in small jumps (a clump lands or
        // slides off); shown easing towards it, it grows and shrinks.
        const ease = 1 - Math.exp(-frameDt * 4);
        shownBoxSnow += (truck[6] - shownBoxSnow) * ease;
        shownCabSnow += (truck[7] - shownCabSnow) * ease;
        frontContext.save();
        frontContext.translate(truck[1], truck[2]);
        frontContext.scale(truck[3], 1);
        drawConvoy(
          frontContext,
          {
            wheel: truck[5],
            boxSnow: shownBoxSnow,
            cabSnow: shownCabSnow,
            pitch: truck[8],
            lift: truck[9],
            throttle: truck[11],
            bodyFill: truck[12],
            belt: truck[13],
            hopper: truck[14],
          },
          now,
        );
        frontContext.restore();
      }
    };

    const tick = (time: number) => {
      frame = window.requestAnimationFrame(tick);
      if (!snow || document.hidden || owner !== token) {
        lastTime = 0;
        return;
      }
      // Another window in front: half the frames are enough (and half the work).
      if (lastTime && !document.hasFocus() && time - lastTime < UNFOCUSED_FRAME_MS) return;
      const dt = lastTime ? (time - lastTime) / 1000 : 1 / 60;
      lastTime = time;
      // Frames running late for a while: fewer flakes.
      // (Not while unfocused: the frames are halved on purpose then.)
      if (document.hasFocus()) slowFrames = dt > 0.028 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames > 45 && density > MIN_FLAKES) {
        density = Math.max(MIN_FLAKES, Math.round(density * 0.85));
        snow.snow_density(density);
        slowFrames = 0;
      }
      if (pointer.active && time - pointer.at > 120) {
        // The pointer has stopped: no more wake.
        pointer.vx = 0;
        pointer.vy = 0;
      }
      // The system draws the cursor sooner than this frame reaches the
      // screen; the snow meets it where it will be by then, not where the
      // last event left it.
      // No events for a while: it has stopped, so no lead.
      const sinceEvent = Math.max(0, time - pointer.at);
      const lead = sinceEvent < 40 ? Math.min(0.03, sinceEvent / 1000 + 0.012) : 0;
      snow.snow_pointer(
        pointer.x + pointer.vx * lead,
        pointer.y + pointer.vy * lead,
        pointer.vx,
        pointer.vy,
        pointer.active ? 1 : 0,
      );
      const surfaces = feedSurfaces(snow);
      // Snow turned off: it stands still (and is not drawn) until it is on.
      if (jolt) {
        jolt = false;
        snow.snow_shake(0, 0.9);
      }
      if (newYearPartEnabled("snow")) snow.snow_step(dt);
      checkSweep(snow, performance.now());
      draw(snow, surfaces);
    };

    const onPointer = (event: PointerEvent) => {
      const origin = host.getBoundingClientRect();
      const x = event.clientX - origin.left;
      const y = event.clientY - origin.top;
      const now = performance.now();
      const elapsed = Math.max(8, now - pointer.at) / 1000;
      if (pointer.active) {
        // Smoothed so one jumpy event does not fling the snow.
        pointer.vx = pointer.vx * 0.6 + ((x - pointer.x) / elapsed) * 0.4;
        pointer.vy = pointer.vy * 0.6 + ((y - pointer.y) / elapsed) * 0.4;
      }
      pointer.x = x;
      pointer.y = y;
      pointer.at = now;
      pointer.active = x >= 0 && y >= 0 && x <= width && y <= height;
    };
    const onLeave = () => {
      pointer.active = false;
    };

    const observer = new ResizeObserver(() => {
      resize();
      // Resized: the cards moved, their corners may have changed too.
      radii = new WeakMap();
      remeasure();
    });
    observer.observe(host);
    // Whatever may move the cards or the button: re-read them for a moment.
    const moveEvents = ["scroll", "wheel", "pointerdown", "pointerup", "keydown"] as const;
    for (const name of moveEvents) document.addEventListener(name, remeasure, { capture: true, passive: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
    // Turning on or off jolts the power button: its snow cap flies off.
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".home-power")) jolt = true;
    };
    window.addEventListener("click", onClick, true);
    document.addEventListener("pointerleave", onLeave);

    const token = {};
    owner = token;
    const ready: Promise<SnowExports> = shared
      ? Promise.resolve(shared.snow)
      : (sharedLoading ??= loadModule()
          .then((module) => WebAssembly.instantiate(module, {}))
          .then((instance) => {
            const fresh = instance.exports as unknown as SnowExports;
            fresh.snow_init(1, 1, (Math.random() * 0xffffffff) >>> 0 || 1);
            return fresh;
          }));
    ready
      .then((instance) => {
        shared ??= { snow: instance, leftAt: null };
        if (disposed) return;
        // The first screen that really shows the snow restores the saved
        // drifts (in development React mounts a screen twice; the first,
        // dropped at once, must not count).
        const firstStart = !restored;
        restored = true;
        snow = instance;
        resize();
        shared.leftAt = null;
        // Back on Home: this screen's loop steps it now.
        stopAway();
        if (firstStart) {
          // A fresh start: bare ground, the snow begins to fall now (and
          // fades in, see Snowfall.css).
          window.setTimeout(() => {
            if (disposed || !snow) return;
            snow.snow_calm(1.2);
            feedSurfaces(snow);
          }, 450);
        } else {
          // Back on the screen: it slides in, so let the cards carry their
          // snow without shaking it off. The snow goes on from where it was
          // (no catching up on the time away: thousands of steps at once
          // made the return stall, and the snow jump).
          snow.snow_calm(1.2);
          window.setTimeout(() => {
            if (disposed || !snow || owner !== token) return;
            snow.snow_pointer(0, 0, 0, 0, 0);
            feedSurfaces(snow);
          }, 450);
        }
        // Development only: `?snowwarm=600` runs ten minutes of snow before
        // the first frame, to see grown drifts at once.
        const warm = import.meta.env.DEV && firstStart
          ? Number(new URLSearchParams(window.location.search).get("snowwarm") ?? 0)
          : 0;
        if (warm > 0) {
          // After the screen has laid itself out, so the drifts are not
          // shaken off by the first layout shift.
          window.setTimeout(() => {
            if (disposed || !snow) return;
            feedSurfaces(snow);
            for (let step = 0; step < Math.min(900, warm) * 30; step += 1) snow.snow_step(1 / 30);
          }, 600);
        }
        if (import.meta.env.DEV && firstStart && new URLSearchParams(window.location.search).has("snowtruck")) {
          window.setTimeout(() => snow?.snow_call_truck(), 900);
        }
        frame = window.requestAnimationFrame(tick);
      })
      .catch((error) => {
        // No WebAssembly (an old WebKit): no snow, nothing else changes.
        console.warn("[snow] unavailable", error);
      });

    return () => {
      disposed = true;
      if (snow && owner === token) {
        owner = null;
        snow.snow_pointer(0, 0, 0, 0, 0);
        if (shared) shared.leftAt = Date.now();
        // Leaving Home: the snow goes on meanwhile.
        startAway();
      }
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerleave", onLeave);
      for (const name of moveEvents) document.removeEventListener(name, remeasure, { capture: true });
    };
  }, [hostRef]);

  return (
    <>
      <canvas ref={backRef} className={`snowfall snowfall--back ${appear ? "snowfall--appear" : ""}`} aria-hidden="true" />
      <canvas ref={frontRef} className={`snowfall snowfall--front ${appear ? "snowfall--appear" : ""}`} aria-hidden="true" />
    </>
  );
}
