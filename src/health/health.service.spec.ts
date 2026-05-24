import { ServiceUnavailableException } from '@nestjs/common';

import { HealthService } from './health.service';

describe('HealthService', () => {
  const prisma: any = {
    $queryRaw: jest.fn(),
  };

  const service = new HealthService(prisma as any);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('retorna estado ok quando DB responde', async () => {
    prisma.$queryRaw.mockResolvedValueOnce({ ok: true });
    const result = await service.check();
    expect(result.status).toBe('ok');
    expect(result.database).toBe('ok');
  });

  it('lança ServiceUnavailable quando DB falha', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('db down'));
    await expect(service.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
