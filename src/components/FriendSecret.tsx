// A secret for our own, as on the phone (FriendSecret.kt): the "ToBeVPN"
// title on Home, clicked on one of these accounts (by Telegram ID), opens a
// little greeting meant for them alone, a few scenes one after another, with
// our own «We Wish You a Merry Christmas» under it. Everyone else gets the
// fireworks. A development build opens them all in turn, then the fireworks.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import musicM4a from "../assets/newyear/friend_secret_music.m4a";
import musicOgg from "../assets/newyear/friend_secret_music.ogg";
import { FRIENDS } from "@friends";
import MaterialIcon from "./MaterialIcon";
import { useMusic } from "./YearSummary";
import "./FriendSecret.css";

export type Pt = { x: number; y: number };

export interface Tag {
  text: string;
  small: string | null;
  /** The label's bottom right corner just left of this (fractions of the photo). */
  at: Pt;
  /** A curve 0 → 1, 2 → 3, its head 4–5–6 (fractions of the photo). */
  arrow: Pt[];
}

export interface PhotoCard {
  photo: string;
  /** The photo's width / height. */
  aspect: number;
  alert?: string;
  captionTop?: string;
  captionTopAside?: string;
  captionBig: string;
  captionBigSize: number;
  shine?: string;
  lean: number;
  flop?: boolean;
  clink?: Pt;
  peer?: boolean;
  rockingTail?: string;
  tag?: Tag;
}

export type Scene =
  | { kind: "ask"; question: string }
  | { kind: "askAny"; question: string; answers: string[] }
  | { kind: "noTurnsYes"; question: string }
  | { kind: "turnCards"; question: string; fronts: string[]; back: string; cheer?: string; wish?: string }
  | { kind: "same"; question: string; answer: string; wish: string }
  | { kind: "sigh"; text: string }
  | { kind: "say"; text: string }
  | { kind: "cheer"; text: string }
  | { kind: "photo"; card: PhotoCard; holdMs?: number };

export interface FriendSecret {
  telegramId: number;
  scenes: Scene[];
}

/**
 * Whose greetings there are: src/friends (kept out of the public repository:
 * their photos, names and Telegram IDs; CI decrypts it from
 * secrets/friends.tar.gz.gpg, scripts/friends.sh). Without it, src/nofriends:
 * none, and the title just sends up the fireworks.
 */
const ALL: FriendSecret[] = FRIENDS;

const DEBUG = import.meta.env.DEV;

/** Whether the title opens anything for this account (any, in a development build). */
export function hasFriendSecret(telegramId: number | null): boolean {
  return telegramId !== null && (DEBUG || ALL.some((f) => f.telegramId === telegramId));
}

let debugTurn = 0;

/** The one to open: theirs, or none (fireworks instead). A development build goes round them all, then the fireworks. */
export function friendSecretFor(telegramId: number | null): FriendSecret | null {
  const own = ALL.find((f) => f.telegramId === telegramId);
  if (own) return own;
  if (DEBUG && telegramId !== null) return ALL[debugTurn++ % (ALL.length + 1)] ?? null;
  return null;
}

/** Time since the scene appeared (s), re-rendering every frame while `on`. */
function useSeconds(on = true): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!on) return;
    const start = performance.now();
    let frame = 0;
    const tick = () => {
      setT((performance.now() - start) / 1000);
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [on]);
  return t;
}

