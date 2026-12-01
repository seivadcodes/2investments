"use client";

import { useRef, useState, useCallback } from "react";

// .weba is just WebM audio (Opus). Browser AudioContext can decode it.
// We decode -> PCM -> lamejs -> MP3, all in browser, no upload, no server.
//
// NEW:
// 1. "Scan Downloads" lists latest non-MP3 audio files for 1-click selection.
//    Browsers CANNOT silently list ~/Downloads (security). So we use
//    File System Access API: window.showDirectoryPicker(). You pick Downloads
//    once, we read + filter + sort by lastModified desc. Chrome/Edge only.
//    Safari/Firefox fall back to normal file picker.
// 2. Auto-download MP3 immediately after conversion (no extra click).

declare global {
  interface Window {
    lamejs?: any;
    showDirectoryPicker?: (options?: any) => Promise<any>;
  }
}

function loadLame(): Promise<any> {
  if (window.lamejs) return Promise.resolve(window.lamejs);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js";
    s.onload = () => resolve(window.lamejs);
    s.onerror = () => reject(new Error("Failed to load MP3 encoder"));
    document.head.appendChild(s);
  });
}

function formatBytes(b: number) {
  if (b === 0) return "0 B";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}

function formatTime(sec: number) {
  if (!isFinite(sec)) return "--:--";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const AUDIO_EXTS = [".weba", ".webm", ".flac", ".wav", ".m4a", ".ogg", ".opus", ".aac", ".aif", ".aiff"];
const isConvertible = (name: string) => {
  const lower = name.toLowerCase();
  if (lower.endsWith(".mp3")) return false; // already MP3 -> skip
  return AUDIO_EXTS.some((ext) => lower.endsWith(ext));
};

type DownloadEntry = { file: File; name: string; size: number; modified: number };

export default function ConvertPage() {
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState<string>("");
  const [duration, setDuration] = useState<number>(0);
  const [bitrate, setBitrate] = useState<number>(192);
  const [status, setStatus] = useState<string>("");
  const [progress, setProgress] = useState<number>(0);
  const [mp3Url, setMp3Url] = useState<string>("");
  const [mp3Size, setMp3Size] = useState<number>(0);
  const [dragging, setDragging] = useState(false);
  const [downloads, setDownloads] = useState<DownloadEntry[]>([]);
  const [scanning, setScanning] = useState(false);
  const [autoDownload, setAutoDownload] = useState(true);
  const [autoConvert, setAutoConvert] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pickFile = useCallback((f: File | undefined) => {
    if (!f) return;
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    setFile(f);
    setMp3Url("");
    setMp3Size(0);
    setProgress(0);
    setStatus(`Loaded: ${f.name} (${formatBytes(f.size)}) - decoding...`);
    const url = URL.createObjectURL(f);
    setFileUrl(url);
    const audio = new Audio();
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      setDuration(audio.duration);
      setStatus(`Ready: ${f.name} - ${formatTime(audio.duration)} - pick bitrate and Convert`);
    };
    audio.onerror = () => {
      setStatus(`Loaded: ${f.name} - preview may not play, but conversion can still work`);
    };
    audio.src = url;
  }, [fileUrl]);

  // --- NEW: Scan Downloads folder ---
  const scanDownloads = async () => {
    if (!window.showDirectoryPicker) {
      setStatus("Your browser can't scan a folder automatically. Use 'Choose file' below - it opens in Downloads by default.");
      inputRef.current?.click();
      return;
    }
    try {
      setScanning(true);
      setStatus("Pick your Downloads folder once - we'll list the latest audio files...");
      const dirHandle = await window.showDirectoryPicker({ mode: "read" });
      const found: DownloadEntry[] = [];
      // @ts-ignore - async iterator on FileSystemDirectoryHandle
      for await (const entry of dirHandle.values()) {
        if (entry.kind !== "file") continue;
        if (!isConvertible(entry.name)) continue;
        try {
          const f: File = await entry.getFile();
          found.push({ file: f, name: f.name, size: f.size, modified: f.lastModified });
        } catch {}
      }
      found.sort((a, b) => b.modified - a.modified);
      const latest = found.slice(0, 12);
      setDownloads(latest);
      setStatus(
        latest.length
          ? `Found ${found.length} convertible audio file(s) - showing latest ${latest.length}. Tap one to load it.`
          : "No non-MP3 audio files found in that folder. Try another folder or drop a file."
      );
    } catch (e: any) {
      if (e?.name !== "AbortError") setStatus(`Could not scan folder: ${e.message || String(e)}`);
    } finally {
      setScanning(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    pickFile(f);
  };

  const convert = async (fileToConvert?: File) => {
    const src = fileToConvert || file;
    if (!src) {
      setStatus("Pick a file first");
      return;
    }
    try {
      setStatus("Loading MP3 encoder...");
      setProgress(5);
      const lamejs = await loadLame();
      setStatus("Decoding .weba / audio... (this reads the Opus inside WebM)");
      setProgress(15);
      const buf = await src.arrayBuffer();
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AC();
      let audioBuf: AudioBuffer;
      try {
        audioBuf = await ctx.decodeAudioData(buf.slice(0));
      } catch (err) {
        throw new Error("Browser could not decode this file. Try renaming .weba to .webm and retry, or use a WAV export.");
      }
      const sampleRate = audioBuf.sampleRate;
      const channels = audioBuf.numberOfChannels;
      setDuration(audioBuf.duration);
      setStatus(`Decoded: ${audioBuf.duration.toFixed(1)}s, ${sampleRate}Hz, ${channels}ch - encoding to MP3 ${bitrate}kbps...`);
      const left = audioBuf.getChannelData(0);
      const right = channels > 1 ? audioBuf.getChannelData(1) : left;
      const floatTo16 = (floatArr: Float32Array) => {
        const out = new Int16Array(floatArr.length);
        for (let i = 0; i < floatArr.length; i++) {
          let s = Math.max(-1, Math.min(1, floatArr[i]));
          out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        return out;
      };
      const left16 = floatTo16(left);
      const right16 = floatTo16(right);
      const encoder = new lamejs.Mp3Encoder(channels > 1 ? 2 : 1, sampleRate, bitrate);
      const blockSize = 1152;
      const mp3Chunks: Uint8Array[] = [];
      const totalBlocks = Math.ceil(left16.length / blockSize);
      for (let i = 0; i < totalBlocks; i++) {
        const l = left16.subarray(i * blockSize, (i + 1) * blockSize);
        const r = right16.subarray(i * blockSize, (i + 1) * blockSize);
        let data: Uint8Array;
        if (channels > 1) data = encoder.encodeBuffer(l, r);
        else data = encoder.encodeBuffer(l);
        if (data.length > 0) mp3Chunks.push(new Uint8Array(data));
        if (i % 50 === 0) {
          setProgress(15 + Math.floor((i / totalBlocks) * 80));
          await new Promise((res) => setTimeout(res, 0));
        }
      }
      const flush = encoder.flush();
      if (flush.length > 0) mp3Chunks.push(new Uint8Array(flush));
      const blob = new Blob(mp3Chunks as BlobPart[], { type: "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      setMp3Url(url);
      setMp3Size(blob.size);
      setProgress(100);
      const outName = src.name.replace(/\.[^.]+$/, "") + ".mp3";
      setStatus(`Done! MP3 ready - ${formatBytes(blob.size)} - ${formatTime(audioBuf.duration)}`);
      ctx.close();

      // --- NEW: Auto-download ---
      if (autoDownload) {
        const a = document.createElement("a");
        a.href = url;
        a.download = outName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setStatus(`Done! MP3 auto-downloaded - ${outName} (${formatBytes(blob.size)})`);
      }
    } catch (e: any) {
      console.error(e);
      setStatus(`Failed: ${e.message || String(e)}`);
      setProgress(0);
    }
  };

  // Auto-convert when picking from Downloads list, if toggle is on
  const pickFromDownloads = (entry: DownloadEntry) => {
    pickFile(entry.file);
    if (autoConvert) {
      // wait a tick so state updates, then convert with the File directly
      setTimeout(() => convert(entry.file), 100);
    }
  };

  const mp3Name = file ? file.name.replace(/\.[^.]+$/, "") + ".mp3" : "song.mp3";

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: 20, fontFamily: "system-ui" }}>
      <h1 style={{ fontSize: 28, marginBottom: 4 }}>Convert to MP3</h1>
      <p style={{ color: "#666", marginTop: 0 }}>
        .weba / .webm / .flac / .wav / .m4a → MP3. In your browser, no upload, free.
      </p>

      {/* NEW: Downloads quick-pick */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <button onClick={scanDownloads} disabled={scanning} style={{ padding: "10px 16px", borderRadius: 8, border: "none", background: "#000", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
          {scanning ? "Scanning..." : "📁 Scan Downloads - show latest audio"}
        </button>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={autoDownload} onChange={(e) => setAutoDownload(e.target.checked)} /> Auto-download MP3
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={autoConvert} onChange={(e) => setAutoConvert(e.target.checked)} /> Auto-convert on tap
        </label>
      </div>

      {downloads.length > 0 && (
        <div style={{ marginBottom: 16, background: "#f6f6f6", padding: 12, borderRadius: 10 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Latest in Downloads (non-MP3 only):</div>
          {downloads.map((d) => (
            <button key={d.name + d.modified} onClick={() => pickFromDownloads(d)} style={{ display: "flex", justifyContent: "space-between", width: "100%", textAlign: "left", padding: "10px 10px", marginBottom: 6, borderRadius: 8, border: file?.name === d.name ? "2px solid #000" : "1px solid #ddd", background: "#fff", cursor: "pointer" }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingRight: 8 }}>🎵 {d.name}</span>
              <span style={{ color: "#666", fontSize: 12, whiteSpace: "nowrap" }}>{formatBytes(d.size)} • {new Date(d.modified).toLocaleString()}</span>
            </button>
          ))}
          <div style={{ fontSize: 12, color: "#666" }}>MP3s are hidden - they don&apos;t need converting. Tap to load, then Convert (or turn on Auto-convert).</div>
        </div>
      )}

      <div onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop} onClick={() => inputRef.current?.click()} style={{ border: `2px dashed ${dragging ? "#000" : "#ccc"}`, borderRadius: 12, padding: 32, textAlign: "center", cursor: "pointer", background: dragging ? "#f0f0f0" : "#fafafa" }}>
        <div style={{ fontSize: 32 }}>🎵</div>
        <div style={{ fontWeight: 600, marginTop: 8 }}>{file ? file.name : "Drop .weba file here or click to choose"}</div>
        <div style={{ color: "#666", fontSize: 13, marginTop: 4 }}>Your Studio records as .weba — drop that file here</div>
        <input ref={inputRef} type="file" accept=".weba,.webm,.flac,.wav,.m4a,.mp3,.ogg,audio/*" style={{ display: "none" }} onChange={(e) => pickFile(e.target.files?.[0])} />
      </div>

      {file && (
        <div style={{ marginTop: 16, background: "#f6f6f6", padding: 14, borderRadius: 10 }}>
          <div><b>File:</b> {file.name} — {formatBytes(file.size)}</div>
          <div><b>Duration:</b> {formatTime(duration)}</div>
          {fileUrl && <audio controls src={fileUrl} style={{ width: "100%", marginTop: 10 }} />}
        </div>
      )}

      <div style={{ marginTop: 16, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ fontWeight: 600 }}>Bitrate:</label>
        {[128, 192, 320].map((b) => (
          <button key={b} onClick={() => setBitrate(b)} style={{ padding: "8px 16px", borderRadius: 20, border: "1px solid #ccc", background: bitrate === b ? "#000" : "#fff", color: bitrate === b ? "#fff" : "#000", cursor: "pointer" }}>{b} kbps</button>
        ))}
        <button onClick={() => convert()} disabled={!file} style={{ padding: "10px 22px", borderRadius: 8, border: "none", background: file ? "#000" : "#ccc", color: "#fff", fontWeight: 700, cursor: file ? "pointer" : "not-allowed", marginLeft: "auto" }}>Convert to MP3</button>
      </div>

      {(status || progress > 0) && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 14, marginBottom: 6 }}>{status}</div>
          <div style={{ height: 8, background: "#eee", borderRadius: 4, overflow: "hidden" }}><div style={{ width: `${progress}%`, height: "100%", background: "#000", transition: "width .2s" }} /></div>
          <div style={{ fontSize: 12, color: "#666", marginTop: 4 }}>{progress}%</div>
        </div>
      )}

      {mp3Url && (
        <div style={{ marginTop: 20, background: "#eaffea", padding: 16, borderRadius: 10 }}>
          <div style={{ fontWeight: 700 }}>✅ MP3 ready — {mp3Name} ({formatBytes(mp3Size)}) {autoDownload ? "(auto-downloaded)" : ""}</div>
          <audio controls src={mp3Url} style={{ width: "100%", marginTop: 10 }} />
          <a href={mp3Url} download={mp3Name} style={{ display: "inline-block", marginTop: 12, padding: "10px 20px", background: "#000", color: "#fff", borderRadius: 8, textDecoration: "none", fontWeight: 700 }}>Download MP3 again</a>
          <div style={{ fontSize: 12, color: "#666", marginTop: 8 }}>Works on WhatsApp, TikTok, YouTube, anywhere. No watermark.</div>
        </div>
      )}

      <div style={{ marginTop: 24, fontSize: 13, color: "#666", lineHeight: 1.6 }}>
        <b>Why .weba?</b> Your Studio recorder saves as .weba (WebM + Opus). It&apos;s small but WhatsApp / TikTok don&apos;t like it. This converts it to MP3 which plays everywhere.
        <br />If a .weba won&apos;t decode, rename it to .webm and try again — same file, different name.
        <br /><b>Note:</b> Browsers can&apos;t silently read Downloads for security, so Scan asks you to pick the Downloads folder once. Works in Chrome / Edge on desktop. On mobile / Safari, use the normal picker.
      </div>
    </div>
  );
}