"use client";

import React, { useRef, useState } from "react";
import { useMarketFeed } from "@/trading/useTradingEngine";
import { DeviceModel, MobilePhone, PhoneProfile } from "@/trading/MobilePhone";

const INITIAL_PHONES: PhoneProfile[] = [
  {
    id: "phone-1",
    label: "VIP Gold Trader",
    accountNumber: "884102",
    device: "iphone15",
    initialBalance: 100000,
    initialSymbol: "XAUUSD",
    defaultTab: "chart",
    initialPositions: [
      {
        id: "POS-901",
        symbol: "XAUUSD",
        side: "BUY",
        lots: 0.5,
        entryPrice: 2651.2,
        sl: 2635.0,
        tp: 2685.0,
        openedAt: "09:14:22",
      },
    ],
  },
  {
    id: "phone-2",
    label: "MT5 Multi-Pair",
    accountNumber: "104590",
    device: "pixel",
    initialBalance: 100000,
    initialSymbol: "GBPUSD",
    defaultTab: "account",
    initialPositions: [
      {
        id: "POS-902",
        symbol: "EURUSD",
        side: "SELL",
        lots: 0.1,
        entryPrice: 1.0844,
        sl: null,
        tp: null,
        openedAt: "10:02:11",
      },
      {
        id: "POS-903",
        symbol: "GBPUSD",
        side: "SELL",
        lots: 0.05,
        entryPrice: 1.2966,
        sl: null,
        tp: null,
        openedAt: "10:15:40",
      },
      {
        id: "POS-904",
        symbol: "XAUUSD",
        side: "BUY",
        lots: 0.25,
        entryPrice: 2652.8,
        sl: null,
        tp: null,
        openedAt: "10:41:05",
      },
    ],
  },
  {
    id: "phone-3",
    label: "Small Scalper",
    accountNumber: "339214",
    device: "iphoneSE",
    initialBalance: 2500,
    initialSymbol: "BTCUSD",
    defaultTab: "depth",
    initialPositions: [
      {
        id: "POS-905",
        symbol: "BTCUSD",
        side: "BUY",
        lots: 0.05,
        entryPrice: 94180.0,
        sl: 93500.0,
        tp: 95500.0,
        openedAt: "11:05:19",
      },
    ],
  },
];

