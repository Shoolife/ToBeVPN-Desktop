// "© 2026 ToBeVPN" in About, as on the phone (YearFlip.kt): in the New Year
// decor, a click turns the year over to the next one, digit by digit from the
// right as a counter does, the new figures in gold; it stays a moment and
// turns back. The first time, «Time machine».
import { useEffect, useRef, useState } from "react";
import { unlockAndAnnounce } from "../session/achievements";
import "./YearFlip.css";

const YEAR = /\d{4}/;
const TURN_MS = 520;
const STEP_MS = 140;
const HOLD_MS = 2200;
const BACK_MS = 420;
const BACK_STEP_MS = 100;

export default function YearFlip({ text, active }: { text: string; active: boolean }) {
  const match = active ? YEAR.exec(text) : null;
  const [turned, setTurned] = useState<boolean[]>([false, false, false, false]);
  const [backwards, setBackwards] = useState(false);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);
  if (!match) return <div className="about-copyright">{text}</div>;
  const from = match[0];
  const to = String(Number(from) + 1).padStart(4, "0");
  const prefix = text.slice(0, match.index);
  const suffix = text.slice(match.index + 4);
  const changed = [0, 1, 2, 3].filter((i) => from[i] !== to[i]);
  const later = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms));
  const set = (i: number, value: boolean) =>
    setTurned((current) => current.map((v, k) => (k === i ? value : v)));

  const flip = () => {
    if (busy.current) return;
    busy.current = true;
    setBackwards(false);
    // Right to left, as a counter turns over.
    const order = [...changed].reverse();
    order.forEach((i, n) => later(n * STEP_MS, () => set(i, true)));
    const over = (order.length - 1) * STEP_MS + TURN_MS;
    later(over, () => unlockAndAnnounce("year"));
    const back = over + HOLD_MS;
    later(back, () => setBackwards(true));
    changed.forEach((i, n) => later(back + n * BACK_STEP_MS, () => set(i, false)));
    later(back + (changed.length - 1) * BACK_STEP_MS + BACK_MS + 40, () => {
      busy.current = false;
    });
  };

  return (
    <div className="about-copyright about-copyright--flip" onClick={flip}>
      {prefix}
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={`year-flip__digit ${turned[i] ? "year-flip__digit--turned" : ""} ${backwards ? "year-flip__digit--back" : ""}`}
        >
          {/* The wider of the two keeps the line from shifting while it turns. */}
          <span className="year-flip__room">{from[i] === "1" ? to[i] : from[i]}</span>
          <span className="year-flip__face year-flip__face--from">{from[i]}</span>
          <span className="year-flip__face year-flip__face--to">{to[i]}</span>
        </span>
      ))}
      {suffix}
    </div>
  );
}
