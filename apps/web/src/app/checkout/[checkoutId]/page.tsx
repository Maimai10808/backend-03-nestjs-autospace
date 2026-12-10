import { VEHICLE_LABELS } from "@autospace/types";
import { CreditCard } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import {
  PaymentForm,
  RetryCheckoutForm,
} from "@/features/customer/payment-form";
import {
  BackLink,
  BookingWindow,
  QuoteSummary,
} from "@/features/customer/presentation";
import { localInputValue, searchPath } from "@/features/customer/search-query";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { requireActor } from "@/lib/parking/session";

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ checkoutId: string }>;
}) {
  const { checkoutId } = await params;
  const actor = await requireActor("customer", "/checkout/" + checkoutId);
  const checkout = await parking
    .getCheckout(actor, checkoutId)
    .catch((error: unknown) => {
      if (error instanceof ParkingError && error.code === "NOT_FOUND")
        notFound();
      throw error;
    });
  if (checkout.status === "CONFIRMED" && checkout.bookingId)
    redirect("/bookings/" + checkout.bookingId);

  const input = checkout.input;
  const garagePath = searchPath("/garages/" + input.garageId, {
    startsAt: localInputValue(input.startsAt),
    endsAt: localInputValue(input.endsAt),
    type: input.type,
    zone: "",
    maxRate: "",
  });

  return (
    <section className="wrap py-7 sm:py-10">
      <BackLink href={garagePath}>Back to garage</BackLink>
      <header className="page-heading mb-6">
        <h1 className="text-3xl font-semibold sm:text-4xl">
          Review your quote
        </h1>
        <p className="muted mt-2 text-sm">
          {checkout.garageName} · {VEHICLE_LABELS[input.type]} ·{" "}
          {input.vehiclePlate}
        </p>
      </header>
      <div className="grid max-w-4xl items-start gap-5 md:grid-cols-2">
        <section
          className="card space-y-5 p-5 sm:p-6"
          aria-label="Price breakdown"
        >
          <h2 className="text-xl font-semibold">Booking summary</h2>
          <BookingWindow startsAt={input.startsAt} endsAt={input.endsAt} />
          <div className="border-t border-[#e4e8df] pt-4">
            <QuoteSummary quote={checkout.quote} />
          </div>
        </section>
        <section
          className="card space-y-4 p-5 sm:p-6"
          aria-labelledby="payment-heading"
        >
          <div className="flex items-center gap-2">
            <CreditCard size={20} aria-hidden="true" />
            <h2 id="payment-heading" className="text-xl font-semibold">
              Demo payment
            </h2>
          </div>
          {checkout.status === "PENDING" ? (
            <>
              <p className="muted text-sm">
                Choose a simulated outcome. A successful result reserves your
                parking space.
              </p>
              <PaymentForm checkoutId={checkout.id} />
            </>
          ) : (
            <>
              <p
                role="status"
                className="rounded-lg bg-[#fff1ea] p-3 text-sm text-[#8c351e]"
              >
                {checkout.status === "FAILED"
                  ? "Payment simulation failed. Your parking space was not reserved."
                  : "Checkout canceled. Your parking space was not reserved."}
              </p>
              <RetryCheckoutForm checkoutId={checkout.id} />
            </>
          )}
        </section>
      </div>
    </section>
  );
}
