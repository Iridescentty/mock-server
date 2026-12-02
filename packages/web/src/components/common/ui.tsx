import { useEffect, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";
import type { Tone } from "../../state/scenes.ts";

const toneIcon: Record<Tone, IconName> = { mock: "mock", proxy: "proxy", err: "alert", indigo: "info" };

export function Pill({ tone, children, icon = true }: { tone: Tone | "ok"; children: ReactNode; icon?: boolean }) {
  return (
    <span className={"pill " + tone}>
      {icon && <Icon name={tone === "ok" ? "check" : toneIcon[tone]} size={12} />}
      {children}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  title,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <label className="switch" title={title} onClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-label={typeof label === "string" ? label : title}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="track" />
      {label && <span>{label}</span>}
    </label>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal" + (wide ? " wide" : "")} role="dialog" aria-modal="true" tabIndex={-1} ref={ref}>
        <div className="row between">
          <h2>{title}</h2>
          <button className="btn icon ghost" onClick={onClose} aria-label="关闭">
            <Icon name="x" />
          </button>
        </div>
        {children}
        {footer && <div className="row end">{footer}</div>}
      </div>
    </div>
  );
}

export function Notice({ tone, children }: { tone?: "warn" | "err"; children: ReactNode }) {
  return (
    <div className={"notice" + (tone ? " " + tone : "")} role={tone ? "alert" : undefined}>
      <Icon name={tone ? "alert" : "info"} />
      <div>{children}</div>
    </div>
  );
}

export function Field({ label, children, wide }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <label className="field" style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name="layers" size={32} />
      <strong>{title}</strong>
      {children}
    </div>
  );
}
