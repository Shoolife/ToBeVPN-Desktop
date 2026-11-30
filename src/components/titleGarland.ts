/**
 * A string of Christmas lights hooked under a name in the top bar (one for
 * the app's name, one for the partner's), for the New Year decor:
 * a real wire hanging in scallops between points pinned along the top of
 * the letters, simulated as a rope (Verlet points held at fixed spacing,
 * gravity, a breath of wind, damping), so it sags, sways and can be nudged
 * with the pointer. Small glass bulbs hang from it on their sockets, each
 * swinging on its own and glowing steadily with a slow, soft shimmer.
 */

interface RopePoint {
  x: number;
  y: number;
  px: number;
  py: number;
  /** Pinned to the title (moved with it, not by the physics). */
  pin: boolean;
}

interface Bulb {
  /** Index of the rope point it hangs from. */
  at: number;
  color: [number, number, number];
  /** Its swing (radians from hanging straight down) and swing rate. */
  angle: number;
  spin: number;
  seed: number;
}

export interface TitleBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const COLORS: Array<[number, number, number]> = [
  [255, 70, 70],
  [255, 190, 60],
  [70, 210, 110],
  [80, 170, 255],
  [255, 236, 200],
];
const POINTS_PER_SCALLOP = 7;
/** The rope point (the scallop's lowest) each bulb hangs from. */
const BULB_AT = 3;
/** Bulb size against the drawing below (C7-sized: about 4 by 8 px). */
const BULB_SCALE = 1.55;
const SAG = 1.2;
const GRAVITY = 320;
const ITERATIONS = 10;

export class TitleGarland {
  private points: RopePoint[] = [];
  private bulbs: Bulb[] = [];
  private rest: number[] = [];
  private anchors: Array<{ point: number; fx: number; fy: number }> = [];
  private box: TitleBox | null = null;

  /** Lays the rope out for the title's box (again when its size changes). */
  private build(box: TitleBox) {
    this.box = { ...box };
    // Hooked under the letters every 20 px or so: short scallops that hug
    // the word, one bulb hanging from the bottom of each.
    const scallops = Math.max(2, Math.round(box.width / 20));
    const span = box.width / scallops;
    this.points = [];
    this.rest = [];
    this.anchors = [];
    this.bulbs = [];
    let colorIndex = 0;
    for (let s = 0; s < scallops; s += 1) {
      for (let k = 0; k < POINTS_PER_SCALLOP; k += 1) {
        if (s > 0 && k === 0) continue; // shared with the previous scallop
        const t = k / (POINTS_PER_SCALLOP - 1);
        const x = box.left + span * (s + t);
        // Start roughly in its hanging shape.
        const y = box.top + 3 + Math.sin(t * Math.PI) * span * 0.28;
        const pin = k === 0 || k === POINTS_PER_SCALLOP - 1;
        this.points.push({ x, y, px: x, py: y, pin });
        const index = this.points.length - 1;
        if (pin) this.anchors.push({ point: index, fx: (s + t) / scallops, fy: 3 });
        if (!pin && k === BULB_AT) {
          this.bulbs.push({
            at: index,
            color: COLORS[colorIndex % COLORS.length],
            angle: 0,
            spin: 0,
            seed: Math.random() * 100,
          });
          colorIndex += 1;
        }
      }
    }
    const segment = (span * SAG) / (POINTS_PER_SCALLOP - 1);
    for (let i = 0; i < this.points.length - 1; i += 1) this.rest.push(segment);
  }

