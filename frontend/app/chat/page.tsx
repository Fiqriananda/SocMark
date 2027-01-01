"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import {
  aiBotChat,
  aiBotSellerAssist,
  ApiError,
  createConversation,
  fetchConversationMessages,
  fetchConversations,
  respondToOffer,
  sendConversationMessage,
  type AiChatHistoryItem,
  type AiGroundedOrder,
  type AiGroundedProduct,
  type ApiOfferStatus,
  type ChatMessageDto,
  type ConversationDto,
} from "../lib/api";
import { Icon } from "./ChatIcons";
import "./chat.css";

const AI_THREAD_ID = "thread-socmark-ai";
const FALLBACK_AVATAR = "/images/avatar.jpg";
const SAFE_ATTACHMENT_URL_REGEX = /^(https?:\/\/|\/).+/i;

interface UiMessage {
  id: string;
  senderId: string;
  isMe: boolean;
  text: string | null;
  attachmentUrls: string[];
  time: string;
  createdAt: string;
  isOffer: boolean;
  offerAmount: number | null;
  offerStatus: ApiOfferStatus | null;
  aiProducts?: AiGroundedProduct[];
  aiOrders?: AiGroundedOrder[];
  authRequiredForOrder?: boolean;
}

interface UiThread {
  id: string;
  isAiAssistant: boolean;
  partnerId: string;
  partnerUsername: string;
  partnerName: string;
  partnerAvatar: string | null;
  isVerified: boolean;
  statusText: string;
  lastSnippet: string;
  lastTime: string;
  updatedAt: string;
  offerBadge: { status: ApiOfferStatus; label: string } | null;
  product: {
    id: string;
    title: string;
    listPrice: number;
    currency: string;
    thumbnail: string | null;
    slug: string;
    sellerId: string | null;
  } | null;
  messages: UiMessage[];
  messagesLoaded: boolean;
}

function formatClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function offerStatusLabel(status: ApiOfferStatus): string {
  switch (status) {
    case "accepted":
      return "Offer Accepted";
    case "declined":
      return "Offer Declined";
    case "expired":
      return "Offer Expired";
    default:
      return "Offer Pending";
  }
}

function offerBadgeClasses(status: ApiOfferStatus): string {
  switch (status) {
    case "accepted":
      return "bg-emerald-100 text-emerald-800";
    case "declined":
      return "bg-rose-100 text-rose-800";
    case "expired":
      return "bg-slate-200 text-slate-700";
    default:
      return "bg-amber-100 text-amber-800";
  }
}

function mapApiMessage(msg: ChatMessageDto, currentUserId: string): UiMessage {
  return {
    id: msg.id,
    senderId: msg.senderId,
    isMe: msg.senderId === currentUserId,
    text: msg.body,
    attachmentUrls: msg.attachmentUrls ?? [],
    time: formatClockTime(msg.createdAt),
    createdAt: msg.createdAt,
    isOffer: Boolean(msg.isOffer),
    offerAmount: msg.offerAmount,
    offerStatus: msg.offerStatus,
  };
}

function deriveSnippet(msg: ChatMessageDto | null): string {
  if (!msg) return "Start a conversation...";
  if (msg.isOffer && msg.offerAmount !== null) {
    const statusText = msg.offerStatus ? ` (${msg.offerStatus})` : "";
    return `Offer $${msg.offerAmount.toFixed(2)}${statusText}`;
  }
  if (msg.body && msg.body.trim().length > 0) return msg.body.trim();
  if (msg.attachmentUrls && msg.attachmentUrls.length > 0) {
    return "Sent an attachment";
  }
  return "New message";
}

function mapConversationToThread(
  convo: ConversationDto,
  currentUserId: string,
  existing?: UiThread,
): UiThread {
  const lastOfferStatus =
    convo.lastMessage?.isOffer && convo.lastMessage.offerStatus
      ? convo.lastMessage.offerStatus
      : existing?.offerBadge?.status ?? null;

  return {
    id: convo.id,
    isAiAssistant: false,
    partnerId: convo.partner.id,
    partnerUsername: convo.partner.username,
    partnerName: convo.partner.displayName || convo.partner.username,
    partnerAvatar: convo.partner.avatarUrl,
    isVerified: convo.partner.isVerified,
    statusText: `@${convo.partner.username}`,
    lastSnippet: deriveSnippet(convo.lastMessage),
    lastTime: formatRelativeTime(convo.lastMessage?.createdAt ?? convo.updatedAt),
    updatedAt: convo.updatedAt,
    offerBadge: lastOfferStatus
      ? { status: lastOfferStatus, label: offerStatusLabel(lastOfferStatus) }
      : null,
    product: convo.associatedProduct
      ? {
          id: convo.associatedProduct.id,
          title: convo.associatedProduct.title,
          listPrice: convo.associatedProduct.basePrice,
          currency: convo.associatedProduct.currency || "USD",
          thumbnail: convo.associatedProduct.thumbnail,
          slug: convo.associatedProduct.slug,
          sellerId: convo.associatedProduct.sellerId ?? null,
        }
      : null,
    messages:
      existing?.messagesLoaded
        ? existing.messages
        : convo.lastMessage
          ? [mapApiMessage(convo.lastMessage, currentUserId)]
          : [],
    messagesLoaded: existing?.messagesLoaded ?? false,
  };
}

