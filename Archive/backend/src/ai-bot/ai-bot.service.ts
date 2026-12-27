import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ChatBotDto } from './dto/chat-bot.dto.js';
import { RecommendProductsDto } from './dto/recommend-products.dto.js';
import { SellerAssistDto } from './dto/seller-assist.dto.js';

interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface OllamaChatResponse {
  message?: {
    content?: string | null;
  };
}

export interface GroundedProduct {
  id: string;
  title: string;
  slug: string;
  description: string;
  basePrice: number;
  currency: string;
  shopName: string;
  category: string | null;
  imageUrl: string | null;
  inStock: boolean;
}

export interface GroundedOrder {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: number;
  shopName: string;
  shippingCarrier: string | null;
  trackingNumber: string | null;
  escrowStatus: string | null;
  payoutReleaseDue: Date | null;
  releasedAt: Date | null;
  items: Array<{
    itemTitle: string;
    quantity: number;
    totalPrice: number;
  }>;
}

const DEFAULT_OLLAMA_BASE_URL = 'https://ollama.com';
const DEFAULT_OLLAMA_MODEL = 'gemma4:31b';
const DEFAULT_LLM_TIMEOUT_MS = 30000;

@Injectable()
export class AiBotService {
  private readonly logger = new Logger(AiBotService.name);

  constructor(private readonly prisma: PrismaService) {}

  async chat(dto: ChatBotDto, userId?: string) {
    const queryText = dto.message.trim();
    const shouldInspectOrders =
      Boolean(dto.orderNumber) ||
      /\b(order|orders|escrow|track|tracking|shipping|delivery|shipped|dispute|payment|refund|pesanan|resi|pengiriman)\b/i.test(
        queryText,
      );

    const [products, orders] = await Promise.all([
      this.findMatchingProducts(queryText, 5),
      userId && shouldInspectOrders
        ? this.findUserOrders(userId, dto.orderNumber)
        : Promise.resolve<GroundedOrder[]>([]),
    ]);

    const authRequiredForOrder = shouldInspectOrders && !userId;

    const systemPrompt = [
      'You are SocMark AI Assistant for a social commerce marketplace with escrow protection.',
      'Only reference products and orders explicitly provided in the JSON context below.',
      'Never invent product IDs, prices, tracking numbers, or order statuses.',
      'If the user asks about orders while unauthenticated, ask them to sign in first.',
      'Keep replies concise, helpful, and actionable.',
      `CONTEXT_JSON=${JSON.stringify({
        authenticated: Boolean(userId),
        products,
        orders,
      })}`,
    ].join('\n');

    const messages: LlmMessage[] = [
      { role: 'system', content: systemPrompt },
      ...(dto.history ?? []).map((item) => ({
        role: item.role,
        content: item.content,
      })),
      { role: 'user', content: queryText },
    ];

    const llmReply = await this.callLlm(messages);

    if (llmReply) {
      return {
        reply: llmReply,
        source: 'llm' as const,
        model: this.getModelName(),
        authRequiredForOrder,
        products,
        orders,
      };
    }

    return {
      reply: this.buildChatFallback(products, orders, authRequiredForOrder),
      source: 'fallback' as const,
      model: null,
      authRequiredForOrder,
      products,
      orders,
    };
  }

  async recommend(dto: RecommendProductsDto) {
    if (
      dto.minPrice !== undefined &&
      dto.maxPrice !== undefined &&
      dto.minPrice > dto.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice');
    }

    const limit = dto.limit ?? 5;
    const candidates = await this.findMatchingProducts(dto.query, limit, {
      minPrice: dto.minPrice,
      maxPrice: dto.maxPrice,
      category: dto.category,
    });

    if (candidates.length === 0) {
      return {
        query: dto.query,
        reasoning: 'No active products currently match your criteria.',
        source: 'fallback' as const,
        model: null,
        recommendations: [] as GroundedProduct[],
      };
    }

    const messages: LlmMessage[] = [
      {
        role: 'system',
        content: [
          'You are SocMark Product Recommendation Assistant.',
          'Given the user query and a list of verified active products from the database, briefly explain why these products fit the user request.',
          'Do not mention any product that is not in the provided list.',
          `CANDIDATE_PRODUCTS=${JSON.stringify(candidates)}`,
        ].join('\n'),
      },
      {
        role: 'user',
        content: `Recommend the best options for: ${dto.query}`,
      },
    ];

    const llmReasoning = await this.callLlm(messages);

    return {
      query: dto.query,
      reasoning:
        llmReasoning ??
        `Found ${candidates.length} active product${candidates.length === 1 ? '' : 's'} matching "${dto.query}".`,
      source: llmReasoning ? ('llm' as const) : ('fallback' as const),
      model: llmReasoning ? this.getModelName() : null,
      recommendations: candidates,
    };
  }