  /**
   * One step: the pins follow the title, the rope falls, sways and is
   * pushed by the pointer (host coordinates; null when away).
   */
  step(box: TitleBox, dt: number, time: number, pointer: { x: number; y: number } | null) {
    if (box.width < 20) return;
    if (!this.box || Math.abs(this.box.width - box.width) > 1 || Math.abs(this.box.height - box.height) > 1) {
      this.build(box);
    }
    const shiftX = box.left - (this.box?.left ?? box.left);
    const shiftY = box.top - (this.box?.top ?? box.top);
    this.box = { ...box };
    dt = Math.min(dt, 1 / 30);
    const wind = Math.sin(time * 0.7) * 6 + Math.sin(time * 1.9 + 1.3) * 3;
    for (const p of this.points) {
      if (p.pin) continue;
      // The whole rope moves with the title (scrolling, layout).
      p.x += shiftX;
      p.y += shiftY;
      p.px += shiftX;
      p.py += shiftY;
      const vx = (p.x - p.px) * 0.985;
      const vy = (p.y - p.py) * 0.985;
      p.px = p.x;
      p.py = p.y;
      p.x += vx + wind * dt * dt * 30;
      p.y += vy + GRAVITY * dt * dt;
      if (pointer) {
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < 7 && d > 0.01) {
          p.x += (dx / d) * (7 - d);
          p.y += (dy / d) * (7 - d);
        }
      }
    }
    for (const anchor of this.anchors) {
      const p = this.points[anchor.point];
      p.x = p.px = box.left + box.width * anchor.fx;
      p.y = p.py = box.top + anchor.fy;
    }
    for (let it = 0; it < ITERATIONS; it += 1) {
      for (let i = 0; i < this.points.length - 1; i += 1) {
        const a = this.points[i];
        const b = this.points[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const diff = (d - this.rest[i]) / d;
        const wa = a.pin ? 0 : b.pin ? 1 : 0.5;
        const wb = b.pin ? 0 : a.pin ? 1 : 0.5;
        a.x += dx * diff * wa;
        a.y += dy * diff * wa;
        b.x -= dx * diff * wb;
        b.y -= dy * diff * wb;
      }
    }
    // Each bulb swings on its socket: pulled to hang down, kicked by the
    // wire's sideways motion.
    for (const bulb of this.bulbs) {
      const p = this.points[bulb.at];
      const sideways = (p.x - p.px) / Math.max(dt, 1e-3);
      bulb.spin += (-bulb.angle * 60 - bulb.spin * 4 - sideways * 0.6) * dt;
      bulb.angle = Math.max(-0.9, Math.min(0.9, bulb.angle + bulb.spin * dt));
    }
  }

  draw(c: CanvasRenderingContext2D, time: number, light: boolean) {
    if (this.points.length < 2) return;
    // The wire: smooth through its points.
    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = light ? "#2a5236" : "#4a8a5a";
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(this.points[0].x, this.points[0].y);
    for (let i = 1; i < this.points.length - 1; i += 1) {
      const p = this.points[i];
      const q = this.points[i + 1];
      c.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
    }
    const last = this.points[this.points.length - 1];
    c.lineTo(last.x, last.y);
    c.stroke();
    // Little clips where it is hung.
    c.fillStyle = light ? "#20402a" : "#3b6b47";
    for (const anchor of this.anchors) {
      const p = this.points[anchor.point];
      c.beginPath();
      c.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
      c.fill();
    }

    for (const bulb of this.bulbs) {
      const p = this.points[bulb.at];
      const [r, g, b] = bulb.color;
      // Steady, with a slow soft shimmer (no blinking).
      const glow = 0.86 + 0.14 * Math.sin(time * 1.1 + bulb.seed) * Math.sin(time * 0.37 + bulb.seed * 1.7);
      c.save();
      c.translate(p.x, p.y);
      c.rotate(bulb.angle);
      c.scale(BULB_SCALE, BULB_SCALE);
      // Socket.
      c.fillStyle = light ? "#1f3b27" : "#2c5236";
      c.fillRect(-1, 0.2, 2, 2.2);
      // Halo.
      if (!light) {
        c.globalCompositeOperation = "lighter";
        const halo = c.createRadialGradient(0, 4.6, 0, 0, 4.6, 7);
        halo.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.26 * glow})`);
        halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        c.fillStyle = halo;
        c.beginPath();
        c.arc(0, 4.6, 7, 0, Math.PI * 2);
        c.fill();
        c.globalCompositeOperation = "source-over";
      }
      // Glass: a small teardrop, bright at its filament.
      const glass = c.createRadialGradient(-0.3, 4, 0.2, 0, 4.6, 2.6);
      glass.addColorStop(0, `rgba(255, 255, 240, ${0.95 * glow})`);
      glass.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${0.95})`);
      glass.addColorStop(1, `rgba(${Math.round(r * 0.6)}, ${Math.round(g * 0.6)}, ${Math.round(b * 0.6)}, 0.95)`);
      c.fillStyle = glass;
      c.beginPath();
      c.moveTo(-1.1, 2.3);
      c.quadraticCurveTo(-1.9, 4.6, -0.9, 6.2);
      c.quadraticCurveTo(0, 7.2, 0.9, 6.2);
      c.quadraticCurveTo(1.9, 4.6, 1.1, 2.3);
      c.closePath();
      c.fill();
      // A glint on the glass.
      c.fillStyle = "rgba(255, 255, 255, 0.55)";
      c.beginPath();
      c.ellipse(-0.6, 3.6, 0.35, 0.8, 0.2, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.restore();
  }
}
