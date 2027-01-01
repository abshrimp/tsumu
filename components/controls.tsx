"use client";

import { cssValueParts } from "../lib/css-value-parts";
import { isEnterKey, isEscapeKey } from "../lib/keys";
import { storageKey } from "../lib/storage-keys";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Info,
  Monitor,
  Plus,
  Search,
  Smartphone,
  Tablet,
  X,
} from "lucide-react";
import type { PropInfo } from "../lib/style";
import { BP_INFO, styleStateLabel, bpIconKind, parseNumeric, sameValue } from "../lib/style";
import { useEditor } from "../lib/store";
import { openHelp } from "../lib/help";
import {
  findVarQuery,
  varQueryEnd,
  isVarListShortcut,
  matchVarNames,
  type VarQuery,
} from "../lib/vars";
import { glyphs } from "./Glyph";
import VarExplorer from "./VarExplorer";
import { singleValueReference, type ValueContext } from "../lib/variable-choice";
import { tr } from "../lib/i18n";

/** ブレークポイントの絵柄（幅から選ぶ） */
export function BpIcon({ bp, size = 13 }: { bp: string; size?: number }) {
  const kind = bpIconKind(bp);
  if (kind === "monitor") return <Monitor size={size} />;
  if (kind === "tablet") return <Tablet size={size} />;
  if (kind === "mobileL") return <Smartphone size={size} style={{ rotate: "90deg" }} />;
  return <Smartphone size={size} />;
}

/* ---------- 説明アイコン（ホバーで説明を表示） ---------- */

/** 長い説明文の代わりに置く小さな「i」アイコン。ホバーやフォーカスで説明を表示する */
export function InfoTip({ text, style }: { text: string; style?: CSSProperties }) {
  return (
    <span
      className="info-tip"
      data-tip={text}
      tabIndex={0}
      role="img"
      aria-label={text}
      style={style}
    >
      <Info size={12} strokeWidth={2} />
    </span>
  );
}

/**
 * 折りたためるセクションの見出し。行全体がクリックの対象になる
 * （説明アイコンと右端のツールは、クリックしても開閉しない）。
 */
function SecHead({
  title,
  info,
  open,
  onToggle,
  tools,
  isSet,
  help,
}: {
  title: ReactNode;
  info?: string;
  open: boolean;
  onToggle: () => void;
  tools?: ReactNode;
  /** 閉じた中に変更済みの設定がある（見出しに変更の色を付ける） */
  isSet?: boolean;
  /** 使い方を説明するヘルプの記事 ID（見出しに「?」を表示する） */
  help?: string;
}) {
  return (
    <div
      className={`sec-head is-toggle${open ? " is-open" : ""}${isSet ? " is-set" : ""}`}
      onClick={onToggle}
    >
      <button type="button" className="sec-title" aria-expanded={open}>
        {title}
      </button>
      {info && (
        <span className="sec-info" onClick={(e) => e.stopPropagation()}>
          <InfoTip text={info} />
        </span>
      )}
      {help && (
        <button
          type="button"
          className="sec-help"
          aria-label={tr("How to use {p1}", { p1: typeof title === "string" ? title : "" })}
          data-tip={tr("How to use")}
          onClick={(e) => {
            e.stopPropagation();
            openHelp(help);
          }}
        >
          <CircleHelp size={13} />
        </button>
      )}
      {tools && (
        <span className="sec-tools" onClick={(e) => e.stopPropagation()}>
          {tools}
        </span>
      )}
      <span className="sec-chev" aria-hidden>
        <ChevronRight size={12} className="chev" strokeWidth={1.5} />
      </span>
    </div>
  );
}

/**
 * 折りたためるセクション。閉じても中身は隠したまま描画しておき、
 * 中に変更済みの設定（.is-set）があれば、見出しに色を付ける
 */
