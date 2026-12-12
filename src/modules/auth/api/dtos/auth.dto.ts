import { IsEmail, IsIn, IsOptional, IsString, Length, MaxLength, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import type { TransformFnParams } from 'class-transformer';
export class EmailDto {
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
export class LoginDto extends EmailDto {
  @IsString() @MaxLength(1024) password!: string;
}
export class RegisterDto extends LoginDto {
  @IsOptional() @IsString() @Length(1, 2048) challengeToken?: string;
  @IsString() @Length(1, 100) @Matches(/\S/) displayName!: string;
  @IsString() @MaxLength(1024) passwordConfirmation!: string;
}
export class VerifyDto {
  @IsString() @Length(43, 43) token!: string;
  @IsOptional() @IsString() @MaxLength(1024) password?: string;
}
export class ResetDto {
  @IsString() @Length(43, 43) token!: string;
  @IsString() @MaxLength(1024) password!: string;
  @IsString() @MaxLength(1024) passwordConfirmation!: string;
}
export class ReauthenticateDto {
  @IsString() @MaxLength(1024) password!: string;
}
export class GoogleStartDto {
  @IsOptional() @IsString() @Length(1, 2048) challengeToken?: string;
  @IsOptional() @IsIn(['/', '/auth/complete']) returnPath?: string;
}
export class ChallengeEmailDto extends EmailDto {
  @IsOptional() @IsString() @Length(1, 2048) challengeToken?: string;
}
export class ProfileNameDto {
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  displayName!: string;
  @IsString() @Length(1, 100) expectedDisplayName!: string;
}
export class WorkspaceNameDto {
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 110)
  @Matches(/\S/)
  name!: string;
  @IsString() @Length(1, 110) expectedName!: string;
}