  async sellerAssist(dto: SellerAssistDto) {
    const taskInstruction =
      dto.mode === 'product_description'
        ? 'Write a compelling, clear, concise marketplace product description with key bullet highlights based on the merchant input.'
        : 'Draft a polite, persuasive seller reply for a buyer price negotiation while protecting the merchant target price and highlighting SocMark Escrow safety.';

    const messages: LlmMessage[] = [
      {
        role: 'system',
        content: `You are SocMark Seller Assistant. ${taskInstruction}`,
      },
      {
        role: 'user',
        content: JSON.stringify({
          mode: dto.mode,
          productTitle: dto.productTitle ?? null,
          buyerMessage: dto.buyerMessage ?? null,
          targetPrice: dto.targetPrice ?? null,
          prompt: dto.prompt,
        }),
      },
    ];

    const llmDraft = await this.callLlm(messages);

    if (llmDraft) {
      return {
        mode: dto.mode,
        draft: llmDraft,
        source: 'llm' as const,
        model: this.getModelName(),
      };
    }

    const fallbackDraft =
      dto.mode === 'product_description'
        ? `${dto.productTitle ? `${dto.productTitle}: ` : ''}${dto.prompt}. Available now on SocMark with full Escrow buyer protection.`
        : `Thanks for reaching out${dto.productTitle ? ` about ${dto.productTitle}` : ''}! ${dto.targetPrice !== undefined ? `The best price we can offer is $${dto.targetPrice.toFixed(2)}. ` : ''}${dto.prompt}`;

    return {
      mode: dto.mode,
      draft: fallbackDraft,
      source: 'fallback' as const,
      model: null,
    };
  }

  private async findMatchingProducts(
    query: string,
    limit: number,
    filters?: { minPrice?: number; maxPrice?: number; category?: string },
  ): Promise<GroundedProduct[]> {
    const keywords = this.extractKeywords(query);
    const where: Record<string, unknown> = {
      status: 'active',
    };

    if (filters?.minPrice !== undefined || filters?.maxPrice !== undefined) {
      const priceFilter: Record<string, number> = {};
      if (filters.minPrice !== undefined) priceFilter.gte = filters.minPrice;
      if (filters.maxPrice !== undefined) priceFilter.lte = filters.maxPrice;
      where.basePrice = priceFilter;
    }

    if (filters?.category) {
      where.category = {
        OR: [
          { slug: { contains: filters.category, mode: 'insensitive' } },
          { name: { contains: filters.category, mode: 'insensitive' } },
        ],
      };
    }

    if (keywords.length > 0) {
      where.OR = keywords.flatMap((keyword) => [
        { title: { contains: keyword, mode: 'insensitive' } },
        { description: { contains: keyword, mode: 'insensitive' } },
      ]);
    }

    const rows = await this.prisma.product.findMany({
      where,
      take: limit,
      orderBy: [{ viewCount: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        basePrice: true,
        currency: true,
        shop: { select: { shopName: true } },
        category: { select: { name: true } },
        images: {
          select: { imageUrl: true },
          orderBy: { sortOrder: 'asc' },
          take: 1,
        },
        variants: {
          where: { isActive: true },
          select: { inventoryQuantity: true },
        },
      },
    });

    if (rows.length === 0 && keywords.length > 0) {
      const fallbackWhere = { ...where };
      delete fallbackWhere.OR;
      const fallbackRows = await this.prisma.product.findMany({
        where: fallbackWhere,
        take: limit,
        orderBy: [{ viewCount: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          title: true,
          slug: true,
          description: true,
          basePrice: true,
          currency: true,
          shop: { select: { shopName: true } },
          category: { select: { name: true } },
          images: {
            select: { imageUrl: true },
            orderBy: { sortOrder: 'asc' },
            take: 1,
          },
          variants: {
            where: { isActive: true },
            select: { inventoryQuantity: true },
          },
        },
      });
      return fallbackRows.map((row) => this.mapProduct(row));
    }

    return rows.map((row) => this.mapProduct(row));
  }

  private async findUserOrders(
    userId: string,
    orderNumber?: string,
  ): Promise<GroundedOrder[]> {
    const where: Record<string, unknown> = {
      buyerId: userId,
    };

    if (orderNumber) {
      where.orderNumber = {
        equals: orderNumber.trim(),
        mode: 'insensitive',
      };
    }

    const rows = await this.prisma.order.findMany({
      where,
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        totalAmount: true,
        shippingCarrier: true,
        trackingNumber: true,
        shop: { select: { shopName: true } },
        items: {
          select: {
            itemTitle: true,
            quantity: true,
            totalPrice: true,
          },
        },
        escrowTransaction: {
          select: {
            paymentStatus: true,
            payoutReleaseDue: true,
            releasedAt: true,
          },
        },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      orderNumber: row.orderNumber,
      status: row.status,
      totalAmount: Number(row.totalAmount),
      shopName: row.shop.shopName,
      shippingCarrier: row.shippingCarrier,
      trackingNumber: row.trackingNumber,
      escrowStatus: row.escrowTransaction?.paymentStatus ?? null,
      payoutReleaseDue: row.escrowTransaction?.payoutReleaseDue ?? null,
      releasedAt: row.escrowTransaction?.releasedAt ?? null,
      items: row.items.map((item) => ({
        itemTitle: item.itemTitle,
        quantity: item.quantity,
        totalPrice: Number(item.totalPrice),
      })),
    }));
  }

  private mapProduct(row: {
    id: string;
    title: string;
    slug: string;
    description: string;
    basePrice: unknown;
    currency: string | null;
    shop: { shopName: string };
    category: { name: string } | null;
    images: Array<{ imageUrl: string }>;
    variants: Array<{ inventoryQuantity: number }>;
  }): GroundedProduct {
    const inStock =
      row.variants.length === 0
        ? true
        : row.variants.some((variant) => variant.inventoryQuantity > 0);

    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      description: row.description,
      basePrice: Number(row.basePrice),
      currency: row.currency ?? 'USD',
      shopName: row.shop.shopName,
      category: row.category?.name ?? null,
      imageUrl: row.images[0]?.imageUrl ?? null,
      inStock,
    };
  }

