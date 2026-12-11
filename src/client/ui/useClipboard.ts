import { useCallback } from "react";
import { useToast } from "./Toast";

async function writeText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return legacyCopy(text);
  }
}

function legacyCopy(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } finally {
    area.remove();
  }
}

/** Copies text and tells the user, in a toast, what happened. Resolves true on success. */
export function useClipboard() {
  const { notify } = useToast();
  return useCallback(
    async (text: string, what: string) => {
      const ok = await writeText(text);
      if (ok) notify(`${what} copied`);
      else
        notify(
          `Could not copy ${what.toLowerCase()}. Select the text and copy it by hand.`,
          "danger",
        );
      return ok;
    },
    [notify],
  );
}
