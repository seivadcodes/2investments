// ============================================================================
// TYPES & CONFIG
// ============================================================================

export type SymbolKey = "XAUUSD" | "XAGUSD" | "EURUSD" | "GBPUSD" | "BTCUSD" | "US30";
export type Timeframe = "1M" | "5M" | "15M" | "1H" | "4H" | "1D";
export type ChartType = "candle" | "area";
export type OrderType = "MARKET" | "LIMIT" | "STOP";
export type Side = "BUY" | "SELL";
export type FeedStatus = "connecting" | "live" | "simulated";
export type ViewportMode = "desktop" | "tablet" | "mobile";
export type MobileTab = "markets" | "chart" | "trade" | "positions";

export interface XauTick {
  bid?: number;
  ask?: number;
  mid?: number;
  dayDiffPercent?: number;
  high?: number;
  low?: number;
}

export interface InstrumentMeta {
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

export interface Quote {
  bid: number;
  ask: number;
  mid: number;
  openDay: number;
  changePct: number;
  direction: "up" | "down" | "neutral";
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface Position {
  id: string;
  symbol: SymbolKey;
  side: Side;
  lots: number;
  entryPrice: number;
  sl: number | null;
  tp: number | null;
  openedAt: string;
}

export interface PendingOrder {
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

export interface ClosedTrade {
  id: string;
  symbol: SymbolKey;
  side: Side;
  lots: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  closedAt: string;
}

export const INSTRUMENTS: Record<SymbolKey, InstrumentMeta> = {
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

export const SYMBOL_LIST = Object.keys(INSTRUMENTS) as SymbolKey[];
export const TIMEFRAMES: Timeframe[] = ["1M", "5M", "15M", "1H", "4H", "1D"];
export const TF_SECONDS: Record<Timeframe, number> = {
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

export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function generateInitialCandles(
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

export function computeEMA(candles: Candle[], period = 20): (number | null)[] {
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

export function formatPrice(val: number, decimals: number): string {
  return val.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCurrency(val: number): string {
  const sign = val < 0 ? "-" : "";
  return `${sign}$${Math.abs(val).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCandleTime(unixSec: number, tf: Timeframe): string {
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