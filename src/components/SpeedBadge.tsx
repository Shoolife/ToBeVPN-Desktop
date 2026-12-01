// "Speed demon"'s badge: a speedometer on its own (as Santa and the hat, no
// ring), its needle hard over.
import { useId } from "react";

const CX = 20;
const CY = 23;

/** A round face cut flat at the bottom (h below the centre). */
function dial(r: number, h: number): string {
  const a = Math.asin(h / r);
  const x = Math.cos(a) * r;
  const y = Math.sin(a) * r;
  return `M${CX + x} ${CY + y} A${r} ${r} 0 1 0 ${CX - x} ${CY + y} Z`;
}

export default function SpeedBadge({ size = 40 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  const ticks = Array.from({ length: 7 }, (_, i) => Math.PI * 0.8 + (Math.PI * 1.4 * i) / 6);
  const needle = Math.PI * 2.08;
  const from = Math.PI * 0.8;
  const to = Math.PI * 2.2;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" style={{ flex: "none" }}>
      <defs>
        <linearGradient id={`${id}-bezel`} x1="0" y1="4" x2="0" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#e3eaf0" />
          <stop offset="1" stopColor="#8d9aa6" />
        </linearGradient>
        <linearGradient id={`${id}-scale`} x1="8" y1="0" x2="32" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00deac" />
          <stop offset="0.6" stopColor="#f7d26a" />
          <stop offset="1" stopColor="#ff4d5e" />
        </linearGradient>
      </defs>
      <path d={dial(18, 11)} fill={`url(#${id}-bezel)`} />
      <path d={dial(16, 9.6)} fill="#15232f" />
      <path
        d={`M${CX + Math.cos(from) * 11.5} ${CY + Math.sin(from) * 11.5} A11.5 11.5 0 1 1 ${CX + Math.cos(to) * 11.5} ${CY + Math.sin(to) * 11.5}`}
        fill="none"
        stroke={`url(#${id}-scale)`}
        strokeWidth="3"
        strokeLinecap="round"
      />
      {ticks.map((a, i) => (
        <line
          key={i}
          x1={CX + Math.cos(a) * 7.4}
          y1={CY + Math.sin(a) * 7.4}
          x2={CX + Math.cos(a) * 8.9}
          y2={CY + Math.sin(a) * 8.9}
          stroke="rgba(255,255,255,0.7)"
          strokeWidth="1"
          strokeLinecap="round"
        />
      ))}
      <line x1={CX} y1={CY} x2={CX + Math.cos(needle) * 10.5} y2={CY + Math.sin(needle) * 10.5} stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx={CX} cy={CY} r="2.4" fill="#ff4d5e" />
      <circle cx={CX} cy={CY} r="0.9" fill="#fff" />
    </svg>
  );
}
