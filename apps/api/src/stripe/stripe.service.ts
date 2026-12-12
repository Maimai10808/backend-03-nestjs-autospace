import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type Stripe from "stripe";
import { z } from "zod";
import type { BookingDraft } from "../bookings/booking.input";
import { BookingsService } from "../bookings/bookings.service";
import { BookingStatus, Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { StripeGateway } from "./stripe.gateway";

const checkoutSelect = {
  id: true,
  bookingId: true,
  fingerprint: true,
  stripeSessionId: true,
  stripeSessionUrl: true,
  expiresAt: true,
  booking: { select: { status: true, totalCents: true } },
} satisfies Prisma.PaymentCheckoutSelect;
type CheckoutRow = Prisma.PaymentCheckoutGetPayload<{
  select: typeof checkoutSelect;
}>;

const checkoutSessionSchema = z.object({
  id: z.string().startsWith("cs_test_"),
  object: z.literal("checkout.session"),
  livemode: z.literal(false),
  mode: z.literal("payment"),
  status: z.enum(["complete", "expired"]),
  payment_status: z.enum(["paid", "unpaid"]),
  currency: z.string().nullable(),
  amount_total: z.number().int().nullable(),
  client_reference_id: z.uuid(),
  metadata: z.object({ checkoutId: z.uuid() }),
});

const checkoutTtlMs = 45 * 60_000;
const minimumStripeExpiryMs = 31 * 60_000;
const minimumUsdCents = 50;
const maximumUsdCents = 99_999_999;

function quotedTotal(row: CheckoutRow) {
  if (row.booking.totalCents == null) {
    throw new InternalServerErrorException("Checkout has no price.");
  }
  return row.booking.totalCents;
}

function checkoutView(row: CheckoutRow) {
  const status = row.booking.status;
  return {
    id: row.id,
    bookingId: row.bookingId,
    sessionId: row.stripeSessionId,
    url:
      status === BookingStatus.PENDING_PAYMENT &&
      row.expiresAt.getTime() > Date.now()
        ? row.stripeSessionUrl
        : null,
    status,
    totalCents: quotedTotal(row),
    currency: "USD",
  };
}

@Injectable()
export class StripeService {
  private readonly logger = new Logger(StripeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly gateway: StripeGateway,
  ) {}

  async start(customerId: string, input: BookingDraft & { requestId: string }) {
    this.gateway.requireEnabled();
    const { requestId, ...draft } = input;
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          draft.garageId,
          draft.type,
          draft.startsAt,
          draft.endsAt,
          draft.vehiclePlate,
          draft.phone,
          // 没有代泊时保留第七课的指纹，避免旧订单重试时误报冲突。
          ...(draft.pickupLocation || draft.dropoffLocation
            ? [draft.pickupLocation ?? null, draft.dropoffLocation ?? null]
            : []),
        ]),
      )
      .digest("hex");
    const key = { customerId_requestId: { customerId, requestId } };
    let checkout = await this.prisma.paymentCheckout.findUnique({
      where: key,
      select: checkoutSelect,
    });
    if (!checkout) {
      const expiresAt = new Date(
        Math.floor((Date.now() + checkoutTtlMs) / 1_000) * 1_000,
      );
      if (draft.startsAt <= expiresAt) {
        throw new BadRequestException(
          "Choose a start time after the 45-minute checkout window.",
        );
      }
      try {
        checkout = await this.bookings.allocate(
          customerId,
          draft,
          BookingStatus.PENDING_PAYMENT,
          (tx, booking) => {
            if (
              booking.totalCents < minimumUsdCents ||
              booking.totalCents > maximumUsdCents
            ) {
              throw new BadRequestException(
                "Checkout requires between 50 and 99,999,999 USD cents.",
              );
            }
            return tx.paymentCheckout.create({
              data: {
                customerId,
                requestId,
                fingerprint,
                expiresAt,
                bookingId: booking.id,
              },
              select: checkoutSelect,
            });
          },
        );
      } catch (error) {
        // The concurrent retry may lose allocation or the request key after its peer commits.
        if (
          !(error instanceof ConflictException) &&
          !(
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          )
        ) {
          throw error;
        }
        checkout = await this.prisma.paymentCheckout.findUnique({
          where: key,
          select: checkoutSelect,
        });
        if (!checkout) throw error;
      }
    }
    if (checkout.fingerprint !== fingerprint) {
      throw new ConflictException(
        "This requestId was already used with different details.",
      );
    }
    if (
      checkout.booking.status !== BookingStatus.PENDING_PAYMENT ||
      checkout.stripeSessionUrl
    ) {
      return checkoutView(checkout);
    }
    if (checkout.expiresAt.getTime() - Date.now() < minimumStripeExpiryMs) {
      throw new ServiceUnavailableException(
        "Checkout is awaiting Stripe reconciliation.",
      );
    }

    // The local checkout and slot hold are committed before calling Stripe.
    const session = await this.gateway.createSession(
      checkout.id,
      quotedTotal(checkout),
      checkout.expiresAt,
    );
    await this.prisma.paymentCheckout.updateMany({
      where: {
        id: checkout.id,
        OR: [{ stripeSessionId: null }, { stripeSessionId: session.id }],
      },
      data: { stripeSessionId: session.id, stripeSessionUrl: session.url },
    });
    const attached = await this.prisma.paymentCheckout.findUniqueOrThrow({
      where: { id: checkout.id },
      select: checkoutSelect,
    });
    if (attached.stripeSessionId !== session.id) {
      throw new ServiceUnavailableException(
        "Checkout is awaiting Stripe reconciliation.",
      );
    }
    return checkoutView(attached);
  }

  async findForCustomer(customerId: string, id: string) {
    const checkout = await this.prisma.paymentCheckout.findFirst({
      where: { id, customerId },
      select: checkoutSelect,
    });
    if (!checkout) throw new NotFoundException("Checkout not found.");
    return checkoutView(checkout);
  }

  async onWebhook(event: Stripe.Event) {
    const completed = event.type === "checkout.session.completed";
    if (
      (!completed && event.type !== "checkout.session.expired") ||
      event.livemode !== false
    )
      return;
    const parsed = checkoutSessionSchema.safeParse(event.data?.object);
    if (!parsed.success || typeof event.id !== "string" || !event.id) return;
    const session = parsed.data;
    const checkoutId = session.metadata.checkoutId;
    if (
      session.client_reference_id !== checkoutId ||
      !this.gateway.matchesSession(checkoutId, session.id)
    )
      return;
    if (
      completed &&
      (session.status !== "complete" || session.payment_status !== "paid")
    )
      return;
    if (
      !completed &&
      (session.status !== "expired" || session.payment_status !== "unpaid")
    )
      return;

    await this.prisma.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "payment_checkouts" WHERE "id" = ${checkoutId}::uuid FOR UPDATE
      `;
        if (!locked) return;
        const checkout = await tx.paymentCheckout.findUniqueOrThrow({
          where: { id: locked.id },
          select: checkoutSelect,
        });
        if (
          (checkout.stripeSessionId &&
            checkout.stripeSessionId !== session.id) ||
          (completed &&
            (session.currency !== "usd" ||
              session.amount_total !== quotedTotal(checkout)))
        ) {
          this.logger.warn(
            "Ignored a Stripe event that did not match its local checkout.",
          );
          return;
        }

        const { count } = await tx.stripeWebhookEvent.createMany({
          data: { id: event.id, checkoutId, type: event.type },
          skipDuplicates: true,
        });
        if (!count || checkout.booking.status !== BookingStatus.PENDING_PAYMENT)
          return;
        const status = completed ? BookingStatus.BOOKED : BookingStatus.EXPIRED;
        await tx.paymentCheckout.update({
          where: { id: checkoutId },
          data: { stripeSessionId: session.id },
        });
        await tx.booking.update({
          where: { id: checkout.bookingId },
          data: { status },
        });
        if (completed) {
          await tx.bookingTimelineEvent.create({
            data: { bookingId: checkout.bookingId, status },
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
