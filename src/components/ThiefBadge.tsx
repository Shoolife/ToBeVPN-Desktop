import { useId } from "react";

/** The achievement's badge: the thief's head (as at the window), in a gold ring. */
export default function ThiefBadge({ size = 32 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  const fur = Array.from({ length: 21 }, (_, k) => {
    const a = (k / 20) * Math.PI * 2;
    const r = 9 + (k % 2) * 0.9;
    return `${(20 + Math.cos(a) * r).toFixed(2)},${(22 + Math.sin(a) * r * 0.92).toFixed(2)}`;
  }).join(" ");
  return (
    <svg className="newyear-achievement__badge" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#00deac" />
          <stop offset="1" stopColor="#0fa2ed" />
        </linearGradient>
        <radialGradient id={`${id}f`} cx="0.4" cy="0.3" r="0.6">
          <stop offset="0" stopColor="#6ccf5a" />
          <stop offset="1" stopColor="#2f7d2c" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="20" fill={`url(#${id}g)`} />
      <circle cx="20" cy="20" r="17.5" fill="#13261a" />
      <polygon points="12,19 5,11 15,15" fill="#3f9b3a" />
      <polygon points="28,19 35,11 25,15" fill="#3f9b3a" />
      <polygon points={fur} fill={`url(#${id}f)`} />
      <ellipse cx="16.4" cy="20" rx="2.5" ry="2" transform="rotate(14 16.4 20)" fill="#ffe14d" />
      <ellipse cx="23.6" cy="20" rx="2.5" ry="2" transform="rotate(-14 23.6 20)" fill="#ffe14d" />
      <circle cx="17.3" cy="20.3" r="0.9" fill="#2a1a05" />
      <circle cx="24.5" cy="20.3" r="0.9" fill="#2a1a05" />
      <path d="M14 16.5 L18 18 M26 16.5 L22 18" stroke="#1f4f1c" strokeWidth="0.9" />
      <path d="M15 24.5 Q20 28 25.5 24" fill="none" stroke="#173d15" strokeWidth="0.9" />
    </svg>
  );
}
