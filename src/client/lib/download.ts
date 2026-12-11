/** Saves the exact bytes as a file. Revokes the object URL right after the click. */
export function downloadBytes(bytes: Uint8Array, filename: string, type: string | null): void {
  const blob = new Blob([bytes as BlobPart], { type: type || "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
