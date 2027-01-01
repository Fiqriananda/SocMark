import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OfferStatus, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateConversationDto } from './dto/create-conversation.dto.js';
import { QueryMessagesDto } from './dto/query-messages.dto.js';
import { RespondOfferDto } from './dto/respond-offer.dto.js';
import { SendMessageDto } from './dto/send-message.dto.js';

const PUBLIC_PARTNER_SELECT = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  isVerified: true,
} as const;

const PRODUCT_PREVIEW_SELECT = {
  id: true,
  title: true,
  slug: true,
  basePrice: true,
  currency: true,
  status: true,
  shop: {
    select: {
      ownerId: true,
    },
  },
  images: {
    orderBy: { sortOrder: 'asc' as const },
    take: 1,
    select: { imageUrl: true },
  },
} as const;

const CONVERSATION_INCLUDE = {
  userOne: { select: PUBLIC_PARTNER_SELECT },
  userTwo: { select: PUBLIC_PARTNER_SELECT },
  product: { select: PRODUCT_PREVIEW_SELECT },
  messages: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    include: {
      sender: { select: PUBLIC_PARTNER_SELECT },
    },
  },
} as const;

function isPrismaUniqueConstraintError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return err.code === 'P2002';
  }
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

export interface ChatPartner {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

interface RawProduct {
  id: string;
  title: string;
  slug: string;
  basePrice: unknown;
  currency: string | null;
  status: string;
  shop?: { ownerId: string } | null;
  images?: Array<{ imageUrl: string }>;
}

interface RawMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string | null;
  attachmentUrls: string[];
  isOffer: boolean | null;
  offerAmount: unknown;
  offerStatus: OfferStatus | null;
  createdAt: Date;
  sender?: ChatPartner;
}

interface RawConversation {
  id: string;
  participantOne: string;
  participantTwo: string;
  associatedProductId: string | null;
  updatedAt: Date;
  userOne: ChatPartner;
  userTwo: ChatPartner;
  product: RawProduct | null;
  messages?: RawMessage[];
}

