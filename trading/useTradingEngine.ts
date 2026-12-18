"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Candle,
  ClosedTrade,
  FeedStatus,
  INSTRUMENTS,
  OrderType,
  PendingOrder,
  Position,
  Quote,
  Side,
  SYMBOL_LIST,
  SymbolKey,
  TF_SECONDS,
  Timeframe,
  XauTick,
  formatCurrency,
  formatPrice,
  generateInitialCandles,
} from "./types";

export interface PlaceOrderParams {
  side: Side;
  orderType: OrderType;
  lots: number;
  limitPrice?: number;
  sl: number | null;
  tp: number | null;
}

export interface AccountConfig {
  initialBalance?: number;
  initialSymbol?: SymbolKey;
  initialTimeframe?: Timeframe;
  initialPositions?: Position[];
}

// ============================================================================
// 1. SHARED LIVE MARKET FEED + LIVE CLOCK
// ============================================================================

export function useMarketFeed() {
  const [feedStatus, setFeedStatus] = useState<FeedStatus>("connecting");
  const [lastUpdated, setLastUpdated] = useState<string>("--:--:--");
  const [clockTime, setClockTime] = useState<string>("--:--");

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

  useEffect(() => {
    let isMounted = true;

    const tickMarket = async () => {
      const now = new Date();
      setClockTime(
        now.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      );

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
      setLastUpdated(now.toLocaleTimeString("en-US", { hour12: false }));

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

  return { quotes, feedStatus, lastUpdated, clockTime };
}

// ============================================================================
// 2. INDEPENDENT PER-ACCOUNT ENGINE
// ============================================================================

export function useAccountEngine(
  quotes: Record<SymbolKey, Quote>,
  config?: AccountConfig
) {
  const [activeSymbol, setActiveSymbol] = useState<SymbolKey>(
    config?.initialSymbol ?? "XAUUSD"
  );
  const [timeframe, setTimeframe] = useState<Timeframe>(
    config?.initialTimeframe ?? "5M"
  );
  const [toast, setToast] = useState<string | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [balance, setBalance] = useState<number>(
    config?.initialBalance ?? 100000
  );
  const [positions, setPositions] = useState<Position[]>(
    config?.initialPositions ?? [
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
    ]
  );
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);
  const [tradeHistory, setTradeHistory] = useState<ClosedTrade[]>([]);

  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;

  const activeMeta = INSTRUMENTS[activeSymbol];
  const activeQuote = quotes[activeSymbol];

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  useEffect(() => {
    const anchor = quotesRef.current[activeSymbol].mid;
    setCandles(
      generateInitialCandles(INSTRUMENTS[activeSymbol], timeframe, anchor)
    );
  }, [activeSymbol, timeframe]);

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

  // Edit Equity directly -> back-calculates Balance while keeping live market P&L intact
  const setTargetEquity = (targetEquity: number) => {
    if (Number.isNaN(targetEquity) || targetEquity < 0) return;
    setBalance(targetEquity - portfolio.floatingPnl);
    showToast(`Equity set to ${formatCurrency(targetEquity)}`);
  };

  const placeOrder = ({
    side,
    orderType,
    lots,
    limitPrice,
    sl,
    tp,
  }: PlaceOrderParams): "positions" | "pending" | null => {
    if (lots <= 0 || Number.isNaN(lots)) return null;

    const execQuotePrice = side === "BUY" ? activeQuote.ask : activeQuote.bid;
    const estMargin =
      (execQuotePrice * lots * activeMeta.contractSize) / activeMeta.leverage;
    const nowTime = new Date().toLocaleTimeString("en-US", { hour12: false });

    if (orderType === "MARKET") {
      if (estMargin > portfolio.freeMargin) {
        showToast("Insufficient free margin for this order.");
        return null;
      }

      const newPos: Position = {
        id: `POS-${Math.floor(1000 + Math.random() * 9000)}`,
        symbol: activeSymbol,
        side,
        lots,
        entryPrice: execQuotePrice,
        sl,
        tp,
        openedAt: nowTime,
      };
      setPositions((prev) => [newPos, ...prev]);
      showToast(
        `${side} ${lots} ${activeMeta.display} @ ${formatPrice(
          execQuotePrice,
          activeMeta.decimals
        )}`
      );
      return "positions";
    }

    if (!limitPrice || Number.isNaN(limitPrice) || limitPrice <= 0) {
      showToast("Enter a valid trigger price.");
      return null;
    }

    const newOrd: PendingOrder = {
      id: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
      symbol: activeSymbol,
      side,
      type: orderType,
      lots,
      triggerPrice: limitPrice,
      sl,
      tp,
      createdAt: nowTime,
    };
    setPendingOrders((prev) => [newOrd, ...prev]);
    showToast(`Placed ${side} ${orderType} ${lots} ${activeMeta.display}`);
    return "pending";
  };

  const closePosition = (pos: Position) => {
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

  const cancelOrder = (id: string) => {
    setPendingOrders((prev) => prev.filter((o) => o.id !== id));
    showToast(`Cancelled order ${id}`);
  };

  return {
    activeSymbol,
    setActiveSymbol,
    activeMeta,
    activeQuote,
    timeframe,
    setTimeframe,
    candles,
    balance,
    positions,
    pendingOrders,
    tradeHistory,
    portfolio,
    toast,
    setTargetEquity,
    placeOrder,
    closePosition,
    cancelOrder,
  };
}

export function useTradingEngine(config?: AccountConfig) {
  const feed = useMarketFeed();
  const account = useAccountEngine(feed.quotes, config);
  return { ...feed, ...account };
}