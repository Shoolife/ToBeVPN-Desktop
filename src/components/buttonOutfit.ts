/**
 * What the round power button wears in the New Year decor, the user's
 * choice in Settings: the knitted scarf, the knitted Santa hat or the plush
 * one with fur. Each is a picture
 * cut from its reference and placed against the button as the reference
 * places it (relative to the button's centre and radius), with the same soft
 * shadow. Drawn once into its own canvas and only copied each frame; drawn
 * again when the button's size, the screen's pixel ratio or the choice
 * changes. No motion yet.
 */
import furHatUrl from "../assets/newyear/furhat.webp";
import hatUrl from "../assets/newyear/hat.webp";
import scarfUrl from "../assets/newyear/scarf.webp";
import type { ButtonWear } from "../session/season";

export interface ButtonBox {
  cx: number;
  cy: number;
  r: number;
}

interface Garment {
  url: string;
  /** Its box, in button radii from the button's centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its shadow, in radii (offset and blur) and opacity. */
  shadowX: number;
  shadowY: number;
  blur: number;
  shadow: number;
}

const GARMENTS: Record<ButtonWear, Garment> = {
  // Wrapped low round the button, one end hanging in front.
  scarf: {
    url: scarfUrl,
    x: -0.93,
    y: 0.4836,
    width: 1.8715,
    height: 0.8748,
    shadowX: 0,
    shadowY: 0.024,
    blur: 0.024,
    shadow: 0.45,
  },
  // Tilted on the top right, the tip and pompom hanging past the edge.
  hat: {
    url: hatUrl,
    x: -0.1247,
    y: -1.6145,
    width: 1.8802,
    height: 1.3627,
    shadowX: -0.008,
    shadowY: 0.024,
    blur: 0.024,
    shadow: 0.4,
  },
  // Plush with a thick fur trim, pulled on over the top, the pompom hanging
  // down the right.
  furhat: {
    url: furHatUrl,
    // As on the phone: wider than tall, so its trim wraps the button's top
    // (it is otherwise the reference's box, a fifth smaller), a little right.
    x: -0.644,
    y: -1.669,
    width: 2.37,
    height: 1.9206,
    shadowX: -0.008,
    shadowY: 0.0323,
    blur: 0.0282,
    shadow: 0.45,
  },
};

const pictures = new Map<string, HTMLImageElement>();

/** The garment's picture once it has loaded (null until then). */
function picture(url: string, onLoad: () => void): HTMLImageElement | null {
  let image = pictures.get(url);
  if (!image) {
    image = new Image();
    image.decoding = "async";
    image.src = url;
    pictures.set(url, image);
  }
  if (image.complete && image.naturalWidth > 0) return image;
  image.addEventListener("load", onLoad, { once: true });
  return null;
}

export class ButtonOutfit {
  private box: ButtonBox | null = null;
  private cache: HTMLCanvasElement | null = null;
  private cacheKey = "";
  /** The cache's extent round the button's centre, in radii. */
  private readonly margin = { left: 1.0, top: 2.0, width: 2.85, height: 3.4 };

  step(box: ButtonBox) {
    this.box = box.r >= 20 ? { ...box } : null;
  }

  draw(c: CanvasRenderingContext2D, wear: ButtonWear) {
    const box = this.box;
    if (!box) return;
    const garment = GARMENTS[wear];
    const image = picture(garment.url, () => {
      this.cacheKey = "";
    });
    if (!image) return;
    const ratio = c.getTransform().a || 1;
    const key = `${wear}:${box.r.toFixed(1)}:${ratio}`;
    if (key !== this.cacheKey || !this.cache) {
      this.cache = this.render(garment, image, box.r, ratio);
      this.cacheKey = key;
    }
    const m = this.margin;
    c.drawImage(this.cache, box.cx - box.r * m.left, box.cy - box.r * m.top, box.r * m.width, box.r * m.height);
  }

  private render(garment: Garment, image: HTMLImageElement, r: number, ratio: number): HTMLCanvasElement {
    const m = this.margin;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(r * m.width * ratio);
    canvas.height = Math.ceil(r * m.height * ratio);
    const c = canvas.getContext("2d");
    if (!c) return canvas;
    c.scale(ratio, ratio);
    c.translate(r * m.left, r * m.top);
    // The shadow under it, as in its reference (an SVG drop shadow: offset
    // and a blur of that standard deviation). Canvas shadows, not a canvas
    // filter: WebKit (the app's webview on Linux and macOS) has no filter.
    // Shadow offset and blur are in canvas pixels, not the scaled units.
    // The shadow only on the button it is worn on (round it, on a light
    // theme, it showed as a grey halo along the whole outline): drawn
    // clipped to the button, then the garment over it without one.
    c.save();
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.clip();
    c.shadowColor = `rgba(0, 0, 0, ${garment.shadow})`;
    c.shadowOffsetX = r * garment.shadowX * ratio;
    c.shadowOffsetY = r * garment.shadowY * ratio;
    c.shadowBlur = r * garment.blur * 2 * ratio;
    c.drawImage(image, r * garment.x, r * garment.y, r * garment.width, r * garment.height);
    c.restore();
    c.drawImage(image, r * garment.x, r * garment.y, r * garment.width, r * garment.height);
    return canvas;
  }
}