export function Section({
  title,
  info,
  children,
  tools,
  defaultOpen = true,
  tutorialTarget,
  help,
}: {
  title: string;
  /** 見出しの横の「i」にホバーしたときに表示する説明 */
  info?: string;
  children: ReactNode;
  tools?: ReactNode;
  defaultOpen?: boolean;
  tutorialTarget?: string;
  /** 使い方を説明するヘルプの記事 ID */
  help?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [hasSet, setHasSet] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // 設定が初めて追加されたときは、セクション自体を再マウントせずに開く。
  // key による再マウントは、開いているドロップダウンの削除と競合する。
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const check = () => setHasSet(!!body.querySelector(".is-set"));
    check();
    const mo = new MutationObserver(check);
    mo.observe(body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  return (
    <div className="sec" data-tutorial={tutorialTarget}>
      <SecHead
        title={title}
        info={info}
        open={open}
        onToggle={() => setOpen(!open)}
        tools={tools}
        isSet={!open && hasSet}
        help={help}
      />
      <div ref={bodyRef} className="sec-body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/* ---------- インスペクタコンテキスト ---------- */

export interface Inspector {
  /** 要素・画面幅・状態など、書き込み先が変わったら、確定していない入力を持ち越さない。 */
  editTarget: string;
  get: (prop: string) => PropInfo;
  /** null を渡すと、現在の (bp, state) から削除する */
  set: (props: Record<string, string | null>) => void;
  /** 欄を空にしたときに書き込む値（大きい画面の値を打ち消す初期値、または null） */
  cleared: (prop: string) => string | null;
  setTransient: (props: Record<string, string | null>) => void;
  checkpoint: () => void;
}

export const InspectorCtx = createContext<Inspector | null>(null);

export function useInspector(): Inspector {
  const ctx = useContext(InspectorCtx);
  if (!ctx) throw new Error("InspectorCtx is missing");
  return ctx;
}

/* ---------- ラベル付きのグループ（ラベルは上） ---------- */

export function Grp({
  label,
  info,
  setHere: setHereProp,
  onReset: onResetProp,
  props,
  children,
}: {
  label?: string;
  /** ラベルの横の「i」にホバーしたときに表示する説明 */
  info?: string;
  setHere?: boolean;
  onReset?: () => void;
  /**
   * このグループで設定するスタイルのプロパティ。setHere / onReset を省略すると、
   * これらのどれかが変更済みなら色を付け、右クリックでまとめて解除する
   */
  props?: string[];
  children: ReactNode;
}) {
  const insp = useContext(InspectorCtx);
  const setHere =
    setHereProp ?? (!!insp && !!props?.some((p) => insp.get(p).changed));
  const onReset =
    onResetProp ??
    (insp && props?.length
      ? () => insp.set(Object.fromEntries(props.map((p) => [p, null])))
      : undefined);
  const bpLabel = useEditor((s) =>
    s.breakpoint === "base" ? null : BP_INFO[s.breakpoint].label
  );
  const stateLabel = useEditor((s) =>
    s.styleState === "default" ? null : styleStateLabel(s.styleState)
  );
  return (
    <div className={`grp${setHere ? " is-set" : ""}`}>
      {label !== undefined && (
        <span
          className={`grp-label${setHere ? " is-set" : ""}`}
          data-tip={
            setHere
              ? stateLabel
                ? tr("Changed for {stateLabel} (right-click to clear and use the default setting)", { stateLabel })
                : bpLabel
                  ? tr("Changed for {bpLabel} (right-click to clear and use the larger screen's setting)", { bpLabel })
                  : tr("Right-click to reset")
              : undefined
          }
          onContextMenu={(e) => {
            if (!onReset) return;
            e.preventDefault();
            onReset();
          }}
        >
          {label}
          {info && <InfoTip text={info} />}
        </span>
      )}
      {children}
    </div>
  );
}

/* ---------- 単位の換算 ---------- */

/** % のときに親の幅を基準にするプロパティ（余白は上下も幅が基準になる） */
const PCT_OF_WIDTH = new Set([
  "width",
  "minWidth",
  "maxWidth",
  "left",
  "right",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
]);
/** % のときに親の高さを基準にするプロパティ */
const PCT_OF_HEIGHT = new Set(["height", "minHeight", "maxHeight", "top", "bottom"]);

/** いま選んでいる要素（キャンバス上の実物） */
function selectedCanvasEl(): HTMLElement | null {
  const id = useEditor.getState().selection;
  if (!id) return null;
  if (id === "__body__") return document.querySelector<HTMLElement>(".cv-root");
  return document.querySelector<HTMLElement>(`.cv-root [data-node="${CSS.escape(id)}"]`);
}

/** % の基準になる大きさ（親の中身の幅・高さ。自由配置なら基準になる要素の大きさ） */
function percentBase(el: HTMLElement, axis: "w" | "h"): number | null {
  const pos = getComputedStyle(el).position;
  if (pos === "absolute") {
    const ref = el.offsetParent as HTMLElement | null;
    if (!ref) return null;
    return axis === "w" ? ref.clientWidth : ref.clientHeight;
  }
  if (pos === "fixed") {
    const frame = el.closest<HTMLElement>(".canvas-frame");
    if (!frame) return null;
    return axis === "w" ? frame.clientWidth : frame.clientHeight;
  }
  const parent = el.parentElement;
  if (!parent) return null;
  const cs = getComputedStyle(parent);
  return axis === "w"
    ? parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    : parent.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
}

/**
 * 単位を切り替えたときに、見た目の大きさが変わらないよう数値を換算する関数。
 * 選んでいる要素の実際の大きさ（親の幅・文字の大きさ）を使う。換算できなければ null を返す
 */
export function unitConverter(prop: string) {
  return (num: number, from: string, to: string): number | null => {
    const el = selectedCanvasEl();
    const pxPer = (unit: string): number | null => {
      if (unit === "px") return 1;
      if (unit === "rem") return 16;
      if (unit === "%") {
        if (!el) return null;
        const base = PCT_OF_WIDTH.has(prop)
          ? percentBase(el, "w")
          : PCT_OF_HEIGHT.has(prop)
            ? percentBase(el, "h")
            : null;
        return base ? base / 100 : null;
      }
      if (unit === "em" || unit === "") {
        if (!el) return null;
        // 文字の大きさの em は親の文字の大きさ、それ以外（字間・行間）は自分の文字の大きさが基準になる
        const ref = prop === "fontSize" ? el.parentElement : el;
        const size = ref ? parseFloat(getComputedStyle(ref).fontSize) : NaN;
        return size > 0 ? size : null;
      }
      return null;
    };
    const a = pxPer(from);
    const b = pxPer(to);
    if (a === null || b === null) return null;
    return (num * a) / b;
  };
}

/** 単位に合わせた桁数で丸める（px は整数、% は小数1桁、rem / em / 単位なしは小数2桁） */
function roundForUnit(n: number, unit: string): number {
  const digits = unit === "px" ? 0 : unit === "%" ? 1 : 2;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/* ---------- 数値の入力欄（先頭に文字やアイコンを置く、Figma 風のもの） ---------- */

export function NumField({
  value,
  onChange,
  pre,
  units = ["px"],
  min,
  max,
  placeholder,
  title,
  onScrubStart,
  onScrub,
  scrubFrom,
  convert,
}: {
  value: string | undefined;
  onChange: (v: string | null) => void;
  /** 単位を切り替えたときの換算（見た目の大きさを保つ）。無ければ数値はそのまま */
  convert?: (num: number, from: string, to: string) => number | null;
  /** 左端の文字またはアイコン */
  pre?: ReactNode;
  units?: string[];
  min?: number;
  max?: number;
  placeholder?: string;
  title?: string;
  /**
   * ドラッグでの増減（左端の文字やアイコンを左右にドラッグする）。
   * 省略したときは onChange で反映し、1回のドラッグを1つの「元に戻す」にまとめる
   */
  onScrubStart?: () => void | (() => void);
  onScrub?: (v: string) => void;
  /** 値が数値でない（空・auto・none）ときに、ドラッグを始める値（px） */
  scrubFrom?: () => number | undefined;
}) {
  const fieldId = useId();
  const parsed = parseNumeric(value);
  const [unit, setUnit] = useState(parsed?.unit ?? units[0]);
  const editTarget = useContext(InspectorCtx)?.editTarget;
  // 確定のたびに input を作り直さず、矢印キーを続けて押してもフォーカスを保つ。
  // blur の後は、整形した値や、空欄を取り消して戻った値を表示し直す。
  const editing = useRef(false);
  const stopScrub = useRef<(() => void) | null>(null);
  const { ref, afterCommit } = useCommitSync<HTMLInputElement>(String(parsed?.num ?? ""), editing);
  useLayoutEffect(() => {
    editing.current = false;
    stopScrub.current?.();
  }, [editTarget]);
  useLayoutEffect(() => () => stopScrub.current?.(), []);
  const activeUnit = parsed ? parsed.unit : unit;
  const canCycle = units.length > 1;

  useEffect(() => {
    if (parsed && parsed.unit !== unit) setUnit(parsed.unit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const clampNum = (n: number) => {
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    return n;
  };

  const commit = (raw: string) => {
    const t = raw.trim();
    // 触っただけ（表示中の値のまま）なら書き込まない（大きい画面から受け継いだ値を、ここで固定しない）
    if (t === String(parsed?.num ?? "")) return;
    if (t === "") {
      onChange(null);
      return;
    }
    const n = parseFloat(t);
    if (Number.isNaN(n)) return;
    onChange(`${clampNum(n)}${activeUnit}`);
  };

  const startScrub = (e: React.PointerEvent) => {
    stopScrub.current?.();
    const startX = e.clientX;
    const from = parsed ? undefined : scrubFrom?.();
    const startVal = parsed?.num ?? from ?? 0;
    const u = parsed?.unit ?? (from !== undefined ? "px" : units[0]);
    let started = false;
    let finishGesture: (() => void) | undefined;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let last = "";
    const abort = new AbortController();
    const { signal } = abort;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!(ev.buttons & 1)) { finish(); return; }
      if (!started && ev.clientX !== startX) {
        started = true;
        const finish = onScrub ? onScrubStart?.() : useEditor.getState().beginGesture();
        if (typeof finish === "function") finishGesture = finish;
        document.body.classList.add("is-scrubbing");
      }
      if (!started) return;
      const mult = ev.shiftKey ? 10 : 1;
      const v = clampNum(
        startVal + Math.round((ev.clientX - startX) / 2) * mult
      );
      const next = `${Math.round(v * 100) / 100}${u}`;
      if (next === last) return;
      last = next;
      if (onScrub) onScrub(next);
      else onChange(next);
    };
    const finish = () => {
      if (stopScrub.current !== finish) return;
      stopScrub.current = null;
      abort.abort();
      document.body.classList.remove("is-scrubbing");
      if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId);
      finishGesture?.();
    };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) finish();
    };
    stopScrub.current = finish;
    target.addEventListener("pointermove", onMove, { signal });
    target.addEventListener("pointerup", onEnd, { signal });
    target.addEventListener("pointercancel", onEnd, { signal });
    target.addEventListener("lostpointercapture", onEnd, { signal });
    window.addEventListener("blur", finish, { signal });
  };

  return (
    <div className="field" data-tip={title}>
      {pre !== undefined && (
        <span
          className="field-pre scrub"
          onPointerDown={startScrub}
        >
          {pre}
        </span>
      )}
      <input
        id={fieldId}
        aria-label={title ?? (typeof pre === "string" ? pre : undefined)}
        key={editTarget}
        ref={ref}
        defaultValue={parsed?.num ?? ""}
        placeholder={placeholder ?? "—"}
        inputMode="decimal"
        onInput={() => { editing.current = true; }}
        onBlur={(e) => {
          editing.current = false;
          commit(e.target.value);
          afterCommit();
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (isEnterKey(e)) (e.target as HTMLInputElement).blur();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const cur = parseFloat((e.target as HTMLInputElement).value) || 0;
            const d = (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1);
            const next = String(clampNum(cur + d));
            editing.current = false;
            (e.target as HTMLInputElement).value = next;
            commit(next);
            afterCommit();
          }
        }}
      />
      {activeUnit !== "" && (
        <button
          type="button"
          className={`field-unit${canCycle ? " clickable" : ""}`}
          tabIndex={-1}
          data-tip={canCycle ? (convert ? tr("Click to switch units (keeps the same visual size)") : tr("Click to switch units")) : undefined}
          onClick={() => {
            if (!canCycle) return;
            const next = units[(units.indexOf(activeUnit) + 1) % units.length];
            setUnit(next);
            if (parsed) {
              const converted = convert?.(parsed.num, parsed.unit, next);
              onChange(`${converted != null ? roundForUnit(converted, next) : parsed.num}${next}`);
            }
          }}
        >
          {activeUnit}
        </button>
      )}
    </div>
  );
}

/** インスペクタと連携する版: ドラッグでの増減と、右クリックでのリセット付き */
export function PropNum({
  prop,
  pre,
  units = ["px"],
  min,
  max,
  placeholder,
  title,
  emptyValue,
  scrubFrom,
}: {
  prop: string;
  pre?: ReactNode;
  units?: string[];
  min?: number;
  max?: number;
  placeholder?: string;
  title?: string;
  /** 入力を空欄で確定したときに設定する値。指定しなければ、プロパティを削除する */
  emptyValue?: string;
  /** 値が数値でないときに、ドラッグを始める値（px） */
  scrubFrom?: () => number | undefined;
}) {
  const insp = useInspector();
  const info = insp.get(prop);
  /**
   * 空欄で確定したときの値。パソコン以外の幅では、消すと大きい画面の値が適用されるため、
   * CSS の初期値（なし・auto など）で上書きする（元に戻すには右クリックを使う）
   */
  const cleared = emptyValue ?? insp.cleared(prop);
  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        insp.set({ [prop]: null });
      }}
      // 余白の4方向などは個々の設定状況で背景とホバー色を決める。
      // ダークモードでもライト用の明るい色が残らないようテーマ変数を使用する。
      style={{
        ["--field" as string]: info.changed ? "var(--field-set)" : "var(--field-base)",
        ["--field-hover" as string]: info.changed ? "var(--field-set-hover)" : "var(--field-base-hover)",
      }}
    >
      <NumField
        value={info.value ?? emptyValue}
        units={units}
        min={min}
        max={max}
        placeholder={placeholder}
        title={title}
        pre={pre}
        onChange={(v) => insp.set({ [prop]: v === null ? cleared : v })}
        onScrubStart={() => useEditor.getState().beginGesture()}
        onScrub={(v) => insp.setTransient({ [prop]: v })}
        scrubFrom={scrubFrom}
        convert={units.length > 1 ? unitConverter(prop) : undefined}
      />
    </div>
  );
}

