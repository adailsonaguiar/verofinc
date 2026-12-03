import {
  IsArray,
  ArrayNotEmpty,
  IsBoolean,
  IsDateString,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsEnum,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
  IsInt,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  TransactionStatus,
  TransactionType,
} from '../../../entities/transaction.entity';

export class ImportTransactionRowDto {
  @IsOptional()
  @IsInt()
  rowNumber?: number;

  @IsNotEmpty()
  @IsString()
  description: string;

  @IsNumber()
  @Min(0)
  amount: number;

  @IsDateString()
  date: string;

  @IsNotEmpty()
  @IsEnum(TransactionType)
  type: TransactionType;

  @IsOptional()
  @IsEnum(TransactionStatus)
  status?: TransactionStatus;

  @IsOptional()
  @IsNumber()
  balance?: number;

  @IsMongoId()
  categoryId: string;

  @IsOptional()
  @IsBoolean()
  isPayment?: boolean;
}

export class ImportTransactionsDto {
  @IsNotEmpty()
  @IsMongoId()
  accountId: string;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ImportTransactionRowDto)
  rows: ImportTransactionRowDto[];

  @IsOptional()
  @IsBoolean()
  updateBalance?: boolean;
}