export default function MobileTestLabPage() {
  const { quotes, feedStatus, lastUpdated, clockTime } = useMarketFeed();
  const [phones, setPhones] = useState<PhoneProfile[]>(INITIAL_PHONES);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Trading Recorder state
  const stageRef = useRef<HTMLElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [recordingTarget, setRecordingTarget] = useState<string | null>(null);

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setRecordingTarget(null);
  };

  const handleToggleRecord = async (
    targetId: string,
    element: HTMLElement | null,
    filename: string
  ) => {
    if (recordingTarget === targetId) {
      stopRecording();
      return;
    }
    if (recordingTarget !== null) {
      stopRecording();
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: false,
        // @ts-expect-error preferCurrentTab is supported in Chromium
        preferCurrentTab: true,
      });

      const [videoTrack] = stream.getVideoTracks();

      // Crop strictly to the chosen phone (or stage) in Chrome/Edge
      const win = window as unknown as {
        CropTarget?: { fromElement: (el: HTMLElement) => Promise<unknown> };
      };
      if (
        element &&
        win.CropTarget &&
        "cropTo" in videoTrack &&
        typeof (videoTrack as unknown as { cropTo: (t: unknown) => Promise<void> })
          .cropTo === "function"
      ) {
        try {
          const cropTarget = await win.CropTarget.fromElement(element);
          await (
            videoTrack as unknown as { cropTo: (t: unknown) => Promise<void> }
          ).cropTo(cropTarget);
        } catch {
          // Falls back to full tab capture if user picked a different window
        }
      }

      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";

      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${filename}-${Date.now()}.webm`;
        a.click();
        URL.revokeObjectURL(url);
        setRecordingTarget(null);
      };

      videoTrack.onended = () => stopRecording();

      streamRef.current = stream;
      recorderRef.current = recorder;
      recorder.start();
      setRecordingTarget(targetId);
    } catch {
      setRecordingTarget(null);
    }
  };

  const handleAddPhone = (device: DeviceModel, balance: number) => {
    const id = `phone-${Date.now()}`;
    const accNum = String(Math.floor(100000 + Math.random() * 899999));
    setPhones((prev) => [
      ...prev,
      {
        id,
        label: `Test Account ${prev.length + 1}`,
        accountNumber: accNum,
        device,
        initialBalance: balance,
        initialSymbol: "XAUUSD",
        defaultTab: "account",
        initialPositions: [],
      },
    ]);
  };

  const handleRemovePhone = (id: string) => {
    setPhones((prev) => prev.filter((p) => p.id !== id));
    if (focusedId === id) setFocusedId(null);
  };

  const visiblePhones = focusedId
    ? phones.filter((p) => p.id === focusedId)
    : phones;

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      {/* Top Testing Lab Bar */}
      <header className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950/95 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-400 font-mono text-xs font-black text-zinc-950">
            Au
          </div>
          <div>
            <h1 className="font-mono text-sm font-bold tracking-wider">
              MOBILE LAB <span className="text-amber-400">// MULTI-ACCOUNT</span>
            </h1>
            <p className="font-mono text-[10px] text-zinc-400">
              Shared Feed:{" "}
              <span className="uppercase text-emerald-400">{feedStatus}</span> •{" "}
              {lastUpdated} • {phones.length} active devices
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <button
            onClick={() =>
              handleToggleRecord("all", stageRef.current, "trading-lab-all")
            }
            className={`rounded-md px-3 py-1.5 font-bold ${
              recordingTarget === "all"
                ? "animate-pulse bg-rose-600 text-white"
                : "border border-rose-500/50 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
            }`}
          >
            {recordingTarget === "all" ? "■ Stop Recording" : "● Record All"}
          </button>

          <span className="mx-1 h-4 w-px bg-zinc-800" />

          <button
            onClick={() => setFocusedId(null)}
            className={`rounded-md border px-2.5 py-1.5 font-semibold ${
              focusedId === null
                ? "border-amber-400 bg-amber-400 text-zinc-950"
                : "border-zinc-700 bg-zinc-900 text-zinc-300"
            }`}
          >
            All ({phones.length})
          </button>

          {phones.map((p) => (
            <button
              key={p.id}
              onClick={() => setFocusedId(p.id)}
              className={`rounded-md border px-2.5 py-1.5 ${
                focusedId === p.id
                  ? "border-sky-400 bg-sky-500/20 text-sky-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {p.label}
            </button>
          ))}

          <span className="mx-1 h-4 w-px bg-zinc-800" />

          <button
            onClick={() => handleAddPhone("iphone15", 50000)}
            className="rounded-md bg-emerald-500 px-3 py-1.5 font-bold text-zinc-950 hover:bg-emerald-400"
          >
            + Add Phone ($50k)
          </button>
          <button
            onClick={() => handleAddPhone("pixel", 1000)}
            className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-zinc-200 hover:border-zinc-500"
          >
            + Add Micro ($1k)
          </button>
        </div>
      </header>

      {/* Phones Grid / Stage */}
      <main
        ref={stageRef}
        className="flex flex-1 flex-wrap items-start justify-center gap-10 p-8"
        style={{ backgroundColor: "#141417" }}
      >
        {visiblePhones.map((profile) => (
          <MobilePhone
            key={profile.id}
            profile={profile}
            quotes={quotes}
            feedStatus={feedStatus}
            lastUpdated={lastUpdated}
            clockTime={clockTime}
            isRecording={recordingTarget === profile.id}
            onToggleRecord={handleToggleRecord}
            onRemove={phones.length > 1 ? handleRemovePhone : undefined}
          />
        ))}
      </main>
    </div>
  );
}