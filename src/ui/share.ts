/**
 * Saving exports (Spec 21 v1.2, MOB-16): through the share sheet with a file where the browser
 * offers it and the pointer is coarse (phones and tablets, where a download is hard to find),
 * else a normal download. One Blob is made first, so the bytes are the same either way.
 */

/** The parts of `navigator` used (injected in tests). */
export interface ShareNav {
  canShare?: (data: { files?: File[] }) => boolean;
  share?: (data: { files?: File[]; title?: string }) => Promise<void>;
}

export interface ExportOpts {
  nav?: ShareNav;
  download?: (name: string, blob: Blob) => void;
  /** Use the share sheet where available (default: a coarse pointer). */
  preferShare?: boolean;
}

/** Save through a download link. */
export function downloadBlob(name: string, blob: Blob): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Save `data` as a file named `name` (MOB-16). Resolves once shared, downloaded or cancelled. */
export async function exportFile(name: string, data: string | Blob, type: string, opts: ExportOpts = {}): Promise<void> {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const nav = opts.nav ?? (navigator as ShareNav);
  const download = opts.download ?? downloadBlob;
  const preferShare = opts.preferShare ?? matchMedia("(pointer: coarse)").matches;
  if (preferShare && nav.share && nav.canShare) {
    const file = new File([blob], name, { type: blob.type || type });
    if (nav.canShare({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: name });
        return;
      } catch (e) {
        // the user closed the sheet: nothing to do; anything else: fall back to a download
        if ((e as { name?: string })?.name === "AbortError") return;
      }
    }
  }
  download(name, blob);
}