/** Runs the steps (ms after the start) while mounted. */
function useSteps(steps: [number, () => void][], deps: unknown[]): void {
  useEffect(() => {
    const timers = steps.map(([ms, run]) => window.setTimeout(run, ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** The greeting over the whole window: fades in; the cross or Escape closes it. */
export default function FriendSecretOverlay({ friend, onClose }: { friend: FriendSecret | null; onClose: () => void }) {
  const [shown, setShown] = useState<FriendSecret | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (friend) {
      setShown(friend);
      const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setVisible(true)));
      return () => window.cancelAnimationFrame(frame);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setShown(null), 320);
    return () => window.clearTimeout(timer);
  }, [friend]);
  useEffect(() => {
    if (!friend) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [friend, onClose]);
  if (!shown) return null;
  return createPortal(
    <div className={`friend-secret ${visible ? "friend-secret--shown" : ""}`}>
      <Greeting friend={shown} closing={!friend} onClose={onClose} />
    </div>,
    document.body,
  );
}

function Greeting({ friend, closing, onClose }: { friend: FriendSecret; closing: boolean; onClose: () => void }) {
  const music = useMusic(closing, musicOgg, musicM4a);
  const [index, setIndex] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);
  const next = (i: number) => () => {
    if (i !== index || i >= friend.scenes.length - 1) return;
    // A crossfade: the old scene fades out over the new one fading in.
    setLeaving(i);
    setIndex(i + 1);
    window.setTimeout(() => setLeaving((l) => (l === i ? null : l)), 500);
  };
  const scene = (i: number) => {
    const s = friend.scenes[i];
    const done = next(i);
    switch (s.kind) {
      case "ask": return <AskScene question={s.question} onYes={done} onNo={onClose} />;
      case "askAny": return <AskAnyScene question={s.question} answers={s.answers} onDone={done} />;
      case "noTurnsYes": return <NoTurnsYesScene question={s.question} onDone={done} />;
      case "turnCards": return <TurnCardsScene s={s} onDone={done} />;
      case "same": return <SameAnswersScene s={s} onDone={done} />;
      case "sigh": return <SighScene text={s.text} onDone={done} />;
      case "say": return <SayScene text={s.text} onDone={done} />;
      case "cheer": return <CheerScene text={s.text} />;
      case "photo": return <PhotoScene card={s.card} holdMs={s.holdMs} onDone={done} />;
    }
  };
  return (
    <div className="friend-secret__page" onClick={(e) => e.stopPropagation()}>
      <FallingSnow />
      {leaving !== null && (
        <div key={`out${leaving}`} className="friend-secret__scene friend-secret__scene--out">{scene(leaving)}</div>
      )}
      <div key={`in${index}`} className="friend-secret__scene friend-secret__scene--in">{scene(index)}</div>
      <div className="friend-secret__actions">
        <button type="button" className="friend-secret__icon" onClick={music.toggle} aria-label="music">
          <MaterialIcon name={music.muted ? "volumeOff" : "volumeUp"} size={22} />
        </button>
        <button type="button" className="friend-secret__icon" onClick={onClose} aria-label="close">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function Question({ text }: { text: string }) {
  return <div className="fs-question">{text}</div>;
}

function SecretButton({ text, primary, onClick, style }: { text: string; primary: boolean; onClick: () => void; style?: CSSProperties }) {
  return (
    <button type="button" className={`fs-button ${primary ? "fs-button--primary" : ""}`} onClick={onClick} style={style}>
      {text}
    </button>
  );
}

function AskScene({ question, onYes, onNo }: { question: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="fs-column">
      <Question text={question} />
      <div className="fs-row">
        <SecretButton text="Да" primary onClick={onYes} />
        <SecretButton text="Нет" primary={false} onClick={onNo} />
      </div>
    </div>
  );
}

function AskAnyScene({ question, answers, onDone }: { question: string; answers: string[]; onDone: () => void }) {
  const answered = useRef(false);
  return (
    <div className="fs-column">
      <Question text={question} />
      <div className="fs-row">
        {answers.map((a, i) => (
          <SecretButton key={a} text={a} primary={i === 0} onClick={() => {
            if (answered.current) return;
            answered.current = true;
            onDone();
          }} />
        ))}
      </div>
    </div>
  );
}

/** Gold words springing in, tilted a little. */
function SpringWords({ text, on, size = 34 }: { text: string; on: boolean; size?: number }) {
  return <div className={`fs-spring ${on ? "fs-spring--on" : ""}`} style={{ fontSize: size }}>{text}</div>;
}

/** Words springing in, a beat, then on. */
function SayScene({ text, onDone }: { text: string; onDone: () => void }) {
  const [on, setOn] = useState(false);
  useSteps([[200, () => setOn(true)], [2300, onDone]], []);
  return <SpringWords text={text} on={on} size={40} />;
}

/** Cards saying the fronts; one clicked, all turn over to the name. */
function TurnCardsScene({ s, onDone }: { s: Extract<Scene, { kind: "turnCards" }>; onDone: () => void }) {
  const [turned, setTurned] = useState<boolean[]>(s.fronts.map(() => false));
  const [cheer, setCheer] = useState(false);
  const [wish, setWish] = useState(false);
  const started = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);
  const later = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms));
  const turn = (i: number) => {
    if (started.current) return;
    started.current = true;
    // The clicked one first, the others just after.
    const order = [i, ...s.fronts.map((_, j) => j).filter((j) => j !== i)];
    order.forEach((j, n) => later(n * 180, () => setTurned((cur) => cur.map((v, k) => (k === j ? true : v)))));
    const settled = (order.length - 1) * 180 + 700;
    let end = settled;
    if (s.cheer) {
      later(end, () => setCheer(true));
      end += 600;
    }
    if (s.wish) {
      later(end + 250, () => setWish(true));
      end += 850;
    }
    later(end + (s.cheer || s.wish ? 1800 : 1300), onDone);
  };
  return (
    <div className="fs-column">
      <Question text={s.question} />
      <div className="fs-row fs-row--cards">
        {s.fronts.map((front, i) => (
          <button key={i} type="button" className={`fs-card ${turned[i] ? "fs-card--turned" : ""}`} onClick={() => turn(i)}>
            <span className={`fs-card__face fs-card__face--front ${front.length > 6 ? "fs-card__face--long" : ""}`}>{front}</span>
            <span className={`fs-card__face fs-card__face--back ${s.back.length > 6 ? "fs-card__face--long" : ""}`}>{s.back}</span>
          </button>
        ))}
      </div>
      {(s.cheer || s.wish) && (
        <div className="fs-after">
          {s.cheer && <SpringWords text={s.cheer} on={cheer} />}
          {s.wish && <div className={`fs-wish ${wish ? "fs-wish--on" : ""}`}>{s.wish}</div>}
        </div>
      )}
    </div>
  );
}

