import { afterEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { seedDevelopment, validateSeedEnvironment } from './seed-dev';

afterEach(() => vi.restoreAllMocks());

describe('validação da carga de desenvolvimento', () => {
  it('aceita um banco local de desenvolvimento', () => {
    const uri = 'mongodb://localhost:27017/vero_finc_dev';
    expect(validateSeedEnvironment('development', uri)).toBe(uri);
  });

  it.each([
    ['production', 'mongodb://localhost:27017/vero_finc_dev'],
    [undefined, 'mongodb://localhost:27017/vero_finc_dev'],
    ['development', undefined],
    ['development', 'inválida'],
    ['development', 'mongodb://localhost:27017/vero_finc'],
    ['development', 'mongodb://example.com/vero_finc_dev'],
    ['development', 'mongodb+srv://localhost/vero_finc_dev'],
    ['development', 'mongodb://localhost/vero_finc_dev?replicaSet=rs0'],
    ['development', 'mongodb://localhost/vero_finc_dev?loadBalanced=true'],
  ])('rejeita configuração insegura', (environment, uri) => {
    expect(() => validateSeedEnvironment(environment, uri)).toThrow();
  });
});

describe('carga de desenvolvimento', () => {
  function connectionWith(existing: boolean) {
    const findOne = vi.fn().mockResolvedValue(existing ? { _id: 'existing' } : null);
    const create = vi.fn().mockResolvedValue(undefined);
    const models = {
      Category: { create: vi.fn().mockResolvedValue([{ _id: 1 }, { _id: 2 }, { _id: 3 }, { _id: 4 }]) },
      Account: { create: vi.fn().mockResolvedValue({ _id: 5 }) },
      Transaction: { create },
      Budget: { create },
      ScheduledPayment: { create },
    };
    const connection = {
      db: { collection: vi.fn().mockReturnValue({ findOne }) },
      model: vi.fn((name: string) => models[name]),
      close: vi.fn().mockResolvedValue(undefined),
    };
    vi.spyOn(mongoose, 'createConnection').mockReturnValue({
      asPromise: vi.fn().mockResolvedValue(connection),
    } as never);
    return { connection, models };
  }

  it('cria dados relacionados e encerra a conexão', async () => {
    const { connection, models } = connectionWith(false);
    await seedDevelopment('mongodb://localhost/test_dev', new Date(2026, 5, 15));
    expect(connection.db.collection).toHaveBeenCalledTimes(6);
    expect(models.Transaction.create).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ amount: 550000, account: 5, category: 1 })]),
    );
    expect(models.Budget.create).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ month: '2026-06', limit: 350000 })]),
    );
    expect(models.ScheduledPayment.create).toHaveBeenCalledWith(
      expect.objectContaining({ category: 2, account: 5, status: 'pending' }),
    );
    expect(connection.close).toHaveBeenCalledOnce();
  });

  it('não altera banco com dados financeiros e encerra a conexão', async () => {
    const { connection, models } = connectionWith(true);
    await expect(seedDevelopment('mongodb://localhost/test_dev')).rejects.toThrow('já contém dados');
    expect(models.Category.create).not.toHaveBeenCalled();
    expect(connection.close).toHaveBeenCalledOnce();
  });
});
