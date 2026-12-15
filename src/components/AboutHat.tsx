// The New Year hat on the About logo. Pull it off and a hand reaches out
// from behind the logo, grabs it and puts it back; the first time, the
// achievement "Hat snatcher". The hat is outside the logo's button, so
// pressing it neither presses the logo nor holds for the diagnostics.
import { newYearPartEnabled } from "../session/season";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import furHatUrl from "../assets/newyear/furhat.webp";
import { t } from "../i18n";
import { unlockAchievement } from "../session/achievements";

/** The logo's size (px), as in the CSS. */
const W = 128;
/** Where the hand grips the hat (its brim), and where the arm comes from (behind the logo's middle), in logo widths. */
const GRIP = { x: 0.7, y: 0.42 };
const ARM = { x: 0.5, y: 0.58 };
const SHOWN_MS = 4500;

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

function tween(ms: number, ease: (x: number) => number, frame: (v: number) => void): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now: number) => {
      const x = Math.min(1, (now - start) / ms);
      frame(ease(x));
      if (x < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export default function AboutHat() {
  // The hat pulled off its place by (px); the hand: how far out (0 behind
  // the logo, 1 at the hat), its grip (0 open, 1 closed).
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const [reach, setReach] = useState(0);
  const [grip, setGrip] = useState(0);
  const [earned, setEarned] = useState(false);
  const busy = useRef(false);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const shiftRef = useRef(shift);
  shiftRef.current = shift;
  const alive = useRef(true);
  // Set again on every mount (StrictMode mounts twice in development).
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const onDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (e.button !== 0 || busy.current) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };

  const onMove = (e: React.PointerEvent<HTMLImageElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    // Not further than a couple of logos away.
    const limit = W * 1.8;
    const len = Math.hypot(dx, dy);
    const k = len > limit ? limit / len : 1;
    setShift({ x: dx * k, y: dy * k });
  };

  const onUp = (e: React.PointerEvent<HTMLImageElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const start = shiftRef.current;
    if (Math.hypot(start.x, start.y) < W * 0.08) {
      // Let go almost in place: it settles back.
      void tween(200, easeOut, (v) => setShift({ x: start.x * (1 - v), y: start.y * (1 - v) }));
      return;
    }
    busy.current = true;
    void (async () => {
      // Out from behind the logo, to the hat; grip it; put it back on; let
      // go; back behind the logo.
      setGrip(0);
      await tween(380, easeInOut, setReach);
      await tween(140, easeOut, setGrip);
      await wait(120);
      await tween(650, easeInOut, (v) => setShift({ x: start.x * (1 - v), y: start.y * (1 - v) }));
      setShift({ x: 0, y: 0 });
      await wait(80);
      await tween(140, easeOut, (v) => setGrip(1 - v));
      await tween(320, easeOut, (v) => setReach(1 - v));
      setReach(0);
      busy.current = false;
      if (unlockAchievement("hat")) {
        await wait(200);
        if (!alive.current) return;
        setEarned(true);
        await wait(SHOWN_MS);
        if (alive.current) setEarned(false);
      }
    })();
  };

  // The hand (behind the logo): from the arm's root out to the grip.
  const from = { x: ARM.x * W, y: ARM.y * W };
  const to = { x: GRIP.x * W + shift.x, y: GRIP.y * W + shift.y };
  const hand = { x: from.x + (to.x - from.x) * reach, y: from.y + (to.y - from.y) * reach };
  const len = Math.hypot(hand.x - from.x, hand.y - from.y);
  const angle = len < 0.5 ? -Math.PI / 4 : Math.atan2(hand.y - from.y, hand.x - from.x);
  const dir = { x: Math.cos(angle), y: Math.sin(angle) };
  const side = { x: -dir.y, y: dir.x };
  const at = (base: { x: number; y: number }, a: number, b: number) => ({
    x: base.x + dir.x * a * W + side.x * b * W,
    y: base.y + dir.y * a * W + side.y * b * W,
  });
  const wrist = at(hand, -0.07, 0);
  const curl = 1 - grip * 0.45;
  const thumb = at(hand, 0.02, 0.06 * (1 - grip * 0.3));

  return (
    <>
      {reach > 0 && (
        <svg className="about-hat-hand" width={W} height={W} aria-hidden="true">
          <line x1={from.x} y1={from.y} x2={wrist.x} y2={wrist.y} stroke="#a81b2e" strokeWidth={W * 0.15} strokeLinecap="round" />
          <line x1={from.x} y1={from.y} x2={wrist.x} y2={wrist.y} stroke="#d7263d" strokeWidth={W * 0.12} strokeLinecap="round" />
          <circle cx={wrist.x} cy={wrist.y} r={W * 0.085} fill="#ffffff" />
          {[-1, 0, 1].map((i) => {
            const tip = at(hand, 0.065 * curl, 0.032 * i);
            return <circle key={i} cx={tip.x} cy={tip.y} r={W * 0.028} fill="#f6c9a5" stroke="#d9a07c" strokeWidth={W * 0.004} />;
          })}
          <circle cx={hand.x} cy={hand.y} r={W * 0.062} fill="#f6c9a5" />
          <circle cx={thumb.x} cy={thumb.y} r={W * 0.026} fill="#f6c9a5" stroke="#d9a07c" strokeWidth={W * 0.004} />
        </svg>
      )}
      <img
        src={furHatUrl}
        alt=""
        className="about-logo-hat"
        draggable={false}
        style={{ transform: `translate(${shift.x}px, ${shift.y}px) rotate(8deg) translateZ(0)` }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      {createPortal(
        <div
          className={`newyear-achievement achievements-list__item ${earned && newYearPartEnabled("achievements_shown") ? "newyear-achievement--shown" : ""}`}
          role="status"
          aria-live="polite"
        >
          <img src={furHatUrl} alt="" className="achievements-hat-badge achievements-hat-badge--small" />
          <span className="achievements-list__copy">
            <span className="achievements-list__title">{t("achievement_hat_title")}</span>
            <span className="achievements-list__text">{t("achievement_hat_text")}</span>
          </span>
        </div>,
        document.body,
      )}
    </>
  );
}