/** Да / Нет: Нет turns over, and on its back is Да too; either goes on. */
function NoTurnsYesScene({ question, onDone }: { question: string; onDone: () => void }) {
  const [turned, setTurned] = useState(false);
  const answered = useRef(false);
  return (
    <div className="fs-column">
      <Question text={question} />
      <div className="fs-row">
        <SecretButton text="Да" primary onClick={() => {
          if (answered.current) return;
          answered.current = true;
          onDone();
        }} />
        <button
          type="button"
          className={`fs-flip-button ${turned ? "fs-flip-button--turned" : ""}`}
          onClick={() => {
            if (answered.current) return;
            answered.current = true;
            setTurned(true);
            window.setTimeout(onDone, 1100);
          }}
        >
          <span className="fs-button fs-flip-button__face">Нет</span>
          <span className="fs-button fs-button--primary fs-flip-button__face fs-flip-button__face--back">Да</span>
        </button>
      </div>
    </div>
  );
}

/** Every answer the same; clicked, they bounce and the wish springs in. */
function SameAnswersScene({ s, onDone }: { s: Extract<Scene, { kind: "same" }>; onDone: () => void }) {
  const [bounce, setBounce] = useState(false);
  const [wish, setWish] = useState(false);
  const answered = useRef(false);
  const go = () => {
    if (answered.current) return;
    answered.current = true;
    setBounce(true);
    window.setTimeout(() => setWish(true), 200);
    window.setTimeout(onDone, 2600);
  };
  return (
    <div className="fs-column">
      <Question text={s.question} />
      <div className={`fs-row ${bounce ? "fs-row--bounce" : ""}`}>
        <SecretButton text={s.answer} primary onClick={go} />
        <SecretButton text={s.answer} primary onClick={go} />
      </div>
      <div className="fs-after fs-after--short">
        <SpringWords text={s.wish} on={wish} />
      </div>
    </div>
  );
}

/** «Ладноо…»: the letters one by one, the drawn-out ones slower; the word sinking a little (a sigh). */
function SighScene({ text, onDone }: { text: string; onDone: () => void }) {
  const [shown, setShown] = useState(0);
  const [sink, setSink] = useState(false);
  const steps: [number, () => void][] = [];
  let at = 250;
  for (let i = 0; i < text.length; i++) {
    const slow = i > 0 && (text[i] === text[i - 1] || text[i] === "…" || text[i] === ".");
    at += slow ? 380 : 110;
    const n = i + 1;
    steps.push([at, () => setShown(n)]);
  }
  steps.push([at, () => setSink(true)], [at + 1300, onDone]);
  useSteps(steps, []);
  return (
    <div className={`fs-sigh ${sink ? "fs-sigh--sunk" : ""}`}>
      {text.slice(0, shown)}
      {/* The rest kept in place, unseen, so the word does not shift as it grows. */}
      <span className="fs-sigh__rest">{text.slice(shown)}</span>
    </div>
  );
}

/** The last words, springing in and staying, a soft glow breathing behind them. */
function CheerScene({ text }: { text: string }) {
  const [on, setOn] = useState(false);
  useSteps([[150, () => setOn(true)]], []);
  return (
    <div className="fs-cheer">
      <div className={`fs-cheer__glow ${on ? "fs-cheer__glow--on" : ""}`} />
      <SpringWords text={text} on={on} size={42} />
    </div>
  );
}

