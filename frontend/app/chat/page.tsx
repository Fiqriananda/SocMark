"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import {
  aiBotChat,
  aiBotSellerAssist,
  ApiError,
  type AiChatHistoryItem,
  type AiGroundedOrder,
  type AiGroundedProduct,
} from "../lib/api";
import { Icon } from "./ChatIcons";
import { INITIAL_THREADS, type ChatMessage, type OfferStatus, type Thread } from "./mockData";
import "./chat.css";

const AI_THREAD_ID = "thread-socmark-ai";

type ExtendedChatMessage = ChatMessage & {
  aiProducts?: AiGroundedProduct[];
  aiOrders?: AiGroundedOrder[];
  authRequiredForOrder?: boolean;
};

type ExtendedThread = Omit<Thread, "messages"> & {
  messages: ExtendedChatMessage[];
  isAiAssistant?: boolean;
};

const AI_ASSISTANT_THREAD: ExtendedThread = {
  id: AI_THREAD_ID,
  partnerName: "SocMark AI Assistant",
  partnerAvatar: "",
  isOnline: true,
  statusText: "AI Shopping & Escrow Helper",
  isVerified: true,
  isAiAssistant: true,
  lastTime: "Pinned",
  lastSnippet: "Ask about active products, budgets, or your escrow orders.",
  product: {
    title: "SocMark Marketplace AI",
    condition: "Always Available",
    listPrice: 0,
    thumbnail: "",
    slug: "",
  },
  messages: [
    {
      id: "ai-welcome",
      sender: "seller",
      text: "Hi! I am SocMark AI Assistant. Ask me for product recommendations or your latest order and escrow status.",
      time: "Now",
    },
  ],
};

function SparklesSvg({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.8}
      viewBox="0 0 24 24"
    >
      <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" />
    </svg>
  );
}

