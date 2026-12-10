"use client";

import { useActionState } from "react";
import { completeCheckoutAction, retryCheckoutAction } from "./actions";

export function PaymentForm({ checkoutId }: { checkoutId: string }) {
  const [result, action, pending] = useActionState(
    completeCheckoutAction.bind(null, checkoutId),
    {},
  );

  return (
    <form action={action} className="grid gap-3">
      <fieldset disabled={pending} className="grid gap-3">
        <button
          className="button w-full justify-center"
          type="submit"
          name="outcome"
          value="success"
        >
          {pending ? "Processing…" : "Simulate successful payment"}
        </button>
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            className="button button-secondary justify-center"
            type="submit"
            name="outcome"
            value="failure"
          >
            Simulate failure
          </button>
          <button
            className="button button-secondary justify-center"
            type="submit"
            name="outcome"
            value="cancel"
          >
            Cancel checkout
          </button>
        </div>
      </fieldset>
      {result.error ? (
        <p
          role="alert"
          className="rounded-lg bg-[#fff1ea] p-3 text-sm text-[#8c351e]"
        >
          {result.error}
        </p>
      ) : null}
    </form>
  );
}

export function RetryCheckoutForm({ checkoutId }: { checkoutId: string }) {
  const [result, action, pending] = useActionState(
    retryCheckoutAction.bind(null, checkoutId),
    {},
  );
  return (
    <form action={action} className="grid gap-3">
      <button
        type="submit"
        className="button w-full justify-center"
        disabled={pending}
      >
        {pending ? "Checking availability…" : "Try again"}
      </button>
      {result.error ? (
        <p
          role="alert"
          className="rounded-lg bg-[#fff1ea] p-3 text-sm text-[#8c351e]"
        >
          {result.error}
        </p>
      ) : null}
    </form>
  );
}
