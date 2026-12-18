"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

// ============================================================================
// TYPES & CONFIG
// ============================================================================

type SymbolKey = "XAUUSD" | "XAGUSD" | "EURUSD" | "GBPUSD" | "BTCUSD" | "US30";
type Timeframe = "1M" | "5M" | "15M" | "1H" | "4H" | "1D";
type ChartType = "candle" | "area";
type OrderType = "MARKET" | "LIMIT" | "STOP";
type Side = "BUY" | "SELL";
type FeedStatus = "connecting" | "live" | "simulated";
type ViewportMode = "desktop" | "tablet" | "mobile";
type MobileTab = "markets" | "chart" | "trade" | "positions";

interface XauTick {
  bid?: number;
  ask?: number;
  mid?: number;
  dayDiffPercent?: number;
  high?: number;
  low?: number;
}

interface InstrumentMeta {
  symbol: SymbolKey;
  display: string;
  name: string;
  category: string;
  decimals: number;
  basePrice: number;
  spread: number;
  volatility: number;
  contractSize: number;
  leverage: number;
  unit: string;
}

interface Quote {
  bid: number;
  ask: number;
  mid: number;
  openDay: number;
  changePct: number;
  direction: "up" | "down" | "neutral";
}

interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface Position {
  id: string;
  symbol: SymbolKey;
  side: Side;
  lots: number;
  entryPrice: number;
  sl: number | null;
  tp: number | null;
  openedAt: string;
}

interface PendingOrder {
  id: string;
  symbol: SymbolKey;
  side: Side;
  type: "LIMIT" | "STOP";
  lots: number;
  triggerPrice: number;
  sl: number | null;
  tp: number | null;
  createdAt: string;
}

interface ClosedTrade {
  id: string;
  symbol: SymbolKey;
  side: Side;
  lots: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  closedAt: string;
}

const INSTRUMENTS: Record<SymbolKey, InstrumentMeta> = {
  XAUUSD: {
    symbol: "XAUUSD",
    display: "XAU / USD",
    name: "Spot Gold",
    category: "Metals",
    decimals: 2,
    basePrice: 2654.4,
    spread: 0.35,
    volatility: 0.9,
    contractSize: 100,
    leverage: 100,
    unit: "100 oz",
  },
  XAGUSD: {
    symbol: "XAGUSD",
    display: "XAG / USD",
    name: "Spot Silver",
    category: "Metals",
    decimals: 3,
    basePrice: 31.425,
    spread: 0.025,
    volatility: 0.04,
    contractSize: 5000,
    leverage: 100,
    unit: "5,000 oz",
  },
  EURUSD: {
    symbol: "EURUSD",
    display: "EUR / USD",
    name: "Euro / US Dollar",
    category: "Forex",
    decimals: 5,
    basePrice: 1.0842,
    spread: 0.00012,
    volatility: 0.00025,
    contractSize: 100000,
    leverage: 100,
    unit: "100k EUR",
  },
  GBPUSD: {
    symbol: "GBPUSD",
    display: "GBP / USD",
    name: "British Pound / USD",
    category: "Forex",
    decimals: 5,
    basePrice: 1.2965,
    spread: 0.00018,
    volatility: 0.00032,
    contractSize: 100000,
    leverage: 100,
    unit: "100k GBP",
  },
  BTCUSD: {
    symbol: "BTCUSD",
    display: "BTC / USD",
    name: "Bitcoin",
    category: "Crypto",
    decimals: 2,
    basePrice: 94250.0,
    spread: 18.0,
    volatility: 65.0,
    contractSize: 1,
    leverage: 20,
    unit: "1 BTC",
  },
  US30: {
    symbol: "US30",
    display: "US30",
    name: "Dow Jones 30",
    category: "Indices",
    decimals: 1,
    basePrice: 43820.5,
    spread: 2.5,
    volatility: 14.0,
    contractSize: 10,
    leverage: 50,
    unit: "10 Index",
  },
};

const SYMBOL_LIST = Object.keys(INSTRUMENTS) as SymbolKey[];
const TIMEFRAMES: Timeframe[] = ["1M", "5M", "15M", "1H", "4H", "1D"];
const TF_SECONDS: Record<Timeframe, number> = {
  "1M": 60,
  "5M": 300,
  "15M": 900,
  "1H": 3600,
  "4H": 14400,
  "1D": 86400,
};

// ============================================================================
// HELPERS
// ============================================================================

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function generateInitialCandles(
  meta: InstrumentMeta,
  tf: Timeframe,
  anchorPrice: number,
  count = 85
): Candle[] {
  const rand = seededRandom(
    meta.symbol.split("").reduce((acc, c) => acc + c.charCodeAt(0), 0) *
      TF_SECONDS[tf]
  );
  const stepSec = TF_SECONDS[tf];
  const scale = Math.sqrt(stepSec / 60);
  const nowSec = Math.floor(Date.now() / 1000);
  const alignedEnd = nowSec - (nowSec % stepSec);

  const raw: Candle[] = [];
  let price = anchorPrice;

  for (let i = 0; i < count; i++) {
    const delta = (rand() - 0.495) * meta.volatility * scale * 2.2;
    const close = price;
    const open = close - delta;
    const wickUp = rand() * meta.volatility * scale * 1.1;
    const wickDown = rand() * meta.volatility * scale * 1.1;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;
    raw.push({
      time: alignedEnd - i * stepSec,
      open,
      high,
      low,
      close,
    });
    price = open;
  }

  return raw.reverse();
}

function computeEMA(candles: Candle[], period = 20): (number | null)[] {
  if (candles.length === 0) return [];
  const k = 2 / (period + 1);
  const result: (number | null)[] = [];
  let ema = candles[0].close;

  for (let i = 0; i < candles.length; i++) {
    ema = i === 0 ? candles[0].close : candles[i].close * k + ema * (1 - k);
    result.push(i >= period - 1 ? ema : null);
  }
  return result;
}

