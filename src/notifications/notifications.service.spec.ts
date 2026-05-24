import { NotificationType } from '@prisma/client';

import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const prisma: any = {
    notification: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  const service = new NotificationsService(prisma as any);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('cria notificação serializando JSON', async () => {
    prisma.notification.create.mockResolvedValueOnce({ id: 'n1' });

    await service.create('u1', NotificationType.SYSTEM, 'Title', 'Message', { score: 10 });

    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'u1',
          data: JSON.stringify({ score: 10 }),
        }),
      }),
    );
  });

  it('parseia dados inválidos como null', async () => {
    const now = new Date();
    prisma.notification.findMany.mockResolvedValueOnce([
      {
        id: 'n1',
        userId: 'u1',
        type: NotificationType.SYSTEM,
        title: 'Title',
        message: 'Message',
        data: '{invalid-json}',
        isRead: false,
        readAt: null,
        createdAt: now,
      },
    ]);
    prisma.notification.count.mockResolvedValueOnce(1);
    prisma.notification.count.mockResolvedValueOnce(1);

    const result = await service.getNotifications('u1', 1, 20);

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({ id: 'n1', data: null });
    expect(result.meta.unreadCount).toBe(1);
  });

  it('marca notificação como lida', async () => {
    prisma.notification.updateMany.mockResolvedValueOnce({ count: 1 });

    await service.markAsRead('n1', 'u1');

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', userId: 'u1' },
      data: { isRead: true, readAt: expect.any(Date) },
    });
  });

  it('retorna unread count', async () => {
    prisma.notification.count.mockResolvedValueOnce(3);
    const count = await service.getUnreadCount('u1');
    expect(count).toBe(3);
  });
});
