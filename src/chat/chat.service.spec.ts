import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { ChatService } from './chat.service';

describe('ChatService', () => {
  const prisma: any = {
    conversation: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    chatMessage: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
  };

  const service = new ChatService(prisma as any);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('calcula unreadCount de cada conversa com base no sender e status', async () => {
    const conv = {
      id: 'c1',
      participant1Id: 'u1',
      participant2Id: 'u2',
      participant1: { id: 'u1', firstName: 'A', lastName: 'One', avatarUrl: 'a' },
      participant2: { id: 'u2', firstName: 'B', lastName: 'Two', avatarUrl: 'b' },
      messages: [{ id: 'm1', content: 'hi' }],
    };

    prisma.conversation.findMany.mockResolvedValueOnce([conv]);
    prisma.chatMessage.count.mockResolvedValueOnce(2);

    const result = await service.getConversations('u1');

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'c1',
      otherUser: { id: 'u2', firstName: 'B' },
      unreadCount: 2,
      lastMessage: { id: 'm1' },
    });
    expect(prisma.chatMessage.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conversationId: 'c1',
          senderId: { not: 'u1' },
          status: { not: 'READ' },
        },
      }),
    );
  });

  it('bloqueia conversa consigo mesmo', async () => {
    await expect(service.getOrCreateConversation('u1', 'u1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('bloqueia criar conversa para utilizador inexistente', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);

    await expect(service.getOrCreateConversation('u1', 'u2')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('devolve conversa existente em vez de criar nova', async () => {
    const existing = {
      id: 'c1',
      participant1Id: 'u1',
      participant2Id: 'u2',
      participant1: { id: 'u1', firstName: 'A', lastName: 'One', avatarUrl: 'a' },
      participant2: { id: 'u2', firstName: 'B', lastName: 'Two', avatarUrl: 'b' },
    };

    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u2', isDeleted: false, isActive: true });
    prisma.conversation.findFirst.mockResolvedValueOnce(existing);

    const result = await service.getOrCreateConversation('u1', 'u2');

    expect(prisma.conversation.create).not.toHaveBeenCalled();
    expect(result).toMatchObject({ id: 'c1', otherUser: { id: 'u2' } });
  });

  it('cria nova conversa quando não existe', async () => {
    const created = {
      id: 'c1',
      participant1Id: 'u1',
      participant2Id: 'u2',
      participant1: { id: 'u1', firstName: 'A', lastName: 'One', avatarUrl: 'a' },
      participant2: { id: 'u2', firstName: 'B', lastName: 'Two', avatarUrl: 'b' },
    };

    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u2', isDeleted: false, isActive: true });
    prisma.conversation.findFirst.mockResolvedValueOnce(null);
    prisma.conversation.create.mockResolvedValueOnce(created);

    const result = await service.getOrCreateConversation('u1', 'u2');

    expect(prisma.conversation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { participant1Id: 'u1', participant2Id: 'u2' },
      }),
    );
    expect(result).toMatchObject({ id: 'c1', otherUser: { id: 'u2' } });
  });

  it('marca mensagens como lidas e protege conversa inválida', async () => {
    prisma.conversation.findUnique.mockResolvedValueOnce(null);

    await expect(service.markAsRead('c1', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.chatMessage.updateMany).not.toHaveBeenCalled();
  });
});
