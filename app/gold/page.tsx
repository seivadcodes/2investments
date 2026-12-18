"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  INSTRUMENTS,
  OrderType,
  SYMBOL_LIST,
  Side,
  ViewportMode,
  formatCurrency,
  formatPrice,
} from "@/trading/types";
import { useTradingEngine } from "@/trading/useTradingEngine";
import { TradingChart } from "@/trading/TradingChart";

type MobileNavTab = "watchlist" | "chart" | "depth" | "account" | "profile";

export default function TradingPlatformPage() {
  const {
    activeSymbol,
    setActiveSymbol,
    activeMeta,
    activeQuote,
    timeframe,
    setTimeframe,
    feedStatus,
    lastUpdated,
    quotes,
    candles,
    balance,
    positions,
    pendingOrders,
    tradeHistory,
    portfolio,
    toast,
    placeOrder,
    closePosition,
    cancelOrder,
  } = useTradingEngine();

  // Responsive preview state
  const [previewMode, setPreviewMode] = useState<ViewportMode>("mobile");
  const [windowWidth, setWindowWidth] = useState<number>(1440);
  const [mobileTab, setMobileTab] = useState<MobileNavTab>("account");
  const [blotterTab, setBlotterTab] = useState<
    "positions" | "pending" | "history"
  >("positions");

  // Mobile Trade window state
  const [expandedPosId, setExpandedPosId] = useState<string | null>(null);
  const [sortPnlDesc, setSortPnlDesc] = useState<boolean>(false);

  // Order ticket state
  const [orderSide, setOrderSide] = useState<Side>("BUY");
  const [orderType, setOrderType] = useState<OrderType>("MARKET");
  const [lots, setLots] = useState<string>("0.50");
  const [limitPrice, setLimitPrice] = useState<string>("");
  const [slInput, setSlInput] = useState<string>("");
  const [tpInput, setTpInput] = useState<string>("");

  useEffect(() => {
    const updateWidth = () => setWindowWidth(window.innerWidth);
    updateWidth();
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);

  useEffect(() => {
    setLimitPrice(activeQuote.mid.toFixed(activeMeta.decimals));
    setSlInput("");
    setTpInput("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSymbol]);

  const effectiveView: ViewportMode = useMemo(() => {
    if (previewMode === "mobile") return "mobile";
    if (previewMode === "tablet") return windowWidth < 640 ? "mobile" : "tablet";
    if (windowWidth < 720) return "mobile";
    if (windowWidth < 1140) return "tablet";
    return "desktop";
  }, [previewMode, windowWidth]);

  const isLightMobileScreen =
    effectiveView === "mobile" && mobileTab === "account";

  const marginLevel =
    portfolio.usedMargin > 0
      ? (portfolio.equity / portfolio.usedMargin) * 100
      : 0;

  const parsedLots = Math.max(0.01, parseFloat(lots) || 0);
  const execQuotePrice =
    orderSide === "BUY" ? activeQuote.ask : activeQuote.bid;
  const estContractValue =
    execQuotePrice * parsedLots * activeMeta.contractSize;
  const estMargin = estContractValue / activeMeta.leverage;

  const formatSpacedNum = (val: number) =>
    val
      .toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
      .replace(/,/g, " ");

  const handleOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resultTab = placeOrder({
      side: orderSide,
      orderType,
      lots: parsedLots,
      limitPrice: parseFloat(limitPrice),
      sl: slInput.trim() ? parseFloat(slInput) : null,
      tp: tpInput.trim() ? parseFloat(tpInput) : null,
    });
    if (resultTab) {
      setBlotterTab(resultTab);
      if (effectiveView === "mobile") setMobileTab("account");
    }
  };

  const handleMobileQuickOrder = (
    side: Side,
    quickLots: number,
    instant: boolean
  ) => {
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

  // ============================================================================
  // UI SECTIONS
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

      <form onSubmit={handleOrderSubmit} className="flex flex-1 flex-col gap-3.5">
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

  const renderBlotter = () => (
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
                          onClick={() => closePosition(pos)}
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
                          onClick={() => cancelOrder(ord.id)}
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
    </div>
  );

  // EXACT WHITE MT5 TRADE SCREEN
  const renderMobileTradeWindow = () => {
    const sortedPositions = [...positions].sort((a, b) => {
      if (!sortPnlDesc) return 0;
      const calc = (p: typeof a) => {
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
      <div
        className="flex flex-1 flex-col bg-white text-zinc-900"
        style={{ backgroundColor: "#ffffff", color: "#111827" }}
      >
        {/* Top Bar: Hamburger | Trade + Total P&L | Sort | New Order */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: "1px solid #f1f5f9",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <button
              onClick={() => setMobileTab("watchlist")}
              title="Markets"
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
              <div
                style={{
                  fontSize: "12px",
                  fontWeight: 500,
                  color: "#4b5563",
                  lineHeight: 1.2,
                }}
              >
                Trade
              </div>
              <div
                style={{
                  fontSize: "17px",
                  fontWeight: 700,
                  color: portfolio.floatingPnl >= 0 ? "#1d74e8" : "#d93025",
                  lineHeight: 1.25,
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
              title="Sort by P&L"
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
              title="New Order"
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

        {/* Dotted-Leader Account Summary */}
        <div style={{ padding: "12px 16px" }}>
          {summaryRows.map(([label, value]) => (
            <div
              key={label}
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: "8px",
                marginBottom: "8px",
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

        {/* Positions Section Divider */}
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

        {/* Positions List */}
        <div style={{ flex: 1, overflowY: "auto", backgroundColor: "#ffffff" }}>
          {sortedPositions.length === 0 ? (
            <div
              style={{
                padding: "48px 16px",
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
                <div
                  key={pos.id}
                  style={{ borderBottom: "1px solid #f1f5f9" }}
                >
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
                      <div style={{ fontSize: "14px", lineHeight: 1.3 }}>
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
                      <div
                        style={{
                          fontSize: "13px",
                          color: "#6b7280",
                          marginTop: "2px",
                        }}
                      >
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
                        Close Position
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Pending Orders Section */}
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
    );
  };

  // ============================================================================
  // INNER TRADING APP
  // ============================================================================

  const renderAppContent = () => (
    <div
      className="relative flex h-full w-full flex-col selection:bg-amber-400/20"
      style={{
        backgroundColor: isLightMobileScreen ? "#ffffff" : "#05070a",
        color: isLightMobileScreen ? "#111827" : "#f4f4f5",
      }}
    >
      {/* Hide global header on Mobile Chart & Trade tabs */}
      {!(
        effectiveView === "mobile" &&
        (mobileTab === "chart" || mobileTab === "account")
      ) && (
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
      )}

      {/* ==================== MOBILE VIEW ==================== */}
      {effectiveView === "mobile" && (
        <>
          <div className="flex flex-1 flex-col overflow-auto">
            {mobileTab === "watchlist" && (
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
                          ? "border-l-2 border-l-sky-400 bg-zinc-900/90"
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
                onQuickOrder={handleMobileQuickOrder}
              />
            )}

            {mobileTab === "depth" && renderOrderTicket()}
            {mobileTab === "account" && renderMobileTradeWindow()}

            {mobileTab === "profile" && (
              <div className="space-y-3 p-4 font-mono text-xs">
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                  <div className="text-[10px] uppercase text-zinc-500">
                    Demo Trading Account
                  </div>
                  <div className="mt-1 text-lg font-bold text-zinc-100">
                    {formatCurrency(portfolio.equity)}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="block text-zinc-500">Balance</span>
                      <span className="text-zinc-200">
                        {formatCurrency(balance)}
                      </span>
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
                  Feed Status:{" "}
                  <strong className="uppercase text-emerald-400">
                    {feedStatus}
                  </strong>{" "}
                  • Last tick {lastUpdated}
                </div>
              </div>
            )}
          </div>

          {/* Horizontal 5-Tab Mobile Bottom Nav */}
          <nav
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-around",
              padding: "8px 4px",
              borderTop: isLightMobileScreen
                ? "1px solid #e5e7eb"
                : "1px solid #27272a",
              backgroundColor: isLightMobileScreen ? "#ffffff" : "#080b10",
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
                      : isLightMobileScreen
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
        </>
      )}

      {/* ==================== TABLET VIEW ==================== */}
      {effectiveView === "tablet" && (
        <div className="flex flex-1 flex-col overflow-hidden">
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
              <TradingChart
                activeMeta={activeMeta}
                activeQuote={activeQuote}
                candles={candles}
                timeframe={timeframe}
                onTimeframeChange={setTimeframe}
                openPositions={positions}
                onClosePosition={closePosition}
                isMobile={false}
              />
              {renderBlotter()}
            </section>
            <aside className="col-span-5">{renderOrderTicket()}</aside>
          </div>
        </div>
      )}

      {/* ==================== DESKTOP VIEW ==================== */}
      {effectiveView === "desktop" && (
        <div className="grid flex-1 grid-cols-12 overflow-hidden">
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

          <section className="col-span-7 flex flex-col border-r border-zinc-800/80">
            <TradingChart
              activeMeta={activeMeta}
              activeQuote={activeQuote}
              candles={candles}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              openPositions={positions}
              onClosePosition={closePosition}
              isMobile={false}
            />
            {renderBlotter()}
          </section>

          <aside className="col-span-3">{renderOrderTicket()}</aside>
        </div>
      )}

      {toast && (
        <div className="absolute bottom-14 right-3 z-50 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 font-mono text-[11px] text-zinc-100 shadow-2xl sm:bottom-4">
          {toast}
        </div>
      )}
    </div>
  );

  // ============================================================================
  // OUTER PREVIEW SHELL
  // ============================================================================

  return (
    <div className="flex min-h-screen flex-col bg-zinc-900 text-zinc-100">
      <div className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950 px-4 py-2">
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

      {previewMode === "desktop" ? (
        <main className="flex flex-1 flex-col">{renderAppContent()}</main>
      ) : previewMode === "tablet" ? (
        <main className="flex flex-1 items-center justify-center bg-zinc-900 p-6">
          <div className="flex h-[840px] w-full max-w-[820px] flex-col overflow-hidden rounded-[28px] border-[10px] border-zinc-700 bg-zinc-950 shadow-2xl">
            {renderAppContent()}
          </div>
        </main>
      ) : (
        <main
          className="flex flex-1 items-center justify-center p-6"
          style={{ backgroundColor: "#18181b" }}
        >
          {/* Clean Phone Frame with Visible Bezel */}
          <div
            style={{
              width: "390px",
              height: "780px",
              borderRadius: "44px",
              border: "10px solid #3f3f46",
              boxShadow: "0 25px 60px rgba(0,0,0,0.65)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              backgroundColor: isLightMobileScreen ? "#ffffff" : "#05070a",
            }}
          >
            {/* Phone Status Bar */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 24px 6px",
                fontSize: "11px",
                fontWeight: 600,
                backgroundColor: isLightMobileScreen ? "#ffffff" : "#080b10",
                color: isLightMobileScreen ? "#111827" : "#d4d4d8",
              }}
            >
              <span>11:21</span>
              <div
                style={{
                  height: "16px",
                  width: "88px",
                  borderRadius: "9999px",
                  backgroundColor: "#09090b",
                }}
              />
              <span>5G 59%</span>
            </div>

            <div className="flex flex-1 flex-col overflow-hidden">
              {renderAppContent()}
            </div>

            {/* Home Indicator */}
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                padding: "6px 0 8px",
                backgroundColor: isLightMobileScreen ? "#ffffff" : "#080b10",
              }}
            >
              <div
                style={{
                  height: "4px",
                  width: "112px",
                  borderRadius: "9999px",
                  backgroundColor: isLightMobileScreen ? "#d1d5db" : "#52525b",
                }}
              />
            </div>
          </div>
        </main>
      )}
    </div>
  );
}