function formatPrice(val: number, decimals: number): string {
  return val.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatCurrency(val: number): string {
  const sign = val < 0 ? "-" : "";
  return `${sign}$${Math.abs(val).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCandleTime(unixSec: number, tf: Timeframe): string {
  const d = new Date(unixSec * 1000);
  if (tf === "1D") {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  return d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export default function TradingPlatformPage() {
  // Responsive preview state
  const [previewMode, setPreviewMode] = useState<ViewportMode>("desktop");
  const [windowWidth, setWindowWidth] = useState<number>(1440);
  const [mobileTab, setMobileTab] = useState<MobileTab>("chart");

  // Active instrument & chart controls
  const [activeSymbol, setActiveSymbol] = useState<SymbolKey>("XAUUSD");
  const [timeframe, setTimeframe] = useState<Timeframe>("5M");
  const [chartType, setChartType] = useState<ChartType>("candle");
  const [showEma, setShowEma] = useState<boolean>(true);
  const [feedStatus, setFeedStatus] = useState<FeedStatus>("connecting");
  const [lastUpdated, setLastUpdated] = useState<string>("--:--:--");

  // Quotes across all symbols
  const [quotes, setQuotes] = useState<Record<SymbolKey, Quote>>(() => {
    const initial = {} as Record<SymbolKey, Quote>;
    for (const sym of SYMBOL_LIST) {
      const m = INSTRUMENTS[sym];
      const half = m.spread / 2;
      initial[sym] = {
        bid: m.basePrice - half,
        ask: m.basePrice + half,
        mid: m.basePrice,
        openDay: m.basePrice * 0.9965,
        changePct: 0.35,
        direction: "neutral",
      };
    }
    return initial;
  });

  // Chart candles & pointer state
  const [candles, setCandles] = useState<Candle[]>([]);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(
    null
  );

  // Portfolio & blotter state
  const [balance, setBalance] = useState<number>(100000);
  const [positions, setPositions] = useState<Position[]>([
    {
      id: "POS-1041",
      symbol: "XAUUSD",
      side: "BUY",
      lots: 0.5,
      entryPrice: 2651.2,
      sl: 2635.0,
      tp: 2685.0,
      openedAt: "09:14:22",
    },
  ]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);
  const [tradeHistory, setTradeHistory] = useState<ClosedTrade[]>([]);
  const [blotterTab, setBlotterTab] = useState<
    "positions" | "pending" | "history"
  >("positions");

  // Order ticket state
  const [orderSide, setOrderSide] = useState<Side>("BUY");
  const [orderType, setOrderType] = useState<OrderType>("MARKET");
  const [lots, setLots] = useState<string>("0.50");
  const [limitPrice, setLimitPrice] = useState<string>("");
  const [slInput, setSlInput] = useState<string>("");
  const [tpInput, setTpInput] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;

  // Track actual viewport width so "desktop" mode naturally adapts on real mobile/tablet devices
  useEffect(() => {
    const updateWidth = () => setWindowWidth(window.innerWidth);
    updateWidth();
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);

  const effectiveView: ViewportMode = useMemo(() => {
    if (previewMode === "mobile") return "mobile";
    if (previewMode === "tablet") return windowWidth < 640 ? "mobile" : "tablet";
    if (windowWidth < 720) return "mobile";
    if (windowWidth < 1140) return "tablet";
    return "desktop";
  }, [previewMode, windowWidth]);

  const activeMeta = INSTRUMENTS[activeSymbol];
  const activeQuote = quotes[activeSymbol];

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  // Rebuild historical candles when symbol or timeframe changes
  useEffect(() => {
    const anchor = quotesRef.current[activeSymbol].mid;
    setCandles(
      generateInitialCandles(INSTRUMENTS[activeSymbol], timeframe, anchor)
    );
    setLimitPrice(
      quotesRef.current[activeSymbol].mid.toFixed(
        INSTRUMENTS[activeSymbol].decimals
      )
    );
    setSlInput("");
    setTpInput("");
  }, [activeSymbol, timeframe]);

  // Live XAUUSD polling + fallback simulator for all instruments
  useEffect(() => {
    let isMounted = true;

    const tickMarket = async () => {
      let liveXau: XauTick | null = null;

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 900);
        const res = await fetch("https://biquote.io/api/XAUUSD", {
          cache: "no-store",
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (res.ok) {
          liveXau = (await res.json()) as XauTick;
        }
      } catch {
        liveXau = null;
      }

      if (!isMounted) return;

      const xauLiveMid =
        liveXau && typeof liveXau.mid === "number"
          ? liveXau.mid
          : liveXau &&
              typeof liveXau.bid === "number" &&
              typeof liveXau.ask === "number"
            ? (liveXau.bid + liveXau.ask) / 2
            : liveXau && typeof liveXau.bid === "number"
              ? liveXau.bid
              : null;

      setFeedStatus(xauLiveMid !== null ? "live" : "simulated");
      setLastUpdated(new Date().toLocaleTimeString("en-US", { hour12: false }));

      setQuotes((prev) => {
        const next = { ...prev };

        for (const sym of SYMBOL_LIST) {
          const meta = INSTRUMENTS[sym];
          const old = prev[sym];

          if (sym === "XAUUSD" && xauLiveMid !== null && liveXau) {
            const bid =
              typeof liveXau.bid === "number"
                ? liveXau.bid
                : xauLiveMid - meta.spread / 2;
            const ask =
              typeof liveXau.ask === "number"
                ? liveXau.ask
                : xauLiveMid + meta.spread / 2;
            const changePct =
              typeof liveXau.dayDiffPercent === "number"
                ? liveXau.dayDiffPercent
                : ((xauLiveMid - old.openDay) / old.openDay) * 100;
            const direction =
              xauLiveMid > old.mid
                ? "up"
                : xauLiveMid < old.mid
                  ? "down"
                  : old.direction;

            next[sym] = {
              bid,
              ask,
              mid: xauLiveMid,
              openDay: old.openDay,
              changePct,
              direction,
            };
          } else {
            const shock = (Math.random() - 0.498) * meta.volatility * 0.7;
            const newMid = Math.max(meta.spread * 2, old.mid + shock);
            const half = meta.spread / 2;
            const direction =
              newMid > old.mid
                ? "up"
                : newMid < old.mid
                  ? "down"
                  : old.direction;

            next[sym] = {
              bid: newMid - half,
              ask: newMid + half,
              mid: newMid,
              openDay: old.openDay,
              changePct: ((newMid - old.openDay) / old.openDay) * 100,
              direction,
            };
          }
        }

        return next;
      });
    };

    tickMarket();
    const interval = setInterval(tickMarket, 1000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  // Update active candle on each tick
  useEffect(() => {
    const price = activeQuote.mid;
    const stepSec = TF_SECONDS[timeframe];
    const nowSec = Math.floor(Date.now() / 1000);
    const bucket = nowSec - (nowSec % stepSec);

    setCandles((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];

      if (bucket > last.time) {
        const nextCandle: Candle = {
          time: bucket,
          open: last.close,
          high: Math.max(last.close, price),
          low: Math.min(last.close, price),
          close: price,
        };
        return [...prev.slice(-119), nextCandle];
      }

      const updated: Candle = {
        ...last,
        high: Math.max(last.high, price),
        low: Math.min(last.low, price),
        close: price,
      };
      return [...prev.slice(0, -1), updated];
    });
  }, [activeQuote.mid, timeframe]);

  // Auto-trigger pending orders & SL/TP
  useEffect(() => {
    setPendingOrders((prevPending) => {
      if (prevPending.length === 0) return prevPending;
      const remaining: PendingOrder[] = [];
      const triggered: Position[] = [];

      for (const ord of prevPending) {
        const q = quotes[ord.symbol];
        const execPrice = ord.side === "BUY" ? q.ask : q.bid;
        const hit =
          (ord.type === "LIMIT" &&
            ((ord.side === "BUY" && execPrice <= ord.triggerPrice) ||
              (ord.side === "SELL" && execPrice >= ord.triggerPrice))) ||
          (ord.type === "STOP" &&
            ((ord.side === "BUY" && execPrice >= ord.triggerPrice) ||
              (ord.side === "SELL" && execPrice <= ord.triggerPrice)));

        if (hit) {
          triggered.push({
            id: `POS-${Math.floor(1000 + Math.random() * 9000)}`,
            symbol: ord.symbol,
            side: ord.side,
            lots: ord.lots,
            entryPrice: execPrice,
            sl: ord.sl,
            tp: ord.tp,
            openedAt: new Date().toLocaleTimeString("en-US", { hour12: false }),
          });
        } else {
          remaining.push(ord);
        }
      }

      if (triggered.length > 0) {
        setPositions((p) => [...triggered, ...p]);
        showToast(
          `Filled ${triggered[0].side} ${triggered[0].lots} ${triggered[0].symbol}`
        );
      }
      return remaining;
    });

    setPositions((prevPos) => {
      if (prevPos.length === 0) return prevPos;
      const open: Position[] = [];
      const closed: ClosedTrade[] = [];

      for (const pos of prevPos) {
        const q = quotes[pos.symbol];
        const meta = INSTRUMENTS[pos.symbol];
        const mark = pos.side === "BUY" ? q.bid : q.ask;

        const hitSl =
          pos.sl !== null &&
          ((pos.side === "BUY" && mark <= pos.sl) ||
            (pos.side === "SELL" && mark >= pos.sl));
        const hitTp =
          pos.tp !== null &&
          ((pos.side === "BUY" && mark >= pos.tp) ||
            (pos.side === "SELL" && mark <= pos.tp));

        if (hitSl || hitTp) {
          const pnl =
            (pos.side === "BUY"
              ? mark - pos.entryPrice
              : pos.entryPrice - mark) *
            pos.lots *
            meta.contractSize;

          closed.push({
            id: pos.id,
            symbol: pos.symbol,
            side: pos.side,
            lots: pos.lots,
            entryPrice: pos.entryPrice,
            exitPrice: mark,
            pnl,
            closedAt: new Date().toLocaleTimeString("en-US", { hour12: false }),
          });
        } else {
          open.push(pos);
        }
      }

      if (closed.length > 0) {
        const totalDelta = closed.reduce((acc, c) => acc + c.pnl, 0);
        setBalance((b) => b + totalDelta);
        setTradeHistory((h) => [...closed, ...h]);
        showToast(
          `Auto-closed ${closed[0].symbol} (${formatCurrency(closed[0].pnl)})`
        );
      }
      return open;
    });
  }, [quotes]);

  // ============================================================================
  // PORTFOLIO METRICS
  // ============================================================================

  const portfolio = useMemo(() => {
    let floatingPnl = 0;
    let usedMargin = 0;

    for (const pos of positions) {
      const q = quotes[pos.symbol];
      const meta = INSTRUMENTS[pos.symbol];
      const mark = pos.side === "BUY" ? q.bid : q.ask;
      const pnl =
        (pos.side === "BUY" ? mark - pos.entryPrice : pos.entryPrice - mark) *
        pos.lots *
        meta.contractSize;
      floatingPnl += pnl;
      usedMargin +=
        (pos.entryPrice * pos.lots * meta.contractSize) / meta.leverage;
    }

    const equity = balance + floatingPnl;
    const freeMargin = Math.max(0, equity - usedMargin);
    return { floatingPnl, usedMargin, equity, freeMargin };
  }, [positions, quotes, balance]);

  // ============================================================================
  // ORDER ACTIONS
  // ============================================================================

  const parsedLots = Math.max(0.01, parseFloat(lots) || 0);
  const execQuotePrice =
    orderSide === "BUY" ? activeQuote.ask : activeQuote.bid;
  const estContractValue =
    execQuotePrice * parsedLots * activeMeta.contractSize;
  const estMargin = estContractValue / activeMeta.leverage;

  const handlePlaceOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedLots <= 0 || Number.isNaN(parsedLots)) return;

    const sl = slInput.trim() ? parseFloat(slInput) : null;
    const tp = tpInput.trim() ? parseFloat(tpInput) : null;
    const nowTime = new Date().toLocaleTimeString("en-US", { hour12: false });

    if (orderType === "MARKET") {
      if (estMargin > portfolio.freeMargin) {
        showToast("Insufficient free margin for this order.");
        return;
      }

      const newPos: Position = {
        id: `POS-${Math.floor(1000 + Math.random() * 9000)}`,
        symbol: activeSymbol,
        side: orderSide,
        lots: parsedLots,
        entryPrice: execQuotePrice,
        sl,
        tp,
        openedAt: nowTime,
      };
      setPositions((prev) => [newPos, ...prev]);
      setBlotterTab("positions");
      if (effectiveView === "mobile") setMobileTab("positions");
      showToast(
        `${orderSide} ${parsedLots} ${activeMeta.display} @ ${formatPrice(
          execQuotePrice,
          activeMeta.decimals
        )}`
      );
    } else {
      const trigger = parseFloat(limitPrice);
      if (Number.isNaN(trigger) || trigger <= 0) {
        showToast("Enter a valid trigger price.");
        return;
      }
      const newOrd: PendingOrder = {
        id: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
        symbol: activeSymbol,
        side: orderSide,
        type: orderType,
        lots: parsedLots,
        triggerPrice: trigger,
        sl,
        tp,
        createdAt: nowTime,
      };
      setPendingOrders((prev) => [newOrd, ...prev]);
      setBlotterTab("pending");
      if (effectiveView === "mobile") setMobileTab("positions");
      showToast(
        `Placed ${orderSide} ${orderType} ${parsedLots} ${activeMeta.display}`
      );
    }
  };

  const handleClosePosition = (pos: Position) => {
    const q = quotes[pos.symbol];
    const meta = INSTRUMENTS[pos.symbol];
    const exitPrice = pos.side === "BUY" ? q.bid : q.ask;
    const pnl =
      (pos.side === "BUY"
        ? exitPrice - pos.entryPrice
        : pos.entryPrice - exitPrice) *
      pos.lots *
      meta.contractSize;

    setPositions((prev) => prev.filter((p) => p.id !== pos.id));
    setBalance((b) => b + pnl);
    setTradeHistory((prev) => [
      {
        id: pos.id,
        symbol: pos.symbol,
        side: pos.side,
        lots: pos.lots,
        entryPrice: pos.entryPrice,
        exitPrice,
        pnl,
        closedAt: new Date().toLocaleTimeString("en-US", { hour12: false }),
      },
      ...prev,
    ]);
    showToast(`Closed ${meta.display} (${formatCurrency(pnl)})`);
  };

  const handleCancelOrder = (id: string) => {
    setPendingOrders((prev) => prev.filter((o) => o.id !== id));
    showToast(`Cancelled order ${id}`);
  };

  // ============================================================================
  // HIGH-DPI CANVAS CHART RENDERER
  // ============================================================================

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

      const isCompact = effectiveView === "mobile";
      const padTop = 14;
      const padBottom = 26;
      const padLeft = 8;
      const padRight = isCompact ? 62 : 74;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, width, height);

      // Show fewer candles on narrow mobile screens for crisp readability
      const visibleCandles = isCompact ? candles.slice(-45) : candles;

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
      ctx.font = `${isCompact ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "left";

      const gridRows = isCompact ? 4 : 5;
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
        Math.floor(visibleCandles.length / (isCompact ? 4 : 6))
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
        const visibleEma = isCompact ? fullEma.slice(-45) : fullEma;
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
      ctx.font = `bold ${isCompact ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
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
        ctx.font = `${isCompact ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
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
    effectiveView,
    mobileTab,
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

    const isCompact = effectiveView === "mobile";
    const visible = isCompact ? candles.slice(-45) : candles;
    const padLeft = 8;
    const padRight = isCompact ? 62 : 74;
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

  // ============================================================================
  // REUSABLE SUB-SECTIONS
  // ============================================================================

  const renderOrderTicket = () => (
    <div className="flex h-full flex-col bg-zinc-950 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Order Ticket • {activeMeta.display}
        </h2>
        <span className="font-mono text-[11px] text-zinc-500">
          1 Lot = {activeMeta.unit}
        </span>
      </div>

      {/* Live Bid / Ask Cards */}
      <div className="mb-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setOrderSide("SELL")}
          className={`rounded-lg border p-2.5 text-left transition-all ${
            orderSide === "SELL"
              ? "border-rose-500 bg-rose-500/15"
              : "border-zinc-800 bg-zinc-900/60 hover:border-zinc-700"
          }`}
        >
          <span className="block text-[10px] font-semibold uppercase text-rose-400">
            Sell / Bid
          </span>
          <span className="font-mono text-base font-bold text-zinc-100">
            {formatPrice(activeQuote.bid, activeMeta.decimals)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setOrderSide("BUY")}
          className={`rounded-lg border p-2.5 text-left transition-all ${
            orderSide === "BUY"
              ? "border-emerald-500 bg-emerald-500/15"
              : "border-zinc-800 bg-zinc-900/60 hover:border-zinc-700"
          }`}
        >
          <span className="block text-[10px] font-semibold uppercase text-emerald-400">
            Buy / Ask
          </span>
          <span className="font-mono text-base font-bold text-zinc-100">
            {formatPrice(activeQuote.ask, activeMeta.decimals)}
          </span>
        </button>
      </div>

      <form onSubmit={handlePlaceOrder} className="flex flex-1 flex-col gap-3.5">
        {/* Order Type Tabs */}
        <div className="grid grid-cols-3 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
          {(["MARKET", "LIMIT", "STOP"] as OrderType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setOrderType(t)}
              className={`rounded-md py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                orderType === t
                  ? "bg-zinc-800 text-amber-400"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Volume */}
        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">
            Volume (Lots)
          </label>
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={lots}
            onChange={(e) => setLots(e.target.value)}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-sm text-zinc-100 outline-none focus:border-amber-400"
          />
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {["0.01", "0.10", "0.50", "1.00"].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setLots(preset)}
                className="rounded border border-zinc-800 bg-zinc-900/80 py-1 font-mono text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Trigger Price */}
        {orderType !== "MARKET" && (
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">
              {orderType === "LIMIT" ? "Limit Price" : "Stop Trigger Price"}
            </label>
            <input
              type="number"
              step={Math.pow(10, -activeMeta.decimals)}
              value={limitPrice}
              onChange={(e) => setLimitPrice(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-sm text-zinc-100 outline-none focus:border-amber-400"
            />
          </div>
        )}

        {/* SL / TP */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">
              Stop Loss
            </label>
            <input
              type="number"
              step={Math.pow(10, -activeMeta.decimals)}
              placeholder="Optional"
              value={slInput}
              onChange={(e) => setSlInput(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-rose-400"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">
              Take Profit
            </label>
            <input
              type="number"
              step={Math.pow(10, -activeMeta.decimals)}
              placeholder="Optional"
              value={tpInput}
              onChange={(e) => setTpInput(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-emerald-400"
            />
          </div>
        </div>

        {/* Summary */}
        <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-900/50 p-3 font-mono text-xs">
          <div className="flex justify-between text-zinc-400">
            <span>Contract Value</span>
            <span className="text-zinc-200">
              {formatCurrency(estContractValue)}
            </span>
          </div>
          <div className="flex justify-between text-zinc-400">
            <span>Est. Margin (1:{activeMeta.leverage})</span>
            <span className="text-amber-400">{formatCurrency(estMargin)}</span>
          </div>
          <div className="flex justify-between text-zinc-400">
            <span>Spread</span>
            <span className="text-zinc-300">
              {(activeQuote.ask - activeQuote.bid).toFixed(activeMeta.decimals)}
            </span>
          </div>
        </div>

        <button
          type="submit"
          className={`mt-auto w-full rounded-lg py-3 font-mono text-sm font-bold tracking-wide text-zinc-950 transition-opacity hover:opacity-90 ${
            orderSide === "BUY" ? "bg-emerald-400" : "bg-rose-400"
          }`}
        >
          {orderSide} {parsedLots.toFixed(2)} {activeMeta.display}
          {orderType === "MARKET"
            ? ` @ ${formatPrice(execQuotePrice, activeMeta.decimals)}`
            : ` (${orderType})`}
        </button>
      </form>
    </div>
  );

  const renderChartSection = (isMobile: boolean) => (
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
                onClick={() => setTimeframe(tf)}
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
      {isMobile && (
        <div className="grid grid-cols-2 gap-2 border-t border-zinc-800/90 bg-zinc-950 p-3">
          <button
            onClick={() => {
              setOrderSide("SELL");
              setMobileTab("trade");
            }}
            className="flex flex-col items-center rounded-lg bg-rose-500/90 py-2 font-mono text-zinc-950 active:scale-[0.98]"
          >
            <span className="text-[10px] font-bold uppercase">Sell</span>
            <span className="text-sm font-black">
              {formatPrice(activeQuote.bid, activeMeta.decimals)}
            </span>
          </button>
          <button
            onClick={() => {
              setOrderSide("BUY");
              setMobileTab("trade");
            }}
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

  const renderBlotter = (cardMode: boolean) => (
    <div className="flex flex-1 flex-col border-t border-zinc-800/80 bg-zinc-950">
      <div className="flex items-center gap-1 border-b border-zinc-800/80 px-3 pt-2">
        {(
          [
            ["positions", `Open (${positions.length})`],
            ["pending", `Pending (${pendingOrders.length})`],
            ["history", `History (${tradeHistory.length})`],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            onClick={() => setBlotterTab(tabKey)}
            className={`border-b-2 px-2.5 pb-2 text-xs font-medium transition-colors ${
              blotterTab === tabKey
                ? "border-amber-400 text-amber-400"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* MOBILE CARD LAYOUT */}
      {cardMode ? (
        <div className="flex-1 space-y-2.5 overflow-auto p-3">
          {blotterTab === "positions" &&
            (positions.length === 0 ? (
              <p className="py-10 text-center font-mono text-xs text-zinc-500">
                No open positions
              </p>
            ) : (
              positions.map((pos) => {
                const meta = INSTRUMENTS[pos.symbol];
                const q = quotes[pos.symbol];
                const mark = pos.side === "BUY" ? q.bid : q.ask;
                const pnl =
                  (pos.side === "BUY"
                    ? mark - pos.entryPrice
                    : pos.entryPrice - mark) *
                  pos.lots *
                  meta.contractSize;

                return (
                  <div
                    key={pos.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 font-mono text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-zinc-100">
                          {meta.display}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            pos.side === "BUY"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-rose-500/15 text-rose-400"
                          }`}
                        >
                          {pos.side} {pos.lots.toFixed(2)}
                        </span>
                      </div>
                      <span
                        className={`font-bold ${
                          pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {pnl >= 0 ? "+" : ""}
                        {formatCurrency(pnl)}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                      <span>
                        {formatPrice(pos.entryPrice, meta.decimals)} →{" "}
                        <span className="text-zinc-200">
                          {formatPrice(mark, meta.decimals)}
                        </span>
                      </span>
                      <button
                        onClick={() => handleClosePosition(pos)}
                        className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:border-rose-500 hover:text-rose-400"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                );
              })
            ))}

          {blotterTab === "pending" &&
            (pendingOrders.length === 0 ? (
              <p className="py-10 text-center font-mono text-xs text-zinc-500">
                No pending orders
              </p>
            ) : (
              pendingOrders.map((ord) => {
                const meta = INSTRUMENTS[ord.symbol];
                return (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 font-mono text-xs"
                  >
                    <div>
                      <div className="font-bold text-zinc-100">
                        {meta.display}{" "}
                        <span
                          className={
                            ord.side === "BUY"
                              ? "text-emerald-400"
                              : "text-rose-400"
                          }
                        >
                          {ord.side} {ord.type}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-400">
                        {ord.lots.toFixed(2)} lots @{" "}
                        <span className="text-amber-400">
                          {formatPrice(ord.triggerPrice, meta.decimals)}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleCancelOrder(ord.id)}
                      className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-300"
                    >
                      Cancel
                    </button>
                  </div>
                );
              })
            ))}

          {blotterTab === "history" &&
            (tradeHistory.length === 0 ? (
              <p className="py-10 text-center font-mono text-xs text-zinc-500">
                No closed trades yet
              </p>
            ) : (
              tradeHistory.map((t) => {
                const meta = INSTRUMENTS[t.symbol];
                return (
                  <div
                    key={`${t.id}-${t.closedAt}`}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 font-mono text-xs"
                  >
                    <div>
                      <div className="font-bold text-zinc-200">
                        {meta.display}{" "}
                        <span
                          className={
                            t.side === "BUY"
                              ? "text-emerald-400"
                              : "text-rose-400"
                          }
                        >
                          {t.side} {t.lots.toFixed(2)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        {formatPrice(t.entryPrice, meta.decimals)} →{" "}
                        {formatPrice(t.exitPrice, meta.decimals)} • {t.closedAt}
                      </div>
                    </div>
                    <span
                      className={`font-bold ${
                        t.pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {t.pnl >= 0 ? "+" : ""}
                      {formatCurrency(t.pnl)}
                    </span>
                  </div>
                );
              })
            ))}
        </div>
      ) : (
        /* DESKTOP / TABLET TABLE LAYOUT */
        <div className="max-h-52 overflow-auto">
          {blotterTab === "positions" && (
            <table className="w-full text-left font-mono text-xs">
              <thead className="sticky top-0 bg-zinc-900/90 text-[10px] uppercase text-zinc-500">
                <tr>
                  <th className="px-3 py-2">Symbol</th>
                  <th className="px-3 py-2">Side</th>
                  <th className="px-3 py-2">Lots</th>
                  <th className="px-3 py-2">Entry</th>
                  <th className="px-3 py-2">Mark</th>
                  <th className="px-3 py-2 text-right">P&L</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-900">
                {positions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-6 text-center text-zinc-500"
                    >
                      No open positions
                    </td>
                  </tr>
                ) : (
                  positions.map((pos) => {
                    const meta = INSTRUMENTS[pos.symbol];
                    const q = quotes[pos.symbol];
                    const mark = pos.side === "BUY" ? q.bid : q.ask;
                    const pnl =
                      (pos.side === "BUY"
                        ? mark - pos.entryPrice
                        : pos.entryPrice - mark) *
                      pos.lots *
                      meta.contractSize;

                    return (
                      <tr key={pos.id} className="hover:bg-zinc-900/40">
                        <td className="px-3 py-2 font-semibold text-zinc-200">
                          {meta.display}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              pos.side === "BUY"
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-rose-500/15 text-rose-400"
                            }`}
                          >
                            {pos.side}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-zinc-300">
                          {pos.lots.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-zinc-400">
                          {formatPrice(pos.entryPrice, meta.decimals)}
                        </td>
                        <td className="px-3 py-2 text-zinc-200">
                          {formatPrice(mark, meta.decimals)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {pnl >= 0 ? "+" : ""}
                          {formatCurrency(pnl)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => handleClosePosition(pos)}
                            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-rose-500/50 hover:text-rose-400"
                          >
                            Close
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {blotterTab === "pending" && (
            <table className="w-full text-left font-mono text-xs">
              <thead className="sticky top-0 bg-zinc-900/90 text-[10px] uppercase text-zinc-500">
                <tr>
                  <th className="px-3 py-2">Symbol</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Lots</th>
                  <th className="px-3 py-2">Trigger</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-900">
                {pendingOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center text-zinc-500"
                    >
                      No pending orders
                    </td>
                  </tr>
                ) : (
                  pendingOrders.map((ord) => {
                    const meta = INSTRUMENTS[ord.symbol];
                    return (
                      <tr key={ord.id} className="hover:bg-zinc-900/40">
                        <td className="px-3 py-2 font-semibold text-zinc-200">
                          {meta.display}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={
                              ord.side === "BUY"
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }
                          >
                            {ord.side} {ord.type}
                          </span>
                        </td>
                        <td className="px-3 py-2">{ord.lots.toFixed(2)}</td>
                        <td className="px-3 py-2 text-amber-400">
                          {formatPrice(ord.triggerPrice, meta.decimals)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => handleCancelOrder(ord.id)}
                            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-rose-500/50 hover:text-rose-400"
                          >
                            Cancel
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {blotterTab === "history" && (
            <table className="w-full text-left font-mono text-xs">
              <thead className="sticky top-0 bg-zinc-900/90 text-[10px] uppercase text-zinc-500">
                <tr>
                  <th className="px-3 py-2">Symbol</th>
                  <th className="px-3 py-2">Side</th>
                  <th className="px-3 py-2">Lots</th>
                  <th className="px-3 py-2">Entry</th>
                  <th className="px-3 py-2">Exit</th>
                  <th className="px-3 py-2 text-right">Realized P&L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-900">
                {tradeHistory.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-6 text-center text-zinc-500"
                    >
                      No closed trades yet
                    </td>
                  </tr>
                ) : (
                  tradeHistory.map((t) => {
                    const meta = INSTRUMENTS[t.symbol];
                    return (
                      <tr key={`${t.id}-${t.closedAt}`}>
                        <td className="px-3 py-2 font-semibold text-zinc-200">
                          {meta.display}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={
                              t.side === "BUY"
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }
                          >
                            {t.side}
                          </span>
                        </td>
                        <td className="px-3 py-2">{t.lots.toFixed(2)}</td>
                        <td className="px-3 py-2 text-zinc-400">
                          {formatPrice(t.entryPrice, meta.decimals)}
                        </td>
                        <td className="px-3 py-2 text-zinc-200">
                          {formatPrice(t.exitPrice, meta.decimals)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            t.pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {t.pnl >= 0 ? "+" : ""}
                          {formatCurrency(t.pnl)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );

  // ============================================================================
  // INNER TRADING APP (ADAPTS TO DESKTOP / TABLET / MOBILE)
  // ============================================================================

  const renderAppContent = () => (
    <div className="relative flex h-full w-full flex-col bg-zinc-950 text-zinc-100 selection:bg-amber-400/20">
      {/* APP HEADER */}
      <header className="flex items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-950 px-3 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-400 font-mono text-[11px] font-black text-zinc-950">
            Au
          </div>
          <span className="font-mono text-xs font-bold tracking-wider text-zinc-100 sm:text-sm">
            AURUM <span className="text-amber-400">// PRO</span>
          </span>

          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-medium">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                feedStatus === "live"
                  ? "animate-pulse bg-emerald-400"
                  : feedStatus === "simulated"
                    ? "bg-amber-400"
                    : "bg-zinc-500"
              }`}
            />
            {feedStatus === "live"
              ? "LIVE"
              : feedStatus === "simulated"
                ? "SIM"
                : "..."}
          </span>
        </div>

        {/* Account Metrics */}
        <div className="flex items-center gap-4 font-mono text-[11px]">
          {effectiveView !== "mobile" && (
            <div>
              <span className="block text-[9px] uppercase text-zinc-500">
                Balance
              </span>
              <span className="font-semibold text-zinc-200">
                {formatCurrency(balance)}
              </span>
            </div>
          )}
          <div className="text-right">
            <span className="block text-[9px] uppercase text-zinc-500">
              Equity
            </span>
            <span className="font-semibold text-zinc-100">
              {formatCurrency(portfolio.equity)}
            </span>
          </div>
          <div className="text-right">
            <span className="block text-[9px] uppercase text-zinc-500">
              P&L
            </span>
            <span
              className={`font-semibold ${
                portfolio.floatingPnl >= 0
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              {portfolio.floatingPnl >= 0 ? "+" : ""}
              {formatCurrency(portfolio.floatingPnl)}
            </span>
          </div>
          {effectiveView === "desktop" && (
            <>
              <div>
                <span className="block text-[9px] uppercase text-zinc-500">
                  Free Margin
                </span>
                <span className="font-semibold text-zinc-300">
                  {formatCurrency(portfolio.freeMargin)}
                </span>
              </div>
              <div className="text-[10px] text-zinc-500">{lastUpdated}</div>
            </>
          )}
        </div>
      </header>

      {/* ==================== MOBILE VIEW ==================== */}
      {effectiveView === "mobile" && (
        <>
          <div className="flex flex-1 flex-col overflow-auto">
            {mobileTab === "markets" && (
              <div className="divide-y divide-zinc-900">
                {SYMBOL_LIST.map((sym) => {
                  const m = INSTRUMENTS[sym];
                  const q = quotes[sym];
                  const isSelected = sym === activeSymbol;
                  return (
                    <button
                      key={sym}
                      onClick={() => {
                        setActiveSymbol(sym);
                        setMobileTab("chart");
                      }}
                      className={`flex w-full items-center justify-between px-4 py-3.5 text-left ${
                        isSelected
                          ? "bg-zinc-900/90 border-l-2 border-l-amber-400"
                          : "hover:bg-zinc-900/40"
                      }`}
                    >
                      <div>
                        <div className="font-mono text-sm font-bold text-zinc-100">
                          {m.display}
                        </div>
                        <div className="text-xs text-zinc-500">
                          {m.name} • {m.category}
                        </div>
                      </div>
                      <div className="text-right font-mono">
                        <div
                          className={`text-sm font-bold ${
                            q.direction === "up"
                              ? "text-emerald-400"
                              : q.direction === "down"
                                ? "text-rose-400"
                                : "text-zinc-200"
                          }`}
                        >
                          {formatPrice(q.mid, m.decimals)}
                        </div>
                        <div
                          className={`text-[11px] ${
                            q.changePct >= 0
                              ? "text-emerald-500"
                              : "text-rose-500"
                          }`}
                        >
                          {q.changePct >= 0 ? "+" : ""}
                          {q.changePct.toFixed(2)}%
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {mobileTab === "chart" && renderChartSection(true)}
            {mobileTab === "trade" && renderOrderTicket()}
            {mobileTab === "positions" && renderBlotter(true)}
          </div>

          {/* Mobile Bottom Navigation */}
          <nav className="grid grid-cols-4 border-t border-zinc-800 bg-zinc-950/95 px-1 py-2">
            {(
              [
                ["markets", "Markets"],
                ["chart", "Chart"],
                ["trade", "Trade"],
                ["positions", `Orders (${positions.length})`],
              ] as [MobileTab, string][]
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                onClick={() => setMobileTab(tabKey)}
                className={`flex flex-col items-center justify-center rounded-md py-1 font-mono text-[11px] font-semibold transition-colors ${
                  mobileTab === tabKey
                    ? "text-amber-400"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <span>{label}</span>
                {mobileTab === tabKey && (
                  <span className="mt-1 h-0.5 w-5 rounded-full bg-amber-400" />
                )}
              </button>
            ))}
          </nav>
        </>
      )}

      {/* ==================== TABLET VIEW ==================== */}
      {effectiveView === "tablet" && (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Horizontal Scrollable Market Strip */}
          <div className="flex gap-2 overflow-x-auto border-b border-zinc-800/80 bg-zinc-950 px-3 py-2">
            {SYMBOL_LIST.map((sym) => {
              const m = INSTRUMENTS[sym];
              const q = quotes[sym];
              const isSelected = sym === activeSymbol;
              return (
                <button
                  key={sym}
                  onClick={() => setActiveSymbol(sym)}
                  className={`flex shrink-0 items-center gap-3 rounded-lg border px-3 py-1.5 font-mono transition-colors ${
                    isSelected
                      ? "border-amber-400/60 bg-zinc-900"
                      : "border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700"
                  }`}
                >
                  <span className="text-xs font-bold text-zinc-100">
                    {m.display}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      q.direction === "up"
                        ? "text-emerald-400"
                        : q.direction === "down"
                          ? "text-rose-400"
                          : "text-zinc-200"
                    }`}
                  >
                    {formatPrice(q.mid, m.decimals)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid flex-1 grid-cols-12 overflow-auto">
            <section className="col-span-7 flex flex-col border-r border-zinc-800/80">
              {renderChartSection(false)}
              {renderBlotter(false)}
            </section>
            <aside className="col-span-5">{renderOrderTicket()}</aside>
          </div>
        </div>
      )}

      {/* ==================== DESKTOP VIEW ==================== */}
      {effectiveView === "desktop" && (
        <div className="grid flex-1 grid-cols-12 overflow-hidden">
          {/* Watchlist */}
          <aside className="col-span-2 overflow-y-auto border-r border-zinc-800/80 bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Markets
              </span>
              <span className="font-mono text-[10px] text-zinc-500">
                {SYMBOL_LIST.length} pairs
              </span>
            </div>
            <div className="divide-y divide-zinc-900">
              {SYMBOL_LIST.map((sym) => {
                const m = INSTRUMENTS[sym];
                const q = quotes[sym];
                const isSelected = sym === activeSymbol;
                return (
                  <button
                    key={sym}
                    onClick={() => setActiveSymbol(sym)}
                    className={`flex w-full items-center justify-between px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? "border-l-2 border-l-amber-400 bg-zinc-900/90"
                        : "hover:bg-zinc-900/50"
                    }`}
                  >
                    <div>
                      <div className="font-mono text-xs font-bold text-zinc-100">
                        {m.display}
                      </div>
                      <p className="text-[11px] text-zinc-500">{m.name}</p>
                    </div>
                    <div className="text-right font-mono">
                      <div
                        className={`text-xs font-semibold ${
                          q.direction === "up"
                            ? "text-emerald-400"
                            : q.direction === "down"
                              ? "text-rose-400"
                              : "text-zinc-200"
                        }`}
                      >
                        {formatPrice(q.mid, m.decimals)}
                      </div>
                      <div
                        className={`text-[10px] ${
                          q.changePct >= 0
                            ? "text-emerald-500"
                            : "text-rose-500"
                        }`}
                      >
                        {q.changePct >= 0 ? "+" : ""}
                        {q.changePct.toFixed(2)}%
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Chart + Blotter */}
          <section className="col-span-7 flex flex-col border-r border-zinc-800/80">
            {renderChartSection(false)}
            {renderBlotter(false)}
          </section>

          {/* Order Ticket */}
          <aside className="col-span-3">{renderOrderTicket()}</aside>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="absolute bottom-14 right-3 z-50 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 font-mono text-[11px] text-zinc-100 shadow-2xl sm:bottom-4">
          {toast}
        </div>
      )}
    </div>
  );

  // ============================================================================
  // OUTER PREVIEW SHELL (DESKTOP / TABLET / MOBILE SWITCHER)
  // ============================================================================

  return (
    <div className="flex min-h-screen flex-col bg-zinc-900 text-zinc-100">
      {/* Client Preview Toolbar (hidden on tiny real mobile screens) */}
      <div className="hidden items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4 py-2 sm:flex">
        <span className="font-mono text-[11px] text-zinc-400">
          PROTOTYPE PREVIEW MODE
        </span>

        <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1">
          {(
            [
              ["desktop", "Desktop (Full)"],
              ["tablet", "Tablet (820px)"],
              ["mobile", "Mobile (390px)"],
            ] as [ViewportMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => setPreviewMode(mode)}
              className={`rounded-md px-3 py-1 font-mono text-[11px] font-semibold transition-colors ${
                previewMode === mode
                  ? "bg-amber-400 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="font-mono text-[11px] text-zinc-500">
          Active Layout:{" "}
          <strong className="uppercase text-zinc-300">{effectiveView}</strong>
        </span>
      </div>

      {/* Preview Stage */}
      {previewMode === "desktop" ? (
        <main className="flex flex-1 flex-col">{renderAppContent()}</main>
      ) : previewMode === "tablet" ? (
        <main className="flex flex-1 items-center justify-center bg-[radial-gradient(circle_at_top,#27272a_0%,#09090b_70%)] p-6">
          <div className="flex h-[840px] w-full max-w-[820px] flex-col overflow-hidden rounded-[28px] border-[10px] border-zinc-800 bg-zinc-950 shadow-2xl ring-1 ring-zinc-700/60">
            {renderAppContent()}
          </div>
        </main>
      ) : (
        <main className="flex flex-1 items-center justify-center bg-[radial-gradient(circle_at_top,#27272a_0%,#09090b_70%)] p-6">
          <div className="relative flex h-[780px] w-[390px] flex-col overflow-hidden rounded-[44px] border-[10px] border-zinc-800 bg-zinc-950 shadow-2xl ring-1 ring-zinc-700/60">
            {/* Phone Status Bar / Dynamic Island */}
            <div className="flex items-center justify-between bg-zinc-950 px-6 pb-1.5 pt-2.5 font-mono text-[10px] font-semibold text-zinc-300">
              <span>9:41</span>
              <div className="h-4 w-24 rounded-full bg-zinc-900 ring-1 ring-zinc-800" />
              <span>5G 100%</span>
            </div>

            <div className="flex flex-1 flex-col overflow-hidden">
              {renderAppContent()}
            </div>

            {/* Home Indicator */}
            <div className="flex justify-center bg-zinc-950 pb-2 pt-1">
              <div className="h-1 w-28 rounded-full bg-zinc-700" />
            </div>
          </div>
        </main>
      )}
    </div>
  );
}