// The New Year moments on the power button, as on the phone (MoonSleigh.kt):
// turned on, the button becomes the moon and Santa's sleigh flies across it
// in silhouette; turned off, it is a clear glass snow globe, shaken, its snow
// settling into a drift. Drawn on a canvas the size of the button (d × d).

/** The moon's whole moment, ms. */
export const MOON_MS = 3400;
const MOON_FADE_MS = 450;
const FLY_FROM_MS = 250;
const FLY_TO_MS = 2950;

/** The snow globe's whole moment, ms. */
export const SLEEP_MS = 3400;
const SLEEP_FADE_MS = 800;

export function smooth(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** The moon's moment at t (0..1 through it), faded by `fade` (1 but when cut short). */
export function drawMoonMoment(c: CanvasRenderingContext2D, d: number, t: number, fade: number): void {
  if (t <= 0 || t >= 1) return;
  const ms = t * MOON_MS;
  const a = Math.min(1, Math.max(0, Math.min(ms / MOON_FADE_MS, (MOON_MS - ms) / MOON_FADE_MS))) * fade;
  if (a <= 0) return;
  drawMoon(c, d, a);
  const fly = (ms - FLY_FROM_MS) / (FLY_TO_MS - FLY_FROM_MS);
  if (fly >= 0 && fly <= 1) drawSleighAcross(c, d, fly, a, ms);
}

export function drawMoon(c: CanvasRenderingContext2D, d: number, alpha: number): void {
  const r = d / 2;
  c.save();
  c.globalAlpha = alpha;
  const g = c.createRadialGradient(r - r * 0.25, r - r * 0.3, 0, r - r * 0.25, r - r * 0.3, r * 1.35);
  g.addColorStop(0, "#FFFCEE");
  g.addColorStop(0.5, "#F7E9B8");
  g.addColorStop(1, "#E6CD86");
  c.fillStyle = g;
  c.beginPath();
  c.arc(r, r, r, 0, Math.PI * 2);
  c.fill();
  // Seas and craters, faint.
  c.fillStyle = "rgba(205, 178, 108, 0.28)";
  for (const [x, y, rr] of [
    [-0.32, -0.12, 0.22], [0.18, 0.28, 0.17], [0.36, -0.3, 0.1],
    [-0.12, 0.44, 0.08], [0.05, -0.5, 0.07], [-0.5, 0.25, 0.06],
  ]) {
    c.beginPath();
    c.arc(r + r * x, r + r * y, r * rr, 0, Math.PI * 2);
    c.fill();
  }
  // A soft rim.
  c.strokeStyle = "rgba(255, 244, 204, 0.5)";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(r, r, r - 1.5, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

/** The sleigh team in silhouette, flying left to right on a gentle rise, p 0..1 across. */
export function drawSleighAcross(c: CanvasRenderingContext2D, d: number, p: number, alpha: number, ms: number): void {
  const unit = d * 0.0078;
  const length = 100 * unit;
  const x = -length + p * (d + length * 1.15);
  const y = d * (0.64 - 0.2 * p) + Math.sin(p * Math.PI * 2) * d * 0.015;
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y);
  c.rotate((-9 * Math.PI) / 180);
  c.scale(unit, unit);
  drawTeam(c, ms);
  c.restore();
}

const INK = "#0E1726";

function line(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, w: number, round = false) {
  c.lineWidth = w;
  c.lineCap = round ? "round" : "butt";
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}

function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** The team in units (the sleigh's rear runner at 0,0; facing right). */
function drawTeam(c: CanvasRenderingContext2D, ms: number) {
  const gallop = (ms / 1000) * 9;
  c.fillStyle = INK;
  c.strokeStyle = INK;
  // The sleigh: its body with a curled back, the runner curling up in front.
  c.beginPath();
  c.moveTo(0, -18);
  c.quadraticCurveTo(-3, -16, 1, -6);
  c.lineTo(25, -6);
  c.quadraticCurveTo(29, -8, 28, -13);
  c.lineTo(8, -12);
  c.quadraticCurveTo(5, -17, 0, -18);
  c.closePath();
  c.fill();
  c.lineWidth = 1.6;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(-1, -1);
  c.lineTo(27, -1);
  c.quadraticCurveTo(33, -1, 33, -6);
  c.stroke();
  line(c, 6, -6, 6, -1, 1.4);
  line(c, 21, -6, 21, -1, 1.4);
  // The sack behind, Santa in front of it: body, head, the hat's tip blown back.
  dot(c, 6, -17, 5.5);
  dot(c, 14, -15, 5.5);
  dot(c, 16.5, -22.5, 3.3);
  c.beginPath();
  c.moveTo(13.5, -24);
  c.lineTo(19.5, -25);
  c.quadraticCurveTo(15, -30, 9, -28);
  c.closePath();
  c.fill();
  // His arm out to the reins; the reins to the team.
  line(c, 16, -16, 24, -18, 2.2, true);
  line(c, 24, -18, 44, -21, 0.8);
  line(c, 44, -21, 80, -24, 0.8);
  // Three reindeer, the lead one Rudolph.
  for (let i = 0; i < 3; i++) drawReindeer(c, 38 + i * 20, -18 - i * 1.5, gallop + i * 1.3);
  // Rudolph's nose, aglow.
  const nx = 38 + 2 * 20 + 17.5;
  const ny = -18 - 3 - 7.5;
  const glow = c.createRadialGradient(nx, ny, 0, nx, ny, 4);
  glow.addColorStop(0, "rgba(255, 74, 74, 1)");
  glow.addColorStop(1, "rgba(255, 74, 74, 0)");
  c.fillStyle = glow;
  dot(c, nx, ny, 4);
  c.fillStyle = "#FF3B3B";
  dot(c, nx, ny, 1.2);
  c.fillStyle = INK;
}

/** A reindeer facing right, its back at x,y (units), legs in gallop phase g. */
function drawReindeer(c: CanvasRenderingContext2D, x: number, y: number, g: number) {
  const s = Math.sin(g);
  c.fillStyle = INK;
  c.beginPath();
  c.ellipse(x + 7, y, 7, 3.5, 0, 0, Math.PI * 2);
  c.fill();
  line(c, x + 12, y - 1, x + 15.5, y - 6.5, 3, true);
  c.beginPath();
  c.ellipse(x + 16.25, y - 7.4, 2.75, 1.6, 0, 0, Math.PI * 2);
  c.fill();
  // Antlers.
  line(c, x + 15, y - 8.5, x + 13, y - 14, 0.9, true);
  line(c, x + 13.8, y - 11.5, x + 11, y - 13, 0.8, true);
  line(c, x + 14.6, y - 10, x + 16.5, y - 13.5, 0.8, true);
  // Tail.
  line(c, x + 0.5, y - 1.5, x - 1.5, y - 3, 1.2, true);
  // Legs: forelegs reaching forward, hind legs kicking back, in turn.
  line(c, x + 11, y + 2, x + 15 + 2 * s, y + 6.5, 1.3, true);
  line(c, x + 10, y + 2, x + 13 - 2 * s, y + 7, 1.3, true);
  line(c, x + 3, y + 2, x - 1.5 - 2 * s, y + 6, 1.3, true);
  line(c, x + 4, y + 2, x + 0.5 + 2 * s, y + 7, 1.3, true);
}

/** A flake in the globe: where it starts (radii from the middle), its swirl and fall. */
interface ShakenFlake {
  x: number;
  y: number;
  size: number;
  swirl: number;
  phase: number;
  fall: number;
}

const SHAKEN_FLAKES: ShakenFlake[] = (() => {
  // A small seeded generator: the same flakes every time.
  let seed = 1231;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const out: ShakenFlake[] = [];
  while (out.length < 70) {
    const x = rnd() * 2 - 1;
    const y = rnd() * 2 - 1;
    if (x * x + y * y > 0.8) continue;
    out.push({
      x, y,
      size: 0.012 + rnd() * 0.022,
      swirl: 0.15 + rnd() * 0.25,
      phase: rnd() * 6.28,
      fall: 0.25 + rnd() * 0.3,
    });
  }
  return out;
})();

/** The drift's top at x (radii), h its height so far (radii). */
const driftTop = (x: number, h: number) => 0.86 - h + Math.sin(x * 5) * 0.025;

/** The snow globe's moment at t (0..1 through it), faded by `fade`. */
export function drawSleepMoment(c: CanvasRenderingContext2D, d: number, t: number, fade: number): void {
  if (t <= 0 || t >= 1) return;
  const ms = t * SLEEP_MS;
  // In and out softly (eased), the globe forming as it comes.
  const a = smooth(Math.min(ms / SLEEP_FADE_MS, (SLEEP_MS - ms) / SLEEP_FADE_MS, 1)) * fade;
  const form = smooth(ms / (SLEEP_FADE_MS * 1.2));
  if (a > 0) drawSnowGlobe(c, d, a, ms / 1000, form);
}

function arc(c: CanvasRenderingContext2D, r: number, rr: number, fromDeg: number, sweepDeg: number, width: number, colour: string) {
  if (sweepDeg <= 0) return;
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.lineCap = "round";
  c.beginPath();
  c.arc(r, r, rr, (fromDeg * Math.PI) / 180, ((fromDeg + sweepDeg) * Math.PI) / 180);
  c.stroke();
}

function drawSnowGlobe(c: CanvasRenderingContext2D, d: number, alpha: number, t: number, form: number) {
  const r = d / 2;
  c.save();
  c.beginPath();
  c.arc(r, r, r, 0, Math.PI * 2);
  c.clip();
  c.globalAlpha = alpha;
  // The glass: clear, a faint cool tint deepening to the rim.
  const glass = c.createRadialGradient(r, r, 0, r, r, r);
  glass.addColorStop(0, "rgba(221, 238, 255, 0.08)");
  glass.addColorStop(0.5, "rgba(207, 228, 255, 0.13)");
  glass.addColorStop(1, "rgba(185, 214, 245, 0.33)");
  c.fillStyle = glass;
  c.fillRect(0, 0, d, d);
  // The drift growing at the bottom as the snow settles.
  const k = Math.min(1, Math.max(0, t / 2.6));
  const h = 0.2 * (1 - (1 - k) * (1 - k));
  c.beginPath();
  c.moveTo(0, r + driftTop(-1, h) * r);
  for (let x = -1; x <= 1.0001; x += 0.05) c.lineTo(r + x * r, r + driftTop(x, h) * r);
  c.lineTo(d, d);
  c.lineTo(0, d);
  c.closePath();
  const drift = c.createLinearGradient(0, r + (0.86 - h) * r, 0, d);
  drift.addColorStop(0, "#FFFFFF");
  drift.addColorStop(1, "#DCE8F5");
  c.globalAlpha = alpha * 0.95;
  c.fillStyle = drift;
  c.fill();
  // The snow: the shake swelling then dying away, the flakes then falling
  // and settling; each fades in on its own.
  const calm = Math.exp(-t / 1.1);
  const shake = smooth(t / 0.6) * calm;
  c.fillStyle = "#FFFFFF";
  for (const f of SHAKEN_FLAKES) {
    const swirl = f.swirl * shake;
    const own = smooth((t - 0.1 - (f.phase / 6.28) * 0.5) / 0.45);
    if (own <= 0) continue;
    const x = f.x + Math.sin(t * 3.2 + f.phase) * swirl;
    let y = f.y - 0.3 * shake + Math.cos(t * 2.7 + f.phase) * swirl * 0.7 + f.fall * t * (1 - calm * 0.6);
    const floor = driftTop(x, h);
    const settled = y >= floor;
    if (settled) y = floor;
    if (x * x + y * y > 0.95) continue;
    // Settled flakes melt into the drift.
    c.globalAlpha = alpha * own * (settled ? 0.4 : 0.95);
    dot(c, r + x * r, r + y * r, f.size * r);
  }
  c.globalAlpha = 1;
  // The glass's shine: a curved window of light at the upper left, a small glint.
  arc(c, r, r * 0.78, 195, 70 * form, r * 0.07, `rgba(255,255,255,${0.55 * alpha})`);
  c.fillStyle = `rgba(255,255,255,${0.6 * alpha * form})`;
  dot(c, r - r * 0.42, r - r * 0.62, r * 0.05);
  arc(c, r, r * 0.8, 20, 35 * form, r * 0.035, `rgba(255,255,255,${0.3 * alpha})`);
  // Its rim, drawn round as the glass appears.
  c.lineCap = "butt";
  arc(c, r, r * 0.98, -90, 360 * form, r * 0.03, `rgba(255,255,255,${0.45 * alpha})`);
  c.restore();
}
