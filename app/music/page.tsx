"use client";

import { useEffect, useRef, useState } from "react";

type Job = {
  id: string;
  title: string;
  lyrics: string;
  style: string;
  seed: number;
  duration: string;
  status: "queued" | "uploading" | "converting" | "transcribing" | "generating" | "done" | "failed" | "awaiting_approval" | "queued_generate";
  audio_url?: string | null;
  result_url?: string | null;
  melody_abc?: string | null;
  transcribed_lyrics?: string | null;
  final_lyrics_for_approval?: string | null;
  approved_lyrics?: string | null;
  error?: string | null;
  created_at: string;
};

const STYLES = [
  { label: "Romantic Afro-pop", value: "Romantic Afro-pop, soft male vocal, gentle guitar, warm, sweet, slow, intimate" },
  { label: "Sad Love Afro-pop", value: "Sad love song, slow emotional Afro-pop, soft male vocal, gentle piano, warm bass, slow drums, heartbreak, intimate" },
  { label: "Catchy Afro-pop", value: "Catchy Afro-pop, playful, repetitive hook, soft male vocal, bouncy beat, singalong" },
  { label: "Violent Metal", value: "Violent aggressive heavy metal, screaming harsh male vocals, distorted guitars, double bass blast beats, angry, chaotic" },
  { label: "Gospel", value: "Uplifting gospel, warm choir, soulful male vocal, piano, organ, joyful" },
  { label: "Amapiano", value: "Amapiano, log drum, shaker, smooth male vocal, groovy, South African" },
];

const STEP_LABEL: Record<string, string> = {
  queued: "Queued - waiting for GPU worker",
  uploading: "Uploading recording",
  converting: "Converting with FFmpeg to WAV",
  transcribing: "【entity-Whisper¦canonical_name=Whisper】 + SheetSage2 - listening to your words + melody",
  awaiting_approval: "Waiting for you to approve lyrics",
  queued_generate: "Approved - waiting for YuE2 to generate",
  generating: "YuE2 generating (your melody + approved lyrics)",
  done: "Done",
  failed: "Failed",
};

