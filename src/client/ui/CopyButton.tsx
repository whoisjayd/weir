import { useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import { useClipboard } from "./useClipboard";

interface CopyButtonProps {
  text: string | (() => string);
  /** Names what is copied, e.g. "cURL command". Used for the toast and the accessible name. */
  what: string;
  /** Visible label; omit for an icon-only button. */
  label?: string;
  small?: boolean;
  disabled?: boolean;
}

export function CopyButton({ text, what, label, small, disabled }: CopyButtonProps) {
  const copy = useClipboard();
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = async () => {
    const ok = await copy(typeof text === "function" ? text() : text, what);
    if (!ok) return;
    setDone(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(false), 1600);
  };

  const icon = done ? "check" : "copy";
  const name = `Copy ${what}`;
  if (!label) {
    return (
      <Button small={small} icon={icon} iconOnly={name} onClick={onClick} disabled={disabled} />
    );
  }
  return (
    <Button small={small} icon={icon} onClick={onClick} disabled={disabled}>
      {done ? "Copied" : label}
    </Button>
  );
}
