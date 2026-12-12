export type StripeMode = "off" | "mock" | "test";

export function stripeEnv(env: Record<string, unknown>, port: number) {
  const mode = env.STRIPE_MODE ?? "off";
  if (mode !== "off" && mode !== "mock" && mode !== "test") {
    throw new Error("STRIPE_MODE must be off, mock, or test.");
  }

  const key = env.STRIPE_SECRET_KEY;
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET;
  if (
    mode === "test" &&
    (typeof key !== "string" || !key.startsWith("sk_test_"))
  ) {
    throw new Error("Stripe test mode requires an sk_test_ key.");
  }
  if (
    mode !== "off" &&
    (typeof webhookSecret !== "string" || !/^whsec_\S+$/.test(webhookSecret))
  ) {
    throw new Error("Stripe checkout requires a webhook signing secret.");
  }

  const returnUrl = "http://127.0.0.1:" + port + "/stripe/return";
  const successUrl =
    env.STRIPE_SUCCESS_URL || returnUrl + "?session_id={CHECKOUT_SESSION_ID}";
  const cancelUrl = env.STRIPE_CANCEL_URL || returnUrl;
  for (const url of [successUrl, cancelUrl]) {
    const parsed = typeof url === "string" ? URL.parse(url) : null;
    if (!parsed || !["http:", "https:"].includes(parsed.protocol)) {
      throw new Error(
        "Stripe return URLs must be absolute HTTP or HTTPS URLs.",
      );
    }
  }

  return {
    STRIPE_MODE: mode,
    STRIPE_SUCCESS_URL: successUrl,
    STRIPE_CANCEL_URL: cancelUrl,
  };
}