@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  private formatMessage(message: RawMessage) {
    return {
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      body: message.body,
      attachmentUrls: message.attachmentUrls ?? [],
      isOffer: Boolean(message.isOffer),
      offerAmount:
        message.offerAmount !== null && message.offerAmount !== undefined
          ? Number(message.offerAmount)
          : null,
      offerStatus: message.offerStatus ?? null,
      createdAt: message.createdAt,
      ...(message.sender ? { sender: message.sender } : {}),
    };
  }

  private formatConversation(conversation: RawConversation, currentUserId: string) {
    const partner =
      conversation.participantOne === currentUserId
        ? conversation.userTwo
        : conversation.userOne;

    const latestRaw = conversation.messages?.[0] ?? null;

    return {
      id: conversation.id,
      participantOne: conversation.participantOne,
      participantTwo: conversation.participantTwo,
      associatedProductId: conversation.associatedProductId,
      updatedAt: conversation.updatedAt,
      partner,
      associatedProduct: conversation.product
        ? {
            id: conversation.product.id,
            title: conversation.product.title,
            slug: conversation.product.slug,
            basePrice: Number(conversation.product.basePrice),
            currency: conversation.product.currency ?? 'USD',
            status: conversation.product.status,
            thumbnail: conversation.product.images?.[0]?.imageUrl ?? null,
            ...(conversation.product.shop?.ownerId
              ? { sellerId: conversation.product.shop.ownerId }
              : {}),
          }
        : null,
      lastMessage: latestRaw ? this.formatMessage(latestRaw) : null,
    };
  }

  private assertParticipant(
    conversation: { participantOne: string; participantTwo: string },
    userId: string,
  ) {
    if (
      conversation.participantOne !== userId &&
      conversation.participantTwo !== userId
    ) {
      throw new ForbiddenException(
        'You are not a participant in this conversation.',
      );
    }
  }

  async listConversations(userId: string) {
    const conversations = await this.prisma.conversation.findMany({
      where: {
        OR: [{ participantOne: userId }, { participantTwo: userId }],
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        userOne: { select: PUBLIC_PARTNER_SELECT },
        userTwo: { select: PUBLIC_PARTNER_SELECT },
        product: { select: PRODUCT_PREVIEW_SELECT },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            sender: { select: PUBLIC_PARTNER_SELECT },
          },
        },
      },
    });

    return {
      items: conversations.map((c) => this.formatConversation(c, userId)),
      total: conversations.length,
    };
  }

  async createOrGetConversation(userId: string, dto: CreateConversationDto) {
    if (dto.recipientId === userId) {
      throw new BadRequestException(
        'Cannot start a conversation with yourself.',
      );
    }

    const recipient = await this.prisma.user.findUnique({
      where: { id: dto.recipientId },
      select: PUBLIC_PARTNER_SELECT,
    });

    if (!recipient) {
      throw new NotFoundException('Recipient user not found.');
    }

    if (dto.associatedProductId) {
      const product = await this.prisma.product.findUnique({
        where: { id: dto.associatedProductId },
        select: { id: true },
      });

      if (!product) {
        throw new NotFoundException('Associated product not found.');
      }
    }

    const [participantOne, participantTwo] =
      userId < dto.recipientId
        ? [userId, dto.recipientId]
        : [dto.recipientId, userId];

    const findExisting = () =>
      this.prisma.conversation.findFirst({
        where: {
          OR: [
            { participantOne, participantTwo },
            { participantOne: participantTwo, participantTwo: participantOne },
          ],
        },
        include: CONVERSATION_INCLUDE,
      });

    const syncProductIfNeeded = async (conversation: RawConversation) => {
      if (
        dto.associatedProductId &&
        conversation.associatedProductId !== dto.associatedProductId
      ) {
        const updated = await this.prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            associatedProductId: dto.associatedProductId,
            updatedAt: new Date(),
          },
          include: CONVERSATION_INCLUDE,
        });
        return this.formatConversation(updated, userId);
      }

      return this.formatConversation(conversation, userId);
    };

    const existing = await findExisting();
    if (existing) {
      return syncProductIfNeeded(existing);
    }

    try {
      const created = await this.prisma.conversation.create({
        data: {
          participantOne,
          participantTwo,
          associatedProductId: dto.associatedProductId ?? null,
        },
        include: CONVERSATION_INCLUDE,
      });

      return this.formatConversation(created, userId);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        const raced = await findExisting();
        if (raced) {
          return syncProductIfNeeded(raced);
        }
      }
      throw err;
    }
  }

  async getMessages(
    userId: string,
    conversationId: string,
    query: QueryMessagesDto,
  ) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        participantOne: true,
        participantTwo: true,
      },
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found.');
    }

    this.assertParticipant(conversation, userId);

    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const skip = (page - 1) * limit;

    const [total, rawMessages] = await Promise.all([
      this.prisma.message.count({
        where: { conversationId },
      }),
      this.prisma.message.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          sender: { select: PUBLIC_PARTNER_SELECT },
        },
      }),
    ]);

    const items = [...rawMessages]
      .reverse()
      .map((msg) => this.formatMessage(msg));

    return {
      conversationId,
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async sendMessage(
    userId: string,
    conversationId: string,
    dto: SendMessageDto,
  ) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        participantOne: true,
        participantTwo: true,
      },
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found.');
    }

    this.assertParticipant(conversation, userId);

    const trimmedBody = dto.body?.trim() || null;
    const attachmentUrls = dto.attachmentUrls ?? [];
    const isOffer = Boolean(dto.isOffer);

    if (isOffer) {
      if (dto.offerAmount === undefined || dto.offerAmount <= 0) {
        throw new BadRequestException(
          'A positive offerAmount is required when sending a price offer.',
        );
      }
    } else if (!trimmedBody && attachmentUrls.length === 0) {
      throw new BadRequestException(
        'Message must include text, attachments, or a price offer.',
      );
    }

    const message = await this.prisma.message.create({
      data: {
        conversationId,
        senderId: userId,
        body: trimmedBody,
        attachmentUrls,
        isOffer,
        offerAmount: isOffer ? dto.offerAmount : null,
        offerStatus: isOffer ? OfferStatus.pending : null,
      },
      include: {
        sender: { select: PUBLIC_PARTNER_SELECT },
      },
    });

    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    return this.formatMessage(message);
  }

  async respondToOffer(
    userId: string,
    messageId: string,
    dto: RespondOfferDto,
  ) {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      include: {
        conversation: {
          select: {
            id: true,
            participantOne: true,
            participantTwo: true,
          },
        },
        sender: { select: PUBLIC_PARTNER_SELECT },
      },
    });

    if (!message) {
      throw new NotFoundException('Message not found.');
    }

    this.assertParticipant(message.conversation, userId);

    if (!message.isOffer) {
      throw new BadRequestException('This message is not a price offer.');
    }

    if (message.senderId === userId) {
      throw new ForbiddenException(
        'Only the offer recipient can accept or decline this offer.',
      );
    }

    if (message.offerStatus !== OfferStatus.pending) {
      throw new BadRequestException('This offer has already been resolved.');
    }

    const nextStatus =
      dto.action === 'accept' ? OfferStatus.accepted : OfferStatus.declined;

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.message.updateMany({
        where: {
          id: messageId,
          offerStatus: OfferStatus.pending,
        },
        data: {
          offerStatus: nextStatus,
        },
      });

      if (result.count === 0) {
        throw new BadRequestException('This offer has already been resolved.');
      }

      await tx.conversation.update({
        where: { id: message.conversation.id },
        data: { updatedAt: new Date() },
      });

      return tx.message.findUniqueOrThrow({
        where: { id: messageId },
        include: {
          sender: { select: PUBLIC_PARTNER_SELECT },
        },
      });
    });

    return this.formatMessage(updated);
  }
}
