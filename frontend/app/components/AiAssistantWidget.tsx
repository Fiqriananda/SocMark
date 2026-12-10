"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import {
  aiBotChat,
  aiBotRecommend,
  ApiError,
  type AiChatHistoryItem,
  type AiGroundedOrder,
  type AiGroundedProduct,
} from "../lib/api";
import { useDismiss } from "../lib/useDismiss";
import "./ai-assistant.css";

interface WidgetMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  source?: "llm" | "fallback";
  authRequiredForOrder?: boolean;
  products?: AiGroundedProduct[];
  orders?: AiGroundedOrder[];
}

const QUICK_PROMPTS = [
  "Recommend streetwear under $50",
  "Check my latest order escrow status",
  "Find minimalist everyday gear",
];

function SparklesIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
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

function CloseIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function SendIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
    >
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}

function ShieldIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.8}
      viewBox="0 0 24 24"
    >
      <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
    </svg>
  );
}

function ArrowUpRightIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
    >
      <path d="M7 17 17 7M7 7h10v10" />
    </svg>
  );
}

function formatPrice(amount: number) {
  return `$${amount.toFixed(2)}`;
}

export default function AiAssistantWidget() {
  const { status, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"chat" | "recommend">("chat");
  const [messages, setMessages] = useState<WidgetMessage[]>([]);
  const [input, setInput] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const nextIdRef = useRef(0);

  const close = useCallback(() => setOpen(false), []);
  useDismiss(containerRef, open, close);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, loading]);

  async function sendPrompt(rawText: string) {
    const text = rawText.trim();
    if (!text || loading) return;

    nextIdRef.current += 1;
    const userMsg: WidgetMessage = {
      id: `u_${nextIdRef.current}`,
      role: "user",
      content: text,
    };

    const history: AiChatHistoryItem[] = messages.slice(-8).map((item) => ({
      role: item.role,
      content: item.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setError(null);
    setLoading(true);

    try {
      if (mode === "recommend") {
        const parsedMax = maxPrice.trim() ? Number(maxPrice) : undefined;
        const data = await aiBotRecommend({
          query: text,
          maxPrice:
            parsedMax !== undefined && !Number.isNaN(parsedMax) && parsedMax >= 0
              ? parsedMax
              : undefined,
          limit: 4,
        });
        nextIdRef.current += 1;
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${nextIdRef.current}`,
            role: "assistant",
            content: data.reasoning,
            source: data.source,
            products: data.recommendations,
          },
        ]);
      } else {
        const data = await aiBotChat({
          message: text,
          history,
        });
        nextIdRef.current += 1;
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${nextIdRef.current}`,
            role: "assistant",
            content: data.reply,
            source: data.source,
            authRequiredForOrder: data.authRequiredForOrder,
            products: data.products,
            orders: data.orders,
          },
        ]);
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Unable to reach SocMark AI Assistant right now. Please try again.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendPrompt(input);
  }

  if (status !== "authenticated") {
    return null;
  }

  return (
    <div ref={containerRef} className="aiw-root">
      {open && (
        <section
          id="socmark-ai-drawer"
          role="dialog"
          aria-label="SocMark AI Assistant"
          className="aiw-drawer"
        >
          <header className="aiw-header">
            <div className="aiw-header-left">
              <span className="aiw-brand-badge">
                <SparklesIcon size={18} />
              </span>
              <div>
                <h2 className="aiw-title">SocMark AI Assistant</h2>
                <p className="aiw-subtitle">Shopping &amp; Escrow Helper</p>
              </div>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close AI Assistant"
              className="aiw-close-btn"
            >
              <CloseIcon size={16} />
            </button>
          </header>

          <div className="aiw-tabs">
            <button
              type="button"
              onClick={() => setMode("chat")}
              aria-pressed={mode === "chat"}
              className={`aiw-tab${mode === "chat" ? " is-active" : ""}`}
            >
              Ask AI
            </button>
            <button
              type="button"
              onClick={() => setMode("recommend")}
              aria-pressed={mode === "recommend"}
              className={`aiw-tab${mode === "recommend" ? " is-active" : ""}`}
            >
              Find Products
            </button>
          </div>

          <div className="aiw-body">
            {messages.length === 0 ? (
              <div className="aiw-empty">
                <p className="aiw-intro">
                  Hi{user?.displayName ? `, ${user.displayName}` : ""}! Ask for active product recommendations by style or budget, or check your latest order and escrow status.
                </p>
                <span className="aiw-prompts-label">Try asking</span>
                <div className="aiw-prompts">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendPrompt(prompt)}
                      className="aiw-prompt-chip"
                    >
                      <span>{prompt}</span>
                      <ArrowUpRightIcon size={14} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`aiw-msg-group ${
                    msg.role === "user" ? "is-user" : "is-assistant"
                  }`}
                >
                  <div
                    className={`aiw-bubble ${
                      msg.role === "user" ? "is-user" : "is-assistant"
                    }`}
                  >
                    <p>{msg.content}</p>
                    {msg.authRequiredForOrder && (
                      <Link
                        href="/login"
                        onClick={close}
                        className="aiw-signin-link"
                      >
                        Sign in to check orders
                      </Link>
                    )}
                  </div>

                  {msg.products && msg.products.length > 0 && (
                    <ul className="aiw-card-list">
                      {msg.products.slice(0, 3).map((product) => (
                        <li key={product.id}>
                          <Link
                            href={`/products/${product.slug}`}
                            onClick={close}
                            className="aiw-product-card"
                          >
                            {product.imageUrl ? (
                              <img
                                src={product.imageUrl}
                                alt=""
                                width={44}
                                height={44}
                                loading="lazy"
                                className="aiw-product-thumb"
                              />
                            ) : (
                              <span className="aiw-product-placeholder">
                                <SparklesIcon size={16} />
                              </span>
                            )}
                            <div className="aiw-product-meta">
                              <p className="aiw-product-title">{product.title}</p>
                              <p className="aiw-product-shop">{product.shopName}</p>
                            </div>
                            <span className="aiw-product-price">
                              {formatPrice(product.basePrice)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}

                  {msg.orders && msg.orders.length > 0 && (
                    <ul className="aiw-card-list">
                      {msg.orders.slice(0, 2).map((order) => (
                        <li key={order.id}>
                          <Link
                            href="/orders"
                            onClick={close}
                            className="aiw-order-card"
                          >
                            <div>
                              <p className="aiw-order-title">
                                <ShieldIcon size={14} />
                                <span>Order #{order.orderNumber}</span>
                              </p>
                              <p className="aiw-order-sub">
                                {order.status} · Escrow: {order.escrowStatus ?? "N/A"}
                              </p>
                            </div>
                            <span className="aiw-order-total">
                              {formatPrice(order.totalAmount)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))
            )}

            {loading && (
              <div role="status" aria-live="polite" className="aiw-status">
                <span className="aiw-status-dot" />
                <span>Thinking...</span>
              </div>
            )}

            {error && (
              <div role="alert" className="aiw-error">
                {error}
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={handleSubmit} className="aiw-form">
            {mode === "recommend" && (
              <div className="aiw-budget-row">
                <label htmlFor="ai-max-price" className="aiw-budget-label">
                  Max budget ($)
                </label>
                <input
                  id="ai-max-price"
                  type="number"
                  min="0"
                  step="1"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Optional"
                  className="aiw-budget-input"
                />
              </div>
            )}
            <div className="aiw-input-row">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  mode === "recommend"
                    ? "Describe what you want to buy..."
                    : "Ask about products or orders..."
                }
                aria-label="Message SocMark AI Assistant"
                className="aiw-input"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Send message"
                className="aiw-send-btn"
              >
                <SendIcon size={16} />
              </button>
            </div>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls="socmark-ai-drawer"
        aria-label={open ? "Close SocMark AI Assistant" : "Open SocMark AI Assistant"}
        className="aiw-fab"
      >
        {open ? <CloseIcon size={20} /> : <SparklesIcon size={20} />}
      </button>
    </div>
  );
}