  private extractKeywords(text: string): string[] {
    const stopWords = new Set([
      'the',
      'and',
      'for',
      'with',
      'under',
      'over',
      'find',
      'show',
      'check',
      'order',
      'orders',
      'escrow',
      'status',
      'my',
      'can',
      'you',
      'please',
      'cari',
      'saya',
      'yang',
      'untuk',
      'bawah',
      'cek',
      'pesanan',
    ]);

    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length >= 3 && !stopWords.has(word))
      .slice(0, 5);
  }

  private buildChatFallback(
    products: GroundedProduct[],
    orders: GroundedOrder[],
    authRequiredForOrder: boolean,
  ): string {
    if (authRequiredForOrder) {
      return 'Please sign in to your SocMark account so I can securely check your order and escrow status.';
    }

    if (orders.length > 0) {
      const latest = orders[0];
      return `Order #${latest.orderNumber} from ${latest.shopName} is currently "${latest.status}" (Escrow: ${latest.escrowStatus ?? 'N/A'}, Total: $${latest.totalAmount.toFixed(2)}).`;
    }

    if (products.length > 0) {
      const summary = products
        .slice(0, 3)
        .map((product) => `${product.title} ($${product.basePrice.toFixed(2)})`)
        .join(', ');
      return `Here are active products from SocMark that may fit what you need: ${summary}.`;
    }

    return 'I could not find matching active products or orders right now. Try describing the item category or budget you are looking for.';
  }

  private getModelName(): string {
    return (
      process.env.OLLAMA_MODEL?.trim() ||
      process.env.AI_MODEL?.trim() ||
      DEFAULT_OLLAMA_MODEL
    );
  }

  private getOllamaChatUrl(): string {
    const base = (
      process.env.OLLAMA_BASE_URL?.trim() ||
      process.env.AI_API_URL?.trim() ||
      DEFAULT_OLLAMA_BASE_URL
    ).replace(/\/$/, '');

    return base.endsWith('/api/chat') ? base : `${base}/api/chat`;
  }

  private async callLlm(messages: LlmMessage[]): Promise<string | null> {
    const apiKey =
      process.env.OLLAMA_API_KEY?.trim() || process.env.AI_API_KEY?.trim();
    if (!apiKey) {
      return null;
    }

    const apiUrl = this.getOllamaChatUrl();
    const model = this.getModelName();

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          options: {
            temperature: 0.4,
            num_predict: 500,
          },
        }),
        signal: AbortSignal.timeout(DEFAULT_LLM_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(`Ollama request failed with status ${response.status}`);
        return null;
      }

      const data = (await response.json()) as OllamaChatResponse;
      const content = data.message?.content?.trim();
      return content || null;
    } catch (error) {
      this.logger.warn(
        `Ollama request failed, using grounded fallback: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return null;
    }
  }
}
