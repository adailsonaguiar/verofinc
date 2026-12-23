import { IsNumber, IsString, Matches, Max, Min } from 'class-validator';

export class UpsertIncomePlanDto {
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  amount: number;
}