const AI_ASSISTANT_THREAD: UiThread = {
  id: AI_THREAD_ID,
  isAiAssistant: true,
  partnerId: "socmark-ai",
  partnerUsername: "socmark_ai",
  partnerName: "SocMark AI Assistant",
  partnerAvatar: null,
  isVerified: true,
  statusText: "AI Shopping & Escrow Helper",
  lastTime: "Pinned",
  updatedAt: "",
  lastSnippet: "Ask about active products, budgets, or your escrow orders.",
  offerBadge: null,
  product: null,
  messagesLoaded: true,
  messages: [
    {
      id: "ai-welcome",
      senderId: "socmark-ai",
      isMe: false,
      text: "Hi! I am SocMark AI Assistant. Ask me for product recommendations or your latest order and escrow status.",
      attachmentUrls: [],
      time: "Now",
      createdAt: "",
      isOffer: false,
      offerAmount: null,
      offerStatus: null,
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

function AvatarCircle({
  name,
  src,
  sizeClass = "h-10 w-10",
}: {
  name: string;
  src: string | null;
  sizeClass?: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={`${sizeClass} rounded-full object-cover border border-slate-200`}
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).src = FALLBACK_AVATAR;
        }}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";

  return (
    <span
      className={`${sizeClass} flex items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-orange-700 border border-orange-200`}
    >
      {initials}
    </span>
  );
}

function ChatPageInner() {
  const router = useRouter();
  const { status: authStatus, user, activeRole } = useAuth();
  const { addToCart } = useCart();
  const searchParams = useSearchParams();
  const recipientIdParam = searchParams.get("recipientId");
  const productIdParam = searchParams.get("productId");
  const conversationIdParam = searchParams.get("conversationId");

  const [threads, setThreads] = useState<UiThread[]>([AI_ASSISTANT_THREAD]);
  const [activeId, setActiveId] = useState<string>(AI_THREAD_ID);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");
  const [attachmentInputOpen, setAttachmentInputOpen] = useState(false);
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  const [isLoadingInbox, setIsLoadingInbox] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [inboxReloadTick, setInboxReloadTick] = useState(0);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReloadTick, setMessagesReloadTick] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [resolvingOfferId, setResolvingOfferId] = useState<string | null>(null);
  const [checkingOutOfferId, setCheckingOutOfferId] = useState<string | null>(null);

  const [offerModal, setOfferModal] = useState(false);
  const [offerPrice, setOfferPrice] = useState("");
  const [offerNote, setOfferNote] = useState("");
  const [offerError, setOfferError] = useState("");
  const [isSubmittingOffer, setIsSubmittingOffer] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [isAiReplying, setIsAiReplying] = useState(false);
  const [isSuggestingReply, setIsSuggestingReply] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const handledRecipientRef = useRef<string | null>(null);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeId) ?? threads[0],
    [threads, activeId],
  );
  const isAiThread = activeThread.isAiAssistant;
  const canUseSellerAssist =
    !isAiThread && (activeRole === "merchant" || activeRole === "creator");

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread.id, activeThread.messages.length]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (authStatus !== "authenticated" || !user) {
        if (cancelled) return;
        setThreads((prev) => {
          const ai = prev.find((t) => t.id === AI_THREAD_ID) ?? AI_ASSISTANT_THREAD;
          return [ai];
        });
        setActiveId(AI_THREAD_ID);
        return;
      }

      setIsLoadingInbox(true);
      setInboxError(null);
      try {
        const res = await fetchConversations();
        if (cancelled) return;
        setThreads((prev) => {
          const ai = prev.find((t) => t.id === AI_THREAD_ID) ?? AI_ASSISTANT_THREAD;
          const prevMap = new Map(prev.map((t) => [t.id, t]));
          const mapped = res.items.map((convo) =>
            mapConversationToThread(convo, user.id, prevMap.get(convo.id)),
          );
          return [ai, ...mapped];
        });

        if (conversationIdParam) {
          const match = res.items.find((c) => c.id === conversationIdParam);
          if (match) {
            setActiveId(match.id);
            setIsMobileOpen(true);
          }
        } else if (!recipientIdParam && res.items.length > 0) {
          setActiveId((current) =>
            current === AI_THREAD_ID ? res.items[0].id : current,
          );
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : "Gagal memuat daftar percakapan.";
        setInboxError(msg);
      } finally {
        if (!cancelled) setIsLoadingInbox(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [authStatus, user, conversationIdParam, recipientIdParam, inboxReloadTick]);

  // Support starting a new conversation from product / order / profile pages (?recipientId=...&productId=...)
  useEffect(() => {
    if (authStatus !== "authenticated" || !user || !recipientIdParam) return;
    const key = `${recipientIdParam}:${productIdParam ?? ""}`;
    if (handledRecipientRef.current === key) return;

    let cancelled = false;
    (async () => {
      try {
        const convo = await createConversation({
          recipientId: recipientIdParam,
          ...(productIdParam ? { associatedProductId: productIdParam } : {}),
        });
        if (cancelled) return;
        handledRecipientRef.current = key;
        setThreads((prev) => {
          const ai = prev.find((t) => t.id === AI_THREAD_ID) ?? AI_ASSISTANT_THREAD;
          const others = prev.filter((t) => t.id !== AI_THREAD_ID && t.id !== convo.id);
          const existing = prev.find((t) => t.id === convo.id);
          const nextThread = mapConversationToThread(convo, user.id, existing);
          return [ai, nextThread, ...others];
        });
        setActiveId(convo.id);
        setIsMobileOpen(true);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : "Tidak dapat memulai percakapan dengan pengguna tersebut.";
        setToast(msg);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authStatus, user, recipientIdParam, productIdParam]);

  useEffect(() => {
    if (
      activeId === AI_THREAD_ID ||
      authStatus !== "authenticated" ||
      !user
    ) {
      return;
    }

    let cancelled = false;
    const conversationId = activeId;

    const run = async () => {
      setIsLoadingMessages(true);
      setMessagesError(null);
      try {
        const res = await fetchConversationMessages(conversationId, 1, 50);
        if (cancelled) return;
        const mappedMessages = res.items.map((m) => mapApiMessage(m, user.id));
        const latestOffer = [...mappedMessages]
          .reverse()
          .find((m) => m.isOffer && m.offerStatus);

        setThreads((prev) =>
          prev.map((t) =>
            t.id === conversationId
              ? {
                  ...t,
                  messages: mappedMessages,
                  messagesLoaded: true,
                  offerBadge:
                    latestOffer && latestOffer.offerStatus
                      ? {
                          status: latestOffer.offerStatus,
                          label: offerStatusLabel(latestOffer.offerStatus),
                        }
                      : t.offerBadge,
                }
              : t,
          ),
        );
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : "Gagal memuat riwayat pesan.";
        setMessagesError(msg);
      } finally {
        if (!cancelled) setIsLoadingMessages(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [activeId, authStatus, user, messagesReloadTick]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.partnerName.toLowerCase().includes(q) ||
        t.partnerUsername.toLowerCase().includes(q) ||
        (t.product?.title.toLowerCase().includes(q) ?? false) ||
        t.lastSnippet.toLowerCase().includes(q),
    );
  }, [threads, search]);

  const sendMessage = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = input.trim();
    const trimmedAttachment = attachmentUrl.trim();
    if (!text && !trimmedAttachment) return;
    if (isAiReplying || isSending) return;

    const targetThreadId = activeThread.id;

    if (targetThreadId === AI_THREAD_ID) {
      if (!text) return;
      const nowIso = new Date().toISOString();
      const userAiMsg: UiMessage = {
        id: `ai_user_${Date.now()}`,
        senderId: user?.id ?? "guest",
        isMe: true,
        text,
        attachmentUrls: [],
        time: formatClockTime(nowIso),
        createdAt: nowIso,
        isOffer: false,
        offerAmount: null,
        offerStatus: null,
      };
      const history: AiChatHistoryItem[] = activeThread.messages
        .filter((m) => Boolean(m.text))
        .slice(-8)
        .map((m) => ({
          role: m.isMe ? "user" : "assistant",
          content: m.text ?? "",
        }));

      setThreads((prev) =>
        prev.map((t) =>
          t.id === AI_THREAD_ID
            ? {
                ...t,
                lastTime: userAiMsg.time,
                lastSnippet: text,
                messages: [...t.messages, userAiMsg],
              }
            : t,
        ),
      );
      setInput("");
      setIsAiReplying(true);

      try {
        const res = await aiBotChat({ message: text, history });
        const replyIso = new Date().toISOString();
        const aiMsg: UiMessage = {
          id: `ai_${Date.now()}`,
          senderId: "socmark-ai",
          isMe: false,
          text: res.reply,
          attachmentUrls: [],
          time: formatClockTime(replyIso),
          createdAt: replyIso,
          isOffer: false,
          offerAmount: null,
          offerStatus: null,
          aiProducts: res.products,
          aiOrders: res.orders,
          authRequiredForOrder: res.authRequiredForOrder,
        };
        setThreads((prev) =>
          prev.map((t) =>
            t.id === AI_THREAD_ID
              ? {
                  ...t,
                  lastTime: aiMsg.time,
                  lastSnippet: res.reply,
                  messages: [...t.messages, aiMsg],
                }
              : t,
          ),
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

    if (authStatus !== "authenticated" || !user) {
      setToast("Silakan login terlebih dahulu untuk mengirim pesan.");
      return;
    }

    if (
      trimmedAttachment &&
      !SAFE_ATTACHMENT_URL_REGEX.test(trimmedAttachment)
    ) {
      setToast("URL lampiran harus diawali http://, https://, atau /.");
      return;
    }

    setIsSending(true);
    try {
      const sent = await sendConversationMessage(targetThreadId, {
        ...(text ? { body: text } : {}),
        ...(trimmedAttachment ? { attachmentUrls: [trimmedAttachment] } : {}),
      });
      const uiMsg = mapApiMessage(sent, user.id);

      setThreads((prev) => {
        const ai = prev.find((t) => t.id === AI_THREAD_ID) ?? AI_ASSISTANT_THREAD;
        const target = prev.find((t) => t.id === targetThreadId);
        if (!target) return prev;
        const updatedTarget: UiThread = {
          ...target,
          lastTime: formatRelativeTime(sent.createdAt),
          lastSnippet: deriveSnippet(sent),
          updatedAt: sent.createdAt,
          messages: [...target.messages, uiMsg],
          messagesLoaded: true,
        };
        const others = prev.filter(
          (t) => t.id !== AI_THREAD_ID && t.id !== targetThreadId,
        );
        return [ai, updatedTarget, ...others];
      });

      setInput("");
      setAttachmentUrl("");
      setAttachmentInputOpen(false);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Gagal mengirim pesan.";
      setToast(msg);
    } finally {
      setIsSending(false);
    }
  };

  const handleSellerAssist = async () => {
    if (isSuggestingReply || isAiThread) return;
    setIsSuggestingReply(true);
    try {
      const lastPartnerMsg = [...activeThread.messages]
        .reverse()
        .find((m) => !m.isMe && (m.text || m.isOffer));
      const buyerText =
        lastPartnerMsg?.text ??
        (lastPartnerMsg?.isOffer && lastPartnerMsg.offerAmount !== null
          ? `Offered $${lastPartnerMsg.offerAmount.toFixed(2)}`
          : "Asked about product availability and price.");
      const data = await aiBotSellerAssist({
        mode: "reply_suggestion",
        productTitle: activeThread.product?.title ?? "SocMark Item",
        buyerMessage: buyerText,
        ...(activeThread.product
          ? { targetPrice: activeThread.product.listPrice }
          : {}),
        prompt:
          "Write a polite, concise reply that protects our margin and reassures Escrow safety.",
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

  const openOfferModal = () => {
    const defaultPrice = activeThread.product
      ? (activeThread.product.listPrice * 0.85).toFixed(2)
      : "";
    setOfferPrice(defaultPrice);
    setOfferNote("");
    setOfferError("");
    setOfferModal(true);
  };

  const submitOffer = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || isAiThread || isSubmittingOffer) return;

    const val = Number.parseFloat(offerPrice);
    if (Number.isNaN(val) || val <= 0) {
      setOfferError("Masukkan nominal tawaran yang valid (lebih dari 0).");
      return;
    }

    if (activeThread.product && val >= activeThread.product.listPrice) {
      setOfferError(
        `Masukkan harga valid di bawah $${activeThread.product.listPrice.toFixed(2)}.`,
      );
      return;
    }

    setIsSubmittingOffer(true);
    setOfferError("");
    try {
      const sent = await sendConversationMessage(activeThread.id, {
        body: offerNote.trim() || `Penawaran harga $${val.toFixed(2)}`,
        isOffer: true,
        offerAmount: Number(val.toFixed(2)),
      });
      const uiMsg = mapApiMessage(sent, user.id);

      setThreads((prev) => {
        const ai = prev.find((t) => t.id === AI_THREAD_ID) ?? AI_ASSISTANT_THREAD;
        const target = prev.find((t) => t.id === activeThread.id);
        if (!target) return prev;
        const updatedTarget: UiThread = {
          ...target,
          lastTime: formatRelativeTime(sent.createdAt),
          lastSnippet: deriveSnippet(sent),
          updatedAt: sent.createdAt,
          offerBadge: { status: "pending", label: "Offer Pending" },
          messages: [...target.messages, uiMsg],
          messagesLoaded: true,
        };
        const others = prev.filter(
          (t) => t.id !== AI_THREAD_ID && t.id !== activeThread.id,
        );
        return [ai, updatedTarget, ...others];
      });

      setOfferModal(false);
      setToast(`Tawaran $${val.toFixed(2)} berhasil dikirim!`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Gagal mengirim tawaran harga.";
      setOfferError(msg);
    } finally {
      setIsSubmittingOffer(false);
    }
  };

  const handleCheckoutAcceptedOffer = async (
    messageId: string,
    productId: string,
  ) => {
    if (checkingOutOfferId) return;
    setCheckingOutOfferId(messageId);
    try {
      await addToCart({ productId, quantity: 1 });
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem("socmark:checkoutSelection");
        } catch {
          void 0;
        }
      }
      router.push("/checkout");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Gagal menambahkan produk dengan harga offer ke checkout.";
      setToast(msg);
    } finally {
      setCheckingOutOfferId(null);
    }
  };

  const handleOfferDecision = async (
    messageId: string,
    action: "accept" | "decline",
  ) => {
    if (!user || resolvingOfferId) return;
    setResolvingOfferId(messageId);
    try {
      const updated = await respondToOffer(messageId, action);
      const nextStatus: ApiOfferStatus =
        updated.offerStatus ?? (action === "accept" ? "accepted" : "declined");

      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== activeThread.id) return t;
          return {
            ...t,
            offerBadge: {
              status: nextStatus,
              label: offerStatusLabel(nextStatus),
            },
            lastSnippet: deriveSnippet(updated),
            messages: t.messages.map((m) =>
              m.id === messageId ? { ...m, offerStatus: nextStatus } : m,
            ),
          };
        }),
      );

      setToast(
        action === "accept"
          ? "Tawaran harga telah DITERIMA."
          : "Tawaran harga telah DITOLAK.",
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Gagal memproses tawaran harga.";
      setToast(msg);
    } finally {
      setResolvingOfferId(null);
    }
  };

  const realConversationsCount = threads.filter((t) => !t.isAiAssistant).length;

  return (
    <div className="flex w-full flex-1 flex-col bg-slate-50 font-sans text-slate-900">
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="chat-toast fixed top-20 right-4 z-50 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 shadow-md"
        >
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
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  Messages
                </h1>
                <div className="chat-escrow-pill flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  <Icon name="shield" className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Escrow Safe</span>
                </div>
              </div>
              <div className="search-chat-wrapper relative mt-3">
                <div className="search-icon-wrap pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                  <Icon
                    name="search"
                    className="search-icon h-4 w-4 text-slate-400"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Search conversations..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none transition focus:border-orange-500 focus:bg-white focus:ring-1 focus:ring-orange-200"
                />
              </div>
            </header>

            {authStatus === "guest" && (
              <div className="m-3 rounded-xl border border-orange-200 bg-orange-50/70 p-3 text-xs text-orange-900">
                <p className="font-semibold">Sign in for Direct Messaging</p>
                <p className="mt-0.5 text-[11px] text-orange-700">
                  Sign in to view conversations with sellers and negotiate product offers.
                </p>
                <Link
                  href="/login"
                  className="mt-2 inline-flex rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-orange-700"
                >
                  Sign In
                </Link>
              </div>
            )}

            {inboxError && (
              <div className="m-3 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <span className="truncate">{inboxError}</span>
                <button
                  type="button"
                  onClick={() => setInboxReloadTick((n) => n + 1)}
                  className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                >
                  Retry
                </button>
              </div>
            )}

            <ul className="conversation-thread-list flex-1 divide-y divide-slate-100 overflow-y-auto">
              {filteredThreads.map((thread) => {
                const isActive = thread.id === activeId;
                return (
                  <li
                    key={thread.id}
                    onClick={() => {
                      setActiveId(thread.id);
                      setIsMobileOpen(true);
                    }}
                    className={`conversation-item cursor-pointer p-3.5 transition hover:bg-slate-100 ${
                      isActive
                        ? "active bg-orange-50/70 border-l-4 border-orange-600"
                        : ""
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="user-avatar-wrap relative shrink-0">
                        {thread.isAiAssistant ? (
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-600 text-white">
                            <SparklesSvg className="h-5 w-5" />
                          </span>
                        ) : (
                          <AvatarCircle
                            name={thread.partnerName}
                            src={thread.partnerAvatar}
                          />
                        )}
                      </div>
                      <div className="convo-meta min-w-0 flex-1">
                        <div className="convo-top-row flex items-center justify-between gap-2">
                          <h4 className="convo-name truncate text-xs font-bold text-slate-900">
                            {thread.partnerName}
                          </h4>
                          <time className="convo-time shrink-0 text-[10px] text-slate-400">
                            {thread.lastTime}
                          </time>
                        </div>
                        <p className="convo-snippet mt-1 truncate text-xs text-slate-500">
                          {thread.lastSnippet}
                        </p>
                        <div className="convo-bottom-row mt-2 flex items-center justify-between gap-1">
                          {thread.product ? (
                            <span className="inline-flex items-center gap-1 truncate text-[10px] text-orange-600 font-medium">
                              <Icon name="tag" className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {thread.product.title}
                              </span>
                            </span>
                          ) : (
                            <span className="truncate text-[10px] text-slate-400">
                              {thread.isAiAssistant
                                ? "Always Available"
                                : thread.statusText}
                            </span>
                          )}
                          {thread.offerBadge && (
                            <span
                              className={`badge-offer-status shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${offerBadgeClasses(
                                thread.offerBadge.status,
                              )}`}
                            >
                              {thread.offerBadge.label}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}

              {isLoadingInbox && (
                <li className="p-4 text-center text-xs text-slate-400">
                  Loading conversations...
                </li>
              )}

              {!isLoadingInbox &&
                authStatus === "authenticated" &&
                realConversationsCount === 0 && (
                  <li className="p-5 text-center text-xs text-slate-500">
                    No direct messages yet. Start a chat from any product page
                    or seller profile.
                  </li>
                )}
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
                <div className="recipient-profile flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setIsMobileOpen(false)}
                    className="rounded-lg p-1 text-slate-500 md:hidden"
                    aria-label="Back to conversations"
                  >
                    <Icon name="arrow-left" className="h-5 w-5" />
                  </button>
                  {isAiThread ? (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orange-600 text-white">
                      <SparklesSvg className="h-4 w-4" />
                    </span>
                  ) : (
                    <AvatarCircle
                      name={activeThread.partnerName}
                      src={activeThread.partnerAvatar}
                      sizeClass="h-9 w-9 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    {isAiThread ? (
                      <h3 className="truncate text-sm font-bold text-slate-900">
                        {activeThread.partnerName}
                      </h3>
                    ) : (
                      <Link
                        href={`/profile?username=${encodeURIComponent(activeThread.partnerUsername)}`}
                        className="block truncate text-sm font-bold text-slate-900 hover:text-orange-600"
                      >
                        {activeThread.partnerName}
                      </Link>
                    )}
                    <span className="online-indicator block truncate text-[11px] text-slate-500">
                      {activeThread.statusText}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isAiThread && activeThread.product && (
                    <Link
                      href={`/products/${activeThread.product.slug}`}
                      className="chat-view-product-btn rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      View Product
                    </Link>
                  )}
                  {!isAiThread && !activeThread.product && (
                    <button
                      type="button"
                      onClick={openOfferModal}
                      className="btn-make-offer-action flex items-center gap-1.5 rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-orange-700"
                    >
                      <Icon name="tag" className="h-3.5 w-3.5" />
                      <span>Make Offer</span>
                    </button>
                  )}
                </div>
              </div>

              {!isAiThread && activeThread.product && (
                <div className="chat-product-banner flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {activeThread.product.thumbnail && (
                      <img
                        src={activeThread.product.thumbnail}
                        alt={activeThread.product.title}
                        className="banner-product-thumb h-10 w-10 shrink-0 rounded-lg object-cover border border-slate-200"
                      />
                    )}
                    <div className="banner-product-info min-w-0">
                      <span className="prod-title block truncate text-xs font-bold text-slate-900">
                        {activeThread.product.title}
                      </span>
                      <span className="prod-price text-[11px] text-slate-500">
                        List Price:{" "}
                        <strong className="text-slate-900">
                          ${activeThread.product.listPrice.toFixed(2)}
                        </strong>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={openOfferModal}
                    className="btn-make-offer-action shrink-0 flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-orange-700"
                  >
                    <Icon
                      name="tag"
                      className="tag-discount-icon h-3.5 w-3.5"
                    />
                    <span>Make Offer</span>
                  </button>
                </div>
              )}
            </header>

            {/* Chat Messages List */}
            <div className="chat-messages-scroll-area flex-1 space-y-3.5 overflow-y-auto p-4 bg-slate-50/40">
              {messagesError && !isAiThread && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  <span>{messagesError}</span>
                  <button
                    type="button"
                    onClick={() => setMessagesReloadTick((n) => n + 1)}
                    className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                  >
                    Retry
                  </button>
                </div>
              )}

              {isLoadingMessages &&
                !isAiThread &&
                !activeThread.messagesLoaded && (
                  <div className="py-10 text-center text-xs text-slate-400">
                    Loading messages...
                  </div>
                )}

              {!isLoadingMessages &&
                !isAiThread &&
                activeThread.messagesLoaded &&
                activeThread.messages.length === 0 && (
                  <div className="py-10 text-center text-xs text-slate-400">
                    No messages yet in this conversation. Send the first message!
                  </div>
                )}

              {activeThread.messages.map((msg) => {
                const isMe = msg.isMe;
                const listPrice = activeThread.product?.listPrice ?? null;
                const offerAmount = msg.offerAmount ?? 0;
                const savings =
                  listPrice !== null && listPrice > offerAmount
                    ? listPrice - offerAmount
                    : null;
                const savingsPercent =
                  listPrice !== null && savings !== null && listPrice > 0
                    ? Math.round((savings / listPrice) * 1000) / 10
                    : null;
                const canRespondOffer =
                  msg.isOffer &&
                  msg.offerStatus === "pending" &&
                  !isMe &&
                  authStatus === "authenticated";

                return (
                  <div
                    key={msg.id}
                    className={`message-row flex ${
                      isMe ? "sent justify-end" : "received justify-start"
                    }`}
                  >
                    {msg.isOffer && msg.offerAmount !== null ? (
                      <div className="bubble offer-bubble w-full max-w-sm overflow-hidden rounded-2xl border border-orange-200 bg-white shadow-sm">
                        <div className="offer-header flex items-center justify-between border-b border-orange-100 bg-orange-50/60 px-3.5 py-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-orange-900">
                            <Icon
                              name="handshake"
                              className="handshake-icon h-4 w-4 text-orange-600"
                            />
                            <span>
                              {isMe ? "Offer Submitted" : "Incoming Offer"}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-500">
                            {msg.time}
                          </span>
                        </div>
                        <div className="offer-body p-3.5">
                          <p className="offer-label text-[11px] text-slate-500">
                            {isMe
                              ? "Your Offer:"
                              : `Offer from ${activeThread.partnerName}:`}
                          </p>
                          <div className="mt-0.5 flex items-baseline gap-2">
                            <h3 className="offered-price text-xl font-black text-slate-900">
                              ${offerAmount.toFixed(2)}
                            </h3>
                            {listPrice !== null && (
                              <span className="original-striked text-xs text-slate-400 line-through">
                                ${listPrice.toFixed(2)}
                              </span>
                            )}
                          </div>
                          {savings !== null && savingsPercent !== null && (
                            <p className="offer-savings mt-1 text-[11px] font-semibold text-emerald-600">
                              {savingsPercent}% off (Save ${savings.toFixed(2)})
                            </p>
                          )}
                          {msg.text && (
                            <p className="mt-2 text-xs text-slate-600">
                              {msg.text}
                            </p>
                          )}
                        </div>

                        {msg.offerStatus === "accepted" && (
                          <div className="offer-footer status-accepted border-t border-emerald-100 bg-emerald-50/80 p-3">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                              <Icon
                                name="check-circle"
                                className="check-circle-icon h-4 w-4 text-emerald-600"
                              />
                              <span>Offer Accepted (${offerAmount.toFixed(2)})</span>
                            </div>
                            {activeThread.product ? (
                              activeThread.product.sellerId &&
                              activeThread.product.sellerId === user?.id ? (
                                <Link
                                  href={`/products/${encodeURIComponent(activeThread.product.slug)}`}
                                  className="btn-checkout-offer mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                                >
                                  <span>View Product Listing</span>
                                  <Icon
                                    name="arrow-right"
                                    className="arrow-right-icon h-3.5 w-3.5"
                                  />
                                </Link>
                              ) : (
                                <button
                                  type="button"
                                  disabled={checkingOutOfferId === msg.id}
                                  onClick={() =>
                                    void handleCheckoutAcceptedOffer(
                                      msg.id,
                                      activeThread.product!.id,
                                    )
                                  }
                                  className="btn-checkout-offer mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                >
                                  <span>
                                    {checkingOutOfferId === msg.id
                                      ? "Opening Checkout..."
                                      : `Checkout at $${offerAmount.toFixed(2)}`}
                                  </span>
                                  <Icon
                                    name="arrow-right"
                                    className="arrow-right-icon h-3.5 w-3.5"
                                  />
                                </button>
                              )
                            ) : (
                              <Link
                                href="/cart"
                                className="btn-checkout-offer mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                <span>Go to Shopping Cart</span>
                                <Icon
                                  name="arrow-right"
                                  className="arrow-right-icon h-3.5 w-3.5"
                                />
                              </Link>
                            )}
                          </div>
                        )}

                        {msg.offerStatus === "expired" && (
                          <div className="border-t border-slate-200 bg-slate-50/90 px-3.5 py-2.5 text-xs font-semibold text-slate-600">
                            Offer redeemed in an order or expired.
                          </div>
                        )}

                        {msg.offerStatus === "declined" && (
                          <div className="border-t border-rose-100 bg-rose-50/80 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                            This offer was declined.
                          </div>
                        )}

                        {msg.offerStatus === "pending" && canRespondOffer && (
                          <div className="border-t border-slate-100 bg-slate-50/80 p-3 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={resolvingOfferId === msg.id}
                              onClick={() =>
                                void handleOfferDecision(msg.id, "accept")
                              }
                              className="flex-1 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {resolvingOfferId === msg.id
                                ? "Processing..."
                                : "Accept Offer"}
                            </button>
                            <button
                              type="button"
                              disabled={resolvingOfferId === msg.id}
                              onClick={() =>
                                void handleOfferDecision(msg.id, "decline")
                              }
                              className="flex-1 rounded-xl border border-rose-300 bg-white py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                            >
                              Decline Offer
                            </button>
                          </div>
                        )}

                        {msg.offerStatus === "pending" && !canRespondOffer && (
                          <div className="offer-pending-bar border-t border-amber-100 bg-amber-50/80 px-3.5 py-2 text-[11px] font-semibold text-amber-800 flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                            <span>Waiting for recipient response...</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div
                        className={`bubble text-bubble max-w-sm rounded-2xl p-3 text-xs shadow-xs ${
                          isMe
                            ? "bg-orange-600 text-white rounded-br-xs"
                            : "bg-white text-slate-800 border border-slate-200 rounded-bl-xs"
                        }`}
                      >
                        {msg.attachmentUrls
                          .filter((url) => SAFE_ATTACHMENT_URL_REGEX.test(url))
                          .map((url, idx) => (
                            <img
                              key={`${msg.id}-att-${idx}`}
                              src={url}
                              alt="Attachment"
                              className="mb-2 max-h-48 w-full rounded-lg object-cover"
                            />
                          ))}
                        {msg.text && (
                          <p className="whitespace-pre-wrap leading-relaxed">
                            {msg.text}
                          </p>
                        )}
                        {msg.authRequiredForOrder && (
                          <Link
                            href="/login"
                            className="chat-ai-signin mt-2 inline-flex rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700"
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
                                  className="chat-ai-link-card flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-800 hover:border-orange-300 hover:bg-orange-50/40"
                                >
                                  <span className="truncate font-semibold">
                                    {product.title}
                                  </span>
                                  <span className="shrink-0 font-bold text-orange-700">
                                    ${product.basePrice.toFixed(2)}
                                  </span>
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
                                  <span className="shrink-0 font-bold">
                                    ${order.totalAmount.toFixed(2)}
                                  </span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div
                          className={`msg-time mt-1 flex items-center justify-end gap-1 text-[10px] ${
                            isMe ? "text-orange-100" : "text-slate-400"
                          }`}
                        >
                          <time>{msg.time}</time>
                          {isMe && (
                            <Icon
                              name="check-double"
                              className="double-check-svg h-3 w-3 text-orange-100"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {isAiReplying && isAiThread && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex justify-start"
                >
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
                onSubmit={(e) => void sendMessage(e)}
                className="w-full space-y-2"
              >
                {attachmentInputOpen && !isAiThread && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Paste image URL (https://... or /images/...)..."
                      value={attachmentUrl}
                      onChange={(e) => setAttachmentUrl(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-orange-500 focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setAttachmentUrl("");
                        setAttachmentInputOpen(false);
                      }}
                      className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <div
                  className="w-full items-center"
                  style={{ display: "flex", flexDirection: "row", gap: "0.5rem" }}
                >
                {!isAiThread && (
                  <button
                    type="button"
                    onClick={() => setAttachmentInputOpen((prev) => !prev)}
                    className={`btn-attach-media shrink-0 rounded-lg p-2 transition ${
                      attachmentInputOpen
                        ? "bg-orange-100 text-orange-700"
                        : "text-slate-500 hover:bg-slate-100"
                    }`}
                    title="Attach Image URL"
                  >
                    <Icon name="paperclip" className="paperclip-icon h-5 w-5" />
                  </button>
                )}

                {!isAiThread && (
                  <button
                    type="button"
                    onClick={openOfferModal}
                    className="btn-trigger-offer-sheet shrink-0 flex items-center gap-1 rounded-xl bg-orange-50 px-2.5 py-1.5 text-xs font-bold text-orange-700 hover:bg-orange-100"
                  >
                    <Icon name="tag" className="tag-plus-icon h-3.5 w-3.5" />
                    <span>Offer</span>
                  </button>
                )}

                {canUseSellerAssist && (
                  <button
                    type="button"
                    disabled={isSuggestingReply}
                    onClick={() => void handleSellerAssist()}
                    className="btn-ai-reply shrink-0 flex items-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-xs font-bold text-orange-700 transition hover:bg-orange-100 disabled:opacity-50"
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
                  className="chat-text-input flex-1 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs outline-none focus:border-orange-500 focus:bg-white"
                />

                  <button
                    type="submit"
                    disabled={
                      (!input.trim() && !attachmentUrl.trim()) ||
                      isAiReplying ||
                      isSending
                    }
                    className="btn-send-message shrink-0 rounded-xl bg-orange-600 p-2 text-white hover:bg-orange-700 disabled:opacity-40"
                  >
                    <Icon name="send" className="send-plane-icon h-4 w-4" />
                  </button>
                </div>
              </form>
            </footer>
          </section>
        </div>

        {/* ================= MAKE AN OFFER MODAL ================= */}
        {offerModal && !isAiThread && (
          <div className="offer-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="offer-modal-box w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
              <header className="modal-header flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-slate-900">
                  Make an Offer
                </h3>
                <button
                  type="button"
                  onClick={() => setOfferModal(false)}
                  className="btn-close-modal text-slate-400 hover:text-slate-600"
                >
                  <Icon name="close" className="close-x-icon h-5 w-5" />
                </button>
              </header>

              <form onSubmit={(e) => void submitOffer(e)}>
                <div className="modal-body py-3 space-y-3">
                  {activeThread.product ? (
                    <p className="text-xs text-slate-500">
                      Submit an offer for{" "}
                      <strong>{activeThread.product.title}</strong> (List price:
                      ${activeThread.product.listPrice.toFixed(2)})
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Send a price offer to{" "}
                      <strong>{activeThread.partnerName}</strong>.
                    </p>
                  )}

                  <div className="price-input-wrapper relative flex items-center">
                    <span className="currency-prefix absolute left-3 font-bold text-slate-400">
                      $
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={offerPrice}
                      onChange={(e) => {
                        setOfferPrice(e.target.value);
                        setOfferError("");
                      }}
                      className="w-full rounded-xl border border-slate-300 py-2 pl-7 pr-3 text-base font-bold outline-none focus:border-orange-600"
                    />
                  </div>

                  <input
                    type="text"
                    placeholder="Additional note (optional)..."
                    value={offerNote}
                    onChange={(e) => setOfferNote(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-orange-500 focus:bg-white"
                  />

                  {offerError && (
                    <p className="text-xs text-rose-600">{offerError}</p>
                  )}

                  <p className="negotiation-tip rounded-xl bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-800">
                    Sellers are more likely to accept offers within 10% - 20%
                    of the listed price.
                  </p>
                </div>

                <footer className="modal-footer flex justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setOfferModal(false)}
                    className="btn-cancel rounded-xl border px-3.5 py-1.5 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingOffer}
                    className="btn-submit-offer rounded-xl bg-orange-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-700 disabled:opacity-50"
                  >
                    {isSubmittingOffer ? "Sending..." : "Send Offer"}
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

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center bg-slate-50 p-8 text-xs text-slate-500">
          Loading messages...
        </div>
      }
    >
      <ChatPageInner />
    </Suspense>
  );
}
