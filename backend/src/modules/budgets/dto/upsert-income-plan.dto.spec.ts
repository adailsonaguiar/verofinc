import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { UpsertIncomePlanDto } from './upsert-income-plan.dto';

describe('UpsertIncomePlanDto', () => {
  it('accepts zero and amounts with two decimal places', async () => {
    for (const amount of [0, 123.45]) {
      expect(await validate(Object.assign(new UpsertIncomePlanDto(), { month: '2026-09', amount }))).toHaveLength(0);
    }
  });

  it('rejects invalid months, missing values, and invalid amounts', async () => {
    for (const input of [
      { month: '2026-13', amount: 1 },
      { month: '2026-09' },
      { month: '2026-09', amount: -1 },
      { month: '2026-09', amount: 1.234 },
      { month: '2026-09', amount: '100' },
      { month: '2026-09', amount: 10000000000 },
    ]) {
      expect((await validate(Object.assign(new UpsertIncomePlanDto(), input))).length).toBeGreaterThan(0);
    }
  });
});
