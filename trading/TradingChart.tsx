"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Candle,
  ChartType,
  InstrumentMeta,
  Quote,
  Side,
  TIMEFRAMES,
  Timeframe,
  computeEMA,
  formatCandleTime,
  formatPrice,
} from "./types";

interface TradingChartProps {
  activeMeta: InstrumentMeta;
  activeQuote: Quote;
  candles: Candle[];
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  isMobile: boolean;
  onQuickTrade?: (side: Side) => void;
}

export function TradingChart({
  activeMeta,
  activeQuote,
  candles,
  timeframe,
  onTimeframeChange,
  isMobile,
  onQuickTrade,
}: TradingChartProps) {
  const [chartType, setChartType] = useState<ChartType>("candle");
  const [showEma, setShowEma] = useState<boolean>(true);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(
    null
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);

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
      const padRight = isMobile ? 62 : 74;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, width, height);

      const visibleCandles = isMobile ? candles.slice(-45) : candles;

      let minP = Infinity;
      let maxP = -Infinity;
      for (const c of visibleCandles) {
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
      }
      const range = Math.max(maxP - minP, activeMeta.volatility * 0.5);
      minP -= range * 0.1;
      maxP += range * 0.1;

      const yForPrice = (p: number) =>
        padTop + ((maxP - p) / (maxP - minP)) * plotH;
      const priceForY = (y: number) =>
        maxP - ((y - padTop) / plotH) * (maxP - minP);

      const stepX = plotW / visibleCandles.length;
      const xForIndex = (i: number) => padLeft + (i + 0.5) * stepX;

      // Horizontal grid
      ctx.strokeStyle = "#18181b";
      ctx.lineWidth = 1;
      ctx.fillStyle = "#71717a";
      ctx.font = `${isMobile ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "left";

      const gridRows = isMobile ? 4 : 5;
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
          y + 4
        );
      }

      // Vertical time grid
      const labelStep = Math.max(
        1,
        Math.floor(visibleCandles.length / (isMobile ? 4 : 6))
      );
      ctx.textAlign = "center";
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
        const bodyW = Math.max(2, Math.min(12, stepX * 0.66));
        visibleCandles.forEach((c, i) => {
          const x = xForIndex(i);
          const isUp = c.close >= c.open;
          const color = isUp ? "#34d399" : "#fb7185";

          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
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
        const visibleEma = isMobile ? fullEma.slice(-45) : fullEma;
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

      // Live dashed price line
      const liveY = Math.min(
        height - padBottom,
        Math.max(padTop, yForPrice(activeQuote.mid))
      );
      const liveColor =
        activeQuote.direction === "down" ? "#f43f5e" : "#10b981";

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = liveColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, liveY);
      ctx.lineTo(width - padRight, liveY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = liveColor;
      ctx.fillRect(width - padRight + 2, liveY - 9, padRight - 4, 18);
      ctx.fillStyle = "#09090b";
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

    const visible = isMobile ? candles.slice(-45) : candles;
    const padLeft = 8;
    const padRight = isMobile ? 62 : 74;
    const plotW = rect.width - padLeft - padRight;
    if (plotW <= 0 || visible.length === 0) return;

    const idx = Math.floor(((x - padLeft) / plotW) * visible.length);
    if (idx >= 0 && idx < visible.length) {
      setHoveredCandle(visible[idx]);
    } else {
      setHoveredCandle(null);
    }
  };

  const displayCandle = hoveredCandle ?? candles[candles.length - 1] ?? null;

  return (
    <div className="flex flex-1 flex-col bg-zinc-950">
      {/* Toolbar */}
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
              activeQuote.changePct >= 0 ? "text-emerald-400" : "text-rose-400"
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

      {/* OHLCV Strip */}
      {displayCandle && (
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-900 bg-zinc-950 px-3 py-1 font-mono text-[10px] text-zinc-400">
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

      {/* Canvas */}
      <div
        ref={chartContainerRef}
        className={`relative w-full flex-1 bg-zinc-950 ${
          isMobile ? "min-h-[340px]" : "min-h-[320px]"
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
      </div>

      {/* Mobile Quick Trade Bar */}
      {isMobile && onQuickTrade && (
        <div className="grid grid-cols-2 gap-2 border-t border-zinc-800/90 bg-zinc-950 p-3">
          <button
            onClick={() => onQuickTrade("SELL")}
            className="flex flex-col items-center rounded-lg bg-rose-500/90 py-2 font-mono text-zinc-950 active:scale-[0.98]"
          >
            <span className="text-[10px] font-bold uppercase">Sell</span>
            <span className="text-sm font-black">
              {formatPrice(activeQuote.bid, activeMeta.decimals)}
            </span>
          </button>
          <button
            onClick={() => onQuickTrade("BUY")}
            className="flex flex-col items-center rounded-lg bg-emerald-400 py-2 font-mono text-zinc-950 active:scale-[0.98]"
          >
            <span className="text-[10px] font-bold uppercase">Buy</span>
            <span className="text-sm font-black">
              {formatPrice(activeQuote.ask, activeMeta.decimals)}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}