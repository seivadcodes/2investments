"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  FeedStatus,
  INSTRUMENTS,
  OrderType,
  Position,
  Quote,
  SYMBOL_LIST,
  Side,
  SymbolKey,
  Timeframe,
  formatCurrency,
  formatPrice,
} from "./types";
import { useAccountEngine } from "./useTradingEngine";
import { TradingChart } from "./TradingChart";

export type MobileNavTab = "watchlist" | "chart" | "depth" | "account" | "profile";
export type DeviceModel = "iphone15" | "pixel" | "iphoneSE";

export interface PhoneProfile {
  id: string;
  label: string;
  accountNumber: string;
  device: DeviceModel;
  initialBalance: number;
  initialSymbol: SymbolKey;
  initialTimeframe?: Timeframe;
  defaultTab: MobileNavTab;
  initialPositions: Position[];
}

const DEVICE_SPECS: Record<
  DeviceModel,
  {
    name: string;
    width: number;
    height: number;
    radius: number;
    notch: "island" | "punch" | "none";
  }
> = {
  iphone15: { name: "iPhone 15 Pro", width: 390, height: 780, radius: 44, notch: "island" },
  pixel: { name: "Pixel 8", width: 360, height: 740, radius: 34, notch: "punch" },
  iphoneSE: { name: "iPhone SE", width: 375, height: 667, radius: 28, notch: "none" },
};

interface MobilePhoneProps {
  profile: PhoneProfile;
  quotes: Record<SymbolKey, Quote>;
  feedStatus: FeedStatus;
  lastUpdated: string;
  clockTime: string;
  isRecording: boolean;
  onToggleRecord: (id: string, el: HTMLDivElement | null, filename: string) => void;
  onRemove?: (id: string) => void;
}

