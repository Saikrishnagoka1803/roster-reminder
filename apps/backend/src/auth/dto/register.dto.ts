import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  IsTimeZone,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const normaliseEmail = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normaliseEmail)
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @Length(15, 128)
  password!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName!: string;

  @Transform(trimString)
  @IsString()
  @IsTimeZone()
  @MaxLength(255)
  defaultTimezone!: string;
}
