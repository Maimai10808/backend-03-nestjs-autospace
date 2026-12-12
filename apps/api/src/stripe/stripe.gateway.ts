import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Stripe from "stripe";
import type { StripeMode } from "./stripe.config";

function mockSessionId(checkoutId: string) {
  return "cs_test_mock_" + checkoutId.replaceAll("-", "");
}

@Injectable()
export class StripeGateway {
  private readonly mode: StripeMode;
  private readonly stripe: Stripe;

  constructor(private readonly config: ConfigService) {
    this.mode = config.getOrThrow<StripeMode>("STRIPE_MODE");
    this.stripe = new Stripe(
      this.mode === "test"
        ? config.getOrThrow<string>("STRIPE_SECRET_KEY")
        : "sk_test_local_example",
      { timeout: 8_000, maxNetworkRetries: 2 },
    );
  }

  requireEnabled() {
    if (this.mode === "off") {
      throw new ServiceUnavailableException("Stripe checkout is disabled.");
    }
  }

  matchesSession(checkoutId: string, sessionId: string) {
    if (this.mode === "mock") return sessionId === mockSessionId(checkoutId);
    return this.mode === "test" && !sessionId.startsWith("cs_test_mock_");
  }

  async createSession(checkoutId: string, totalCents: number, expiresAt: Date) {
    this.requireEnabled();
    const successUrl = this.config
      .getOrThrow<string>("STRIPE_SUCCESS_URL")
      .replace("{CHECKOUT_ID}", checkoutId);
    if (this.mode === "mock") {
      const id = mockSessionId(checkoutId);
      return { id, url: successUrl.replace("{CHECKOUT_SESSION_ID}", id) };
    }

    try {
      const session = await this.stripe.checkout.sessions.create(
        {
          mode: "payment",
          allowed_payment_method_types: ["card"],
          adaptive_pricing: { enabled: false },
          line_items: [
            {
              quantity: 1,
              price_data: {
                product_data: { name: "Autospace parking reservation" },
                currency: "usd",
                unit_amount: totalCents,
              },
            },
          ],
          client_reference_id: checkoutId,
          metadata: { checkoutId },
          expires_at: Math.floor(expiresAt.getTime() / 1000),
          success_url: successUrl,
          cancel_url: this.config
            .getOrThrow<string>("STRIPE_CANCEL_URL")
            .replace("{CHECKOUT_ID}", checkoutId),
        },
        { idempotencyKey: "autospace-checkout-" + checkoutId },
      );
      return { id: session.id, url: session.url };
    } catch {
      throw new ServiceUnavailableException(
        "Stripe checkout is temporarily unavailable. Retry with the same requestId.",
      );
    }
  }

  verifyWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    this.requireEnabled();
    if (!rawBody || !signature) {
      throw new BadRequestException(
        "Stripe webhook body and signature are required.",
      );
    }
    try {
      return this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.config.getOrThrow<string>("STRIPE_WEBHOOK_SECRET"),
      );
    } catch {
      throw new BadRequestException(
        "Invalid Stripe webhook signature or payload.",
      );
    }
  }
}
