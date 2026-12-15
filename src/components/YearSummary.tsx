// «Ваш 2026 с ToBeVPN»: the account's year as slides over the whole window,
// as on the phone (newyear/YearSummary.kt). Each slide its own colours, snow
// and slow glows behind, the figures counting up; turned by the reader only
// (a click on the right or →, on the left or ←, a drag). At the end the
// thanks, then the New Year gift (the server's promo code, one click). Our
// own Jingle Bells under it (public domain), muted by a button.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { YearlyRewardDto, YearlyStatsDto } from "../api/types";
import { formatDecimal, getSavedLang, t, tf, type StringKey } from "../i18n";
import type { AchievementId } from "../session/achievements";
import {
  activateGift,
  giftOf,
  loadYearSummary,
  nextDevGift,
  summaryYear,
  useGiftState,
  useYearSummary,
  type LocalYear,
} from "../session/yearSummary";
import { useCopyNotification, default as CopyNotification } from "./CopyNotification";
import MaterialIcon from "./MaterialIcon";
import musicOgg from "../assets/newyear/year_summary_music.ogg";
import musicM4a from "../assets/newyear/year_summary_music.m4a";
import "./YearSummary.css";

const ACCENT = "#2fe0c0";
const GOLD = "#f5c46b";
type Colors = [string, string];
const INTRO: Colors = ["#0a1a3a", "#1b4c8c"];
const DAYS: Colors = ["#04303a", "#0d6670"];
const TRAFFIC: Colors = ["#1e0d46", "#173e9a"];
const PAID: Colors = ["#2e0a2a", "#7a1f4a"];
const FRIENDS: Colors = ["#062e24", "#1c7350"];
const TASKS: Colors = ["#2e1c06", "#8a5212"];
const SPEED: Colors = ["#0a1e3c", "#0f6e8c"];
const SECRETS: Colors = ["#0e2a1a", "#6e1a22"];
const TITLE: Colors = ["#241046", "#7a4a10"];
const LETTER: Colors = ["#14233f", "#3b2f63"];
const FINAL: Colors = ["#26060e", "#9a1c2e"];

/** One slide: an emoji, a figure counted up to, what it is, a line under it. */
interface Slide {
  colors: Colors;
  emoji: string;
  value?: number;
  format?: (v: number) => string;
  title: string;
  note?: string;
  intro?: boolean;
  /** Instead of a figure, a word in gold (the title of the year). */
  word?: string;
  /** The user's photo in place of the emoji, the emoji on its corner. */
  avatar?: string | null;
  /** A guess first: the question, then these choices. */
  quiz?: string;
  choices?: number[];
  letter?: boolean;
}

// ------------------------------------------------------------ the words ---

function ruPlural(n: number, one: string, few: string, many: string): string {
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (ones === 1) return one;
  if (ones >= 2 && ones <= 4) return few;
  return many;
}

/** The plural word for [n]: «дней» / «days». */
function plural(n: number, ru: [string, string, string], en: [string, string]): string {
  return getSavedLang() === "ru" ? ruPlural(n, ...ru) : n === 1 ? en[0] : en[1];
}

const whole = (v: number) => Math.round(v).toLocaleString(getSavedLang() === "ru" ? "ru-RU" : "en-US");

function sinceDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toLocaleDateString(getSavedLang() === "ru" ? "ru-RU" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
}

/** The traffic as a figure, its decimals and its unit: always GB (MB under one). */
function trafficParts(bytes: number): { value: number; decimals: number; unit: StringKey } {
  const gb = bytes / 1_073_741_824;
  if (gb >= 100) return { value: gb, decimals: 0, unit: "year_summary_traffic_gb" };
  if (gb >= 1) return { value: gb, decimals: 1, unit: "year_summary_traffic_gb" };
  return { value: bytes / 1_048_576, decimals: 0, unit: "year_summary_traffic_mb" };
}

function figure(v: number, decimals: number): string {
  if (decimals === 0) return whole(v);
  const text = formatDecimal(v, decimals);
  return text;
}

/**
 * The guess's three choices: the real figure and two others as uneven as a
 * real one (never ending in 0), the real one sometimes the smallest, the
 * middle or the largest; the same each time it is opened.
 */
