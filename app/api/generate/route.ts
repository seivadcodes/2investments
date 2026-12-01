// app/api/generate/route.ts
// Song Studio API - Next.js App Router
// POST: create job (audio + title + lyrics + style + seed + duration)
// GET: list jobs OR get one job by ?id=
// PATCH: approve lyrics -> queued_generate
// DELETE: delete job + its audio files

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

function getSupabase() {
  return createClient(supabaseUrl, serviceKey);
}

// ---------- CREATE JOB ----------
export async function POST(req: NextRequest) {
  try {
    const supabase = getSupabase();
    const form = await req.formData();
    const audio = form.get("audio") as File | null;
    // Title from Studio - defaults to Song 1, Song 2, etc. from page.tsx
    const titleFromForm = ((form.get("title") as string) || "").trim();
    const lyrics = ((form.get("lyrics") as string) || "").trim();
    const style = (form.get("style") as string) || "";
    const seed = Number(form.get("seed") || 222);
    const duration = (form.get("duration") as string) || "30s";
    const reuse_from = (form.get("reuse_from") as string) || null;

    if (!audio) return NextResponse.json({ error: "No audio file" }, { status: 400 });
    // Lyrics OPTIONAL - empty allowed, Whisper fills it

    const title =
      titleFromForm ||
      lyrics.split("\n").find((l) => l.trim() && !l.startsWith("["))?.slice(0, 80) ||
      "Untitled";

    const { data: job, error: jobErr } = await supabase
      .from("song_jobs")
      .insert({ title, lyrics, style, seed, duration, status: "uploading" })
      .select()
      .single();
    if (jobErr) throw jobErr;

    const ext = audio.name.split(".").pop() || "webm";
    const audioPath = `hums/${job.id}.${ext}`;
    const buf = Buffer.from(await audio.arrayBuffer());
    const { error: upErr } = await supabase.storage.from("song-audio").upload(audioPath, buf, {
      contentType: audio.type || "audio/webm",
      upsert: true,
    });
    if (upErr) throw upErr;

    const { data: pub } = supabase.storage.from("song-audio").getPublicUrl(audioPath);

    const { data: updated, error: updErr } = await supabase
      .from("song_jobs")
      .update({
        audio_url: pub.publicUrl,
        audio_path: audioPath,
        status: "queued",
      })
      .eq("id", job.id)
      .select()
      .single();
    if (updErr) throw updErr;
    return NextResponse.json({ job: updated });
  } catch (e: any) {
    console.error(e);
    return NextResponse.json({ error: e.message || "Failed" }, { status: 500 });
  }
}

// ---------- READ JOBS ----------
export async function GET(req: NextRequest) {
  try {
    const supabase = getSupabase();
    const id = req.nextUrl.searchParams.get("id");
    if (id) {
      const { data, error } = await supabase.from("song_jobs").select("*").eq("id", id).single();
      if (error) return NextResponse.json({ error: error.message }, { status: 404 });
      return NextResponse.json({ job: data });
    }
    const { data, error } = await supabase
      .from("song_jobs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return NextResponse.json({ jobs: data || [] });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// ---------- APPROVE LYRICS ----------
export async function PATCH(req: NextRequest) {
  try {
    const supabase = getSupabase();
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

    const body = await req.json();
    const approved_lyrics = body.approved_lyrics as string | undefined;
    const status = body.status as string | undefined;

    if (!approved_lyrics?.trim()) {
      return NextResponse.json({ error: "No approved lyrics" }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("song_jobs")
      .update({
        approved_lyrics: approved_lyrics.trim(),
        status: status || "queued_generate",
      })
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    return NextResponse.json({ job: data });
  } catch (e: any) {
    console.error(e);
    return NextResponse.json({ error: e.message || "Approve failed" }, { status: 500 });
  }
}

// ---------- DELETE JOB ----------
export async function DELETE(req: NextRequest) {
  try {
    const supabase = getSupabase();
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

    // Get audio path first so we can delete files too
    const { data: job } = await supabase
      .from("song_jobs")
      .select("audio_path")
      .eq("id", id)
      .single();

    if (job?.audio_path) {
      await supabase.storage.from("song-audio").remove([job.audio_path]);
    }
    // Delete generated song file if it exists
    await supabase.storage.from("song-results").remove([`songs/${id}.flac`]);

    const { error } = await supabase.from("song_jobs").delete().eq("id", id);
    if (error) throw error;

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error(e);
    return NextResponse.json({ error: e.message || "Delete failed" }, { status: 500 });
  }
}