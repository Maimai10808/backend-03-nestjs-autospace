import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { compare, hash } from "bcryptjs";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { LoginInput, RegisterInput } from "./auth.input";
import type { CurrentUser } from "./current-user.model";

const publicUser = { id: true, email: true, name: true, role: true } as const;

// A fixed bcrypt hash gives unknown accounts the same verification work.
const dummyHash =
  "$2b$12$LuyTKBSnS8bjpAyeNlcMo.ArmnQnl6PFOzA3Uvwajti/XXsCi8iGy";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register({
    email,
    name,
    password,
  }: RegisterInput): Promise<CurrentUser> {
    const passwordHash = await hash(password, 12);
    try {
      return await this.prisma.user.create({
        data: { email, name, passwordHash, role: "customer" },
        select: publicUser,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Email is already registered.");
      }
      throw error;
    }
  }

  async login({ email, password }: LoginInput) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, passwordHash: true },
    });

    const matches = await compare(password, user?.passwordHash ?? dummyHash);
    if (!user || !matches) {
      throw new UnauthorizedException("Invalid email or password.");
    }

    return { accessToken: await this.jwt.signAsync({ sub: user.id }) };
  }

  findCurrentUser(id: string): Promise<CurrentUser | null> {
    return this.prisma.user.findUnique({ where: { id }, select: publicUser });
  }
}