function quizChoices(value: number, decimals: number): number[] {
  let seed = Math.floor(value * 1000) % 2147483647 || 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const step = decimals === 0 ? 1 : 0.1;
  const shaped = (x: number) => {
    let v = Math.round(x / step);
    if (v % 10 === 0) v += 1 + Math.floor(rnd() * 8);
    return v * step;
  };
  const exact = Math.round(value / step) * step;
  const f = (a: number, b: number) => a + rnd() * (b - a);
  const pick = Math.floor(rnd() * 3);
  const factors =
    pick === 0 ? [f(0.3, 0.42), f(0.55, 0.78)] : pick === 1 ? [f(0.5, 0.75), f(1.35, 1.8)] : [f(1.3, 1.6), f(1.9, 2.6)];
  const all = [...factors.map((k) => Math.max(step, shaped(value * k))), exact];
  if (new Set(all.map((v) => v.toFixed(1))).size < 3) return [];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

const ACH_NAMES: Record<AchievementId, StringKey> = {
  thief: "achievement_thief_title",
  santa: "achievement_santa_title",
  hat: "achievement_hat_title",
  speed: "achievement_speed_title",
  year: "achievement_year_title",
  snowball: "achievement_snowball_title",
  miracle: "achievement_miracle_title",
  salute: "achievement_salute_title",
  sweep: "achievement_sweep_title",
};

function slidesOf(stats: YearlyStatsDto, local: LocalYear): Slide[] {
  const year = summaryYear();
  const out: Slide[] = [
    {
      colors: INTRO,
      emoji: "🎄",
      value: year,
      format: (v) => String(Math.round(v)),
      title: local.firstName ? tf("year_summary_intro_title_named", local.firstName) : t("year_summary_intro_title"),
      note: t("year_summary_intro_note"),
      intro: true,
      avatar: local.avatarUrl,
    },
  ];
  const days = stats.days_since_registration ?? 0;
  if (days > 0) {
    const since = sinceDate(stats.registered_at);
    out.push({
      colors: DAYS,
      emoji: "🤝",
      value: days,
      format: whole,
      title: plural(days, ["день вместе", "дня вместе", "дней вместе"], ["day together", "days together"]),
      note: since ? tf("year_summary_since", since) : undefined,
    });
  }
  const bytes = stats.traffic_lifetime_bytes ?? 0;
  if (bytes > 0) {
    const { value, decimals, unit } = trafficParts(bytes);
    const gb = bytes / 1_073_741_824;
    const films = Math.floor(gb / 6);
    const songs = Math.floor(bytes / 8_388_608);
    const picture =
      films >= 1
        ? tf("year_summary_films", films, plural(films, ["фильм", "фильма", "фильмов"], ["film", "films"]))
        : songs >= 1
          ? tf("year_summary_songs", songs, plural(songs, ["песня", "песни", "песен"], ["song", "songs"]))
          : null;
    const pct = stats.traffic_percentile;
    const top = pct && pct >= 1 && pct <= 50 ? tf("year_summary_traffic_top", pct) : null;
    out.push({
      colors: TRAFFIC,
      emoji: "🚀",
      value,
      format: (v) => figure(v, decimals),
      title: t(unit),
      note: [top, picture, t("year_summary_traffic_note")].filter(Boolean).join("\n"),
      quiz: t(unit === "year_summary_traffic_mb" ? "year_summary_quiz_traffic_mb" : "year_summary_quiz_traffic_gb"),
      choices: quizChoices(value, decimals),
    });
  }
  const paid = stats.purchase_count + stats.renewal_count;
  if (paid > 0) {
    out.push({
      colors: PAID,
      emoji: "💳",
      value: paid,
      format: whole,
      title: plural(
        paid,
        ["раз оформили или продлили подписку", "раза оформили или продлили подписку", "раз оформили или продлили подписку"],
        ["subscription bought or renewed", "subscriptions bought or renewed"],
      ),
      note: t("year_summary_paid_note"),
    });
  }
  if (stats.invited_count > 0) {
    const notes: string[] = [];
    if (stats.referral_rank) notes.push(tf("year_summary_rank", stats.referral_rank));
    if (stats.referral_bonus_days > 0) {
      const d = stats.referral_bonus_days;
      notes.push(tf("year_summary_bonus_days", d, plural(d, ["день", "дня", "дней"], ["day", "days"])));
    }
    out.push({
      colors: FRIENDS,
      emoji: "👥",
      value: stats.invited_count,
      format: whole,
      title: plural(stats.invited_count, ["друга пригласили", "друга пригласили", "друзей пригласили"], ["friend invited", "friends invited"]),
      // The rank and the bonus apart (a blank line), so the bonus reads on its own.
      note: notes.join("\n\n") || undefined,
    });
  }
  if (stats.applied_promocode_count > 0 || stats.completed_task_count > 0) {
    const lines: string[] = [];
    const p = stats.applied_promocode_count;
    const k = stats.completed_task_count;
    if (p > 0) lines.push(`${p} ${plural(p, ["промокод активирован", "промокода активировано", "промокодов активировано"], ["promo code applied", "promo codes applied"])}`);
    if (k > 0) lines.push(`${k} ${plural(k, ["задание выполнено", "задания выполнено", "заданий выполнено"], ["task completed", "tasks completed"])}`);
    out.push({ colors: TASKS, emoji: "🎯", title: lines.join("\n") });
  }
  if (local.speedTests > 0 && local.bestMbps > 0) {
    const notes = [
      `${local.speedTests} ${plural(local.speedTests, ["проверка скорости за год", "проверки скорости за год", "проверок скорости за год"], ["speed test this year", "speed tests this year"])}`,
    ];
    if (local.bestPingMs >= 0) notes.push(tf("year_summary_best_ping", local.bestPingMs));
    out.push({ colors: SPEED, emoji: "⚡", value: local.bestMbps, format: whole, title: t("year_summary_speed_title"), note: notes.join("\n") });
  }
  if (local.achievements.length > 0) {
    out.push({
      colors: SECRETS,
      emoji: "🎅",
      value: local.achievements.length,
      format: whole,
      title: tf("year_summary_secrets_title", 4),
      note: local.achievements.map((id) => `🏅 ${t(ACH_NAMES[id])}`).join("\n"),
    });
  }
  out.push(titleSlide(stats, local));
  out.push({
    colors: LETTER,
    emoji: "✉️",
    title: t("year_summary_letter_title"),
    note: `${t("year_summary_letter_text")}\n\n${t("year_summary_letter_sign")}`,
    letter: true,
  });
  return out;
}

/** «Ваше звание 2026 года»: by the user's strongest figure; everyone has one. */
function titleSlide(stats: YearlyStatsDto, local: LocalYear): Slide {
  const gb = (stats.traffic_lifetime_bytes ?? 0) / 1_073_741_824;
  const [emoji, name, why]: [string, StringKey, StringKey] =
    local.achievements.length >= 4
      ? ["🕵️", "year_summary_title_secrets", "year_summary_title_secrets_why"]
      : stats.invited_count >= 3
        ? ["🤗", "year_summary_title_friends", "year_summary_title_friends_why"]
        : gb >= 500 || (stats.traffic_percentile ?? 101) <= 10
          ? ["🏃", "year_summary_title_marathon", "year_summary_title_marathon_why"]
          : (stats.days_since_registration ?? 0) >= 365
            ? ["🏆", "year_summary_title_veteran", "year_summary_title_veteran_why"]
            : stats.purchase_count + stats.renewal_count >= 3
              ? ["💎", "year_summary_title_supporter", "year_summary_title_supporter_why"]
              : local.speedTests >= 10
                ? ["⚡", "year_summary_title_speed", "year_summary_title_speed_why"]
                : ["🛡️", "year_summary_title_keeper", "year_summary_title_keeper_why"];
  return {
    colors: TITLE,
    emoji,
    title: tf("year_summary_title_heading", summaryYear()),
    note: t(why),
    word: t(name),
    avatar: local.avatarUrl,
  };
}

// ---------------------------------------------------------- the pieces ---

/** 0 → 1 over [ms] from when [active] turns true (after [delay]). */
function useProgress(active: boolean, ms: number, delay = 0): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!active) {
      setV(0);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay;
    const step = (now: number) => {
      const x = Math.min(1, Math.max(0, (now - start) / ms));
      setV(1 - Math.pow(1 - x, 3));
      if (x < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [active, ms, delay]);
  return v;
}

function lerpColor(a: string, b: string, k: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((x, i) => Math.round(x + (pb[i] - x) * k)).join(",")})`;
}

/** The background: the slide's gradient (blending as it changes), two slow glows, snow. */
function Backdrop({ colors }: { colors: Colors }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const target = useRef(colors);
  target.current = colors;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const flakes = Array.from({ length: 70 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.6 + Math.random() * 2.2,
      speed: 0.25 + Math.random() * 0.7,
      phase: Math.random() * 6.28,
    }));
    let from = target.current;
    let to = target.current;
    let mixStart = 0;
    let raf = 0;
    const start = performance.now();
    const frame = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (target.current !== to) {
        from = to;
        to = target.current;
        mixStart = now;
      }
      const k = Math.min(1, (now - mixStart) / 600);
      const top = lerpColor(from[0], to[0], k);
      const bottom = lerpColor(from[1], to[1], k);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, top);
      g.addColorStop(1, bottom);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const s = (now - start) / 1000;
      const tt = (s / 16) * Math.PI * 2;
      const glow = (color: string, x: number, y: number, r: number) => {
        const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, color);
        rg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = rg;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      };
      glow("rgba(47,224,192,0.22)", w * (0.25 + 0.15 * Math.cos(tt)), h * (0.28 + 0.08 * Math.sin(tt * 2)), w * 0.75);
      glow("rgba(245,196,107,0.14)", w * (0.8 + 0.12 * Math.sin(tt)), h * (0.78 + 0.06 * Math.cos(tt)), w * 0.7);
      for (const f of flakes) {
        const y = ((f.y + s * f.speed * 0.06) % 1) * h;
        const x = (((f.x * w + Math.sin(s * 0.8 + f.phase) * 14) % w) + w) % w;
        ctx.fillStyle = `rgba(255,255,255,${0.35 + f.speed * 0.4})`;
        ctx.beginPath();
        ctx.arc(x, y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="ys-backdrop" aria-hidden="true" />;
}

/** Salutes bursting again and again, and confetti falling (the last slides). */
function Fireworks({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !active) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    type Spark = { x: number; y: number; vx: number; vy: number; c: string; life: number; confetti: boolean; a: number };
    const sparks: Spark[] = [];
    const colors = [GOLD, ACCENT, "#ff5c7a", "#ffffff", "#8fb8ff"];
    let last = 0;
    let t0 = 0;
    let next = 0;
    let raf = 0;
    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      t0 += dt;
      if (t0 >= next) {
        const cx = 0.15 + Math.random() * 0.7;
        const cy = 0.12 + Math.random() * 0.3;
        const c = colors[Math.floor(Math.random() * colors.length)];
        for (let i = 0; i < 46; i++) {
          const a = (i / 46) * Math.PI * 2 + Math.random() * 0.1;
          const v = 0.22 + Math.random() * 0.16;
          sparks.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c, life: 1, confetti: false, a: 0 });
        }
        for (let i = 0; i < 14; i++) {
          sparks.push({
            x: Math.random(),
            y: -0.02,
            vx: (Math.random() - 0.5) * 0.05,
            vy: 0.12 + Math.random() * 0.1,
            c: colors[Math.floor(Math.random() * colors.length)],
            life: 1,
            confetti: true,
            a: Math.random() * 360,
          });
        }
        next = t0 + 0.9 + Math.random() * 0.8;
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.confetti) {
          p.a += 240 * dt;
          p.life -= dt * 0.22;
        } else {
          p.vx *= 1 - 1.6 * dt;
          p.vy = p.vy * (1 - 1.6 * dt) + 0.09 * dt;
          p.life -= dt * 0.7;
        }
        if (p.life <= 0 || p.y > 1.05) sparks.splice(i, 1);
      }
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const p of sparks) {
        const alpha = Math.max(0, Math.min(1, p.life));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.c;
        if (p.confetti) {
          ctx.save();
          ctx.translate(p.x * w, p.y * h);
          ctx.rotate((p.a * Math.PI) / 180);
          ctx.fillRect(-4, -2, 8, 4);
          ctx.restore();
        } else {
          ctx.globalAlpha = alpha * 0.35;
          ctx.beginPath();
          ctx.arc(p.x * w, p.y * h, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(p.x * w, p.y * h, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return <canvas ref={ref} className="ys-fireworks" aria-hidden="true" />;
}

/** A big figure in the turquoise-to-gold gradient; the glow once it stands still. */
function BigFigure({ text, glow }: { text: string; glow: boolean }) {
  return <div className={`ys-figure ${glow ? "ys-figure--glow" : ""}`}>{text}</div>;
}

/** The user's Telegram photo in a gold ring, the slide's emoji on its corner. */
function AvatarBadge({ url, emoji }: { url: string; emoji: string }) {
  return (
    <div className="ys-avatar">
      <div className="ys-avatar__ring">
        <img src={url} alt="" draggable={false} />
      </div>
      <span className="ys-avatar__emoji">{emoji}</span>
    </div>
  );
}

/** The guess: the question, three choices; picked, the right one green (a wrong pick red). */
function Guess({ slide, answer, onAnswer }: { slide: Slide; answer: number | undefined; onAnswer: (v: number) => void }) {
  const value = slide.value ?? 0;
  const choices = slide.choices ?? [];
  const right = choices.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a), choices[0]);
  const unit = slide.title.split(" ")[0];
  return (
    <>
      <div className="ys-quiz">{slide.quiz}</div>
      <div className="ys-choices">
        {choices.map((c) => {
          const state = answer === undefined ? "" : c === right ? "right" : c === answer ? "wrong" : "dim";
          return (
            <button
              key={c}
              type="button"
              className={`ys-choice ${state ? `ys-choice--${state}` : ""}`}
              disabled={answer !== undefined}
              onClick={(e) => {
                e.stopPropagation();
                onAnswer(c);
              }}
            >
              {slide.format?.(c)} {unit}
            </button>
          );
        })}
      </div>
      <Unfold open={answer !== undefined}>
        <div className={`ys-guess-line ${answer === right ? "ys-guess-line--right" : ""}`}>
          {t(answer === right ? "year_summary_quiz_right" : "year_summary_quiz_wrong")}
        </div>
      </Unfold>
    </>
  );
}

/** Unfolds its content smoothly (the height and the fade). */
function Unfold({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={`ys-unfold ${open ? "ys-unfold--open" : ""}`}>
      <div className="ys-unfold__inner">{children}</div>
    </div>
  );
}

function SlideView({ slide, current, answer, onAnswer }: { slide: Slide; current: boolean; answer?: number; onAnswer: (v: number) => void }) {
  const guessing = !!slide.choices?.length && answer === undefined;
  const after = slide.choices?.length ? 350 : 0;
  const count = useProgress(current && !guessing, 1400, 150 + after);
  const shown = current && !guessing;
  const body = (
    <>
      {slide.value !== undefined && !slide.intro && <BigFigure text={slide.format?.(slide.value * count) ?? ""} glow={count >= 1} />}
      {slide.value !== undefined && slide.intro && <IntroYear year={String(slide.value)} active={current} />}
      {slide.word ? (
        <>
          <div className={`ys-title ys-title--small ys-rise ${shown ? "ys-rise--on" : ""}`} style={{ "--d": `${380 + after}ms` } as CSSProperties}>
            {slide.title}
          </div>
          <div className="ys-word" style={{ opacity: count, transform: `scale(${0.7 + 0.3 * count})` }}>
            {slide.word}
          </div>
        </>
      ) : (
        <div className={`ys-title ${slide.value === undefined ? "ys-title--big" : ""} ys-rise ${shown ? "ys-rise--on" : ""}`} style={{ "--d": `${380 + after}ms` } as CSSProperties}>
          {slide.title}
        </div>
      )}
      {slide.note && (
        <div className={`ys-note ${slide.letter ? "ys-note--letter" : ""} ys-rise ${shown ? "ys-rise--on" : ""}`} style={{ "--d": `${700 + after}ms` } as CSSProperties}>
          {slide.note}
        </div>
      )}
    </>
  );
  return (
    <div className="ys-slide__content">
      <div className={`ys-pop ${current ? "ys-pop--on" : ""}`}>
        {slide.avatar ? <AvatarBadge url={slide.avatar} emoji={slide.emoji} /> : <div className="ys-emoji">{slide.emoji}</div>}
      </div>
      {slide.choices?.length ? <Guess slide={slide} answer={answer} onAnswer={onAnswer} /> : null}
      {slide.choices?.length ? <Unfold open={!guessing}>{body}</Unfold> : body}
    </div>
  );
}

/** «2026», its figures dropping in one by one. */
function IntroYear({ year, active }: { year: string; active: boolean }) {
  return (
    <div className={`ys-year ${active ? "ys-year--on" : ""}`}>
      {year.split("").map((ch, i) => (
        <span key={i} className={`ys-year__digit ${i % 2 ? "ys-year__digit--r" : ""}`} style={{ "--i": i } as CSSProperties}>
          <span className="ys-figure ys-figure--glow">{ch}</span>
        </span>
      ))}
    </div>
  );
}

function LastSlide({
  reward,
  referralUrl,
  current,
  onClose,
  onShare,
}: {
  reward: YearlyRewardDto | null;
  referralUrl: string | null;
  current: boolean;
  onClose: () => void;
  onShare: (url: string) => void;
}) {
  const [gift, setGift] = useState(false);
  return (
    <div className="ys-last">
      <Fireworks active={current} />
      <div className={`ys-last__thanks ${gift ? "ys-last__thanks--gone" : ""} ${current ? "ys-last__thanks--on" : ""}`}>
        <div className="ys-slide__content">
          <div className="ys-emoji">🥂</div>
          <div className="ys-title">{tf("year_summary_thanks", summaryYear())}</div>
          <div className="ys-happy">{t("year_summary_happy_new_year")}</div>
        </div>
        <div className="ys-bottom">
          {referralUrl && (
            <button type="button" className="ys-btn ys-btn--outline" onClick={() => onShare(referralUrl)}>
              {t("year_summary_invite")}
            </button>
          )}
          <button type="button" className="ys-btn" onClick={() => setGift(true)}>
            {t("year_summary_done")}
          </button>
        </div>
      </div>
      {gift && <GiftStage reward={reward} onClose={onClose} onCopied={() => undefined} />}
    </div>
  );
}

/** «👑 Some title» → «👑» and «Some title»; null if it does not start with an emoji. */
function splitEmoji(title: string | null | undefined): [string, string] | null {
  const s = title?.trim() ?? "";
  const space = s.indexOf(" ");
  if (space <= 0) return null;
  const head = s.slice(0, space);
  if (/[\p{L}\p{N}]/u.test(head)) return null;
  return [head, s.slice(space + 1).trim()];
}

/** The last day the code works, locally («31 января»): its end is exclusive. */
function giftUntil(iso: string | null): string | null {
  if (!iso) return null;
  const end = new Date(iso).getTime();
  if (!Number.isFinite(end)) return null;
  return new Date(end - 1).toLocaleDateString(getSavedLang() === "ru" ? "ru-RU" : "en-GB", { day: "numeric", month: "long" });
}

function GiftStage({ reward, onClose }: { reward: YearlyRewardDto | null; onClose: () => void; onCopied: () => void }) {
  const giftState = useGiftState();
  const [tapped, setTapped] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const code = reward?.type === "promocode" && reward.code?.trim() ? reward.code : null;
  const claimed = reward?.claimed === true || giftState === "done";
  const split = splitEmoji(reward?.title);
  const emoji = split?.[0] ?? "🎁";
  const name = split?.[1] ?? null;
  const received = !!code && claimed;
  const line: [string, string] | null =
    !code && tapped
      ? [t("year_summary_gift_soon"), "gold"]
      : giftState === "done"
        ? [t("year_summary_gift_done"), "green"]
        : giftState === "invalid"
          ? [t("year_summary_gift_invalid"), "red"]
          : giftState === "failed"
            ? [t("year_summary_gift_failed"), "red"]
            : null;
  return (
    <div className="ys-gift">
      <div className="ys-slide__content ys-gift__content">
        {/* Development: a click on the emoji shows the next made-up gift. */}
        <div className="ys-gift__emoji" onClick={() => nextDevGift()}>{emoji}</div>
        {code && !name?.toLowerCase().includes("подарок") && <div className="ys-gift__kicker">{t("year_summary_gift_title")}</div>}
        <div className="ys-gift__name">{name ?? t("year_summary_gift_title")}</div>
        <div className="ys-gift__text">{reward?.description ?? t("year_summary_gift_text")}</div>
        {code && (
          <>
            <button
              type="button"
              className="ys-gift__code"
              onClick={() => {
                void navigator.clipboard?.writeText(code).catch(() => undefined);
                setCopied(true);
              }}
            >
              {code}
              <MaterialIcon name={copied ? "check" : "contentCopy"} size={18} />
            </button>
            {giftUntil(reward?.expires_at ?? null) && <div className="ys-gift__until">{tf("year_summary_gift_until", giftUntil(reward?.expires_at ?? null) ?? "")}</div>}
          </>
        )}
        <Unfold open={!!line}>
          <div className={`ys-gift__line ys-gift__line--${line?.[1] ?? "gold"}`}>{line?.[0]}</div>
        </Unfold>
      </div>
      <div className="ys-bottom">
        <button
          type="button"
          className={`ys-btn ${received ? "ys-btn--received" : ""}`}
          disabled={received || giftState === "activating"}
          onClick={() => (code ? void activateGift() : setTapped(true))}
        >
          {giftState === "activating" ? <span className="ys-spinner" /> : received ? t("year_summary_gift_received") : t("year_summary_gift_activate")}
        </button>
        <button type="button" className="ys-btn ys-btn--text" onClick={onClose}>
          {t("year_summary_gift_close")}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ the music ---

/**
 * Jingle Bells under the summary: comes in softly, goes round, fades on
 * closing. Started at once, in the very click that opened the summary (a
 * webview may refuse sound started later), at no volume, then rising.
 * The player is made anew each time the effect runs (React runs it twice in
 * development: one made in a memo was emptied by the first clean-up).
 */
export function useMusic(closing: boolean, ogg: string = musicOgg, m4a: string = musicM4a) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  useLayoutEffect(() => {
    const a = new Audio();
    a.loop = true;
    a.volume = 0;
    a.src = a.canPlayType("audio/ogg; codecs=vorbis") ? ogg : m4a;
    a.muted = mutedRef.current;
    audio.current = a;
    void a.play().catch(() => undefined);
    let rise = 0;
    // After the opening animation, not during it.
    const start = window.setTimeout(() => {
      const t0 = performance.now();
      rise = window.setInterval(() => {
        const level = Math.min(0.8, ((performance.now() - t0) / 2500) * 0.8);
        a.volume = level;
        if (level >= 0.8) window.clearInterval(rise);
      }, 50);
    }, 320);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(rise);
      a.pause();
      a.removeAttribute("src");
      a.load();
      if (audio.current === a) audio.current = null;
    };
  }, []);
  useEffect(() => {
    const a = audio.current;
    if (!closing || !a) return;
    const from = a.volume;
    const t0 = performance.now();
    const fade = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / 300);
      a.volume = from * (1 - k);
      if (k >= 1) window.clearInterval(fade);
    }, 30);
    return () => window.clearInterval(fade);
  }, [closing]);
  const toggle = () => {
    mutedRef.current = !mutedRef.current;
    if (audio.current) {
      audio.current.muted = mutedRef.current;
      // Unmuted after a refused start: try again, now in a click.
      if (!mutedRef.current && audio.current.paused) void audio.current.play().catch(() => undefined);
    }
    setMuted(mutedRef.current);
  };
  return { muted, toggle };
}

// -------------------------------------------------------------- the whole ---

export default function YearSummary({ onClose }: { onClose: () => void }) {
  const state = useYearSummary();
  const [closing, setClosing] = useState(false);
  const music = useMusic(closing);
  const { notice, copyWithNotification } = useCopyNotification();
  const close = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 300);
  };
  useEffect(() => {
    void loadYearSummary();
  }, []);

  const slides = useMemo(() => (state.kind === "ready" ? slidesOf(state.stats, state.local) : []), [state]);
  const count = slides.length + 1;
  const [page, setPage] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const go = (next: number) => setPage((p) => Math.max(0, Math.min(count - 1, next ?? p)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (state.kind === "ready" && (e.key === "ArrowRight" || e.key === " ")) go(page + 1);
      else if (state.kind === "ready" && e.key === "ArrowLeft") go(page - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // A drag sideways turns the slide; a click turns it too (on the left, back).
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const [dragX, setDragX] = useState(0);
  const frameTop = typeof document !== "undefined" && document.querySelector(".app--desktop-frame") ? 34 : 0;
  const colors = page < slides.length ? slides[page].colors : state.kind === "ready" ? FINAL : INTRO;

  return (
    <div className={`ys-root ${closing ? "ys-root--closing" : ""}`} style={{ "--frame-top": `${frameTop}px` } as CSSProperties}>
      <Backdrop colors={colors} />
      {state.kind === "ready" ? (
        <div
          className="ys-stage"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            drag.current = { x: e.clientX, moved: false };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const dx = e.clientX - drag.current.x;
            if (Math.abs(dx) > 6) drag.current.moved = true;
            if (drag.current.moved) setDragX(dx);
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (!d) return;
            const w = (e.currentTarget as HTMLElement).clientWidth;
            if (d.moved) {
              if (dragX < -w * 0.15) go(page + 1);
              else if (dragX > w * 0.15) go(page - 1);
            } else {
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              go(e.clientX - rect.left < rect.width / 3 ? page - 1 : page + 1);
            }
            setDragX(0);
          }}
        >
          <div
            className={`ys-track ${dragX ? "ys-track--dragging" : ""}`}
            style={{ transform: `translateX(calc(${-page * 100}% + ${dragX}px))` }}
          >
            {Array.from({ length: count }, (_, i) => {
              const off = i - page;
              return (
                <div
                  key={i}
                  className="ys-slide"
                  style={{
                    opacity: off === 0 ? 1 : 0.2,
                    transform: off === 0 ? "none" : `scale(0.86) rotateY(${off > 0 ? -18 : 18}deg)`,
                  }}
                >
                  {i < slides.length ? (
                    <SlideView
                      slide={slides[i]}
                      current={i === page}
                      answer={answers[i]}
                      onAnswer={(v) => setAnswers((a) => ({ ...a, [i]: v }))}
                    />
                  ) : (
                    <LastSlide
                      reward={giftOf(state.stats)}
                      referralUrl={state.local.referralUrl}
                      current={i === page}
                      onClose={close}
                      onShare={(url) => void copyWithNotification(url, t("year_summary_link_copied"))}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="ys-slide__content ys-wait">
          {state.kind === "loading" ? (
            <div className="ys-breath">
              <div className="ys-emoji">🎄</div>
              <BigFigure text={String(summaryYear())} glow />
            </div>
          ) : (
            <>
              <div className="ys-note">{t(state.kind === "noAccount" ? "year_summary_no_account" : "year_summary_failed")}</div>
              {state.kind === "failed" && (
                <button type="button" className="ys-btn ys-btn--outline ys-btn--auto" onClick={() => void loadYearSummary(true)}>
                  {t("year_summary_retry")}
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="ys-top">
        <div className="ys-bars">
          {state.kind === "ready" &&
            Array.from({ length: count }, (_, i) => <span key={i} className={`ys-bar ${i <= page ? "ys-bar--on" : ""}`} />)}
        </div>
        <button type="button" className="ys-icon" onClick={music.toggle} aria-label={t("year_summary_music")}>
          <MaterialIcon name={music.muted ? "volumeOff" : "volumeUp"} size={22} />
        </button>
        <button type="button" className="ys-icon" onClick={close} aria-label={t("achievements_close")}>
          <MaterialIcon name="close" size={22} />
        </button>
      </div>
      <CopyNotification notice={notice} />
    </div>
  );
}

/** In the top bar, 1–14 January: «🎁 Итоги 2026», with a slow golden shimmer. */
export function YearSummaryChip({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="home-newyear-countdown ys-chip" onClick={onOpen}>
      <span className="home-newyear-countdown__tree" aria-hidden="true">🎁</span>
      <span className="home-newyear-countdown__value">{tf("year_summary_chip", summaryYear())}</span>
    </button>
  );
}
