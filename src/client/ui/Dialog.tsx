import { type ReactNode, useEffect, useId, useRef } from "react";
import { Button } from "./Button";

interface DialogProps {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  /** "drawer" slides in from the right and fills the height. */
  variant?: "dialog" | "drawer";
  wide?: boolean;
}

/**
 * Native modal dialog: the browser provides the focus trap, Esc to close, inert background and
 * focus restore to the opener. Children mount only while open so forms reset on close.
 */
export function Dialog({ open, onClose, title, children, variant = "dialog", wide }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  const classes = ["dialog", variant === "drawer" ? "drawer" : "", wide ? "dialog-wide" : ""];
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click is a pointer shortcut; Esc closes natively
    <dialog
      ref={ref}
      className={classes.filter(Boolean).join(" ")}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open &&
        (variant === "drawer" ? (
          <>
            <div className="drawer-head">
              <h2 id={titleId}>{title}</h2>
              <Button variant="quiet" icon="close" iconOnly="Close" onClick={onClose} />
            </div>
            <div className="drawer-body">{children}</div>
          </>
        ) : (
          <div className="dialog-inner">
            <h2 id={titleId}>{title}</h2>
            {children}
          </div>
        ))}
    </dialog>
  );
}
