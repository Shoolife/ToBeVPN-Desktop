// The New Year wreaths for one's own avatar, opened by «Snowball fight», as
// on the phone (AvatarWreath.kt). Measured in the wreath's ring (its outer
// edge, the "box"): `ball` the avatar's diameter (the ring's inner edge);
// top/right/bottom/left where the picture's edges lie off the box's, in its
// widths (negative: outside it, for antlers, a hat, a head).
import { useSyncExternalStore } from "react";
import elfUrl from "../assets/newyear/wreath-elf.webp";
import frostUrl from "../assets/newyear/wreath-frost.webp";
import lightsUrl from "../assets/newyear/wreath-lights.webp";
import pineUrl from "../assets/newyear/wreath-pine.webp";
import reindeerUrl from "../assets/newyear/wreath-reindeer.webp";
import ribbonUrl from "../assets/newyear/wreath-ribbon.webp";
import snowmanUrl from "../assets/newyear/wreath-snowman.webp";
import tangerineUrl from "../assets/newyear/wreath-tangerine.webp";

export interface AvatarWreath {
  key: string;
  image: string;
  ball: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const w = (key: string, image: string, ball: number, top = 0, right = 0, bottom = 0, left = 0): AvatarWreath => ({
  key, image, ball, top, right, bottom, left,
});

export const AVATAR_WREATHS: AvatarWreath[] = [
  w("pine", pineUrl, 0.596),
  w("lights", lightsUrl, 0.745),
  w("frost", frostUrl, 0.668),
  w("ribbon", ribbonUrl, 0.637),
  w("reindeer", reindeerUrl, 0.751, -0.2232, -0.1141, -0.0537, -0.1042),
  w("tangerine", tangerineUrl, 0.626, -0.0773, -0.0282, 0.0233, -0.0305),
  w("elf", elfUrl, 0.774, -0.2465, -0.101, -0.0076, -0.0982),
  w("snowman", snowmanUrl, 0.712, -0.3427, -0.0759, 0.0277, -0.0445),
];

/** The photo in a wreath, in its usual width: hardly smaller. */
export const WREATH_PHOTO_SCALE = 0.95;

/** The wreath's width (in the avatar's): the middle of its ring on the photo's edge. */
export function wreathSize(wreath: AvatarWreath): number {
  return (2 * WREATH_PHOTO_SCALE) / (1 + wreath.ball);
}

const KEY = "tobevpn_newyear_avatar_wreath";
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function readKey(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let current: string | null = readKey();
let pickerOpen = false;

export function setAvatarWreath(key: string | null): void {
  current = key;
  try {
    if (key) localStorage.setItem(KEY, key);
    else localStorage.removeItem(KEY);
  } catch {
    // Kept for this run.
  }
  notify();
}

/** The wreaths to choose from: shown (on the achievement, or a click on the avatar) and hidden. */
export function setWreathPickerOpen(open: boolean): void {
  pickerOpen = open;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAvatarWreath(): AvatarWreath | null {
  const key = useSyncExternalStore(subscribe, () => current, () => null);
  return AVATAR_WREATHS.find((wreath) => wreath.key === key) ?? null;
}

export function useWreathPickerOpen(): boolean {
  return useSyncExternalStore(subscribe, () => pickerOpen, () => false);
}
