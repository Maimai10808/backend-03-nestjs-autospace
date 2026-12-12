"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { VEHICLE_LABELS, type VehicleType } from "@autospace/types";
import { ChevronRight } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { useForm } from "react-hook-form";
import { QuoteSummary } from "./presentation";
import { startCheckoutAction } from "./actions";
import { bookingSchema, type BookingDraft } from "./booking-schema";

export function BookingForm({
  garageId,
  startsAt,
  endsAt,
  options,
  preferredVehicle,
}: {
  garageId: string;
  startsAt: string;
  endsAt: string;
  options: VehicleType[];
  preferredVehicle?: VehicleType;
}) {
  const [result, dispatch, pending] = useActionState(
    startCheckoutAction.bind(null, garageId),
    {},
  );
  const [edited, setEdited] = useState(false);
  const preview = edited ? undefined : result.preview;
  const defaultVehicle =
    preferredVehicle && options.includes(preferredVehicle)
      ? preferredVehicle
      : options[0];
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<BookingDraft>({
    resolver: zodResolver(bookingSchema),
  });

  function submit(input: BookingDraft) {
    const data = new FormData();
    for (const [key, value] of Object.entries(input)) data.set(key, value);
    data.set("intent", preview ? "confirm" : "review");
    setEdited(false);
    startTransition(() => dispatch(data));
  }

  return (
    <form
      action={dispatch}
      onSubmit={handleSubmit(submit)}
      onChange={() => setEdited(true)}
      className="grid gap-4"
      noValidate
    >
      <input
        type="hidden"
        name="intent"
        value={preview ? "confirm" : "review"}
      />
      <fieldset className="grid min-w-0 gap-4" disabled={pending}>
        <div className="grid grid-cols-2 gap-3">
          <label className="field min-w-0">
            Arrival (PT)
            <input
              type="datetime-local"
              defaultValue={startsAt}
              {...register("startsAt")}
              aria-invalid={!!errors.startsAt}
            />
            {errors.startsAt ? (
              <span role="alert" className="text-xs text-[#973e2a]">
                {errors.startsAt.message}
              </span>
            ) : null}
          </label>
          <label className="field min-w-0">
            Departure (PT)
            <input
              type="datetime-local"
              defaultValue={endsAt}
              {...register("endsAt")}
              aria-invalid={!!errors.endsAt}
            />
            {errors.endsAt ? (
              <span role="alert" className="text-xs text-[#973e2a]">
                {errors.endsAt.message}
              </span>
            ) : null}
          </label>
        </div>
        <label className="field">
          <span id="reservation-vehicle-label">Vehicle type</span>
          <select
            defaultValue={defaultVehicle}
            {...register("type")}
            aria-labelledby="reservation-vehicle-label"
            aria-invalid={!!errors.type}
          >
            {options.map((option) => (
              <option value={option} key={option}>
                {VEHICLE_LABELS[option]}
              </option>
            ))}
          </select>
          {errors.type ? (
            <span role="alert" className="text-xs text-[#973e2a]">
              {errors.type.message}
            </span>
          ) : null}
        </label>
        <label className="field">
          Vehicle plate
          <input
            {...register("vehiclePlate")}
            autoCapitalize="characters"
            placeholder="7ABC123"
            aria-invalid={!!errors.vehiclePlate}
          />
          {errors.vehiclePlate ? (
            <span role="alert" className="text-xs text-[#973e2a]">
              {errors.vehiclePlate.message}
            </span>
          ) : null}
        </label>
        <label className="field">
          Phone number
          <input
            type="tel"
            {...register("phone")}
            autoComplete="tel"
            placeholder="(415) 555-0135"
            aria-invalid={!!errors.phone}
          />
          {errors.phone ? (
            <span role="alert" className="text-xs text-[#973e2a]">
              {errors.phone.message}
            </span>
          ) : null}
        </label>
        <details className="rounded-xl border border-[#e2e8dd] p-3">
          <summary className="cursor-pointer text-sm font-semibold text-[#153f32]">
            Add valet service
          </summary>
          <div className="mt-3 grid gap-3">
            <label className="field">
              Valet pickup location (optional)
              <input
                {...register("pickupLocation")}
                placeholder="50 Market Street"
                aria-invalid={!!errors.pickupLocation}
              />
              {errors.pickupLocation ? (
                <span role="alert" className="text-xs text-[#973e2a]">
                  {errors.pickupLocation.message}
                </span>
              ) : null}
            </label>
            <label className="field">
              Valet return location (optional)
              <input
                {...register("dropoffLocation")}
                placeholder="150 Embarcadero"
                aria-invalid={!!errors.dropoffLocation}
              />
              {errors.dropoffLocation ? (
                <span role="alert" className="text-xs text-[#973e2a]">
                  {errors.dropoffLocation.message}
                </span>
              ) : null}
            </label>
          </div>
        </details>
      </fieldset>
      {preview && (
        <section
          aria-label="Reservation quote"
          className="rounded-xl bg-[#f0f5e4] p-4"
          aria-live="polite"
        >
          <QuoteSummary quote={preview.quote} />
          <p className="muted mt-3 text-xs">
            This quote does not hold a space. A rate change requires a new
            review.
          </p>
        </section>
      )}
      {result.error ? (
        <p
          role="alert"
          className="rounded-lg bg-[#fff1ea] p-3 text-sm text-[#8c351e]"
        >
          {result.error}
        </p>
      ) : null}
      <button
        type="submit"
        className="button w-full justify-center"
        disabled={pending}
      >
        {pending
          ? "Checking availability…"
          : (preview?.button ?? "Review quote")}
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </form>
  );
}
