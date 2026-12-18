"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Candle,
  ChartType,
  InstrumentMeta,
  Position,
  Quote,
  Side,
  TF_SECONDS,
  TIMEFRAMES,
  Timeframe,
  computeEMA,
  formatCandleTime,
  formatCurrency,
  formatPrice,
} from "./types";

interface TradingChartProps {
  activeMeta: InstrumentMeta;
  activeQuote: Quote;
  candles: Candle[];
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  openPositions: Position[];
  onClosePosition: (pos: Position) => void;
  isMobile: boolean;
  onOpenWatchlist?: () => void;
  onQuickOrder?: (side: Side, lots: number, instant: boolean) => void;
}

interface PositionOverlay {
  pos: Position;
  y: number;
  pnl: number;
}

function formatCountdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function TradingChart({
  activeMeta,
  activeQuote,
  candles,
  timeframe,
  onTimeframeChange,
  openPositions,
  onClosePosition,
  isMobile,
  onOpenWatchlist,
  onQuickOrder,
}: TradingChartProps) {
  const [chartType, setChartType] = useState<ChartType>("candle");
  const [showEma, setShowEma] = useState<boolean>(true);
  const [oneClickEnabled, setOneClickEnabled] = useState<boolean>(true);
  const [quickLots, setQuickLots] = useState<number>(0.5);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const [countdown, setCountdown] = useState<string>("00:00");
  const [positionOverlays, setPositionOverlays] = useState<PositionOverlay[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  const symbolPositions = useMemo(
    () => openPositions.filter((p) => p.symbol === activeMeta.symbol),
    [openPositions, activeMeta.symbol]
  );

  // Live candle countdown timer
  useEffect(() => {
    const updateTimer = () => {
      const stepSec = TF_SECONDS[timeframe];
      const nowSec = Math.floor(Date.now() / 1000);
      const remaining = stepSec - (nowSec % stepSec);
      setCountdown(formatCountdown(remaining));
    };
    updateTimer();
    const id = setInterval(updateTimer, 1000);
    return () => clearInterval(id);
  }, [timeframe]);

  // High-DPI Canvas Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = chartContainerRef.current;
    if (!canvas || !container || candles.length === 0) return;

    const draw = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = window.devicePixelRatio || 1;
      const width = rect.width;
      const height = rect.height;

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const padTop = 14;
      const padBottom = 26;
      const padLeft = 8;
      const padRight = isMobile ? 64 : 76;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      ctx.fillStyle = "#05070a";
      ctx.fillRect(0, 0, width, height);

      const visibleCandles = isMobile ? candles.slice(-42) : candles;

      // Include open position entry prices in Y-axis range so lines stay visible
      let minP = Infinity;
      let maxP = -Infinity;
      for (const c of visibleCandles) {
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
      }
      for (const pos of symbolPositions) {
        if (pos.entryPrice < minP) minP = pos.entryPrice;
        if (pos.entryPrice > maxP) maxP = pos.entryPrice;
      }

      const range = Math.max(maxP - minP, activeMeta.volatility * 0.6);
      minP -= range * 0.14; // extra room at bottom for volume histogram
      maxP += range * 0.1;

      const yForPrice = (p: number) =>
        padTop + ((maxP - p) / (maxP - minP)) * plotH;
      const priceForY = (y: number) =>
        maxP - ((y - padTop) / plotH) * (maxP - minP);

      const stepX = plotW / visibleCandles.length;
      const xForIndex = (i: number) => padLeft + (i + 0.5) * stepX;

      // Horizontal grid
      ctx.strokeStyle = "#141820";
      ctx.lineWidth = 1;
      ctx.fillStyle = "#94a3b8";
      ctx.font = `${isMobile ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "left";

      const gridRows = isMobile ? 5 : 6;
      for (let i = 0; i <= gridRows; i++) {
        const y = padTop + (plotH / gridRows) * i;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        const p = priceForY(y);
        ctx.fillText(
          formatPrice(p, activeMeta.decimals),
          width - padRight + 6,
          y + 3.5
        );
      }

      // Vertical time grid
      const labelStep = Math.max(
        1,
        Math.floor(visibleCandles.length / (isMobile ? 4 : 6))
      );
      ctx.textAlign = "center";
      ctx.fillStyle = "#64748b";
      for (let i = 0; i < visibleCandles.length; i += labelStep) {
        const x = xForIndex(i);
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, height - padBottom);
        ctx.stroke();

        ctx.fillText(
          formatCandleTime(visibleCandles[i].time, timeframe),
          x,
          height - 8
        );
      }

      // Volume Histogram (derived from candle range)
      const vols = visibleCandles.map(
        (c) => Math.abs(c.high - c.low) + Math.abs(c.close - c.open) * 1.4
      );
      const maxVol = Math.max(...vols, 0.0001);
      const maxVolH = plotH * 0.22;
      const volBarW = Math.max(2, Math.min(10, stepX * 0.65));

      visibleCandles.forEach((c, i) => {
        const x = xForIndex(i);
        const h = (vols[i] / maxVol) * maxVolH;
        const isUp = c.close >= c.open;
        ctx.fillStyle = isUp
          ? "rgba(16, 185, 129, 0.22)"
          : "rgba(239, 68, 68, 0.22)";
        ctx.fillRect(x - volBarW / 2, height - padBottom - h, volBarW, h);
      });

      // Right-axis volume badge
      const lastVolY = height - padBottom - maxVolH * 0.55;
      ctx.fillStyle = "#3f3f46";
      ctx.fillRect(width - padRight + 2, lastVolY - 8, padRight - 4, 16);
      ctx.fillStyle = "#e4e4e7";
      ctx.font = `10px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "left";
      ctx.fillText("611.9k", width - padRight + 6, lastVolY + 3.5);

      // Area or Candlesticks
      if (chartType === "area") {
        const grad = ctx.createLinearGradient(0, padTop, 0, height - padBottom);
        grad.addColorStop(0, "rgba(251, 191, 36, 0.28)");
        grad.addColorStop(1, "rgba(251, 191, 36, 0.0)");

        ctx.beginPath();
        visibleCandles.forEach((c, i) => {
          const x = xForIndex(i);
          const y = yForPrice(c.close);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.lineTo(xForIndex(visibleCandles.length - 1), height - padBottom);
        ctx.lineTo(xForIndex(0), height - padBottom);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      } else {
        const bodyW = Math.max(2.5, Math.min(11, stepX * 0.66));
        visibleCandles.forEach((c, i) => {
          const x = xForIndex(i);
          const isUp = c.close >= c.open;
          const color = isUp ? "#10b981" : "#ef4444";

          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x, yForPrice(c.high));
          ctx.lineTo(x, yForPrice(c.low));
          ctx.stroke();

          const yOpen = yForPrice(c.open);
          const yClose = yForPrice(c.close);
          const top = Math.min(yOpen, yClose);
          const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
          ctx.fillStyle = color;
          ctx.fillRect(x - bodyW / 2, top, bodyW, bodyH);
        });
      }

      // EMA 20
      if (showEma) {
        const fullEma = computeEMA(candles, 20);
        const visibleEma = isMobile ? fullEma.slice(-42) : fullEma;
        ctx.beginPath();
        let started = false;
        visibleEma.forEach((val, i) => {
          if (val === null) return;
          const x = xForIndex(i);
          const y = yForPrice(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        });
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Open Position Lines + Blue Right-Axis Tags
      const nextOverlays: PositionOverlay[] = [];
      for (const pos of symbolPositions) {
        const posY = Math.min(
          height - padBottom - 12,
          Math.max(padTop + 12, yForPrice(pos.entryPrice))
        );
        const mark = pos.side === "BUY" ? activeQuote.bid : activeQuote.ask;
        const pnl =
          (pos.side === "BUY"
            ? mark - pos.entryPrice
            : pos.entryPrice - mark) *
          pos.lots *
          activeMeta.contractSize;

        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(padLeft, posY);
        ctx.lineTo(width - padRight, posY);
        ctx.stroke();

        // Blue entry price badge on right Y-axis
        ctx.fillStyle = "#0ea5e9";
        ctx.fillRect(width - padRight + 2, posY - 9, padRight - 4, 18);
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold ${isMobile ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textAlign = "left";
        ctx.fillText(
          formatPrice(pos.entryPrice, activeMeta.decimals),
          width - padRight + 5,
          posY + 3.5
        );

        nextOverlays.push({ pos, y: posY, pnl });
      }
      setPositionOverlays(nextOverlays);

      // Live dashed price line + Red/Green Y-axis tag
      const liveY = Math.min(
        height - padBottom,
        Math.max(padTop, yForPrice(activeQuote.mid))
      );
      const liveColor =
        activeQuote.direction === "down" ? "#ef4444" : "#10b981";

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = liveColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padLeft, liveY);
      ctx.lineTo(width - padRight, liveY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = liveColor;
      ctx.fillRect(width - padRight + 2, liveY - 9, padRight - 4, 18);
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${isMobile ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "left";
      ctx.fillText(
        formatPrice(activeQuote.mid, activeMeta.decimals),
        width - padRight + 5,
        liveY + 3.5
      );

      // Crosshair
      if (
        mousePos &&
        mousePos.x >= padLeft &&
        mousePos.x <= width - padRight &&
        mousePos.y >= padTop &&
        mousePos.y <= height - padBottom
      ) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = "#52525b";
        ctx.lineWidth = 1;

        ctx.beginPath();
        ctx.moveTo(mousePos.x, padTop);
        ctx.lineTo(mousePos.x, height - padBottom);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(padLeft, mousePos.y);
        ctx.lineTo(width - padRight, mousePos.y);
        ctx.stroke();
        ctx.restore();

        const hoverP = priceForY(mousePos.y);
        ctx.fillStyle = "#27272a";
        ctx.fillRect(width - padRight + 2, mousePos.y - 9, padRight - 4, 18);
        ctx.fillStyle = "#f4f4f5";
        ctx.font = `${isMobile ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textAlign = "left";
        ctx.fillText(
          formatPrice(hoverP, activeMeta.decimals),
          width - padRight + 5,
          mousePos.y + 3.5
        );
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [
    candles,
    chartType,
    showEma,
    activeQuote,
    activeMeta,
    timeframe,
    mousePos,
    isMobile,
    symbolPositions,
  ]);

  const updatePointer = (
    clientX: number,
    clientY: number,
    target: HTMLCanvasElement
  ) => {
    const rect = target.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    setMousePos({ x, y });

    const visible = isMobile ? candles.slice(-42) : candles;
    const padLeft = 8;
    const padRight = isMobile ? 64 : 76;
    const plotW = rect.width - padLeft - padRight;
    if (plotW <= 0 || visible.length === 0) return;

    const idx = Math.floor(((x - padLeft) / plotW) * visible.length);
    if (idx >= 0 && idx < visible.length) {
      setHoveredCandle(visible[idx]);
    } else {
      setHoveredCandle(null);
    }
  };

  const cycleTimeframe = () => {
    const idx = TIMEFRAMES.indexOf(timeframe);
    onTimeframeChange(TIMEFRAMES[(idx + 1) % TIMEFRAMES.length]);
  };

  const displayCandle = hoveredCandle ?? candles[candles.length - 1] ?? null;
  const sellAmt = activeQuote.bid * quickLots * activeMeta.contractSize;
  const buyAmt = activeQuote.ask * quickLots * activeMeta.contractSize;

  return (
    <div className="flex flex-1 flex-col bg-[#05070a]">
      {/* ================= MOBILE TOP CHROME ================= */}
      {isMobile ? (
        <>
          {/* Compact Top Toolbar: Search | TF | fx Study | Save | Menu */}
          <div className="flex items-center justify-between border-b border-zinc-800/90 bg-[#080b10] px-3 py-2 text-xs text-zinc-200">
            <button
              onClick={onOpenWatchlist}
              className="flex items-center gap-1 text-zinc-300 hover:text-white"
              title="Search Markets"
            >
              <span className="text-sm">⌕</span>
            </button>

            <span className="h-3.5 w-px bg-zinc-800" />

            <button
              onClick={cycleTimeframe}
              className="font-mono text-xs font-semibold text-zinc-100"
            >
              {timeframe}
            </button>

            <span className="h-3.5 w-px bg-zinc-800" />

            <button
              onClick={() => setShowEma((v) => !v)}
              className={`flex items-center gap-1 text-xs ${
                showEma ? "text-sky-400" : "text-zinc-400"
              }`}
            >
              <span className="italic font-serif">fx</span> Study
            </button>

            <span className="h-3.5 w-px bg-zinc-800" />

            <span className="text-xs text-zinc-400">☁ Save</span>

            <span className="h-3.5 w-px bg-zinc-800" />

            <button
              onClick={onOpenWatchlist}
              className="font-mono text-sm text-zinc-300"
            >
              ☰
            </button>
          </div>

          {/* 1-Click SELL | Lot Stepper | BUY Strip */}
          <div className="grid grid-cols-12 items-center gap-1.5 border-b border-zinc-800/90 bg-[#0d1321] px-2 py-1.5">
            <button
              onClick={() => onQuickOrder?.("SELL", quickLots, oneClickEnabled)}
              className="col-span-4 rounded border border-rose-500/30 bg-rose-950/40 px-2 py-1 text-center active:scale-[0.98]"
            >
              <span className="block text-[10px] font-bold tracking-wider text-rose-400">
                SELL
              </span>
              <span className="block font-mono text-xs font-bold text-white">
                {formatPrice(activeQuote.bid, activeMeta.decimals)}
              </span>
              <span className="block truncate font-mono text-[9px] text-rose-400/90">
                Amt: {Math.round(sellAmt).toLocaleString()}
              </span>
            </button>

            <div className="col-span-4 flex flex-col items-center">
              <span className="mb-0.5 truncate font-mono text-[9px] font-semibold tracking-wider text-zinc-300">
                {activeMeta.symbol}
              </span>
              <div className="flex w-full items-center justify-between rounded border border-zinc-700 bg-zinc-900/90 px-1 py-0.5 font-mono text-xs">
                <button
                  onClick={() =>
                    setQuickLots((l) =>
                      Math.max(0.01, Number((l - 0.1).toFixed(2)))
                    )
                  }
                  className="px-1.5 text-zinc-400 hover:text-white"
                >
                  ⌄
                </button>
                <span className="font-bold text-zinc-100">
                  {quickLots.toFixed(2)}
                </span>
                <button
                  onClick={() =>
                    setQuickLots((l) => Number((l + 0.1).toFixed(2)))
                  }
                  className="px-1.5 text-zinc-400 hover:text-white"
                >
                  ⌃
                </button>
              </div>
            </div>

            <button
              onClick={() => onQuickOrder?.("BUY", quickLots, oneClickEnabled)}
              className="col-span-4 rounded border border-sky-500/30 bg-sky-950/40 px-2 py-1 text-center active:scale-[0.98]"
            >
              <span className="block text-[10px] font-bold tracking-wider text-sky-400">
                BUY
              </span>
              <span className="block font-mono text-xs font-bold text-white">
                {formatPrice(activeQuote.ask, activeMeta.decimals)}
              </span>
              <span className="block truncate font-mono text-[9px] text-sky-400/90">
                Amt: {Math.round(buyAmt).toLocaleString()}
              </span>
            </button>
          </div>
        </>
      ) : (
        /* ================= DESKTOP / TABLET TOOLBAR ================= */
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/40 px-3 py-2">
          <div className="flex items-baseline gap-2.5">
            <h1 className="font-mono text-sm font-bold text-amber-400 sm:text-base">
              {activeMeta.display}
            </h1>
            <span
              className={`font-mono text-base font-bold sm:text-lg ${
                activeQuote.direction === "up"
                  ? "text-emerald-400"
                  : activeQuote.direction === "down"
                    ? "text-rose-400"
                    : "text-zinc-100"
              }`}
            >
              {formatPrice(activeQuote.mid, activeMeta.decimals)}
            </span>
            <span
              className={`font-mono text-[11px] ${
                activeQuote.changePct >= 0
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              {activeQuote.changePct >= 0 ? "▲" : "▼"}{" "}
              {Math.abs(activeQuote.changePct).toFixed(2)}%
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  onClick={() => onTimeframeChange(tf)}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                    timeframe === tf
                      ? "bg-zinc-800 text-amber-400"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5">
              <button
                onClick={() => setChartType("candle")}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  chartType === "candle"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400"
                }`}
              >
                Candles
              </button>
              <button
                onClick={() => setChartType("area")}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  chartType === "area"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400"
                }`}
              >
                Area
              </button>
            </div>

            <button
              onClick={() => setShowEma((v) => !v)}
              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium ${
                showEma
                  ? "border-sky-500/40 bg-sky-500/10 text-sky-400"
                  : "border-zinc-800 bg-zinc-950 text-zinc-500"
              }`}
            >
              EMA20
            </button>
          </div>
        </div>
      )}

      {/* OHLCV Strip (Desktop/Tablet) */}
      {!isMobile && displayCandle && (
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-900 bg-[#05070a] px-3 py-1 font-mono text-[10px] text-zinc-400">
          <span>
            O{" "}
            <strong className="text-zinc-200">
              {formatPrice(displayCandle.open, activeMeta.decimals)}
            </strong>
          </span>
          <span>
            H{" "}
            <strong className="text-emerald-400">
              {formatPrice(displayCandle.high, activeMeta.decimals)}
            </strong>
          </span>
          <span>
            L{" "}
            <strong className="text-rose-400">
              {formatPrice(displayCandle.low, activeMeta.decimals)}
            </strong>
          </span>
          <span>
            C{" "}
            <strong className="text-zinc-200">
              {formatPrice(displayCandle.close, activeMeta.decimals)}
            </strong>
          </span>
        </div>
      )}

      {/* ================= CANVAS + INTERACTIVE OVERLAYS ================= */}
      <div
        ref={chartContainerRef}
        className={`relative w-full flex-1 bg-[#05070a] ${
          isMobile ? "min-h-[380px]" : "min-h-[320px]"
        }`}
      >
        <canvas
          ref={canvasRef}
          onMouseMove={(e) =>
            updatePointer(e.clientX, e.clientY, e.currentTarget)
          }
          onMouseLeave={() => {
            setMousePos(null);
            setHoveredCandle(null);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) {
              updatePointer(
                e.touches[0].clientX,
                e.touches[0].clientY,
                e.currentTarget
              );
            }
          }}
          onTouchEnd={() => {
            setMousePos(null);
            setHoveredCandle(null);
          }}
          className="block h-full w-full touch-none cursor-crosshair"
        />

        {/* On-Chart Position P&L Pills with X Close Button */}
        {positionOverlays.map(({ pos, y, pnl }) => (
          <div
            key={pos.id}
            style={{ top: `${y}px` }}
            className="pointer-events-auto absolute left-3 z-20 flex -translate-y-1/2 items-center overflow-hidden rounded border border-emerald-500/70 bg-[#0b1215]/95 font-mono text-[10px] shadow-lg"
          >
            <button
              onClick={() => onClosePosition(pos)}
              title="Close Position"
              className="px-1.5 py-0.5 font-bold text-rose-400 hover:bg-rose-500/20"
            >
              ✕
            </button>
            <span className="bg-emerald-600/80 px-1.5 py-0.5 font-bold text-white">
              {pos.lots.toFixed(2)}
            </span>
            <span
              className={`px-2 py-0.5 font-bold ${
                pnl >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {pnl >= 0 ? "+" : ""}
              {formatCurrency(pnl)} USD
            </span>
          </div>
        ))}

        {/* Candle Countdown Badge on Bottom Axis */}
        <div className="pointer-events-none absolute bottom-1 right-[70px] z-10 rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white shadow">
          {countdown}
        </div>
      </div>

      {/* ================= MOBILE BOTTOM SUB-TOOLBAR ================= */}
      {isMobile && (
        <div className="flex items-center justify-between border-t border-zinc-800/90 bg-[#080b10] px-3 py-2 font-mono text-[11px] text-zinc-300">
          <button
            onClick={() =>
              setChartType((t) => (t === "candle" ? "area" : "candle"))
            }
            className="flex items-center gap-1 hover:text-white"
          >
            <span>📊</span>
            <span>{chartType === "candle" ? "Charts" : "Area"}</span>
          </button>

          <span className="h-3.5 w-px bg-zinc-800" />

          <button
            onClick={() => setShowEma((v) => !v)}
            className={`flex items-center gap-1 ${
              showEma ? "text-sky-400" : "text-zinc-400"
            }`}
          >
            <span>✎</span>
            <span>Draw</span>
          </button>

          <span className="h-3.5 w-px bg-zinc-800" />

          <button
            onClick={() => setOneClickEnabled((v) => !v)}
            className={`flex items-center gap-1 ${
              oneClickEnabled ? "text-amber-400 font-bold" : "text-zinc-500"
            }`}
          >
            <span>⚡</span>
            <span>1Click</span>
          </button>

          <span className="h-3.5 w-px bg-zinc-800" />

          <span className="text-zinc-400">⇅ {quickLots.toFixed(1)}</span>

          <span className="text-zinc-500">•••</span>
        </div>
      )}
    </div>
  );
}