import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(12)
  .max(72)
  .refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password must be at most 72 UTF-8 bytes.",
  );

const credentials = {
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
  password: passwordSchema,
};

const loginSchema = z.strictObject(credentials);
const registerSchema = z.strictObject({
  ...credentials,
  name: z.string().trim().min(1).max(80),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

export function parseLogin(value: unknown): LoginInput {
  const result = loginSchema.safeParse(value);
  if (!result.success) throw new BadRequestException("Invalid login input.");
  return result.data;
}

export function parseRegistration(value: unknown): RegisterInput {
  const result = registerSchema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException("Invalid registration input.");
  }
  return result.data;
}
