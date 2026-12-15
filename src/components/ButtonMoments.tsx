// The moments on the power button (buttonScenes.ts): the moon with the
// sleigh each time the VPN turns on, the snow globe each time it goes off
// after being on. Each runs on its own clock, so a change of the connection
// does not freeze one half way: turned the other way in the middle of one,
// it fades out quickly instead. Seen to its end, the moon earns «A sign of
// a miracle».
import { useEffect, useRef } from "react";
import { unlockAndAnnounce } from "../session/achievements";
import { MOON_MS, SLEEP_MS, drawMoonMoment, drawSleepMoment } from "./buttonScenes";

const CUT_MS = 250;

interface Moment {
  kind: "moon" | "sleep";
  started: number;
  /** When it began fading out (cut short), else null. */
  cutAt: number | null;
}

export default function ButtonMoments({
  connected,
  idle,
  enabled,
}: {
  connected: boolean;
  /** Off and nothing under way (not connecting or disconnecting). */
  idle: boolean;
  /** The decor and its "Button moments" part are on. */
  enabled: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const moment = useRef<Moment | null>(null);
  const frame = useRef<number | null>(null);
  const wasConnected = useRef(connected);
  const wasOn = useRef(connected);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const draw = () => {
    frame.current = null;
    const canvas = canvasRef.current;
    const m = moment.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(rect.width * ratio);
    if (canvas.width !== w || canvas.height !== w) {
      canvas.width = w;
      canvas.height = w;
    }
    const c = canvas.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, w, w);
    if (!m) return;
    const now = performance.now();
    const length = m.kind === "moon" ? MOON_MS : SLEEP_MS;
    const t = (now - m.started) / length;
    const fade = m.cutAt === null ? 1 : 1 - (now - m.cutAt) / CUT_MS;
    if (t >= 1 || fade <= 0) {
      const done = m.cutAt === null && t >= 1;
      moment.current = null;
      c.clearRect(0, 0, w, w);
      // Only a moon seen to its end.
      if (done && m.kind === "moon") unlockAndAnnounce("miracle");
      return;
    }
    if (m.kind === "moon") drawMoonMoment(c, w, t, fade);
    else drawSleepMoment(c, w, t, fade);
    frame.current = window.requestAnimationFrame(draw);
  };

  const play = (kind: Moment["kind"]) => {
    moment.current = { kind, started: performance.now(), cutAt: null };
    if (frame.current === null) frame.current = window.requestAnimationFrame(draw);
  };

  const cut = (kind: Moment["kind"]) => {
    const m = moment.current;
    if (m && m.kind === kind && m.cutAt === null) m.cutAt = performance.now();
  };

  useEffect(() => {
    const turnedOn = connected && !wasConnected.current;
    wasConnected.current = connected;
    if (connected) wasOn.current = true;
    if (!connected) cut("moon");
    else if (turnedOn && enabledRef.current) play("moon");
  }, [connected]);

  useEffect(() => {
    if (!idle) {
      cut("sleep");
      return;
    }
    if (wasOn.current && !connected) {
      wasOn.current = false;
      if (enabledRef.current) play("sleep");
    }
  }, [idle, connected]);

  useEffect(
    () => () => {
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    },
    [],
  );

  return <canvas ref={canvasRef} className="home-power__moment" aria-hidden="true" />;
}
