import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "bcryptjs";
import { passwordSchema } from "./auth/auth.input";
import { PrismaClient } from "./generated/prisma/client";

const accounts = [
  { email: "aria@autospace.test", name: "Aria Patel", role: "manager" },
  { email: "drew@autospace.test", name: "Drew Wilson", role: "manager" },
  { email: "nina@autospace.test", name: "Nina Park", role: "manager" },
  { email: "jules@autospace.test", name: "Jules Rivera", role: "valet" },
  { email: "jamie@autospace.test", name: "Jamie Torres", role: "valet" },
  { email: "sam@autospace.test", name: "Sam Reed", role: "valet" },
  { email: "mina@autospace.test", name: "Mina Ito", role: "admin" },
] as const;

const companyFixtures = [
  {
    id: "b0c05856-09cc-4cef-9c16-b0631a2d8724",
    name: "Harbor Parking Co.",
    emails: [
      "aria@autospace.test",
      "jules@autospace.test",
      "jamie@autospace.test",
    ],
  },
  {
    id: "6314f71a-f203-4632-988e-f6ee967190e8",
    name: "Civic Garage Group",
    emails: ["drew@autospace.test", "sam@autospace.test"],
  },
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

      for (const { id, name, emails } of companyFixtures) {
        await tx.company.upsert({
          where: { id },
          create: { id, name },
          update: {},
        });
        for (const email of emails) {
          const user = await tx.user.findUniqueOrThrow({
            where: { email },
            select: { id: true },
          });
          const membership = await tx.companyMembership.upsert({
            where: { userId: user.id },
            create: { userId: user.id, companyId: id },
            update: {},
            select: { companyId: true },
          });
          if (membership.companyId !== id) {
            throw new Error(
              `Seed account already belongs to another company: ${email}`,
            );
          }
        }
      }
    });
    console.log("Demo accounts, companies and memberships are ready.");
  } finally {
    await prisma.$disconnect();
  }
}

void seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Seed failed.");
  process.exitCode = 1;
});