/* ---------- テキストフィールド ---------- */

export function TextField({
  value,
  onChange,
  placeholder,
}: {
  value: string | undefined;
  onChange: (v: string | null) => void;
  placeholder?: string;
}) {
  const editTarget = useContext(InspectorCtx)?.editTarget;
  const fieldId = useId();
  return (
    <input
      id={fieldId}
      key={JSON.stringify([editTarget, value ?? "_"])}
      className="input"
      defaultValue={value ?? ""}
      placeholder={placeholder ?? tr("Not set")}
      onBlur={(e) => {
        const v = e.target.value.trim();
        // 触っただけなら書き込まない
        if (v === (value ?? "").trim()) return;
        onChange(v || null);
      }}
      onKeyDown={(e) => {
        if (isEnterKey(e)) (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/* ---------- 確定（blur）で書き込む入力欄 ---------- */

/**
 * blur で確定する入力欄の表示を、外での変更（元に戻す操作・レイヤーでの名前の変更・他の編集者の変更）に
 * 合わせて更新する。確定していない入力の途中では書き換えない。
 * 確定した値が整形されたときや、空欄を取り消したときも、書き込まれた値を表示し直す
 */
function useCommitSync<T extends HTMLInputElement | HTMLTextAreaElement>(value: string, editing?: { current: boolean }) {
  const ref = useRef<T>(null);
  const latest = useRef(value);
  latest.current = value;
  const sync = () => {
    const el = ref.current;
    // フォーカスがあるだけでは保護せず、確定していない入力がある間だけ保護する。
    const busy = editing?.current ?? document.activeElement === el;
    if (el && !busy && el.value !== latest.current) {
      el.value = latest.current;
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => sync(), [value]);
  return { ref, afterCommit: () => requestAnimationFrame(sync) };
}

type CommitProps<T> = {
  value: string;
  onCommit: (v: string) => void;
} & Omit<T, "value" | "defaultValue" | "onBlur">;

/** blur（Enter などでフォーカスを外す）で値を確定する入力欄。表示は value に追従する */
export function CommitInput({
  value,
  onCommit,
  ...rest
}: CommitProps<InputHTMLAttributes<HTMLInputElement>>) {
  const fieldId = useId();
  const editing = useRef(false);
  const { ref, afterCommit } = useCommitSync<HTMLInputElement>(value, editing);
  return (
    <input
      {...rest}
      id={rest.id ?? fieldId}
      ref={ref}
      defaultValue={value}
      onInput={(e) => {
        editing.current = true;
        rest.onInput?.(e);
      }}
      onBlur={(e) => {
        // 入力せずに離れただけなら、他の編集者や元に戻す操作による変更を、古い表示の値で上書きしない。
        const changed = editing.current;
        editing.current = false;
        if (changed) onCommit(e.target.value);
        afterCommit();
      }}
    />
  );
}

/** blur で値を確定する複数行の入力欄。表示は value に追従する */
export function CommitTextarea({
  value,
  onCommit,
  ...rest
}: CommitProps<TextareaHTMLAttributes<HTMLTextAreaElement>>) {
  const fieldId = useId();
  const editing = useRef(false);
  const { ref, afterCommit } = useCommitSync<HTMLTextAreaElement>(value, editing);
  return (
    <textarea
      {...rest}
      id={rest.id ?? fieldId}
      ref={ref}
      defaultValue={value}
      onInput={(e) => {
        editing.current = true;
        rest.onInput?.(e);
      }}
      onBlur={(e) => {
        // 入力せずに離れただけなら、他の編集者や元に戻す操作による変更を、古い表示の値で上書きしない。
        const changed = editing.current;
        editing.current = false;
        if (changed) onCommit(e.target.value);
        afterCommit();
      }}
    />
  );
}

/* ---------- {変数} の予測変換 ---------- */

/** 変数の一覧を開くショートカットの表記（Mac 以外では glyphs によって Ctrl+/ になる） */
const VAR_LIST_KBD = "⌘/";

export interface VarSuggest {
  pos: CSSProperties;
  query: VarQuery;
  matches: string[];
  index: number;
  /** 末尾に「変数を探す」を表示する（index === matches.length のとき、これを選択中） */
  explore?: boolean;
}

/** 候補の選択を上下に動かす */
export function moveVarSuggest(s: VarSuggest, dir: 1 | -1): VarSuggest {
  const n = s.matches.length + (s.explore ? 1 : 0);
  return { ...s, index: (s.index + dir + n) % n };
}

/** 確定する候補の変数名（null = 「変数を探す」を選んでいる） */
export function pickedVar(s: VarSuggest): string | null {
  return s.matches[s.index] ?? null;
}

/**
 * 候補のメニューを表示するか。「{」や一覧のショートカットで開いたときは、候補が無くても
 * 「変数を探す」を表示する
 */
export function shouldShowVarSuggest(q: VarQuery | null, matches: string[], explore: boolean) {
  return !!q && (matches.length > 0 || (explore && q.mode !== "word"));
}

/** 候補を確定するキーか（「{」なしの予測変換では、Enter は改行や確定に残し、Tab だけで確定する） */
export function isVarAcceptKey(s: VarSuggest, key: string): boolean {
  return key === "Tab" || (key === "Enter" && s.query.mode !== "word");
}

/**
 * 基準の矩形に付けて表示するメニューの位置。下に収まらなければ広い方（上か下）に表示し、
 * 高さはそちら側の空きまでに抑えて、画面からはみ出さないようにする
 */
export function anchoredMenuPos(
  r: { left: number; top: number; bottom: number },
  width: number,
  height: number,
  /** false = height は上下のどちらに出すかの判定だけに使い、高さは空きまで許す（中身の高さに任せる） */
  capToHeight = true
): CSSProperties {
  const margin = 8;
  const gap = 4;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const spaceBelow = vh - r.bottom - gap - margin;
  const spaceAbove = r.top - gap - margin;
  const below = spaceBelow >= height || spaceBelow >= spaceAbove;
  const w = Math.min(width, vw - margin * 2);
  return {
    left: Math.max(margin, Math.min(r.left, vw - w - margin)),
    width: w,
    maxHeight: Math.max(0, Math.min(capToHeight ? height : Infinity, below ? spaceBelow : spaceAbove)),
    ...(below ? { top: r.bottom + gap } : { bottom: vh - r.top + gap }),
  };
}

/** 入力中の欄やキャレットが、スクロールする親要素の中で見えているか。 */
export function varSuggestionAnchorVisible(
  anchor: HTMLElement,
  rect = anchor.getBoundingClientRect(),
): boolean {
  if (!anchor.isConnected) return false;
  // 範囲の無いキャレットは、幅が 0px のことがある。
  let left = 0, top = 0, right = window.innerWidth, bottom = window.innerHeight;
  for (let el = anchor.parentElement; el; el = el.parentElement) {
    const style = window.getComputedStyle(el);
    if (!/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) continue;
    const clip = el.getBoundingClientRect();
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.right);
    bottom = Math.min(bottom, clip.bottom);
  }
  return right > left && bottom > top &&
    rect.right >= left && rect.left < right &&
    rect.bottom > top && rect.top < bottom;
}

/** 候補のメニューの位置（基準の矩形の下。収まらなければ上） */
export function varSuggestPos(
  r: { left: number; top: number; bottom: number },
  count: number,
  width = 320
): CSSProperties {
  // 一覧（CSS で最大 256px）と、見出し・「変数を探す」・操作の案内の高さ。
  // 見積もりは上下のどちらに出すかの判定だけに使い、高さは中身に任せる（見積もりで一覧を縮めない）
  return anchoredMenuPos(r, Math.max(width, 320), Math.min(count * 32, 256) + 96, false);
}

/** 変数の候補のメニュー（キャンバスでのテキスト編集と VarInput で共用） */
export function VarSuggestMenu({
  suggest,
  samples,
  onPick,
  onExplore,
  menuRef,
  exploreShortcut,
}: {
  exploreShortcut?: boolean;
  suggest: VarSuggest;
  samples?: Record<string, string>;
  onPick: (name: string) => void;
  /** 「変数を探す」を押したときの処理 */
  onExplore?: () => void;
  menuRef?: Ref<HTMLDivElement>;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const { query, matches, index } = suggest;

  useEffect(() => {
    const list = listRef.current;
    const selected = list?.children[index] as HTMLElement | undefined;
    if (!list || !selected) return;
    // 候補の一覧だけをスクロールする。scrollIntoView() はエディタ全体をスクロールし、
    // メニューを開いている間に入力中の欄を画面の外へ動かしてしまうことがある。
    const top = selected.offsetTop - list.offsetTop;
    const bottom = top + selected.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [index]);

  const mark = (name: string) => {
    const p = query.partial.toLowerCase();
    const at = p ? name.toLowerCase().indexOf(p) : -1;
    if (at < 0) return name;
    return (
      <>
        {name.slice(0, at)}
        <b>{name.slice(at, at + p.length)}</b>
        {name.slice(at + p.length)}
      </>
    );
  };

  // 拡大・縮小（CSS の zoom）された中でも位置がずれないよう、body の直下に表示する
  return createPortal(
    <div
      ref={menuRef}
      className="dd-menu var-comp"
      style={suggest.pos}
      // スクリプトの画面の Esc（画面を閉じる）より先に、この候補を閉じる
      data-se-popover=""
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="var-comp-head">
        {query.mode === "manual" ? tr("Variables") : tr("Variable suggestions")}
      </div>
      {!matches.length && (
        <div className="var-comp-none">
          {query.partial ? tr("No variables match \"{partial}\"", { partial: query.partial }) : tr("No variables are available here")}
        </div>
      )}
      <div ref={listRef} className="var-comp-list">
        {matches.map((name, i) => (
          <button
            key={name}
            type="button"
            className={`dd-item${i === index ? " is-sel-key" : ""}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(name)}
          >
            <span className="var-chip">{mark(name)}</span>
            {samples?.[name] && <span className="var-comp-sample">{samples[name]}</span>}
          </button>
        ))}
      </div>
      {onExplore && suggest.explore && (
        <button
          type="button"
          className={`dd-item var-comp-explore${index === matches.length ? " is-sel-key" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onExplore}
        >
          <Search size={13} />
          <span>{tr("Browse variables…")}</span>
          <span className="var-comp-sample">{tr("Pick while viewing values")}</span>
        </button>
      )}
      <div className="var-comp-foot">
        <span>
          <kbd>{glyphs("↑")}</kbd>
          <kbd>{glyphs("↓")}</kbd> {tr("Select")}
        </span>
        <span>
          <kbd>{query.mode === "word" ? "Tab" : "Enter"}</kbd> {tr("Insert")}
        </span>
        {exploreShortcut && <span>
          <kbd>{glyphs(VAR_LIST_KBD)}</kbd> {tr("Browse variables")}
        </span>}
      </div>
    </div>,
    document.body
  );
}

/* ---------- {変数} の予測変換付きのテキスト入力欄 ---------- */

export function VarInput({
  value,
  onCommit,
  placeholder,
  names,
  samples,
  nodeId,
  eager,
  extraNames,
  localNames,
  sourceStepId,
  valueContext,
  className,
  style,
  onActivate,
  onDeactivate,
  id,
}: {
  value: string;
  /** blur で確定する（Enter でも blur する） */
  onCommit: (v: string) => void;
  placeholder?: string;
  /** 補完する変数名の候補 */
  names: string[];
  /** 候補に添える値の見本 */
  samples?: Record<string, string>;
  /** 指定すると、候補の末尾に「変数を探す」を表示する（この要素の位置で使える変数を表示する） */
  nodeId?: string;
  /** 「{」を入れなくても、入力中の語やフォーカスしたときに候補を表示する */
  eager?: boolean;
  /** 「変数を探す」に追加する、見本の無い変数（スクリプトで作る変数など） */
  extraNames?: string[];
  localNames?: string[];
  sourceStepId?: string;
  valueContext?: ValueContext;
  className?: string;
  style?: CSSProperties;
  /** 処理の重い候補の計算は、この入力欄にフォーカスがある間だけ行う。 */
  onActivate?: () => void;
  onDeactivate?: () => void;
  /** 対応する、画面に表示するラベルのための DOM の ID（任意）。 */
  id?: string;
}) {
  const fieldId = useId();
  const ref = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [sug, setSug] = useState<VarSuggest | null>(null);
  /** 「変数を探す」で置き換える範囲（開いている間は、blur で確定しない） */
  const [explore, setExplore] = useState<{ start: number; end: number } | null>(null);

  const explorable = nodeId !== undefined;
  const update = (manual = false) => {
    const el = ref.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart ?? 0);
    let query = findVarQuery(before, names, manual && !eager);
    if (eager && (!query || query.mode === "word")) {
      // 「{」なし: 入力中の語に途中まで一致する変数を表示する（空欄やショートカットなら一覧を表示する）
      const q = findVarQuery(before, names, true);
      if (q && (q.partial || !el.value || manual)) query = q;
    }
    const matches = query ? matchVarNames(names, query).slice(0, 50) : [];
    const show =
      !!query &&
      (eager && query.mode === "manual" && query.partial
        ? matches.length > 0
        : shouldShowVarSuggest(query, matches, explorable));
    if (!query || !show) {
      setSug(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setSug({
      pos: varSuggestPos(r, matches.length + (explorable ? 1 : 0), r.width),
      query,
      matches,
      index: 0,
      explore: explorable,
    });
  };

  // 親がフォーカスしたときに候補を読み込む場合は、その描画の後でメニューを更新する。
  // 最初のフォーカスのイベントでは、まだ以前の（空の）一覧しか見えない。
  useEffect(() => {
    if (eager && !dismissedByOutsideClick.current && ref.current && document.activeElement === ref.current && !explore) {
      update(true);
    }
    // Only candidate changes should re-open a focused suggestion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names]);

  const replace = (start: number, end: number, name: string) => {
    const el = ref.current;
    if (!el) return;
    el.value = el.value.slice(0, start) + `{${name}}` + el.value.slice(end);
    const caret = start + name.length + 2;
    el.focus();
    el.setSelectionRange(caret, caret);
  };

  const replacementRange = (el: HTMLInputElement) => {
    const pos = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? pos;
    const query = sug?.query ?? findVarQuery(el.value.slice(0, pos), names, false);
    return valueContext === "value" && singleValueReference(el.value)
      ? { start: 0, end: el.value.length }
      : pos !== end ? { start: pos, end }
      : { start: query ? Math.min(query.start, pos) : pos, end: query ? varQueryEnd(el.value, query, pos) : pos };
  };
  const insert = (name: string) => {
    const el = ref.current;
    if (!el || !sug) return;
    const { start, end } = replacementRange(el);
    replace(start, end, name);
    setSug(null);
  };
  const openExplore = () => {
    const el = ref.current;
    if (!el) return;
    setExplore(replacementRange(el));
    setSug(null);
  };

  const dismissedByOutsideClick = useRef(false);
  const open = !!sug;
  useEffect(() => {
    if (!open) return;
    const dismissOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || menuRef.current?.contains(target)) return;
      // フォーカスを受け取らないキャンバスやラベルを押しても、入力欄が blur されないことがある。すぐに閉じる。
      // フォーカスが残っている間に、遅れて読み込んだ変数名が変わっても、開き直さない。
      dismissedByOutsideClick.current = true;
      setSug(null);
    };
    const reposition = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      const input = ref.current;
      if (!input || document.activeElement !== input || !varSuggestionAnchorVisible(input)) {
        setSug(null);
        return;
      }
      // 自動フォーカスで、画面の外にあった入力欄が見える位置までスクロールされることがある。
      // 入力欄が見えている間は候補を付けたままにし、スクロールして見えなくなったときだけ閉じる。
      const rect = input.getBoundingClientRect();
      setSug((current) => current && ({
        ...current,
        pos: varSuggestPos(rect, current.matches.length + (current.explore ? 1 : 0), rect.width),
      }));
    };
    const loseWindowFocus = () => setSug(null);
    window.addEventListener("pointerdown", dismissOutside, true);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("blur", loseWindowFocus);
    return () => {
      window.removeEventListener("pointerdown", dismissOutside, true);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("blur", loseWindowFocus);
    };
  }, [open]);

  return (
    <>
      <input
        id={id ?? fieldId}
        ref={ref}
        className={className ?? "input"}
        style={style}
        defaultValue={value}
        placeholder={placeholder}
        onFocus={() => {
          dismissedByOutsideClick.current = false;
          onActivate?.();
          // 親が、フォーカスの直後に遅れて候補を入れることがある。
          if (eager && !explore) update(true);
        }}
        onInput={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) return;
          dismissedByOutsideClick.current = false;
          update(!eager && sug?.query.mode === "manual");
        }}
        onCompositionEnd={() => update(!eager && sug?.query.mode === "manual")}
        onBlur={(e) => {
          setSug(null);
          if (!explore) {
            onCommit(e.target.value);
            onDeactivate?.();
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (isVarListShortcut(e)) {
            e.preventDefault();
            if (eager && explorable && e.key === "/") openExplore();
            else update(true);
            return;
          }
          if (sug) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setSug((p) => p && moveVarSuggest(p, e.key === "ArrowDown" ? 1 : -1));
              return;
            }
            if (isVarAcceptKey(sug, e.key)) {
              e.preventDefault();
              const name = pickedVar(sug);
              if (name) insert(name);
              else openExplore();
              return;
            }
            if (isEscapeKey(e)) {
              e.stopPropagation();
              setSug(null);
              return;
            }
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") setSug(null);
          }
          if (isEnterKey(e)) (e.target as HTMLInputElement).blur();
        }}
      />
      {sug && (
        <VarSuggestMenu
          exploreShortcut={!!eager && explorable}
          suggest={sug}
          samples={samples}
          onPick={insert}
          onExplore={openExplore}
          menuRef={menuRef}
        />
      )}
      {explore && nodeId !== undefined && (
        <VarExplorer
          nodeId={nodeId}
          extraNames={extraNames}
          localNames={localNames}
          sourceStepId={sourceStepId}
          context={valueContext}
          onPick={(name) => {
            replace(explore.start, explore.end, name);
            setExplore(null);
          }}
          onClose={() => {
            setExplore(null);
            const el = ref.current;
            el?.focus();
            el?.setSelectionRange(explore.end, explore.end);
          }}
        />
      )}
    </>
  );
}

/* ---------- ドロップダウン（独自の UI） ---------- */

interface DdOption {
  value: string;
  label: ReactNode;
  icon?: ReactNode;
  desc?: string;
  labelStyle?: CSSProperties;
}

export function Dropdown({
  value,
  options,
  onChange,
  placeholder = tr("Not set"),
  style,
  menuWidth,
  trigger,
  title,
  truncateDescriptions = false,
}: {
  value: string | undefined;
  options: DdOption[];
  onChange: (v: string) => void;
  placeholder?: string;
  style?: CSSProperties;
  menuWidth?: number;
  /** 通常の選択欄ではなく、アイコンなどを開閉ボタンとして使う */
  trigger?: ReactNode;
  title?: string;
  /** 説明文を折り返さずに省略し、全文はツールチップに残す */
  truncateDescriptions?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({});

  const selected = options.find((o) => o.value === (value ?? ""));

  // 開いたら、ボタンの位置を基準にメニューを固定配置する（下に収まらなければ上に表示する）
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const estH = Math.min(
      320,
      options.reduce((h, o) => h + (o.desc ? 44 : 32), 16)
    );
    // 見積もりは上下のどちらに出すかの判定だけに使い、高さは中身に任せる（見積もりより項目が高いと、最後の項目が切れるため）
    setPos(anchoredMenuPos(r, menuWidth ?? Math.max(r.width, 160), estH, false));
  }, [open, options, menuWidth]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (
        !menuRef.current?.contains(e.target as Node) &&
        !btnRef.current?.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (isEscapeKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`${trigger ? "icon-btn sm" : "dd"}${open ? " is-open" : ""}`}
        style={style}
        data-tip={title}
        aria-label={title}
        title={truncateDescriptions && typeof selected?.label === "string" ? selected.label : undefined}
        onClick={() => setOpen(!open)}
      >
        {trigger ?? (
          <>
            {selected?.icon && <span className="dd-icon">{selected.icon}</span>}
            <span
              className="dd-label"
              style={{
                ...selected?.labelStyle,
                color: selected ? undefined : "var(--text-3)",
              }}
            >
              {selected ? selected.label : placeholder}
            </span>
            <ChevronDown size={12} className="dd-chev" strokeWidth={1.6} />
          </>
        )}
      </button>
      {open && (
        <div ref={menuRef} className={`dd-menu${truncateDescriptions ? " dd-truncate-desc" : ""}`} style={pos}>
          {options.map((o) => {
            const isSel = o.value === (value ?? "");
            return (
              <button
                key={o.value}
                type="button"
                className={`dd-item${o.desc ? " tall" : ""}${isSel ? " is-sel" : ""}`}
                title={truncateDescriptions ? [typeof o.label === "string" ? o.label : undefined, o.desc].filter(Boolean).join("\n") : undefined}
                onClick={() => {
                  // 選択による親の再描画より先に、メニューを閉じる。
                  // 親が選択の結果に応じて構造を変える場合でも、開いたメニューの
                  // DOM と React の削除処理が競合しないようにする。
                  setOpen(false);
                  onChange(o.value);
                }}
              >
                <span className="dd-check">
                  {isSel && <Check size={12} strokeWidth={2} />}
                </span>
                {o.icon && <span className="dd-icon">{o.icon}</span>}
                {o.desc ? (
                  <span className="dd-col">
                    <span style={o.labelStyle}>{o.label}</span>
                    <span className="dd-desc">{o.desc}</span>
                  </span>
                ) : (
                  <span className="dd-col" style={o.labelStyle}>
                    {o.label}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/** インスペクタと連携する版（先頭に「未設定」を付ける） */
export function PropSelect({
  prop,
  options,
  unsetLabel = tr("Not set"),
  menuWidth,
}: {
  prop: string;
  options: DdOption[];
  unsetLabel?: string;
  menuWidth?: number;
}) {
  const insp = useInspector();
  const info = insp.get(prop);
  return (
    <Dropdown
      value={info.value ?? ""}
      options={[{ value: "", label: unsetLabel }, ...options]}
      onChange={(v) => insp.set({ [prop]: v || null })}
      menuWidth={menuWidth}
    />
  );
}

/* ---------- セグメント ---------- */

export function Seg({
  value,
  options,
  onChange,
  full = true,
}: {
  value: string | undefined;
  options: { label: ReactNode; value: string; title?: string }[];
  onChange: (v: string) => void;
  full?: boolean;
}) {
  return (
    <div className={`seg${full ? " seg-full" : ""}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          data-tip={o.title}
          className={value === o.value ? "is-on" : ""}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PropSeg({
  prop,
  options,
  allowUnset = true,
}: {
  prop: string;
  options: { label: ReactNode; value: string; title?: string }[];
  allowUnset?: boolean;
}) {
  const insp = useInspector();
  const info = insp.get(prop);
  return (
    <Seg
      value={info.value}
      options={options}
      onChange={(v) => {
        // 選択中のものを押すと解除する（この画面幅・状態で設定したものだけ。受け継いだ値はそのまま）
        if (v === info.value) {
          if (allowUnset && info.setHere) insp.set({ [prop]: null });
          return;
        }
        insp.set({ [prop]: v });
      }}
    />
  );
}

/* ---------- カラー ---------- */

export function parseColor(v: string | undefined): { hex: string; alpha: number } {
  if (!v) return { hex: "#000000", alpha: 1 };
  const trimmed = v.trim();
  const hexm = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(trimmed);
  if (hexm) return { hex: `#${hexm[1]}`, alpha: hexm[2] ? parseInt(hexm[2], 16) / 255 : 1 };
  const short = /^#([0-9a-f]{3})([0-9a-f])?$/i.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1].split("");
    return { hex: `#${r}${r}${g}${g}${b}${b}`, alpha: short[2] ? parseInt(short[2].repeat(2), 16) / 255 : 1 };
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\)$/.exec(trimmed);
  if (rgba) {
    const to2 = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
    return {
      hex: `#${to2(+rgba[1])}${to2(+rgba[2])}${to2(+rgba[3])}`,
      alpha: rgba[4] !== undefined ? Math.max(0, Math.min(1, parseFloat(rgba[4]))) : 1,
    };
  }
  // 名前付きの色、HSL、新しい書き方の RGB は、ブラウザに解決させる。これらも保存できる
  // 正しい CSS なので、不透明度を編集したときに黒に置き換えてはいけない。
  // 上の16進数・rgba() の値は、（書かれたアルファ値も含めて）損なわずに扱える。
  if (typeof document !== "undefined") {
    const contextKey = Symbol.for("editor.colorContext");
    const holder = document as Document & { [contextKey]?: CanvasRenderingContext2D | null };
    let context = holder[contextKey];
    if (context === undefined) {
      context = document.createElement("canvas").getContext("2d");
      holder[contextKey] = context;
    }
    if (context) {
      context.fillStyle = "#000000";
      context.fillStyle = trimmed;
      const normalized = context.fillStyle;
      if (normalized !== trimmed) return parseColor(normalized);
    }
  }
  return { hex: "#000000", alpha: 1 };
}

export function composeColor(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 100) / 100})`;
}

/* ---------- 最近使った色 ---------- */

const RECENT_COLORS_KEY = storageKey("recent-colors-v1");
const RECENT_COLORS_MAX = 14;
const EMPTY_COLOR_PALETTE: readonly string[] = [];

function getRecentColors(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_COLORS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((c) => typeof c === "string" && c.trim()).slice(0, RECENT_COLORS_MAX) : [];
  } catch {
    return [];
  }
}

function pushRecentColor(color: string): void {
  const c = color.trim();
  if (!c) return;
  try {
    const list = [c, ...getRecentColors().filter((x) => x !== c)].slice(
      0,
      RECENT_COLORS_MAX
    );
    window.localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(list));
  } catch {
    return;
  }
}

/** Figma の塗りの行: 色見本 + HEX + 不透明度（%） */
export function FillControl({
  value,
  onChange,
  onChangeStart,
  onChangeTransient,
  allowClear = true,
}: {
  value: string | undefined;
  onChange: (v: string | null) => void;
  /** ピッカーや不透明度のスライダーでの連続した変更を、1回の履歴にまとめる */
  onChangeStart?: () => void | (() => void);
  onChangeTransient?: (v: string | null) => void;
  allowClear?: boolean;
}) {
  const colorFieldId = useId();
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const palette =
    useEditor((s) => s.doc.colorPalette) ?? EMPTY_COLOR_PALETTE;
  const updateDoc = useEditor((s) => s.updateDoc);
  const ref = useRef<HTMLDivElement>(null);
  const { hex, alpha } = parseColor(value);
  const isSet = value !== undefined;
  // ピッカーを閉じたときに、その時点の色を「最近使った色」に記録する
  const latest = useRef<string | undefined>(value);
  const changing = useRef(false);
  const endChange = useRef<(() => void) | undefined>(undefined);
  const editTarget = useContext(InspectorCtx)?.editTarget;
  const activePageId = useEditor((s) => s.activePageId);
  latest.current = value;

  const changeContinuously = (next: string) => {
    if (!changing.current) {
      changing.current = true;
      const finish = onChangeStart?.();
      endChange.current = typeof finish === "function" ? finish : undefined;
    }
    (onChangeTransient ?? onChange)(next);
  };

  const finishContinuousChange = useCallback(() => {
    if (!changing.current) return;
    changing.current = false;
    const finish = endChange.current;
    endChange.current = undefined;
    finish?.();
  }, []);

  useLayoutEffect(() => {
    finishContinuousChange();
    if (!open) return;
    const element = ref.current;
    let commitTimer: ReturnType<typeof setTimeout> | undefined;
    // 最後の標準の change が同じ値だと、React の onChange は呼ばれない。通常の input の変更とは別に、確定を受け取る。
    const onCommit = (event: Event) => {
      const input = event.target as HTMLInputElement;
      if (input.type !== "color") return;
      clearTimeout(commitTimer);
      // change だけを送るブラウザでも、React の変更処理より後で連続した変更を終える。
      commitTimer = setTimeout(finishContinuousChange, 0);
    };
    element?.addEventListener("change", onCommit);
    window.addEventListener("blur", finishContinuousChange);
    return () => {
      clearTimeout(commitTimer);
      element?.removeEventListener("change", onCommit);
      window.removeEventListener("blur", finishContinuousChange);
      finishContinuousChange();
    };
  }, [open, editTarget, activePageId, finishContinuousChange]);

  const addToPalette = () => {
    if (!value) return;
    updateDoc((doc) => {
      const current = doc.colorPalette ?? [];
      if (!current.includes(value)) doc.colorPalette = [...current, value];
    });
  };

  const removeFromPalette = (color: string) => {
    updateDoc((doc) => {
      doc.colorPalette = (doc.colorPalette ?? []).filter((c) => c !== color);
    });
  };

  useEffect(() => {
    if (!open) return;
    setRecent(getRecentColors());
    const close = () => {
      if (latest.current) pushRecentColor(latest.current);
      setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (isEscapeKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="fill-row" ref={ref}>
      <div className="fill-main">
        <button
          type="button"
          className="color-swatch"
          style={{ ["--sw" as string]: value ?? "transparent" }}
          onClick={() => setOpen(!open)}
          data-tip={value ?? tr("Not set")}
        />
        <input
          id={`${colorFieldId}-hex`}
          aria-label="HEX"
          key={value ?? "_"}
          defaultValue={isSet ? hex.slice(1) : ""}
          placeholder={tr("Not set")}
          onBlur={(e) => {
            const t = e.target.value.trim().replace(/^#/, "");
            // 触っただけなら書き込まない（名前付きの色や透明などが黒に変わらないように）
            if (t === (isSet ? hex.slice(1) : "")) return;
            if (t === "") {
              if (allowClear) onChange(null);
              return;
            }
            let next: string | null = null;
            if (/^[0-9a-f]{6}$/i.test(t)) next = composeColor(`#${t}`, alpha);
            else if (/^[0-9a-f]{3}$/i.test(t))
              next = composeColor(parseColor(`#${t}`).hex, alpha);
            if (next) {
              onChange(next);
              pushRecentColor(next);
            }
          }}
          onKeyDown={(e) => {
            if (isEnterKey(e)) (e.target as HTMLInputElement).blur();
          }}
        />
      </div>
      <div className="fill-alpha">
        <NumField
          title={tr("Opacity")}
          value={isSet ? `${Math.round(alpha * 100)}%` : undefined}
          units={["%"]}
          min={0}
          max={100}
          placeholder="100"
          onChange={(v) => {
            const n = v ? (parseNumeric(v)?.num ?? 100) : 100;
            onChange(composeColor(hex, Math.max(0, Math.min(100, n)) / 100));
          }}
        />
      </div>
      {open && (
        <div className="color-pop">
          <input
            id={`${colorFieldId}-picker`}
            aria-label={tr("Color")}
            type="color"
            value={hex}
            onChange={(e) =>
              changeContinuously(composeColor(e.target.value, alpha))
            }
            onBlur={finishContinuousChange}
          />
          <input
            id={`${colorFieldId}-opacity`}
            aria-label={tr("Opacity")}
            type="range"
            className="range"
            min={0}
            max={100}
            value={Math.round(alpha * 100)}
            onChange={(e) =>
              changeContinuously(composeColor(hex, +e.target.value / 100))
            }
            onPointerUp={finishContinuousChange}
            onPointerCancel={finishContinuousChange}
            onLostPointerCapture={finishContinuousChange}
            onKeyUp={finishContinuousChange}
            onBlur={finishContinuousChange}
          />
          <div className="saved-colors">
            <div className="saved-colors-head">
              <span className="grp-label">{tr("Color palette")}</span>
              <button
                type="button"
                className="icon-btn sm"
                disabled={!value || palette.includes(value)}
                data-tip={tr("Save current color")}
                onClick={addToPalette}
              >
                <Plus size={12} />
              </button>
            </div>
            {palette.length > 0 ? (
              <div className="saved-colors-grid">
                {palette.map((c) => (
                  <div className="saved-color-wrap" key={c}>
                    <button
                      type="button"
                      className="recent-color"
                      style={{ ["--sw" as string]: c }}
                      data-tip={c}
                      onClick={() => {
                        onChange(c);
                        pushRecentColor(c);
                        setOpen(false);
                      }}
                    />
                    <button
                      type="button"
                      className="saved-color-remove"
                      data-tip={tr("Remove saved color")}
                      onClick={() => removeFromPalette(c)}
                      aria-label={tr("Remove {c}", { c })}
                    >
                      <X size={9} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <span className="saved-colors-empty">
                {tr("Press + to save the current color")}
              </span>
            )}
          </div>
          {recent.length > 0 && (
            <div className="recent-colors">
              <span className="grp-label">{tr("Recent colors")}</span>
              <div className="recent-colors-grid">
                {recent.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="recent-color"
                    style={{ ["--sw" as string]: c }}
                    data-tip={c}
                    onClick={() => {
                      onChange(c);
                      pushRecentColor(c);
                      setOpen(false);
                    }}
                  />
                ))}
              </div>
            </div>
          )}
          {allowClear && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {tr("Clear")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function PropFill({
  label,
  info: tip,
  prop,
  allowClear = true,
  dflt,
}: {
  label?: string;
  /** ラベルの横の「i」にホバーしたときに表示する説明 */
  info?: string;
  prop: string;
  allowClear?: boolean;
  /** 上位が未設定のときに比べる値（他の設定と一緒にパネルが入れる色。線の太さと一緒に入る線の色など） */
  dflt?: string;
}) {
  const insp = useInspector();
  const info = insp.get(prop);
  const changed =
    dflt !== undefined && info.baseline === undefined
      ? info.setHere && !sameValue(info.value, dflt)
      : info.changed;
  return (
    <Grp
      label={label}
      info={tip}
      setHere={changed}
      onReset={() => insp.set({ [prop]: null })}
    >
      <FillControl
        value={info.value}
        allowClear={allowClear}
        onChange={(v) => insp.set({ [prop]: v ?? insp.cleared(prop) })}
        onChangeStart={() => useEditor.getState().beginGesture()}
        onChangeTransient={(v) => insp.setTransient({ [prop]: v })}
      />
    </Grp>
  );
}

/* ---------- 4方向（余白）/ 4隅（角丸） ---------- */

/** CSS の一括指定（1〜4個の値）から、i 番目（上・右・下・左）の値を取り出す */
export function shorthandSide(
  sh: string | undefined,
  i: number
): string | undefined {
  if (!sh) return undefined;
  const p = cssValueParts(sh);
  if (p.length === 1) return p[0];
  if (p.length === 2) return i % 2 === 0 ? p[0] : p[1];
  if (p.length === 3) return [p[0], p[1], p[2], p[1]][i];
  if (p.length === 4) return p[i];
  return undefined;
}

/* ---------- 3x3 配置グリッド ---------- */

const POS_VALUES = ["flex-start", "center", "flex-end"];
/** 配置グリッドの各マスの名前（[縦][横]） */
const POS_NAMES = [
  [tr("Top left"), tr("Top center"), tr("Top right")],
  [tr("Middle left"), tr("Center"), tr("Middle right")],
  [tr("Bottom left"), tr("Bottom center"), tr("Bottom right")],
];

export function AlignGrid({ isColumn }: { isColumn: boolean }) {
  const insp = useInspector();
  const justify = insp.get("justifyContent").value ?? "flex-start";
  const align = insp.get("alignItems").value ?? "stretch";

  const cells = [];
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      const j = POS_VALUES[isColumn ? y : x];
      const a = POS_VALUES[isColumn ? x : y];
      const on =
        (justify === j || (justify.startsWith("space") && j === "center")) &&
        align === a;
      // 3本線の記号: 縦のフローでは横線を積み（横の位置 = align）、横のフローでは縦線を並べる
      const glyphStyle: CSSProperties = isColumn
        ? { flexDirection: "column", alignItems: POS_VALUES[x] }
        : { flexDirection: "row", alignItems: POS_VALUES[y] };
      cells.push(
        <button
          key={`${x}-${y}`}
          type="button"
          className={on ? "is-on" : ""}
          data-tip={
            on
              ? tr("Align {pos} (press again to clear)", { pos: POS_NAMES[y][x] })
              : tr("Align {pos}", { pos: POS_NAMES[y][x] })
          }
          aria-pressed={on}
          onClick={() =>
            // 選んでいる位置をもう一度押すと解除する（「間隔」の均等配置は残す）
            on
              ? insp.set({
                  justifyContent: justify.startsWith("space") ? justify : insp.cleared("justifyContent"),
                  alignItems: insp.cleared("alignItems"),
                })
              : insp.set({
                  justifyContent: justify.startsWith("space") ? justify : j,
                  alignItems: a,
                })
          }
        >
          <span className="ag-glyph" style={glyphStyle}>
            <i />
            <i />
            <i />
          </span>
        </button>
      );
    }
  }

  return (
    <div className={`align-grid${isColumn ? "" : " is-row"}`}>{cells}</div>
  );
}
