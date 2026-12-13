import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { OfferStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ChatService } from './chat.service.js';

describe('ChatService', () => {
  let service: ChatService;
  let prisma: {
    user: { findUnique: ReturnType<typeof vi.fn> };
    product: { findUnique: ReturnType<typeof vi.fn> };
    conversation: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    message: {
      count: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findUniqueOrThrow: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };

  const userA = {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'buyer_ardi',
    displayName: 'Ardi Buyer',
    avatarUrl: '/images/avatar.jpg',
    isVerified: false,
  };

  const userB = {
    id: '22222222-2222-4222-8222-222222222222',
    username: 'seller_urban',
    displayName: 'Urban Vault',
    avatarUrl: '/images/seller.jpg',
    isVerified: true,
  };

  const outsiderId = '33333333-3333-4333-8333-333333333333';
  const conversationId = '44444444-4444-4444-8444-444444444444';
  const productId = '55555555-5555-4555-8555-555555555555';
  const messageId = '66666666-6666-4666-8666-666666666666';

  beforeEach(async () => {
    prisma = {
      user: { findUnique: vi.fn() },
      product: { findUnique: vi.fn() },
      conversation: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      message: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (cb: (tx: typeof prisma) => Promise<unknown>) => cb(prisma),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<ChatService>(ChatService);
  });

  describe('listConversations', () => {
    it('returns conversations with partner info, product preview, and latest message', async () => {
      const now = new Date('2026-12-13T04:00:00Z');
      prisma.conversation.findMany.mockResolvedValue([
        {
          id: conversationId,
          participantOne: userA.id,
          participantTwo: userB.id,
          associatedProductId: productId,
          updatedAt: now,
          userOne: userA,
          userTwo: userB,
          product: {
            id: productId,
            title: 'Vintage Jacket',
            slug: 'vintage-jacket',
            basePrice: '45.00',
            currency: 'USD',
            status: 'active',
            images: [{ imageUrl: '/images/jacket.jpg' }],
          },
          messages: [
            {
              id: messageId,
              conversationId,
              senderId: userA.id,
              body: 'Is this still available?',
              attachmentUrls: [],
              isOffer: false,
              offerAmount: null,
              offerStatus: null,
              createdAt: now,
              sender: userA,
            },
          ],
        },
      ]);

      const result = await service.listConversations(userA.id);

      expect(result.total).toBe(1);
      expect(result.items[0].partner).toEqual(userB);
      expect(result.items[0].associatedProduct).toEqual({
        id: productId,
        title: 'Vintage Jacket',
        slug: 'vintage-jacket',
        basePrice: 45,
        currency: 'USD',
        status: 'active',
        thumbnail: '/images/jacket.jpg',
      });
      expect(result.items[0].lastMessage?.body).toBe('Is this still available?');
    });
  });

  describe('createOrGetConversation', () => {
    it('throws BadRequestException when messaging yourself', async () => {
      await expect(
        service.createOrGetConversation(userA.id, { recipientId: userA.id }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when recipient does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.createOrGetConversation(userA.id, { recipientId: userB.id }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws NotFoundException when associatedProductId does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(userB);
      prisma.product.findUnique.mockResolvedValue(null);

      await expect(
        service.createOrGetConversation(userA.id, {
          recipientId: userB.id,
          associatedProductId: productId,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('returns existing conversation and updates associatedProductId if changed', async () => {
      const now = new Date();
      prisma.user.findUnique.mockResolvedValue(userB);
      prisma.product.findUnique.mockResolvedValue({ id: productId });
      prisma.conversation.findFirst.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
        associatedProductId: null,
        updatedAt: now,
        userOne: userA,
        userTwo: userB,
        product: null,
        messages: [],
      });
      prisma.conversation.update.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
        associatedProductId: productId,
        updatedAt: now,
        userOne: userA,
        userTwo: userB,
        product: {
          id: productId,
          title: 'Vintage Jacket',
          slug: 'vintage-jacket',
          basePrice: '45.00',
          currency: 'USD',
          status: 'active',
          images: [],
        },
        messages: [],
      });

      const res = await service.createOrGetConversation(userA.id, {
        recipientId: userB.id,
        associatedProductId: productId,
      });

      expect(prisma.conversation.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: conversationId },
          data: expect.objectContaining({ associatedProductId: productId }),
        }),
      );
      expect(res.associatedProductId).toBe(productId);
    });

    it('creates a new conversation with normalized participant order', async () => {
      const now = new Date();
      prisma.user.findUnique.mockResolvedValue(userA);
      prisma.conversation.findFirst.mockResolvedValue(null);
      prisma.conversation.create.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
        associatedProductId: null,
        updatedAt: now,
        userOne: userA,
        userTwo: userB,
        product: null,
        messages: [],
      });

      const res = await service.createOrGetConversation(userB.id, {
        recipientId: userA.id,
      });

      expect(prisma.conversation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            participantOne: userA.id,
            participantTwo: userB.id,
            associatedProductId: null,
          },
        }),
      );
      expect(res.partner).toEqual(userA);
    });

    it('recovers from P2002 unique-constraint race by returning the existing conversation', async () => {
      const now = new Date();
      prisma.user.findUnique.mockResolvedValue(userB);
      prisma.conversation.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: conversationId,
          participantOne: userA.id,
          participantTwo: userB.id,
          associatedProductId: null,
          updatedAt: now,
          userOne: userA,
          userTwo: userB,
          product: null,
          messages: [],
        });
      prisma.conversation.create.mockRejectedValue({ code: 'P2002' });

      const res = await service.createOrGetConversation(userA.id, {
        recipientId: userB.id,
      });

      expect(res.id).toBe(conversationId);
      expect(res.partner).toEqual(userB);
    });
  });

  describe('getMessages', () => {
    it('throws ForbiddenException when requester is not a participant', async () => {
      prisma.conversation.findUnique.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
      });

      await expect(
        service.getMessages(outsiderId, conversationId, { page: 1, limit: 20 }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('returns paginated messages ordered chronologically', async () => {
      const older = new Date('2026-12-13T04:00:00Z');
      const newer = new Date('2026-12-13T04:05:00Z');
      prisma.conversation.findUnique.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
      });
      prisma.message.count.mockResolvedValue(2);
      prisma.message.findMany.mockResolvedValue([
        {
          id: 'm2',
          conversationId,
          senderId: userB.id,
          body: 'Second message',
          attachmentUrls: [],
          isOffer: false,
          offerAmount: null,
          offerStatus: null,
          createdAt: newer,
          sender: userB,
        },
        {
          id: 'm1',
          conversationId,
          senderId: userA.id,
          body: 'First message',
          attachmentUrls: [],
          isOffer: false,
          offerAmount: null,
          offerStatus: null,
          createdAt: older,
          sender: userA,
        },
      ]);

      const result = await service.getMessages(userA.id, conversationId, {
        page: 1,
        limit: 20,
      });

      expect(result.items.map((m) => m.id)).toEqual(['m1', 'm2']);
      expect(result.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
      });
    });
  });

  describe('sendMessage', () => {
    it('throws ForbiddenException when sender is not a participant', async () => {
      prisma.conversation.findUnique.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
      });

      await expect(
        service.sendMessage(outsiderId, conversationId, { body: 'Hello' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException for empty non-offer message', async () => {
      prisma.conversation.findUnique.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
      });

      await expect(
        service.sendMessage(userA.id, conversationId, { body: '   ' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when isOffer is true without offerAmount', async () => {
      prisma.conversation.findUnique.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
      });

      await expect(
        service.sendMessage(userA.id, conversationId, { isOffer: true }),
      ).rejects.toThrow(BadRequestException);
    });

    it('creates a pending price offer message and bumps conversation updatedAt', async () => {
      const now = new Date();
      prisma.conversation.findUnique.mockResolvedValue({
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
      });
      prisma.message.create.mockResolvedValue({
        id: messageId,
        conversationId,
        senderId: userA.id,
        body: 'Can we do $32?',
        attachmentUrls: [],
        isOffer: true,
        offerAmount: '32.00',
        offerStatus: OfferStatus.pending,
        createdAt: now,
        sender: userA,
      });
      prisma.conversation.update.mockResolvedValue({});

      const result = await service.sendMessage(userA.id, conversationId, {
        body: 'Can we do $32?',
        isOffer: true,
        offerAmount: 32,
      });

      expect(result.isOffer).toBe(true);
      expect(result.offerAmount).toBe(32);
      expect(result.offerStatus).toBe(OfferStatus.pending);
      expect(prisma.conversation.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('respondToOffer', () => {
    const baseOfferMessage = {
      id: messageId,
      conversationId,
      senderId: userA.id,
      body: 'Offer $32',
      attachmentUrls: [],
      isOffer: true,
      offerAmount: '32.00',
      offerStatus: OfferStatus.pending,
      createdAt: new Date(),
      sender: userA,
      conversation: {
        id: conversationId,
        participantOne: userA.id,
        participantTwo: userB.id,
      },
    };

    it('throws ForbiddenException when the offer sender tries to accept their own offer', async () => {
      prisma.message.findUnique.mockResolvedValue(baseOfferMessage);

      await expect(
        service.respondToOffer(userA.id, messageId, { action: 'accept' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws ForbiddenException when a non-participant tries to respond to an offer', async () => {
      prisma.message.findUnique.mockResolvedValue(baseOfferMessage);

      await expect(
        service.respondToOffer(outsiderId, messageId, { action: 'accept' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws ForbiddenException when a non-participant tries to respond to a non-offer message (no UUID probing leak)', async () => {
      prisma.message.findUnique.mockResolvedValue({
        ...baseOfferMessage,
        isOffer: false,
      });

      await expect(
        service.respondToOffer(outsiderId, messageId, { action: 'accept' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException when message is not an offer', async () => {
      prisma.message.findUnique.mockResolvedValue({
        ...baseOfferMessage,
        isOffer: false,
      });

      await expect(
        service.respondToOffer(userB.id, messageId, { action: 'accept' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when offer is already resolved', async () => {
      prisma.message.findUnique.mockResolvedValue({
        ...baseOfferMessage,
        offerStatus: OfferStatus.accepted,
      });

      await expect(
        service.respondToOffer(userB.id, messageId, { action: 'decline' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when concurrent request wins the atomic updateMany race', async () => {
      prisma.message.findUnique.mockResolvedValue(baseOfferMessage);
      prisma.message.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.respondToOffer(userB.id, messageId, { action: 'accept' }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.conversation.update).not.toHaveBeenCalled();
    });

    it('allows offer recipient to accept a pending offer atomically inside a transaction', async () => {
      prisma.message.findUnique.mockResolvedValue(baseOfferMessage);
      prisma.message.updateMany.mockResolvedValue({ count: 1 });
      prisma.conversation.update.mockResolvedValue({});
      prisma.message.findUniqueOrThrow.mockResolvedValue({
        ...baseOfferMessage,
        offerStatus: OfferStatus.accepted,
      });

      const result = await service.respondToOffer(userB.id, messageId, {
        action: 'accept',
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.message.updateMany).toHaveBeenCalledWith({
        where: { id: messageId, offerStatus: OfferStatus.pending },
        data: { offerStatus: OfferStatus.accepted },
      });
      expect(result.offerStatus).toBe(OfferStatus.accepted);
    });

    it('allows offer recipient to decline a pending offer atomically inside a transaction', async () => {
      prisma.message.findUnique.mockResolvedValue(baseOfferMessage);
      prisma.message.updateMany.mockResolvedValue({ count: 1 });
      prisma.conversation.update.mockResolvedValue({});
      prisma.message.findUniqueOrThrow.mockResolvedValue({
        ...baseOfferMessage,
        offerStatus: OfferStatus.declined,
      });

      const result = await service.respondToOffer(userB.id, messageId, {
        action: 'decline',
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.message.updateMany).toHaveBeenCalledWith({
        where: { id: messageId, offerStatus: OfferStatus.pending },
        data: { offerStatus: OfferStatus.declined },
      });
      expect(result.offerStatus).toBe(OfferStatus.declined);
    });
  });
});
