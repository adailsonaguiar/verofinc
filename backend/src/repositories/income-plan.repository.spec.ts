import { describe, expect, it, vi } from 'vitest';
import { IncomePlanRepository } from './income-plan.repository';

describe('IncomePlanRepository', () => {
  it('finds and updates the plan for the requested month', async () => {
    const exec = vi.fn().mockResolvedValue({ month: '2026-09', amount: 10000 });
    const model = {
      findOne: vi.fn().mockReturnValue({ exec }),
      findOneAndUpdate: vi.fn().mockReturnValue({ exec }),
    };
    const repository = new IncomePlanRepository(model as never);

    await expect(repository.findByMonth('2026-09')).resolves.toMatchObject({ amount: 10000 });
    expect(model.findOne).toHaveBeenCalledWith({ month: '2026-09' });
    await repository.upsert('2026-09', 10000);
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      { month: '2026-09' },
      { $set: { amount: 10000 }, $setOnInsert: { month: '2026-09' } },
      { new: true, upsert: true }
    );
  });
});
