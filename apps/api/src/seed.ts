import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "bcryptjs";
import { passwordSchema } from "./auth/auth.input";
import { PrismaClient } from "./generated/prisma/client";

const accounts = [
  { email: "aria@autospace.test", name: "Aria Patel", role: "manager" },
  { email: "jules@autospace.test", name: "Jules Rivera", role: "valet" },
  { email: "mina@autospace.test", name: "Mina Ito", role: "admin" },
] as const;

async function seed() {
  const connectionString = process.env.DATABASE_URL;
  const password = passwordSchema.safeParse(process.env.AUTH_SEED_PASSWORD);
  if (!connectionString || !password.success) {
    throw new Error("Set DATABASE_URL and AUTH_SEED_PASSWORD before seeding.");
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  try {
    const seedAccounts = await Promise.all(
      accounts.map(async (account) => ({
        ...account,
        passwordHash: await hash(password.data, 12),
      })),
    );
    await prisma.$transaction(async (tx) => {
      for (const account of seedAccounts) {
        const user = await tx.user.upsert({
          where: { email: account.email },
          create: account,
          update: {},
          select: { role: true },
        });
        if (user.role !== account.role) {
          throw new Error(
            `Seed account already has a different role: ${account.email}`,
          );
        }
      }
    });
    console.log("Manager, valet and admin seed accounts are ready.");
  } finally {
    await prisma.$disconnect();
  }
}

void seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Seed failed.");
  process.exitCode = 1;
});
