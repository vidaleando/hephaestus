import { supabase } from "./supabase";
import { installed } from "./useBackButton";

/** A problem saving the file that the user can act on; `message` is written for them. */
export class SaveFileError extends Error {}

/** Firefox for Android can't save files made on the page (it opens about:blank) or share them. */
const isFirefoxAndroid = () => /android/i.test(navigator.userAgent) && /firefox/i.test(navigator.userAgent);

/**
 * Hand a generated file to the user. On phones this opens the share sheet (so iOS can
 * "Save to Files"); on Firefox for Android it downloads from a short-lived link to a copy in
 * the user's private storage, except in the installed app, which can't download anything: a PDF
 * opens in Firefox's viewer there instead. Elsewhere it downloads directly. Resolves false if the
 * user cancelled.
 */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  const file = new File([blob], name, { type: blob.type });
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (err) {
      if ((err as DOMException).name === "AbortError") return false;
      // Sharing failed for another reason; fall through to a plain download
    }
  }
  if (isFirefoxAndroid() && supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      if (!installed) {
        click(await uploadedLink(data.session.user.id, blob, name, true));
        return true;
      }
      if (blob.type !== "application/pdf") {
        throw new SaveFileError("Firefox can't download files in the installed app. Use ⋮ → Open in Firefox, then download.");
      }
      // Leaves the app for the viewer; back returns to it
      location.assign(await uploadedLink(data.session.user.id, blob, name, false));
      return true;
    }
  }
  const url = URL.createObjectURL(blob);
  click(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

function click(href: string, download?: string) {
  const a = document.createElement("a");
  a.href = href;
  if (download) a.download = download;
  document.body.append(a);
  a.click();
  a.remove();
}

/** Upload to the user's folder and return a signed link to it: one that downloads it as `name`,
 *  or one that opens it in the browser. */
async function uploadedLink(userId: string, blob: Blob, name: string, download: boolean): Promise<string> {
  if (!supabase) throw new Error("No backend");
  if (!navigator.onLine) throw new SaveFileError("Connect to the internet to download files in Firefox.");
  const bucket = supabase.storage.from("exports");
  const path = `${userId}/${name}`;
  const { error } = await bucket.upload(path, blob, { upsert: true, contentType: blob.type });
  if (error) throw new SaveFileError(`Couldn't upload the file for download (${error.message}).`);
  const { data, error: signErr } = await bucket.createSignedUrl(path, 120, download ? { download: name } : undefined);
  if (signErr) throw new SaveFileError(`Couldn't get a download link (${signErr.message}).`);
  // Only needed for the download itself
  setTimeout(() => void bucket.remove([path]), 5 * 60_000);
  // Served from the app's own address (vercel.json passes /exports/ to storage): an installed
  // Firefox web app opens other sites' links in a separate view that shows about:blank
  if (!import.meta.env.PROD) return data.signedUrl;
  const signed = new URL(data.signedUrl);
  return location.origin + signed.pathname.replace(/^\/storage\/v1\/object\/sign\/exports\//, "/exports/") + signed.search;
}
