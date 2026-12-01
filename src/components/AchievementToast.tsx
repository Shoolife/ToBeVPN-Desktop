// An achievement earned away from its own screen (the speed tests): its card
// slides in at the top over whatever screen is open.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { earnedShown, type AchievementId, useJustEarned } from "../session/achievements";
import SpeedBadge from "./SpeedBadge";

export default function AchievementToast() {
  const id = useJustEarned();
  const [shown, setShown] = useState<AchievementId | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!id) return;
    const timers = [
      // After the result has shown.
      window.setTimeout(() => {
        setShown(id);
        setVisible(true);
      }, 700),
      window.setTimeout(() => setVisible(false), 5200),
      window.setTimeout(earnedShown, 5800),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [id]);
  if (!shown) return null;
  return createPortal(
    <div
      className={`newyear-achievement achievements-list__item ${visible ? "newyear-achievement--shown" : ""}`}
      role="status"
      aria-live="polite"
    >
      <SpeedBadge size={38} />
      <span className="achievements-list__copy">
        <span className="achievements-list__title">{t(`achievement_${shown}_title`)}</span>
        <span className="achievements-list__text">{t(`achievement_${shown}_text`)}</span>
      </span>
    </div>,
    document.body,
  );
}