/** The photo as a card dropping in, its caption coming after; on after a while or a click. */
function PhotoScene({ card, holdMs, onDone }: { card: PhotoCard; holdMs?: number; onDone: () => void }) {
  const animated = Boolean(card.peer || card.rockingTail || card.shine || card.clink || card.tag || card.alert);
  const t = useSeconds(animated);
  const [dropped, setDropped] = useState(false);
  const [caption, setCaption] = useState(false);
  const captionDone = useRef(false);
  const steps: [number, () => void][] = [
    [30, () => setDropped(true)],
    [900, () => setCaption(true)],
    [2000, () => { captionDone.current = true; }],
  ];
  if (holdMs !== undefined) steps.push([Math.max(1900, holdMs), onDone]);
  useSteps(steps, []);
  const shine = card.shine && card.captionBig.endsWith(card.shine) ? card.shine : null;
  const rocking = card.rockingTail && card.captionBig.endsWith(card.rockingTail) ? card.rockingTail : null;
  const aside = card.captionTopAside && card.captionTop?.endsWith(card.captionTopAside) ? card.captionTopAside : null;
  // The photo slowly leaning in and back, 7 s each way, from a second in.
  let peer = 1;
  if (card.peer) {
    const c = Math.max(0, t - 1) / 7;
    const leg = c % 1;
    const x = Math.floor(c) % 2 === 0 ? leg : 1 - leg;
    peer = 1 + 0.09 * x * x * (3 - 2 * x);
  }
  // The «?» rocking every 2.4 s, from 1.8 s in.
  let rock = 0;
  if (rocking && t >= 1.8) {
    const k = ((t - 1.8) % 2.4) / 2.4;
    rock = k < 0.25 ? 14 * (k / 0.25) : k < 0.5 ? 14 - 22 * ((k - 0.25) / 0.25) : k < 0.7 ? -8 + 8 * ((k - 0.5) / 0.2) : 0;
  }
  // A light running over the gold end every few seconds.
  const run = Math.min(1, Math.max(0, ((Math.max(0, t - 1.6) % 3.2) / 3.2) / 0.6));
  const from = 5 * Math.sign(card.lean);
  const body: ReactNode = rocking ? (
    <>
      {card.captionBig.slice(0, -rocking.length)}
      <span className="fs-photo__rock" style={{ transform: `rotate(${rock}deg)` }}>{rocking}</span>
    </>
  ) : shine ? (
    <>
      {card.captionBig.slice(0, -shine.length)}
      <span className="fs-photo__shine" style={{ backgroundPosition: `${100 - run * 200}% 0` }}>{shine}</span>
    </>
  ) : (
    card.captionBig
  );
  return (
    <div
      className={`fs-photo ${dropped ? "fs-photo--dropped" : ""} ${card.aspect > 1 ? "fs-photo--wide" : ""}`}
      style={{ ["--lean-from" as string]: `${from}deg`, ["--lean" as string]: `${card.lean}deg` }}
      onClick={() => {
        if (holdMs !== undefined && captionDone.current) onDone();
      }}
    >
      {card.alert && <AlertLine text={card.alert} t={t} />}
      <div className="fs-photo__frame" style={{ aspectRatio: String(card.aspect) }}>
        <img
          src={card.photo}
          alt=""
          className="fs-photo__img"
          draggable={false}
          style={card.peer ? { transform: `scale(${peer})`, transformOrigin: "52% 45%" } : undefined}
        />
        {card.tag && <PhotoTag tag={card.tag} t={t} />}
        {card.clink && <Clink at={card.clink} t={t} />}
      </div>
      {card.captionTop && (
        <div className={`fs-photo__top ${card.flop ? "fs-photo__top--big" : ""}`}>
          {aside ? (
            <>
              {card.captionTop.slice(0, -aside.length)}
              <span className="fs-photo__aside">{aside}</span>
            </>
          ) : (
            card.captionTop
          )}
        </div>
      )}
      <div
        className={`fs-photo__big ${card.flop ? "fs-photo__big--flop" : ""} ${caption ? "fs-photo__big--in" : ""}`}
        style={{ fontSize: card.captionBigSize, lineHeight: 1.08 }}
      >
        {body}
      </div>
    </div>
  );
}

