// app/api/generate/route.ts
// Song Studio API - Next.js App Router
// POST: create job from Studio (audio + lyrics + style + seed + duration)
// GET:  list jobs OR get one job by ?id=
// PATCH: approve lyrics -> status = queued_generate (triggers YuE2 Stage 2)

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
    const lyrics = (form.get("lyrics") as string) || "";
    const style = (form.get("style") as string) || "";
    const seed = Number(form.get("seed") || 222);
    const duration = (form.get("duration") as string) || "30s";

    if (!audio) return NextResponse.json({ error: "No audio file" }, { status: 400 });
    if (!lyrics.trim()) return NextResponse.json({ error: "No lyrics - type lyrics or sing with words" }, { status: 400 });

    const title =
      lyrics.split("\n").find((l) => l.trim() && !l.startsWith("["))?.slice(0, 80) ||
      "Untitled";

    // 1. Create job row first to get ID
    const { data: job, error: jobErr } = await supabase
      .from("song_jobs")
      .insert({ title, lyrics, style, seed, duration, status: "uploading" })
      .select()
      .single();
    if (jobErr) throw jobErr;

    // 2. Upload hum to song-audio bucket
    const ext = audio.name.split(".").pop() || "webm";
    const audioPath = `hums/${job.id}.${ext}`;
    const buf = Buffer.from(await audio.arrayBuffer());
    const { error: upErr } = await supabase.storage.from("song-audio").upload(audioPath, buf, {
      contentType: audio.type || "audio/webm",
      upsert: true,
    });
    if (upErr) throw upErr;

    const { data: pub } = supabase.storage.from("song-audio").getPublicUrl(audioPath);

    // 3. Update job to queued - Vast worker Stage 1 (Whisper + SheetSage2) picks this up
    const { data: updated, error: updErr } = await supabase
      .from("song_jobs")
      .update({ audio_url: pub.publicUrl, audio_path: audioPath, status: "queued" })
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
      .limit(20);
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

    // Approve -> queued_generate triggers Worker Stage 2 (YuE2)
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
