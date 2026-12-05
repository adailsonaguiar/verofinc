import { IsNumber, Min } from 'class-validator';

/**
 * Balance adjustment payload. Both values are expressed in reais; the service
 * converts them to cents exactly once. Strings are rejected so the API never
 * coerces "...", "0x10" or values that would round silently.
 */
export class AdjustAccountBalanceDto {
  @IsNumber({
    allowNaN: false,
    allowInfinity: false,
    maxDecimalPlaces: 2,
  })
  @Min(0)
  balance: number;

  @IsNumber({
    allowNaN: false,
    allowInfinity: false,
    maxDecimalPlaces: 2,
  })
  @Min(0)
  expectedBalance: number;
}
