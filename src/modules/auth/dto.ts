import { IsEmail, IsOptional, IsString, MinLength, MaxLength } from 'class-validator';
export class RegisterDto { @IsEmail() email: string; @IsString() @MinLength(10) @MaxLength(128) password: string; @IsOptional() @IsString() @MaxLength(120) displayName?: string; }
export class LoginDto { @IsEmail() email: string; @IsString() password: string; }
export class RefreshDto { @IsString() refreshToken: string; }