export default function ChatPage() {
  const { activeRole } = useAuth();
  const [threads, setThreads] = useState<ExtendedThread[]>([
    AI_ASSISTANT_THREAD,
    ...INITIAL_THREADS,
  ]);
  const [activeId, setActiveId] = useState("thread-urban");
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [offerModal, setOfferModal] = useState(false);
  const [offerPrice, setOfferPrice] = useState("32.00");
  const [offerError, setOfferError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [isAiReplying, setIsAiReplying] = useState(false);
  const [isSuggestingReply, setIsSuggestingReply] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const activeThread = threads.find((t) => t.id === activeId) ?? threads[0];
  const isAiThread = activeThread.id === AI_THREAD_ID;
  const canUseSellerAssist =
    !isAiThread && (activeRole === "merchant" || activeRole === "creator");

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread.messages]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const filtered = threads.filter(
    (t) =>
      t.partnerName.toLowerCase().includes(search.toLowerCase()) ||
      t.product.title.toLowerCase().includes(search.toLowerCase())
  );

  const sendMessage = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || isAiReplying) return;

    const newMsg: ExtendedChatMessage = {
      id: `m_${Date.now()}`,
      sender: "buyer",
      text,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const targetThreadId = activeId;
    const history: AiChatHistoryItem[] = activeThread.messages
      .filter((m) => Boolean(m.text))
      .slice(-8)
      .map((m) => ({
        role: m.sender === "buyer" ? "user" : "assistant",
        content: m.text ?? "",
      }));

    setThreads((prev) =>
      prev.map((t) =>
        t.id === targetThreadId
          ? { ...t, lastTime: newMsg.time, lastSnippet: text, messages: [...t.messages, newMsg] }
          : t
      )
    );
    setInput("");

    if (targetThreadId === AI_THREAD_ID) {
      setIsAiReplying(true);
      try {
        const res = await aiBotChat({ message: text, history });
        const aiMsg: ExtendedChatMessage = {
          id: `ai_${Date.now()}`,
          sender: "seller",
          text: res.reply,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          aiProducts: res.products,
          aiOrders: res.orders,
          authRequiredForOrder: res.authRequiredForOrder,
        };
        setThreads((prev) =>
          prev.map((t) =>
            t.id === AI_THREAD_ID
              ? { ...t, lastTime: aiMsg.time, lastSnippet: res.reply, messages: [...t.messages, aiMsg] }
              : t
          )
        );
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : "Unable to reach SocMark AI Assistant right now.";
        setToast(msg);
      } finally {
        setIsAiReplying(false);
      }
      return;
    }

    setTimeout(() => {
      const reply: ExtendedChatMessage = {
        id: `r_${Date.now()}`,
        sender: "seller",
        text: `Terima kasih! Kami siap bantu produk "${activeThread.product.title}".`,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? { ...t, lastTime: reply.time, lastSnippet: reply.text ?? "", messages: [...t.messages, reply] }
            : t
        )
      );
    }, 1000);
  };

  const handleSellerAssist = async () => {
    if (isSuggestingReply || isAiThread) return;
    setIsSuggestingReply(true);
    try {
      const lastBuyerMsg = [...activeThread.messages]
        .reverse()
        .find((m) => m.sender === "buyer" && (m.text || m.offer));
      const buyerText =
        lastBuyerMsg?.text ??
        (lastBuyerMsg?.offer
          ? `Offered $${lastBuyerMsg.offer.offeredPrice.toFixed(2)}`
          : "Asked about product availability and price.");
      const data = await aiBotSellerAssist({
        mode: "reply_suggestion",
        productTitle: activeThread.product.title,
        buyerMessage: buyerText,
        targetPrice: activeThread.product.listPrice,
        prompt: "Write a polite, concise reply that protects our margin and reassures Escrow safety.",
      });
      setInput(data.draft);
      setToast("AI reply suggestion inserted.");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Unable to generate AI reply suggestion.";
      setToast(msg);
    } finally {
      setIsSuggestingReply(false);
    }
  };

  const submitOffer = (e: FormEvent) => {
    e.preventDefault();
    const val = parseFloat(offerPrice);
    const orig = activeThread.product.listPrice;

    if (isNaN(val) || val <= 0 || val >= orig) {
      setOfferError(`Masukkan harga valid di bawah $${orig.toFixed(2)}.`);
      return;
    }

    const newOfferMsg: ChatMessage = {
      id: `off_${Date.now()}`,
      sender: "buyer",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      offer: {
        offeredPrice: val,
        originalPrice: orig,
        savings: orig - val,
        savingsPercent: Math.round(((orig - val) / orig) * 1000) / 10,
        status: "pending",
      },
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeId
          ? {
              ...t,
              lastTime: newOfferMsg.time,
              lastSnippet: `Tawaran $${val.toFixed(2)} diajukan.`,
              offerBadge: { status: "pending", label: "Offer Pending" },
              messages: [...t.messages, newOfferMsg],
            }
          : t
      )
    );
    setOfferModal(false);
    setToast(`Tawaran $${val.toFixed(2)} berhasil diajukan!`);

    setTimeout(() => {
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== activeId) return t;
          return {
            ...t,
            offerBadge: { status: "accepted", label: "Offer Accepted" },
            messages: t.messages.map((m) =>
              m.offer?.status === "pending"
                ? { ...m, offer: { ...m.offer, status: "accepted" as OfferStatus } }
                : m
            ),
          };
        })
      );
      setToast(`Penjual telah MENERIMA tawaran $${val.toFixed(2)}!`);
    }, 2000);
  };

  return (
    <div className="flex w-full flex-1 flex-col bg-slate-50 font-sans text-slate-900">
      {/* Toast Notification */}
      {toast && (
        <div className="chat-toast fixed top-20 right-4 z-50 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 shadow-md">
          <Icon name="check-circle" className="h-4 w-4 text-emerald-600" />
          <span>{toast}</span>
        </div>
      )}

      <main className="chat-page mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
        <div className="chat-messenger-container flex h-[calc(100vh-8.5rem)] min-h-[580px] w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-md">
          {/* ================= INBOX SIDEBAR ================= */}
          <aside
            className={`chat-sidebar flex w-full flex-col border-r border-slate-200 bg-slate-50/60 md:w-80 lg:w-96 shrink-0 ${
              isMobileOpen ? "hidden md:flex" : "flex"
            }`}
          >
            <header className="sidebar-header border-b border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold tracking-tight text-slate-900">Messages</h2>
                <div className="chat-escrow-pill flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  <Icon name="shield" className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Escrow Safe</span>
                </div>
              </div>
              <div className="search-chat-wrapper relative mt-3">
                <div className="search-icon-wrap pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                  <Icon name="search" className="search-icon h-4 w-4 text-slate-400" />
                </div>
                <input
                  type="text"
                  placeholder="Search conversations..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-1 focus:ring-indigo-200"
                />
              </div>
            </header>

            <ul className="conversation-thread-list flex-1 divide-y divide-slate-100 overflow-y-auto">
              {filtered.map((thread) => {
                const isActive = thread.id === activeId;
                return (
                  <li
                    key={thread.id}
                    onClick={() => {
                      setActiveId(thread.id);
                      setIsMobileOpen(true);
                    }}
                    className={`conversation-item cursor-pointer p-3.5 transition hover:bg-slate-100 ${
                      isActive ? "active bg-indigo-50/70 border-l-4 border-indigo-600" : ""
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`user-avatar-wrap relative shrink-0 ${thread.isOnline ? "online" : ""}`}>
                        {thread.isAiAssistant ? (
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-600 text-white">
                            <SparklesSvg className="h-5 w-5" />
                          </span>
                        ) : (
                          <img src={thread.partnerAvatar} alt="" className="avatar-img h-10 w-10 rounded-full object-cover" />
                        )}
                        {thread.isOnline && (
                          <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />
                        )}
                      </div>
                      <div className="convo-meta min-w-0 flex-1">
                        <div className="convo-top-row flex items-center justify-between">
                          <h4 className="convo-name truncate text-xs font-bold text-slate-900">{thread.partnerName}</h4>
                          <time className="convo-time text-[10px] text-slate-400">{thread.lastTime}</time>
                        </div>
                        <p className="convo-snippet mt-1 truncate text-xs text-slate-500">{thread.lastSnippet}</p>
                        <div className="convo-bottom-row mt-2 flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 truncate text-[10px] text-indigo-600 font-medium">
                            <Icon name="tag" className="h-3 w-3 shrink-0" />
                            <span className="truncate">{thread.product.title}</span>
                          </span>
                          {thread.offerBadge && (
                            <span className="badge-offer-status shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-800">
                              {thread.offerBadge.label}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* ================= ACTIVE CHAT VIEWPORT ================= */}
          <section
            className={`chat-viewport flex flex-1 flex-col bg-white overflow-hidden ${
              !isMobileOpen ? "hidden md:flex" : "flex"
            }`}
          >
            {/* Room Header */}
            <header className="chat-room-header border-b border-slate-200 bg-white">
              <div className="chat-room-top flex items-center justify-between px-4 py-3">
                <div className="recipient-profile flex items-center gap-3">
                  <button onClick={() => setIsMobileOpen(false)} className="rounded-lg p-1 text-slate-500 md:hidden">
                    <Icon name="arrow-left" className="h-5 w-5" />
                  </button>
                  {isAiThread ? (
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-white">
                      <SparklesSvg className="h-4 w-4" />
                    </span>
                  ) : (
                    <img src={activeThread.partnerAvatar} alt="" className="avatar-small h-9 w-9 rounded-full object-cover" />
                  )}
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{activeThread.partnerName}</h3>
                    <span className="online-indicator block text-[11px] text-slate-500">{activeThread.statusText}</span>
                  </div>
                </div>
                {!isAiThread && (
                  <Link
                    href={`/products/${activeThread.product.slug}`}
                    className="chat-view-product-btn rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    View Product
                  </Link>
                )}
              </div>

              {!isAiThread && (
              <div className="chat-product-banner flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-4 py-2">
                <div className="flex items-center gap-2.5">
                  <img src={activeThread.product.thumbnail} alt="" className="banner-product-thumb h-10 w-10 rounded-lg object-cover border border-slate-200" />
                  <div className="banner-product-info">
                    <span className="prod-title block text-xs font-bold text-slate-900">{activeThread.product.title}</span>
                    <span className="prod-price text-[11px] text-slate-500">
                      List Price: <strong className="text-slate-900">${activeThread.product.listPrice.toFixed(2)}</strong>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOfferPrice((activeThread.product.listPrice * 0.85).toFixed(2));
                    setOfferError("");
                    setOfferModal(true);
                  }}
                  className="btn-make-offer-action flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-indigo-700"
                >
                  <Icon name="tag" className="tag-discount-icon h-3.5 w-3.5" />
                  <span>Make Offer</span>
                </button>
              </div>
              )}
            </header>

            {/* Chat Messages List */}
            <div className="chat-messages-scroll-area flex-1 space-y-3.5 overflow-y-auto p-4 bg-slate-50/40">
              <div className="date-divider flex justify-center">
                <span className="rounded-full bg-slate-200/70 px-3 py-0.5 text-[10px] font-medium text-slate-600">Today, 25 October</span>
              </div>

              {activeThread.messages.map((msg) => {
                const isMe = msg.sender === "buyer";
                return (
                  <div key={msg.id} className={`message-row flex ${isMe ? "sent justify-end" : "received justify-start"}`}>
                    {/* Offer Card Bubble */}
                    {msg.offer ? (
                      <div className="bubble offer-bubble w-full max-w-sm overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-sm">
                        <div className="offer-header flex items-center justify-between border-b border-indigo-100 bg-indigo-50/60 px-3.5 py-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                            <Icon name="handshake" className="handshake-icon h-4 w-4 text-indigo-600" />
                            <span>{msg.offer.status === "countered" ? "Counter Offer" : "Offer Submitted"}</span>
                          </div>
                          <span className="text-[10px] text-slate-500">{msg.time}</span>
                        </div>
                        <div className="offer-body p-3.5">
                          <p className="offer-label text-[11px] text-slate-500">Tawaran Harga Anda:</p>
                          <div className="mt-0.5 flex items-baseline gap-2">
                            <h3 className="offered-price text-xl font-black text-slate-900">${msg.offer.offeredPrice.toFixed(2)}</h3>
                            <span className="original-striked text-xs text-slate-400 line-through">${msg.offer.originalPrice.toFixed(2)}</span>
                          </div>
                          <p className="offer-savings mt-1 text-[11px] font-semibold text-emerald-600">
                            Diskon {msg.offer.savingsPercent}% (Hemat ${msg.offer.savings.toFixed(2)})
                          </p>
                        </div>
                        {msg.offer.status === "accepted" && (
                          <div className="offer-footer status-accepted border-t border-emerald-100 bg-emerald-50/80 p-3">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                              <Icon name="check-circle" className="check-circle-icon h-4 w-4 text-emerald-600" />
                              <span>Penjual MENERIMA penawaran ini!</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setToast(`Menuju checkout dengan harga tawaran: $${msg.offer?.offeredPrice.toFixed(2)}`)}
                              className="btn-checkout-offer mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              <span>Checkout dengan Harga ${msg.offer.offeredPrice.toFixed(2)}</span>
                              <Icon name="arrow-right" className="arrow-right-icon h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                        {msg.offer.status === "pending" && (
                          <div className="offer-pending-bar border-t border-amber-100 bg-amber-50/80 px-3.5 py-2 text-[11px] font-semibold text-amber-800 flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                            <span>Menunggu respon penjual...</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Text & Media Bubble */
                      <div
                        className={`bubble text-bubble max-w-sm rounded-2xl p-3 text-xs shadow-xs ${
                          isMe ? "bg-indigo-600 text-white rounded-br-xs" : "bg-white text-slate-800 border border-slate-200 rounded-bl-xs"
                        }`}
                      >
                        {msg.imageUrl && (
                          <img src={msg.imageUrl} alt="" className="mb-2 h-40 w-full rounded-lg object-cover" />
                        )}
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        {msg.authRequiredForOrder && (
                          <Link
                            href="/login"
                            className="chat-ai-signin mt-2 inline-flex rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                          >
                            Sign in to check orders
                          </Link>
                        )}
                        {msg.aiProducts && msg.aiProducts.length > 0 && (
                          <ul className="chat-ai-link-list mt-2 space-y-1.5">
                            {msg.aiProducts.slice(0, 3).map((product) => (
                              <li key={product.id}>
                                <Link
                                  href={`/products/${product.slug}`}
                                  className="chat-ai-link-card flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40"
                                >
                                  <span className="truncate font-semibold">{product.title}</span>
                                  <span className="shrink-0 font-bold text-indigo-700">${product.basePrice.toFixed(2)}</span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                        {msg.aiOrders && msg.aiOrders.length > 0 && (
                          <ul className="chat-ai-link-list mt-2 space-y-1.5">
                            {msg.aiOrders.slice(0, 2).map((order) => (
                              <li key={order.id}>
                                <Link
                                  href="/orders"
                                  className="chat-ai-link-card flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-900 hover:bg-emerald-100/70"
                                >
                                  <span className="truncate font-semibold">
                                    #{order.orderNumber} · {order.status}
                                  </span>
                                  <span className="shrink-0 font-bold">${order.totalAmount.toFixed(2)}</span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className={`msg-time mt-1 flex items-center justify-end gap-1 text-[10px] ${isMe ? "text-indigo-200" : "text-slate-400"}`}>
                          <time>{msg.time}</time>
                          {isMe && <Icon name="check-double" className="double-check-svg h-3 w-3 text-indigo-200" />}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {isAiReplying && isAiThread && (
                <div role="status" aria-live="polite" className="flex justify-start">
                  <div className="chat-ai-thinking rounded-2xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-500">
                    Thinking...
                  </div>
                </div>
              )}
              <div ref={scrollRef} />
            </div>

            {/* Input Bar */}
            <footer className="chat-input-bar border-t border-slate-200 bg-white p-3">
              <form
                onSubmit={sendMessage}
                className="w-full items-center"
                style={{ display: "flex", flexDirection: "row", gap: "0.5rem" }}
              >
                <button
                  type="button"
                  onClick={() => {
                    const photoMsg: ChatMessage = {
                      id: `img_${Date.now()}`,
                      sender: "buyer",
                      imageUrl: "https://images.unsplash.com/photo-1576566588028-4147f3842f27?auto=format&fit=crop&w=500&q=80",
                      text: "Apakah warna aslinya seperti ini kak?",
                      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                    };
                    setThreads((prev) =>
                      prev.map((t) => (t.id === activeId ? { ...t, messages: [...t.messages, photoMsg] } : t))
                    );
                  }}
                  className="btn-attach-media shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                  title="Kirim Foto"
                >
                  <Icon name="paperclip" className="paperclip-icon h-5 w-5" />
                </button>

                {!isAiThread && (
                  <button
                    type="button"
                    onClick={() => {
                      setOfferPrice((activeThread.product.listPrice * 0.85).toFixed(2));
                      setOfferError("");
                      setOfferModal(true);
                    }}
                    className="btn-trigger-offer-sheet shrink-0 flex items-center gap-1 rounded-xl bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Icon name="tag" className="tag-plus-icon h-3.5 w-3.5" />
                    <span>Nego</span>
                  </button>
                )}

                {canUseSellerAssist && (
                  <button
                    type="button"
                    disabled={isSuggestingReply}
                    onClick={() => void handleSellerAssist()}
                    className="btn-ai-reply shrink-0 flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <SparklesSvg className="h-3.5 w-3.5" />
                    <span>{isSuggestingReply ? "Drafting..." : "AI Reply"}</span>
                  </button>
                )}

                <input
                  type="text"
                  placeholder={
                    isAiThread
                      ? "Ask SocMark AI about products or your orders..."
                      : "Type a message or discuss item condition..."
                  }
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  className="chat-text-input flex-1 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs outline-none focus:border-indigo-500 focus:bg-white"
                />

                <button
                  type="submit"
                  disabled={!input.trim() || isAiReplying}
                  className="btn-send-message shrink-0 rounded-xl bg-indigo-600 p-2 text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Icon name="send" className="send-plane-icon h-4 w-4" />
                </button>
              </form>
            </footer>
          </section>
        </div>

        {/* ================= MAKE AN OFFER MODAL ================= */}
        {offerModal && (
          <div className="offer-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="offer-modal-box w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
              <header className="modal-header flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-slate-900">Make an Offer</h3>
                <button onClick={() => setOfferModal(false)} className="btn-close-modal text-slate-400 hover:text-slate-600">
                  <Icon name="close" className="close-x-icon h-5 w-5" />
                </button>
              </header>

              <form onSubmit={submitOffer}>
                <div className="modal-body py-3 space-y-3">
                  <p className="text-xs text-slate-500">
                    Tawar harga untuk <strong>{activeThread.product.title}</strong> (Harga Asli: ${activeThread.product.listPrice.toFixed(2)})
                  </p>

                  <div className="price-input-wrapper relative flex items-center">
                    <span className="currency-prefix absolute left-3 font-bold text-slate-400">$</span>
                    <input
                      type="number"
                      step="0.01"
                      value={offerPrice}
                      onChange={(e) => {
                        setOfferPrice(e.target.value);
                        setOfferError("");
                      }}
                      className="w-full rounded-xl border border-slate-300 py-2 pl-7 pr-3 text-base font-bold outline-none focus:border-indigo-600"
                    />
                  </div>
                  {offerError && <p className="text-xs text-rose-600">{offerError}</p>}

                  <p className="negotiation-tip rounded-xl bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-800">
                    Penjual lebih cenderung menerima tawaran dalam rentang 10% - 20% dari harga awal.
                  </p>
                </div>

                <footer className="modal-footer flex justify-end gap-2 border-t border-slate-100 pt-3">
                  <button type="button" onClick={() => setOfferModal(false)} className="btn-cancel rounded-xl border px-3.5 py-1.5 text-xs font-semibold text-slate-600">
                    Batal
                  </button>
                  <button type="submit" className="btn-submit-offer rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700">
                    Kirim Tawaran
                  </button>
                </footer>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
