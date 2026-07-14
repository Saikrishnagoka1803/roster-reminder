import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';

export class OpaqueTokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(512)
  token!: string;
}

export class RefreshTokenDto {
  @IsString()
  @MinLength(60)
  @MaxLength(256)
  refreshToken!: string;
}

export class EmailDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

export class ResetPasswordDto extends OpaqueTokenDto {
  @IsString()
  @Length(15, 128)
  password!: string;
}
