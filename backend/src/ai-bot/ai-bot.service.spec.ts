import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { AiBotService } from './ai-bot.service.js';

describe('AiBotService', () => {
  let service: AiBotService;
  let prisma: {
    product: { findMany: ReturnType<typeof vi.fn> };
    order: { findMany: ReturnType<typeof vi.fn> };
  };

  const originalEnv = { ...process.env };
  const sampleProductRow = {
    id: 'prod-1',
    title: 'Oversized Heavyweight Tee',
    slug: 'oversized-heavyweight-tee',
    description: '320gsm cotton streetwear tee',
    basePrice: 38,
    currency: 'USD',
    shop: { shopName: 'Urban Streetwear Official' },
    category: { name: 'Fashion' },
    images: [{ imageUrl: 'https://images.unsplash.com/photo-1' }],
    variants: [{ inventoryQuantity: 10 }],
  };

  const sampleOrderRow = {
    id: 'ord-1',
    orderNumber: 'SOC-2026-9081',
    status: 'shipped',
    totalAmount: 46.5,
    shippingCarrier: 'J&T Express',
    trackingNumber: 'JT889210293',
    shop: { shopName: 'Urban Streetwear Official' },
    items: [
      {
        itemTitle: 'Oversized Heavyweight Tee',
        quantity: 1,
        totalPrice: 38,
      },
    ],
    escrowTransaction: {
      paymentStatus: 'in_escrow',
      payoutReleaseDue: null,
      releasedAt: null,
    },
  };

  beforeEach(async () => {
    process.env = { ...originalEnv };
    delete process.env.OLLAMA_BASE_URL;
    delete process.env.OLLAMA_MODEL;
    delete process.env.OLLAMA_API_KEY;
    delete process.env.AI_API_KEY;
    delete process.env.AI_MODEL;
    delete process.env.AI_API_URL;

    prisma = {
      product: {
        findMany: vi.fn(),
      },
      order: {
        findMany: vi.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiBotService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<AiBotService>(AiBotService);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe('chat', () => {
    it('prompts unauthenticated users to sign in when asking about orders and skips order query', async () => {
      prisma.product.findMany.mockResolvedValue([]);
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

      const result = await service.chat({
        message: 'Where is my order SOC-2026-9081?',
        orderNumber: 'SOC-2026-9081',
      });

      expect(result.authRequiredForOrder).toBe(true);
      expect(result.orders).toEqual([]);
      expect(result.source).toBe('fallback');
      expect(prisma.order.findMany).not.toHaveBeenCalled();
    });

    it('enforces buyerId ownership and calls Ollama Cloud /api/chat with Bearer OLLAMA_API_KEY', async () => {
      process.env.OLLAMA_API_KEY = 'ollama-test-key';
      process.env.OLLAMA_MODEL = 'gemma4:31b';

      prisma.product.findMany.mockResolvedValue([sampleProductRow]);
      prisma.order.findMany.mockResolvedValue([sampleOrderRow]);

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({
          message: {
            content: 'Your order #SOC-2026-9081 is shipped and protected by Escrow.',
          },
        }),
      } as Response);

      const result = await service.chat(
        {
          message: 'Check my order status',
          orderNumber: 'SOC-2026-9081',
        },
        'user-123',
      );

      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            buyerId: 'user-123',
            orderNumber: { equals: 'SOC-2026-9081', mode: 'insensitive' },
          }),
        }),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://ollama.com/api/chat',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer ollama-test-key',
          }),
        }),
      );
      expect(result.source).toBe('llm');
      expect(result.model).toBe('gemma4:31b');
      expect(result.orders).toHaveLength(1);
      expect(result.orders[0].orderNumber).toBe('SOC-2026-9081');
    });

    it('falls back gracefully when Ollama Cloud is unreachable or times out', async () => {
      process.env.OLLAMA_API_KEY = 'ollama-test-key';
      prisma.product.findMany.mockResolvedValue([sampleProductRow]);
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('timeout'));

      const result = await service.chat({ message: 'Find me a heavyweight tee' });

      expect(result.source).toBe('fallback');
      expect(result.products).toHaveLength(1);
      expect(result.reply).toContain('Oversized Heavyweight Tee');
    });
  });

  describe('recommend', () => {
    it('throws BadRequestException when minPrice is greater than maxPrice', async () => {
      await expect(
        service.recommend({
          query: 'hoodie',
          minPrice: 100,
          maxPrice: 50,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('queries only active products and returns verified database records', async () => {
      prisma.product.findMany.mockResolvedValue([sampleProductRow]);
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

      const result = await service.recommend({
        query: 'streetwear tee',
        maxPrice: 50,
        category: 'fashion',
        limit: 3,
      });

      expect(prisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'active',
            basePrice: { lte: 50 },
          }),
          take: 3,
        }),
      );
      expect(result.recommendations).toHaveLength(1);
      expect(result.recommendations[0].id).toBe('prod-1');
      expect(result.source).toBe('fallback');
    });

    it('returns empty recommendations when no active products match', async () => {
      prisma.product.findMany.mockResolvedValue([]);

      const result = await service.recommend({ query: 'nonexistent item' });

      expect(result.recommendations).toEqual([]);
      expect(result.reasoning).toContain('No active products');
    });
  });

  describe('sellerAssist', () => {
    it('returns Ollama Cloud draft when OLLAMA_API_KEY is configured', async () => {
      process.env.OLLAMA_API_KEY = 'ollama-test-key';
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({
          message: {
            content: 'Crafted from 320gsm cotton for an effortless streetwear fit.',
          },
        }),
      } as Response);

      const result = await service.sellerAssist({
        mode: 'product_description',
        productTitle: 'Oversized Heavyweight Tee',
        prompt: '320gsm black cotton streetwear tee',
      });

      expect(result.source).toBe('llm');
      expect(result.model).toBe('gemma4:31b');
      expect(result.draft).toContain('320gsm cotton');
    });

    it('returns deterministic fallback draft for reply_suggestion when Ollama is unavailable', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

      const result = await service.sellerAssist({
        mode: 'reply_suggestion',
        productTitle: 'Oversized Heavyweight Tee',
        buyerMessage: 'Can you do $30?',
        targetPrice: 35,
        prompt: 'Free shipping if buying 2 pieces.',
      });

      expect(result.source).toBe('fallback');
      expect(result.draft).toContain('$35.00');
      expect(result.draft).toContain('Oversized Heavyweight Tee');
    });
  });
});
