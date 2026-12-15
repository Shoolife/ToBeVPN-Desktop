// Every achievement's badge but Santa's (his face is drawn by Settings, where
// he winks): the same pictures as on the phone.
import { useEffect, useId, useRef } from "react";
import furHatUrl from "../assets/newyear/furhat.webp";
import wreathUrl from "../assets/newyear/wreath-pine.webp";
import type { AchievementId } from "../session/achievements";
import { serverNow } from "../session/serverTime";
import { drawMoon, drawSleighAcross } from "./buttonScenes";
import SpeedBadge from "./SpeedBadge";
import ThiefBadge from "./ThiefBadge";

export default function AchievementBadge({ id, size = 40 }: { id: AchievementId; size?: number }) {
  switch (id) {
    case "speed":
      return <SpeedBadge size={size} />;
    case "hat":
      return <img src={furHatUrl} alt="" className="achievements-hat-badge" />;
    case "year":
      return <YearBadge size={size} />;
    case "snowball":
      return <img src={wreathUrl} alt="" width={size} height={size} style={{ objectFit: "contain" }} />;
    case "miracle":
      return <MiracleBadge size={size} />;
    case "salute":
      return <SaluteBadge size={size} />;
    case "sweep":
      return <SweepBadge size={size} />;
    default:
      return <ThiefBadge size={size} />;
  }
}

/** «A sign of a miracle»: the moon, the sleigh across it. */
function MiracleBadge({ size }: { size: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const d = Math.round(size * ratio);
    canvas.width = d;
    canvas.height = d;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.save();
    c.beginPath();
    c.arc(d / 2, d / 2, d / 2, 0, Math.PI * 2);
    c.clip();
    drawMoon(c, d, 1);
    drawSleighAcross(c, d, 0.5, 1, 600);
    c.restore();
  }, [size]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}

/** «Time machine»: the coming year's last two figures on a flip card. */
function YearBadge({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  const now = serverNow();
  // December: the coming year; January: the one just come.
  const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id={`yb${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1C3554" />
          <stop offset="1" stopColor="#0B1A2E" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="9" fill={`url(#yb${id})`} />
      <text x="20" y="28.5" textAnchor="middle" fontSize="22" fontWeight="700" fill="#F2C14E" fontFamily="inherit">
        {String(year % 100).padStart(2, "0")}
      </text>
      <rect x="2" y="19.3" width="36" height="1.4" fill="#06101E" />
    </svg>
  );
}

/** «Fireworks salvo»: three bursts in a night sky. */
function SaluteBadge({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  const bursts: [number, number, string, number][] = [
    [0.38, 0.36, "#FFD54F", 0.26],
    [0.7, 0.5, "#FF5252", 0.18],
    [0.42, 0.72, "#40C4FF", 0.14],
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id={`sb${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0B1630" />
          <stop offset="1" stopColor="#1C3358" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="20" fill={`url(#sb${id})`} />
      {bursts.map(([cx, cy, colour, rad]) => (
        <g key={colour} stroke={colour} strokeWidth="1.2" strokeLinecap="round">
          {Array.from({ length: 14 }, (_, k) => {
            const a = (k / 14) * Math.PI * 2;
            const x = cx * 40;
            const y = cy * 40;
            return (
              <line
                key={k}
                x1={x + Math.cos(a) * rad * 40 * 0.35}
                y1={y + Math.sin(a) * rad * 40 * 0.35}
                x2={x + Math.cos(a) * rad * 40}
                y2={y + Math.sin(a) * rad * 40}
              />
            );
          })}
          <circle cx={cx * 40} cy={cy * 40} r="1" fill="#fff" stroke="none" />
        </g>
      ))}
    </svg>
  );
}

/** «Snow clearer»: a clean block, a shovel tossing its snow off. */
function SweepBadge({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id={`wb${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0B1630" />
          <stop offset="1" stopColor="#1C3358" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="20" fill={`url(#wb${id})`} />
      <rect x="8" y="24.8" width="24" height="6.4" rx="1.6" fill="none" stroke="#26C6DA" strokeWidth="1.4" />
      <g stroke="#B0855A" strokeLinecap="round">
        <line x1="12" y1="8.8" x2="22" y2="20" strokeWidth="2" />
        <line x1="9.6" y1="10.8" x2="14.4" y2="6.8" strokeWidth="1.8" />
      </g>
      <path d="M20 18.8 L26.4 17.2 L28 23.2 L22.4 24.8 Z" fill="#B0BEC5" />
      <g fill="#fff">
        <circle cx="24.8" cy="18" r="2.4" />
        <circle cx="28.8" cy="12.8" r="1.6" />
        <circle cx="32" cy="9.6" r="1.2" />
        <circle cx="27.2" cy="8.8" r="1" />
        <circle cx="33.6" cy="14.4" r="0.8" />
      </g>
    </svg>
  );
}
