import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 10;

const email = z
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());

export const signUpRequestSchema = z.object({
  email,
  password: z.string().min(PASSWORD_MIN_LENGTH).max(200),
  captchaToken: z.string().max(4096).optional(),
});
export type SignUpRequest = z.input<typeof signUpRequestSchema>;

export const signInRequestSchema = z.object({
  email,
  password: z.string().min(1).max(200),
});
export type SignInRequest = z.input<typeof signInRequestSchema>;

export type UserRole = 'user' | 'admin';

export interface UserDto {
  id: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface SessionDto {
  user: UserDto | null;
}
