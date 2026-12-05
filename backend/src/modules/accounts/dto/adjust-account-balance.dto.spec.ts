import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, it, expect } from 'vitest';
import { AdjustAccountBalanceDto } from './adjust-account-balance.dto';

// Mirrors the global ValidationPipe options from src/main.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

const validate = (value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: AdjustAccountBalanceDto });

const valid = { balance: 1234.56, expectedBalance: 1000 };

describe('AdjustAccountBalanceDto', () => {
  it('should accept decimal values and zero', async () => {
    await expect(validate(valid)).resolves.toEqual(valid);
    await expect(validate({ balance: 0, expectedBalance: 0 })).resolves.toEqual(
      { balance: 0, expectedBalance: 0 }
    );
  });

  it('should reject missing fields', async () => {
    await expect(validate({ balance: 10 })).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(validate({ expectedBalance: 10 })).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(validate({})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject null values', async () => {
    await expect(
      validate({ balance: null, expectedBalance: 0 })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject strings without coercing them', async () => {
    await expect(
      validate({ balance: '10', expectedBalance: 0 })
    ).rejects.toBeInstanceOf(BadRequestException);
    const result = await validate({
      balance: '0x10',
      expectedBalance: 1,
    }).catch((error: BadRequestException) => error);
    expect(result).toBeInstanceOf(BadRequestException);
  });

  it('should reject booleans', async () => {
    await expect(
      validate({ balance: true, expectedBalance: 0 })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject negative values', async () => {
    await expect(
      validate({ balance: -0.01, expectedBalance: 0 })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject NaN and Infinity', async () => {
    await expect(
      validate({ balance: NaN, expectedBalance: 0 })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validate({ balance: Infinity, expectedBalance: 0 })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject more than two decimal places', async () => {
    await expect(
      validate({ balance: 1.234, expectedBalance: 0 })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject unknown properties', async () => {
    await expect(validate({ ...valid, extra: true })).rejects.toBeInstanceOf(
      BadRequestException
    );
  });
});
