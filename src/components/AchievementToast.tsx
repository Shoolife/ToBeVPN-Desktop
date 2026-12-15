// An achievement earned away from its own screen (the speed tests, the moon,
// the fireworks…): its card slides in at the top over whatever screen is
// open, then slides away. Another one coming while a card shows waits for it
// to slide away first, never swapped in place.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { earnedShown, type AchievementId, useJustEarned } from "../session/achievements";
import { newYearPartEnabled } from "../session/season";
import AchievementBadge from "./AchievementBadge";

const SHOW_AFTER_MS = 700;
const SHOWN_MS = 4500;
const LEAVE_MS = 600;

export default function AchievementToast() {
  const id = useJustEarned();
  const [shown, setShown] = useState<AchievementId | null>(null);
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);
  visibleRef.current = visible;
  useEffect(() => {
    if (!id) return;
    // Achievements switched off: still earned, never announced.
    if (!newYearPartEnabled("achievements_shown")) {
      earnedShown();
      return;
    }
    const timers: number[] = [];
    let frame = 0;
    const later = (ms: number, run: () => void) => timers.push(window.setTimeout(run, ms));
    // A card still showing slides away first.
    const wait = visibleRef.current ? LEAVE_MS : 0;
    setVisible(false);
    later(wait + SHOW_AFTER_MS, () => {
      setShown(id);
      // Mounted hidden, then shown on the next frames: the slide always plays.
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => setVisible(true));
      });
    });
    later(wait + SHOW_AFTER_MS + SHOWN_MS, () => setVisible(false));
    later(wait + SHOW_AFTER_MS + SHOWN_MS + LEAVE_MS, () => {
      setShown(null);
      earnedShown();
    });
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.cancelAnimationFrame(frame);
    };
  }, [id]);
  if (!shown) return null;
  return createPortal(
    <div
      className={`newyear-achievement achievements-list__item ${visible ? "newyear-achievement--shown" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span className="newyear-achievement__badge">
        <AchievementBadge id={shown} size={38} />
      </span>
      <span className="achievements-list__copy">
        <span className="achievements-list__title">{t(`achievement_${shown}_title`)}</span>
        <span className="achievements-list__text">{t(`achievement_${shown}_text`)}</span>
      </span>
    </div>,
    document.body,
  );
}
