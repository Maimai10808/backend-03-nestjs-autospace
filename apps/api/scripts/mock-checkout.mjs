import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { api } from "./review-garage.mjs";

// 用本地模拟 Session 校验签名回调后的订单、履约与查询状态。
export async function notifyCheckout(checkout, paid = true) {
  assert.equal(process.env.STRIPE_MODE, "mock");
  assert.match(checkout.sessionId, /^cs_test_mock_[a-f0-9]{32}$/);
  const event = {
    id: "evt_" + randomUUID(),
    object: "event",
    livemode: false,
    type: paid ? "checkout.session.completed" : "checkout.session.expired",
    data: {
      object: {
        id: checkout.sessionId,
        object: "checkout.session",
        mode: "payment",
        livemode: false,
        status: paid ? "complete" : "expired",
        payment_status: paid ? "paid" : "unpaid",
        amount_total: checkout.totalCents,
        currency: "usd",
        client_reference_id: checkout.id,
        metadata: { checkoutId: checkout.id },
      },
    },
  };
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret: process.env.STRIPE_WEBHOOK_SECRET,
  });
  const response = await fetch(api + "/stripe/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Stripe-Signature": signature,
    },
    body: payload,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, "Mock Stripe webhook");
  assert.deepEqual(await response.json(), { received: true });
}