export default function StudioPage() {
  const [title, setTitle] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [style, setStyle] = useState(STYLES[0].value);
  const [seed, setSeed] = useState(222);
  const [duration, setDuration] = useState("30s");
  const [tab, setTab] = useState<"record" | "upload">("record");

  const [isRecording, setIsRecording] = useState(false);
  const [recTime, setRecTime] = useState(0);
  const [recBlob, setRecBlob] = useState<Blob | null>(null);
  const [recUrl, setRecUrl] = useState("");
  const [recFormat, setRecFormat] = useState("");
  const [recError, setRecError] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadUrl, setUploadUrl] = useState("");
  const [reusingFrom, setReusingFrom] = useState<string | null>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approveText, setApproveText] = useState("");
  const [pageError, setPageError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetchJobs();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Default title = Song 1, Song 2, etc. based on how many songs you already have
  useEffect(() => {
    if (!title) {
      setTitle(`Song ${jobs.length + 1}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs.length]);

  async function fetchJobs() {
    try {
      const res = await fetch("/api/generate", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setJobs(data.jobs || []);
    } catch {}
  }

  async function fetchOne(id: string) {
    const r = await fetch(`/api/generate?id=${id}`, { cache: "no-store" });
    if (!r.ok) return null;
    const d = await r.json();
    return d.job as Job;
  }

  // DELETE - removes job + stops it piling up
  async function deleteJob(id: string, jobTitle: string) {
    if (!confirm(`Delete "${jobTitle}"? This cannot be undone.`)) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/generate?id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Delete failed");
      }
      setJobs(prev => prev.filter(j => j.id !== id));
      if (activeJobId === id) setActiveJobId(null);
    } catch (e: any) {
      setPageError(e.message);
    } finally {
      setDeletingId(null);
    }
  }

  function pickMime() {
    const candidates = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"];
    for (const c of candidates) {
      try { if (window.MediaRecorder?.isTypeSupported?.(c)) return c; } catch {}
    }
    return "";
  }

  async function startRecording() {
    setRecError("");
    setReusingFrom(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickMime();
      setRecFormat(mime || "browser default");
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      mediaRecorderRef.current = rec;
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mime || "audio/webm" });
        setRecBlob(blob);
        setRecUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach(t => t.stop());
      };
      rec.start(250);
      setIsRecording(true);
      setRecTime(0);
      timerRef.current = setInterval(() => setRecTime(s => s + 1), 1000);
    } catch (err: any) {
      setRecError("Mic blocked. Allow microphone and use HTTPS. " + (err?.message || ""));
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
    setIsRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
  }

  function handleUpload(f: File | undefined) {
    if (!f) return;
    setUploadFile(f);
    setUploadUrl(URL.createObjectURL(f));
    setReusingFrom(null);
  }

  async function reuseJob(j: Job) {
    setTitle(`${j.title} (copy)`);
    setLyrics(j.approved_lyrics || j.lyrics || j.transcribed_lyrics || "");
    setStyle(j.style || STYLES[0].value);
    setSeed(j.seed || 222);
    setDuration(j.duration || "30s");
    setTab("upload");
    setReusingFrom(j.id);
    setPageError("");
    if (j.audio_url) {
      try {
        const res = await fetch(j.audio_url);
        const blob = await res.blob();
        const file = new File([blob], "reused-recording.webm", { type: blob.type || "audio/webm" });
        setUploadFile(file);
        setUploadUrl(j.audio_url);
      } catch {
        setPageError("Could not load old recording - please re-record or re-upload.");
      }
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function reuseLyricsOnly(j: Job) {
    setTitle(`${j.title} (copy)`);
    setLyrics(j.approved_lyrics || j.lyrics || j.transcribed_lyrics || "");
    setStyle(j.style || STYLES[0].value);
    setSeed(j.seed || 222);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const hasAudio = tab === "record" ? !!recBlob : !!uploadFile;
  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  function startPolling(jobId: string) {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      const updated = await fetchOne(jobId);
      if (!updated) return;
      setJobs(prev => prev.map(j => j.id === updated.id ? updated : j));
      if (updated.status === "awaiting_approval") {
        setApproveText(updated.final_lyrics_for_approval || updated.transcribed_lyrics || updated.lyrics || "");
        if (pollRef.current) clearInterval(pollRef.current);
      }
      if (updated.status === "done" || updated.status === "failed") {
        if (pollRef.current) clearInterval(pollRef.current);
      }
    }, 4000);
  }

  async function generate() {
    if (!hasAudio) return;
    setPageError("");
    setSending(true);
    try {
      const finalTitle = (title || "").trim() || `Song ${jobs.length + 1}`;
      const form = new FormData();
      const file = tab === "record" ? new File([recBlob!], "my_hum.webm", { type: recBlob!.type }) : uploadFile!;
      form.append("audio", file);
      form.append("title", finalTitle);
      form.append("lyrics", lyrics || "");
      form.append("style", style);
      form.append("seed", String(seed));
      form.append("duration", duration);
      if (reusingFrom) form.append("reuse_from", reusingFrom);
      const res = await fetch("/api/generate", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create job");
      const job: Job = data.job;
      setActiveJobId(job.id);
      // Next song defaults to next number
      setTitle(`Song ${jobs.length + 2}`);
      await fetchJobs();
      startPolling(job.id);
    } catch (e: any) {
      setPageError(e.message || "Could not start job");
    } finally {
      setSending(false);
    }
  }

  async function approve() {
    if (!activeJob) return;
    setApproving(true);
    setPageError("");
    try {
      const res = await fetch(`/api/generate?id=${activeJob.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved_lyrics: approveText, status: "queued_generate" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Approve failed");
      setJobs(prev => prev.map(j => j.id === activeJob.id ? data.job : j));
      startPolling(activeJob.id);
    } catch (e: any) {
      setPageError(e.message);
    } finally {
      setApproving(false);
    }
  }

  const activeJob = jobs.find(j => j.id === activeJobId) || jobs[0];

  useEffect(() => {
    if (activeJob?.status === "awaiting_approval") {
      setApproveText(activeJob.final_lyrics_for_approval || activeJob.transcribed_lyrics || activeJob.lyrics || "");
    }
  }, [activeJob?.id, activeJob?.status]);

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: 16, fontFamily: "system-ui", background: "#11100e", color: "#f5efe6", minHeight: "100vh" }}>
      <header><h1 style={{ fontSize: 28, margin: 0 }}>SONG STUDIO</h1><p style={{ opacity: 0.75 }}>Sing it. Approve it. Generate it. No credits, no download limits.</p></header>

      <section style={{ background: "#1f1b17", borderRadius: 16, padding: 16, marginBottom: 16, marginTop: 12 }}>
        <h2 style={{ margin: "0 0 10px" }}>New Song</h2>
        <label style={{ fontSize: 13, opacity: 0.8 }}>Song Title</label>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Song 1" style={{ width: "100%", marginTop: 6, marginBottom: 12, padding: 12, borderRadius: 10, border: "1px solid #333", background: "#14110e", color: "#fff", fontSize: 16, fontWeight: 700 }} />
        <label style={{ fontSize: 13, opacity: 0.8 }}>Lyrics — OPTIONAL. Leave empty if you sing with real words, Whisper will hear them and bring them back for approval.</label>
        <textarea value={lyrics} onChange={e => setLyrics(e.target.value)} rows={5} placeholder="Leave empty to let Whisper hear your sung lyrics... or type them here" style={{ width: "100%", marginTop: 6, padding: 12, borderRadius: 10, border: "1px solid #333", background: "#14110e", color: "#fff", fontSize: 15 }} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          {STYLES.map(s => <button key={s.label} onClick={() => setStyle(s.value)} style={{ padding: "8px 12px", borderRadius: 999, border: style === s.value ? "2px solid #e8b25a" : "1px solid #444", background: style === s.value ? "#e8b25a" : "#26211c", color: style === s.value ? "#111" : "#fff", cursor: "pointer" }}>{s.label}</button>)}
        </div>
        <input value={style} onChange={e => setStyle(e.target.value)} style={{ width: "100%", marginTop: 12, padding: 10, borderRadius: 10, background: "#14110e", color: "#fff", border: "1px solid #333" }} />
        <div style={{ display: "flex", gap: 12, marginTop: 12, flexWrap: "wrap" }}>
          <label>Seed <input type="number" value={seed} onChange={e => setSeed(Number(e.target.value))} style={{ width: 90, marginLeft: 6, padding: 8, borderRadius: 8, background: "#14110e", color: "#fff", border: "1px solid #333" }} /></label>
          <label>Duration <select value={duration} onChange={e => setDuration(e.target.value)} style={{ marginLeft: 6, padding: 8, borderRadius: 8, background: "#14110e", color: "#fff", border: "1px solid #333" }}><option value="30s">30s Test</option><option value="2min">2-min Full</option></select></label>
        </div>
        {reusingFrom && <p style={{ fontSize: 12, color: "#e8b25a", marginTop: 10 }}>♻️ Reusing recording from an old song — you can Generate without re-recording.</p>}
      </section>

      <section style={{ background: "#1f1b17", borderRadius: 16, padding: 16, marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setTab("record")} style={{ flex: 1, padding: 10, borderRadius: 10, background: tab === "record" ? "#e8b25a" : "#26211c", color: tab === "record" ? "#111" : "#fff", fontWeight: 700 }}>● Record</button>
          <button onClick={() => setTab("upload")} style={{ flex: 1, padding: 10, borderRadius: 10, background: tab === "upload" ? "#e8b25a" : "#26211c", color: tab === "upload" ? "#111" : "#fff", fontWeight: 700 }}>Upload</button>
        </div>
        {tab === "record" ? (
          <div style={{ textAlign: "center", marginTop: 16 }}>
            <p style={{ fontSize: 13, opacity: 0.8 }}>Sing with real words for 20-30 sec for 2min songs, 10-15 sec for 30s. Quiet room. Your voice gives melody + lyrics.</p>
            {!isRecording ? <button onClick={startRecording} style={{ width: 110, height: 110, borderRadius: "50%", background: "#e5484d", color: "#fff", fontSize: 16, fontWeight: 800, border: "4px solid #fff3", cursor: "pointer" }}>●<br />Record</button> : <>
              <div style={{ fontSize: 28, fontWeight: 800 }}>{fmtTime(recTime)} — Recording...</div>
              <button onClick={stopRecording} style={{ padding: "12px 20px", borderRadius: 10, background: "#fff", color: "#111", fontWeight: 800, marginTop: 12 }}>■ Stop</button>
            </>}
            {recError && <p style={{ color: "#ff8a8a", fontSize: 13 }}>{recError}</p>}
            {recUrl && <div style={{ marginTop: 14, textAlign: "left", background: "#14110e", padding: 12, borderRadius: 10 }}><div style={{ fontSize: 13 }}>✅ Recording ready — {recFormat} • {recBlob ? (recBlob.size / 1024).toFixed(0) + " KB" : ""}</div><audio controls src={recUrl} style={{ width: "100%", marginTop: 8 }} /><button onClick={() => { setRecBlob(null); setRecUrl(""); }} style={{ marginTop: 8, padding: "8px 12px", borderRadius: 8, background: "#26211c", color: "#fff" }}>Re-record</button></div>}
          </div>
        ) : (
          <div style={{ marginTop: 16 }}>
            <label style={{ display: "block", border: "2px dashed #555", borderRadius: 12, padding: 20, textAlign: "center", cursor: "pointer" }}>Drop MP3 / M4A / WAV here or click to upload<input type="file" accept=".mp3,.m4a,.wav,.webm,.mp4,.ogg,audio/*" style={{ display: "none" }} onChange={e => handleUpload(e.target.files?.[0])} /></label>
            {uploadFile && <div style={{ marginTop: 12, background: "#14110e", padding: 12, borderRadius: 10 }}><div style={{ fontSize: 13 }}>✅ {uploadFile.name} — {(uploadFile.size / 1024).toFixed(0)} KB</div><audio controls src={uploadUrl} style={{ width: "100%", marginTop: 8 }} /></div>}
          </div>
        )}
      </section>

      <section style={{ background: "#1f1b17", borderRadius: 16, padding: 16, marginBottom: 16 }}>
        <button onClick={generate} disabled={sending || !hasAudio} style={{ width: "100%", padding: 16, borderRadius: 12, background: sending || !hasAudio ? "#444" : "#e8b25a", color: "#111", fontWeight: 800, fontSize: 16, cursor: sending || !hasAudio ? "not-allowed" : "pointer" }}>{sending ? "Sending..." : hasAudio ? `Generate "${(title || "").trim() || `Song ${jobs.length + 1}`}"` : "Record or Upload First"}</button>
        {pageError && <p style={{ color: "#ff8a8a" }}>{pageError}</p>}
        {activeJob && (
          <div style={{ marginTop: 14, background: "#0e0c0a", borderRadius: 10, padding: 12 }}>
            <div style={{ fontSize: 13 }}><strong>{activeJob.title}</strong> — {STEP_LABEL[activeJob.status] || activeJob.status}</div>
            {activeJob.error && <div style={{ color: "#ff8a8a", fontSize: 13, marginTop: 6 }}>{activeJob.error}</div>}
            {activeJob.status === "awaiting_approval" && (
              <div style={{ marginTop: 12, background: "#1f1b17", borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>We heard you sing:</div>
                <div style={{ fontSize: 13, opacity: 0.85, marginTop: 6, whiteSpace: "pre-wrap", background: "#14110e", padding: 10, borderRadius: 8 }}>
                  {activeJob.transcribed_lyrics || "(Whisper heard no clear words - humming only)"}
                </div>
                <div style={{ fontSize: 12, opacity: 0.7, marginTop: 8 }}>Your typed lyrics: {activeJob.lyrics.slice(0, 200) || "(none - left empty)"}</div>
                <label style={{ fontSize: 13, display: "block", marginTop: 12, fontWeight: 700 }}>Approve / Edit lyrics for final song:</label>
                <textarea value={approveText} onChange={e => setApproveText(e.target.value)} rows={6} style={{ width: "100%", marginTop: 6, padding: 12, borderRadius: 10, background: "#14110e", color: "#fff", border: "1px solid #333", fontSize: 14 }} />
                <button onClick={approve} disabled={approving} style={{ width: "100%", padding: 14, borderRadius: 10, background: approving ? "#444" : "#e8b25a", color: "#111", fontWeight: 800, marginTop: 10, cursor: approving ? "not-allowed" : "pointer" }}>{approving ? "Approving..." : "✅ Approve & Generate Song"}</button>
              </div>
            )}
            {activeJob.melody_abc && <details style={{ marginTop: 8 }}><summary style={{ fontSize: 13, cursor: "pointer" }}>View melody.abc (from your hum)</summary><pre style={{ whiteSpace: "pre-wrap", fontSize: 12, opacity: 0.85 }}>{activeJob.melody_abc.slice(0, 2000)}</pre></details>}
            {activeJob.result_url && <div style={{ marginTop: 10 }}><audio controls src={activeJob.result_url} style={{ width: "100%" }} /><a href={activeJob.result_url} download style={{ display: "inline-block", marginTop: 8, padding: "10px 14px", borderRadius: 8, background: "#e8b25a", color: "#111", fontWeight: 700, textDecoration: "none" }}>Download Song</a></div>}
          </div>
        )}
      </section>

      <section style={{ background: "#1f1b17", borderRadius: 16, padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><h2 style={{ margin: 0 }}>My Songs</h2><button onClick={fetchJobs} style={{ padding: "6px 10px", borderRadius: 8, background: "#26211c", color: "#fff" }}>Refresh</button></div>
        {jobs.length === 0 && <p style={{ opacity: 0.7, fontSize: 13 }}>No songs yet. Record your first hook above.</p>}
        {jobs.map(j => (
          <div key={j.id} style={{ background: "#14110e", borderRadius: 12, padding: 12, marginTop: 10, border: j.status === "failed" ? "1px solid #e5484d55" : "1px solid transparent" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong>{j.title}</strong><span style={{ fontSize: 12, opacity: 0.7, whiteSpace: "nowrap" }}>{j.status} • seed {j.seed}</span></div>
            <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>{j.style.slice(0, 70)}...</div>
            {j.transcribed_lyrics && <div style={{ fontSize: 12, opacity: 0.8, marginTop: 4 }}>Heard: {j.transcribed_lyrics.slice(0, 120)}</div>}
            <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>Lyrics: {(j.approved_lyrics || j.lyrics || "").slice(0, 100) || "(empty - Whisper)"}</div>
            {j.error && <div style={{ fontSize: 12, color: "#ff8a8a", marginTop: 4 }}>{j.error.slice(0, 200)}</div>}
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {j.audio_url && <audio controls src={j.audio_url} style={{ flex: 1, height: 36, minWidth: 180 }} />}
              {j.result_url && <a href={j.result_url} download style={{ padding: "8px 12px", borderRadius: 8, background: "#e8b25a", color: "#111", fontWeight: 700, textDecoration: "none" }}>Download Song</a>}
              <button onClick={() => setActiveJobId(j.id)} style={{ padding: "8px 12px", borderRadius: 8, background: "#26211c", color: "#fff" }}>View</button>
              <button onClick={() => reuseJob(j)} style={{ padding: "8px 12px", borderRadius: 8, background: "#e8b25a", color: "#111", fontWeight: 700 }}>♻️ Reuse This Song + Recording</button>
              <button onClick={() => reuseLyricsOnly(j)} style={{ padding: "8px 12px", borderRadius: 8, background: "#26211c", color: "#fff" }}>Use Lyrics Only</button>
              <button onClick={() => deleteJob(j.id, j.title)} disabled={deletingId === j.id} style={{ padding: "8px 12px", borderRadius: 8, background: "#e5484d", color: "#fff", fontWeight: 700 }}>{deletingId === j.id ? "Deleting..." : "🗑️ Delete"}</button>
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}