export function MobilePhone({
  profile,
  quotes,
  feedStatus,
  lastUpdated,
  clockTime,
  isRecording,
  onToggleRecord,
  onRemove,
}: MobilePhoneProps) {
  const {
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
    portfolio,
    toast,
    setTargetEquity,
    placeOrder,
    closePosition,
    cancelOrder,
  } = useAccountEngine(quotes, {
    initialBalance: profile.initialBalance,
    initialSymbol: profile.initialSymbol,
    initialTimeframe: profile.initialTimeframe ?? "5M",
    initialPositions: profile.initialPositions,
  });

  const phoneFrameRef = useRef<HTMLDivElement | null>(null);

  const [mobileTab, setMobileTab] = useState<MobileNavTab>(profile.defaultTab);
  const [expandedPosId, setExpandedPosId] = useState<string | null>(null);
  const [sortPnlDesc, setSortPnlDesc] = useState<boolean>(false);

  // Editable Equity input state
  const [editingEquity, setEditingEquity] = useState<boolean>(false);
  const [equityDraft, setEquityDraft] = useState<string>("");

  // Order ticket state
  const [orderSide, setOrderSide] = useState<Side>("BUY");
  const [orderType, setOrderType] = useState<OrderType>("MARKET");
  const [lots, setLots] = useState<string>("0.50");
  const [limitPrice, setLimitPrice] = useState<string>("");
  const [slInput, setSlInput] = useState<string>("");
  const [tpInput, setTpInput] = useState<string>("");

  useEffect(() => {
    setLimitPrice(activeQuote.mid.toFixed(activeMeta.decimals));
    setSlInput("");
    setTpInput("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSymbol]);

  const spec = DEVICE_SPECS[profile.device];
  const isLightScreen = mobileTab === "account";

  const marginLevel =
    portfolio.usedMargin > 0
      ? (portfolio.equity / portfolio.usedMargin) * 100
      : 0;

  const parsedLots = Math.max(0.01, parseFloat(lots) || 0);
  const execQuotePrice = orderSide === "BUY" ? activeQuote.ask : activeQuote.bid;
  const estContractValue = execQuotePrice * parsedLots * activeMeta.contractSize;
  const estMargin = estContractValue / activeMeta.leverage;

  const formatSpacedNum = (val: number) =>
    val
      .toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
      .replace(/,/g, " ");

  const applyEquityEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(equityDraft.replace(/[^0-9.-]/g, ""));
    if (!Number.isNaN(num) && num >= 0) {
      setTargetEquity(num);
    }
    setEditingEquity(false);
  };

  const handleOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = placeOrder({
      side: orderSide,
      orderType,
      lots: parsedLots,
      limitPrice: parseFloat(limitPrice),
      sl: slInput.trim() ? parseFloat(slInput) : null,
      tp: tpInput.trim() ? parseFloat(tpInput) : null,
    });
    if (res) setMobileTab("account");
  };

  const handleQuickOrder = (side: Side, quickLots: number, instant: boolean) => {
    if (instant) {
      placeOrder({
        side,
        orderType: "MARKET",
        lots: quickLots,
        sl: null,
        tp: null,
      });
    } else {
      setOrderSide(side);
      setLots(quickLots.toFixed(2));
      setMobileTab("depth");
    }
  };

  const sortedPositions = [...positions].sort((a, b) => {
    if (!sortPnlDesc) return 0;
    const calc = (p: Position) => {
      const q = quotes[p.symbol];
      const m = INSTRUMENTS[p.symbol];
      const mark = p.side === "BUY" ? q.bid : q.ask;
      return (
        (p.side === "BUY" ? mark - p.entryPrice : p.entryPrice - mark) *
        p.lots *
        m.contractSize
      );
    };
    return calc(b) - calc(a);
  });

  const summaryRows: [string, string][] = [
    ["Balance:", formatSpacedNum(balance)],
    ["Equity:", formatSpacedNum(portfolio.equity)],
    ["Free margin:", formatSpacedNum(portfolio.freeMargin)],
    ["Margin Level (%):", marginLevel > 0 ? marginLevel.toFixed(2) : "0.00"],
    ["Margin:", formatSpacedNum(portfolio.usedMargin)],
  ];

  return (
    <div className="flex flex-col items-center gap-2">
      {/* Controls Bar Above Phone: Label + Editable Equity + Record + Remove */}
      <div
        className="flex w-full flex-wrap items-center justify-between gap-2 px-1 font-mono text-xs"
        style={{ maxWidth: `${spec.width}px` }}
      >
        <div>
          <span className="font-bold text-zinc-100">{profile.label}</span>
          <span className="ml-1.5 text-[10px] text-zinc-400">
            #{profile.accountNumber}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Inline Equity Editor */}
          {editingEquity ? (
            <form onSubmit={applyEquityEdit} className="flex items-center gap-1">
              <input
                type="number"
                step="any"
                autoFocus
                value={equityDraft}
                onChange={(e) => setEquityDraft(e.target.value)}
                onBlur={() => setEditingEquity(false)}
                className="w-24 rounded border border-amber-400 bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-100 outline-none"
              />
              <button
                type="submit"
                onMouseDown={(e) => e.preventDefault()}
                className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950"
              >
                Set
              </button>
            </form>
          ) : (
            <button
              onClick={() => {
                setEquityDraft(portfolio.equity.toFixed(2));
                setEditingEquity(true);
              }}
              title="Click to edit Equity (auto-recalculates Balance, Free Margin & Margin Level)"
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-amber-400 hover:border-amber-400"
            >
              Eq: {formatCurrency(portfolio.equity)} ✎
            </button>
          )}

          {/* Per-Phone Screen Recorder Button */}
          <button
            onClick={() =>
              onToggleRecord(
                profile.id,
                phoneFrameRef.current,
                `${profile.label.toLowerCase().replace(/\s+/g, "-")}-${profile.accountNumber}`
              )
            }
            className={`rounded px-2 py-0.5 text-[10px] font-bold transition-colors ${
              isRecording
                ? "animate-pulse bg-rose-600 text-white"
                : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-rose-500 hover:text-rose-400"
            }`}
          >
            {isRecording ? "■ Stop" : "● Rec"}
          </button>

          {onRemove && (
            <button
              onClick={() => onRemove(profile.id)}
              className="rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-500 hover:border-rose-500 hover:text-rose-400"
              title="Remove Phone"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Physical Phone Frame (Target for CropTarget Screen Recording) */}
      <div
        ref={phoneFrameRef}
        style={{
          width: `${spec.width}px`,
          height: `${spec.height}px`,
          borderRadius: `${spec.radius}px`,
          border: isRecording ? "10px solid #e11d48" : "10px solid #3f3f46",
          boxShadow: "0 24px 55px rgba(0,0,0,0.6)",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          backgroundColor: isLightScreen ? "#ffffff" : "#05070a",
          color: isLightScreen ? "#111827" : "#f4f4f5",
        }}
      >
        {/* Live Status Bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 22px 6px",
            fontSize: "11px",
            fontWeight: 600,
            backgroundColor: isLightScreen ? "#ffffff" : "#080b10",
            color: isLightScreen ? "#111827" : "#d4d4d8",
          }}
        >
          <span>{clockTime}</span>
          {spec.notch === "island" && (
            <div
              style={{
                height: "16px",
                width: "84px",
                borderRadius: "9999px",
                backgroundColor: "#09090b",
              }}
            />
          )}
          {spec.notch === "punch" && (
            <div
              style={{
                height: "12px",
                width: "12px",
                borderRadius: "9999px",
                backgroundColor: "#09090b",
              }}
            />
          )}
          <span>5G 98%</span>
        </div>

        {/* Active Screen Content */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* WATCHLIST TAB */}
          {mobileTab === "watchlist" && (
            <div className="flex flex-1 flex-col overflow-auto bg-[#05070a]">
              <div className="border-b border-zinc-800 px-4 py-2.5 font-mono text-xs font-bold text-zinc-200">
                Markets • #{profile.accountNumber}
              </div>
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
                      className={`flex w-full items-center justify-between px-4 py-3 text-left ${
                        isSelected
                          ? "border-l-2 border-l-sky-400 bg-zinc-900/90"
                          : "hover:bg-zinc-900/40"
                      }`}
                    >
                      <div>
                        <div className="font-mono text-sm font-bold text-zinc-100">
                          {m.display}
                        </div>
                        <div className="text-[11px] text-zinc-500">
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
            </div>
          )}

          {/* CHART TAB */}
          {mobileTab === "chart" && (
            <TradingChart
              activeMeta={activeMeta}
              activeQuote={activeQuote}
              candles={candles}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              openPositions={positions}
              onClosePosition={closePosition}
              isMobile={true}
              onOpenWatchlist={() => setMobileTab("watchlist")}
              onQuickOrder={handleQuickOrder}
            />
          )}

          {/* ORDER TICKET / DEPTH TAB */}
          {mobileTab === "depth" && (
            <div className="flex flex-1 flex-col overflow-auto bg-zinc-950 p-4 text-zinc-100">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  New Order • {activeMeta.display}
                </h2>
                <span className="font-mono text-[10px] text-zinc-500">
                  1 Lot = {activeMeta.unit}
                </span>
              </div>

              <div className="mb-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOrderSide("SELL")}
                  className={`rounded-lg border p-2 text-left ${
                    orderSide === "SELL"
                      ? "border-rose-500 bg-rose-500/15"
                      : "border-zinc-800 bg-zinc-900/60"
                  }`}
                >
                  <span className="block text-[10px] font-semibold uppercase text-rose-400">
                    Sell / Bid
                  </span>
                  <span className="font-mono text-sm font-bold text-zinc-100">
                    {formatPrice(activeQuote.bid, activeMeta.decimals)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrderSide("BUY")}
                  className={`rounded-lg border p-2 text-left ${
                    orderSide === "BUY"
                      ? "border-emerald-500 bg-emerald-500/15"
                      : "border-zinc-800 bg-zinc-900/60"
                  }`}
                >
                  <span className="block text-[10px] font-semibold uppercase text-emerald-400">
                    Buy / Ask
                  </span>
                  <span className="font-mono text-sm font-bold text-zinc-100">
                    {formatPrice(activeQuote.ask, activeMeta.decimals)}
                  </span>
                </button>
              </div>

              <form onSubmit={handleOrderSubmit} className="flex flex-1 flex-col gap-3">
                <div className="grid grid-cols-3 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
                  {(["MARKET", "LIMIT", "STOP"] as OrderType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setOrderType(t)}
                      className={`rounded-md py-1 font-mono text-[11px] font-semibold ${
                        orderType === t
                          ? "bg-zinc-800 text-amber-400"
                          : "text-zinc-400"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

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
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 font-mono text-sm text-zinc-100 outline-none focus:border-amber-400"
                  />
                </div>

                {orderType !== "MARKET" && (
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">
                      Trigger Price
                    </label>
                    <input
                      type="number"
                      step={Math.pow(10, -activeMeta.decimals)}
                      value={limitPrice}
                      onChange={(e) => setLimitPrice(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 font-mono text-sm text-zinc-100 outline-none focus:border-amber-400"
                    />
                  </div>
                )}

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
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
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
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5 font-mono text-[11px]">
                  <div className="flex justify-between text-zinc-400">
                    <span>Est. Margin</span>
                    <span className="text-amber-400">{formatCurrency(estMargin)}</span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span>Free Margin</span>
                    <span className="text-zinc-200">{formatCurrency(portfolio.freeMargin)}</span>
                  </div>
                </div>

                <button
                  type="submit"
                  className={`mt-auto w-full rounded-lg py-2.5 font-mono text-xs font-bold text-zinc-950 ${
                    orderSide === "BUY" ? "bg-emerald-400" : "bg-rose-400"
                  }`}
                >
                  {orderSide} {parsedLots.toFixed(2)} {activeMeta.display}
                </button>
              </form>
            </div>
          )}

          {/* WHITE MT5 TRADE TAB */}
          {mobileTab === "account" && (
            <div
              className="flex flex-1 flex-col overflow-hidden"
              style={{ backgroundColor: "#ffffff", color: "#111827" }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 16px",
                  borderBottom: "1px solid #f1f5f9",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                  <button
                    onClick={() => setMobileTab("watchlist")}
                    style={{
                      fontSize: "20px",
                      lineHeight: 1,
                      color: "#1f2937",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                    }}
                  >
                    ☰
                  </button>
                  <div>
                    <div style={{ fontSize: "12px", fontWeight: 500, color: "#4b5563" }}>
                      Trade
                    </div>
                    <div
                      style={{
                        fontSize: "17px",
                        fontWeight: 700,
                        color: portfolio.floatingPnl >= 0 ? "#1d74e8" : "#d93025",
                      }}
                    >
                      {portfolio.floatingPnl >= 0 ? "" : "-"}
                      {Math.abs(portfolio.floatingPnl).toFixed(2)} USD
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                  <button
                    onClick={() => setSortPnlDesc((v) => !v)}
                    style={{
                      fontSize: "19px",
                      color: sortPnlDesc ? "#1d74e8" : "#374151",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                    }}
                  >
                    ⇅
                  </button>
                  <button
                    onClick={() => setMobileTab("depth")}
                    style={{
                      width: "24px",
                      height: "24px",
                      borderRadius: "4px",
                      border: "1.5px solid #374151",
                      color: "#374151",
                      fontSize: "15px",
                      fontWeight: 700,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: "transparent",
                      cursor: "pointer",
                    }}
                  >
                    +
                  </button>
                </div>
              </div>

              <div style={{ padding: "10px 16px" }}>
                {summaryRows.map(([label, value]) => (
                  <div
                    key={label}
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      gap: "8px",
                      marginBottom: "7px",
                      fontSize: "13px",
                    }}
                  >
                    <span style={{ fontWeight: 700, color: "#111827", flexShrink: 0 }}>
                      {label}
                    </span>
                    <span
                      style={{
                        flex: 1,
                        borderBottom: "1.5px dotted #e5e7eb",
                        transform: "translateY(-3px)",
                      }}
                    />
                    <span style={{ fontWeight: 700, color: "#111827", flexShrink: 0 }}>
                      {value}
                    </span>
                  </div>
                ))}
              </div>

              <div
                style={{
                  backgroundColor: "#f3f4f6",
                  borderTop: "1px solid #e5e7eb",
                  borderBottom: "1px solid #e5e7eb",
                  padding: "5px 16px",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#6b7280",
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>Positions</span>
                {pendingOrders.length > 0 && (
                  <span style={{ color: "#1d74e8" }}>
                    Pending: {pendingOrders.length}
                  </span>
                )}
              </div>

              <div style={{ flex: 1, overflowY: "auto" }}>
                {sortedPositions.length === 0 ? (
                  <div
                    style={{
                      padding: "40px 16px",
                      textAlign: "center",
                      fontSize: "13px",
                      color: "#9ca3af",
                    }}
                  >
                    No open positions. Tap + to place a trade.
                  </div>
                ) : (
                  sortedPositions.map((pos) => {
                    const meta = INSTRUMENTS[pos.symbol];
                    const q = quotes[pos.symbol];
                    const mark = pos.side === "BUY" ? q.bid : q.ask;
                    const pnl =
                      (pos.side === "BUY"
                        ? mark - pos.entryPrice
                        : pos.entryPrice - mark) *
                      pos.lots *
                      meta.contractSize;
                    const isExpanded = expandedPosId === pos.id;

                    return (
                      <div key={pos.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPosId(isExpanded ? null : pos.id)
                          }
                          style={{
                            width: "100%",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "10px 16px",
                            background: "transparent",
                            border: "none",
                            textAlign: "left",
                            cursor: "pointer",
                          }}
                        >
                          <div>
                            <div style={{ fontSize: "14px" }}>
                              <strong style={{ fontWeight: 700, color: "#111827" }}>
                                {pos.symbol},
                              </strong>{" "}
                              <span
                                style={{
                                  fontWeight: 500,
                                  color: pos.side === "BUY" ? "#1d74e8" : "#d93025",
                                }}
                              >
                                {pos.side.toLowerCase()} {pos.lots.toFixed(2)}
                              </span>
                            </div>
                            <div style={{ fontSize: "13px", color: "#6b7280", marginTop: "2px" }}>
                              {formatPrice(pos.entryPrice, meta.decimals)} →{" "}
                              {formatPrice(mark, meta.decimals)}
                            </div>
                          </div>
                          <div
                            style={{
                              fontSize: "16px",
                              fontWeight: 700,
                              color: pnl >= 0 ? "#1d74e8" : "#d93025",
                            }}
                          >
                            {pnl.toFixed(2)}
                          </div>
                        </button>

                        {isExpanded && (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              padding: "8px 16px",
                              backgroundColor: "#f9fafb",
                              borderTop: "1px solid #f1f5f9",
                              fontSize: "12px",
                            }}
                          >
                            <div style={{ color: "#6b7280", display: "flex", gap: "12px" }}>
                              <span>
                                S/L:{" "}
                                <strong style={{ color: "#111827" }}>
                                  {pos.sl ? formatPrice(pos.sl, meta.decimals) : "—"}
                                </strong>
                              </span>
                              <span>
                                T/P:{" "}
                                <strong style={{ color: "#111827" }}>
                                  {pos.tp ? formatPrice(pos.tp, meta.decimals) : "—"}
                                </strong>
                              </span>
                            </div>
                            <button
                              onClick={() => closePosition(pos)}
                              style={{
                                backgroundColor: "#fee2e2",
                                color: "#d93025",
                                border: "none",
                                borderRadius: "6px",
                                padding: "5px 10px",
                                fontSize: "12px",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              Close
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {pendingOrders.length > 0 && (
                  <>
                    <div
                      style={{
                        backgroundColor: "#f3f4f6",
                        borderTop: "1px solid #e5e7eb",
                        borderBottom: "1px solid #e5e7eb",
                        padding: "5px 16px",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "#6b7280",
                      }}
                    >
                      Orders ({pendingOrders.length})
                    </div>
                    {pendingOrders.map((ord) => {
                      const meta = INSTRUMENTS[ord.symbol];
                      return (
                        <div
                          key={ord.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "10px 16px",
                            borderBottom: "1px solid #f1f5f9",
                            fontSize: "13px",
                          }}
                        >
                          <div>
                            <strong style={{ color: "#111827" }}>{ord.symbol},</strong>{" "}
                            <span
                              style={{
                                color: ord.side === "BUY" ? "#1d74e8" : "#d93025",
                              }}
                            >
                              {ord.side.toLowerCase()} {ord.type.toLowerCase()}{" "}
                              {ord.lots.toFixed(2)}
                            </span>
                            <div style={{ fontSize: "12px", color: "#6b7280" }}>
                              Trigger: {formatPrice(ord.triggerPrice, meta.decimals)}
                            </div>
                          </div>
                          <button
                            onClick={() => cancelOrder(ord.id)}
                            style={{
                              border: "1px solid #d1d5db",
                              background: "#ffffff",
                              borderRadius: "4px",
                              padding: "3px 8px",
                              fontSize: "11px",
                              color: "#374151",
                              cursor: "pointer",
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          )}

          {/* PROFILE TAB */}
          {mobileTab === "profile" && (
            <div className="flex-1 space-y-3 overflow-auto bg-[#05070a] p-4 font-mono text-xs text-zinc-100">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="text-[10px] uppercase text-zinc-500">
                  {profile.label} • #{profile.accountNumber}
                </div>
                <div className="mt-1 text-lg font-bold text-zinc-100">
                  {formatCurrency(portfolio.equity)}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="block text-zinc-500">Balance</span>
                    <span className="text-zinc-200">{formatCurrency(balance)}</span>
                  </div>
                  <div>
                    <span className="block text-zinc-500">Free Margin</span>
                    <span className="text-zinc-200">
                      {formatCurrency(portfolio.freeMargin)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 text-zinc-400">
                Feed:{" "}
                <strong className="uppercase text-emerald-400">{feedStatus}</strong> •{" "}
                {lastUpdated}
              </div>
            </div>
          )}
        </div>

        {/* Horizontal 5-Tab Bottom Navigation */}
        <nav
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-around",
            padding: "8px 4px",
            borderTop: isLightScreen ? "1px solid #e5e7eb" : "1px solid #27272a",
            backgroundColor: isLightScreen ? "#ffffff" : "#080b10",
          }}
        >
          {(
            [
              ["watchlist", "Watchlist", "🔖"],
              ["chart", "Chart", "📈"],
              ["depth", "Depth", "▤"],
              ["account", "Trade", "▦"],
              ["profile", "Profile", "👤"],
            ] as [MobileNavTab, string, string][]
          ).map(([tabKey, label, icon]) => {
            const isActive = mobileTab === tabKey;
            return (
              <button
                key={tabKey}
                onClick={() => setMobileTab(tabKey)}
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "2px",
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  fontSize: "10px",
                  fontWeight: isActive ? 700 : 500,
                  color: isActive
                    ? "#1d74e8"
                    : isLightScreen
                      ? "#6b7280"
                      : "#71717a",
                }}
              >
                <span style={{ fontSize: "15px", lineHeight: 1 }}>{icon}</span>
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Home Indicator */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            padding: "5px 0 7px",
            backgroundColor: isLightScreen ? "#ffffff" : "#080b10",
          }}
        >
          <div
            style={{
              height: "4px",
              width: "110px",
              borderRadius: "9999px",
              backgroundColor: isLightScreen ? "#d1d5db" : "#52525b",
            }}
          />
        </div>

        {toast && (
          <div className="absolute bottom-16 right-3 z-50 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-[10px] text-zinc-100 shadow-xl">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}