/** Light rays and «дзынь!» where the glasses meet, every 1.6 s. */
function Clink({ at, t }: { at: Pt; t: number }) {
  const k = (Math.max(0, t - 1) % 1.6) / 1.6;
  const on = t >= 1;
  const rays = !on ? 0 : k < 0.12 ? k / 0.12 : k < 0.45 ? 1 - (k - 0.12) / 0.33 : 0;
  const word = !on ? 0 : k < 0.12 ? k / 0.12 : k < 0.45 ? 1 : k < 0.65 ? 1 - (k - 0.45) / 0.2 : 0;
  const s = k < 0.12 ? 0.8 + 0.25 * (k / 0.12) : k < 0.45 ? 1.05 - 0.05 * ((k - 0.12) / 0.33) : 1;
  const lift = k < 0.12 ? 4 * (1 - k / 0.12) : -3 * Math.min(1, Math.max(0, (k - 0.12) / 0.33));
  return (
    <div className="fs-clink" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
      {rays > 0 &&
        [-60, -20, 20, 60].map((a) => (
          <span key={a} className="fs-clink__ray" style={{ transform: `rotate(${a}deg) translateY(-22px)`, opacity: rays }} />
        ))}
      {word > 0 && (
        <span className="fs-clink__word" style={{ opacity: word, transform: `translate(10px, calc(-46px + ${lift}px)) scale(${s})` }}>
          дзынь!
        </span>
      )}
    </div>
  );
}

/** A white label on the photo popping in and swaying, a white arrow from it. */
function PhotoTag({ tag, t }: { tag: Tag; t: number }) {
  const pop = Math.min(1, Math.max(0, (t - 1.1) / 0.5));
  const arrow = Math.min(1, Math.max(0, (t - 1.4) / 0.4));
  const over = 1 + 0.12 * Math.sin(pop * Math.PI) * (1 - pop * 0.3);
  const sway = t < 1.8 ? -6 : -4 - 2 * Math.cos(((t - 1.8) / 2.8) * 2 * Math.PI);
  const p = (i: number) => `${tag.arrow[i].x * 100} ${tag.arrow[i].y * 100}`;
  const line = `M${p(0)} C${p(1)} ${p(2)} ${p(3)}`;
  const head = `M${p(4)} L${p(5)} L${p(6)}`;
  return (
    <>
      {arrow > 0 && (
        <svg className="fs-tag__arrow" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ opacity: arrow }}>
          {[line, head].map((d) => (
            <g key={d}>
              <path d={d} className="fs-tag__shade" vectorEffect="non-scaling-stroke" />
              <path d={d} className="fs-tag__line" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </svg>
      )}
      {pop > 0 && (
        <div
          className="fs-tag"
          style={{
            left: `${tag.at.x * 100}%`,
            top: `${tag.at.y * 100}%`,
            opacity: pop,
            transform: `translate(-88%, -100%) rotate(${sway}deg) scale(${(0.4 + 0.6 * pop) * over})`,
          }}
        >
          <span className="fs-tag__text">{tag.text}</span>
          {tag.small && <span className="fs-tag__small">{tag.small}</span>}
        </div>
      )}
    </>
  );
}

/** The red "breaking news" line, its dot pulsing. */
function AlertLine({ text, t }: { text: string; t: number }) {
  const k = Math.min(1, ((t % 1.2) / 1.2) / 0.7);
  return (
    <div className="fs-alert">
      <span className="fs-alert__dot">
        <span className="fs-alert__ring" style={{ transform: `scale(${1 + (10 / 5.5) * k})`, opacity: 0.6 * (1 - k) }} />
      </span>
      {text}
    </div>
  );
}

/** Light snow falling over the background (wrapping out of sight, so none pops). */
function FallingSnow() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let seed = 5;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const flakes = Array.from({ length: 90 }, () => [rnd(), rnd(), 0.6 + rnd() * 2, 0.03 + rnd() * 0.06, rnd() * 6.28, 0.35 + rnd() * 0.55]);
    const start = performance.now();
    let frame = 0;
    const tick = () => {
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const c = canvas.getContext("2d");
      if (c) {
        c.clearRect(0, 0, w, h);
        const now = (performance.now() - start) / 1000;
        const margin = 8 * ratio;
        const span = h + margin * 2;
        for (const f of flakes) {
          const y = ((f[1] + f[3] * now) % 1) * span - margin;
          const x = f[0] * w + Math.sin(f[4] + now * 0.7) * 10 * ratio;
          c.fillStyle = `rgba(255,255,255,${f[5]})`;
          c.beginPath();
          c.arc(x, y, f[2] * ratio, 0, Math.PI * 2);
          c.fill();
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} className="friend-secret__snow" aria-hidden="true" />;
}
