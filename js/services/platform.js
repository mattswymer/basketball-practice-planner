import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

function isAndroidWebView() {
  return typeof window !== "undefined" &&
    window.location.hostname === "localhost" &&
    /Android/i.test(navigator.userAgent) &&
    /; wv\)/i.test(navigator.userAgent);
}

export const isNativeApp = () =>
  Capacitor.getPlatform() !== "web" ||
  isAndroidWebView() ||
  (Capacitor.isPluginAvailable("App") &&
   Capacitor.isPluginAvailable("Filesystem") &&
   Capacitor.isPluginAvailable("Share"));

function downloadInBrowser(fileName, data, mimeType, base64 = false) {
  let content = data;
  if (base64) {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) {
      bytes[index] = binary.charCodeAt(index);
    }
    content = bytes;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function saveOrShareFile({
  fileName,
  data,
  mimeType,
  title,
  text,
  base64 = false
}) {
  if (!fileName || typeof data !== "string") {
    throw new Error("The file could not be prepared for export.");
  }

  if (!isNativeApp()) {
    let content = data;
    if (base64) {
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      content = bytes;
    }
    const file = new File([content], fileName, { type: mimeType });
    if (navigator.canShare?.({ files: [file] }) && navigator.share) {
      await navigator.share({ files: [file], title: title || fileName, text: text || "" });
      return { method: "share", platform: "web-share" };
    }
    downloadInBrowser(fileName, data, mimeType, base64);
    return { method: "download", platform: Capacitor.getPlatform() };
  }

  if (!Capacitor.isPluginAvailable("Filesystem") || !Capacitor.isPluginAvailable("Share")) {
    throw new Error("Android file sharing isn't available in this build. Reinstall the latest app build.");
  }

  const saved = await Filesystem.writeFile({
    path: fileName,
    data,
    directory: Directory.Cache,
    recursive: true,
    ...(base64 ? {} : { encoding: Encoding.UTF8 })
  });

  const uri = saved.uri || (await Filesystem.getUri({
    directory: Directory.Cache,
    path: fileName
  })).uri;

  if (!uri) throw new Error("Android saved the export but did not return a shareable file.");

  const stat = await Filesystem.stat({
    path: fileName,
    directory: Directory.Cache
  });
  if (!stat.size) throw new Error("The exported file is empty.");

  await Share.share({
    title: title || fileName,
    text: text || "",
    url: uri,
    dialogTitle: title || "Share file"
  });

  return { method: "share", uri, size: stat.size, platform: Capacitor.getPlatform() };
}
