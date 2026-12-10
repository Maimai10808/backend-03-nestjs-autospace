"use client";

import { Plus, Trash2 } from "lucide-react";
import {
  startTransition,
  useActionState,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { VEHICLE_LABELS, VEHICLE_TYPES } from "@autospace/types";
import {
  addSlotsAction,
  createCompanyAction,
  createGarageAction,
  recordVisitAction,
  type ManagerFormState,
} from "./actions";
import styles from "./workbench.module.css";

const initialState: ManagerFormState = {};

function submitDraft(
  event: FormEvent<HTMLFormElement>,
  submit: (form: FormData) => void,
) {
  event.preventDefault();
  const draft = new FormData(event.currentTarget);
  startTransition(() => submit(draft));
}

function Feedback({ state }: { state: ManagerFormState }) {
  if (state.error)
    return (
      <p className={styles.error} role="alert">
        {state.error}
      </p>
    );
  if (state.success)
    return (
      <p className={styles.success} role="status">
        {state.success}
      </p>
    );
  return null;
}

export function CreateCompanyForm() {
  const [state, submit, pending] = useActionState(
    createCompanyAction,
    initialState,
  );
  return (
    <form
      action={submit}
      className={styles.inlineForm}
      onSubmit={(event) => submitDraft(event, submit)}
    >
      <label className="field">
        <span>Company name</span>
        <input
          name="name"
          placeholder="e.g. Borough Parking"
          required
          minLength={2}
          maxLength={75}
        />
      </label>
      <button className="button" type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create company"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

function SlotBatchFields({
  id,
  number,
  onRemove,
}: {
  id: number;
  number: number;
  onRemove?: () => void;
}) {
  const prefix = `batch.${id}`;
  return (
    <fieldset className={styles.batch}>
      <legend>Slot batch {number}</legend>
      <input type="hidden" name="batchId" value={id} />
      <div className={styles.fields}>
        <label className="field">
          <span id={`${prefix}-vehicle-label`}>Vehicle type</span>
          <select
            name={`${prefix}.type`}
            defaultValue="CAR"
            aria-labelledby={`${prefix}-vehicle-label`}
          >
            {VEHICLE_TYPES.map((type) => (
              <option key={type} value={type}>
                {VEHICLE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Number of slots</span>
          <input
            type="number"
            name={`${prefix}.count`}
            defaultValue="2"
            min={1}
            max={100}
            step={1}
            required
          />
        </label>
        <label className="field">
          <span>Hourly rate (USD)</span>
          <input
            type="number"
            name={`${prefix}.hourlyRate`}
            defaultValue="8.00"
            min="0"
            step="0.01"
            required
          />
        </label>
      </div>
      <details className={styles.dimensions}>
        <summary>Slot dimensions (optional)</summary>
        <div className={styles.fields}>
          {(
            [
              ["lengthCm", "Length"],
              ["widthCm", "Width"],
              ["heightCm", "Height"],
            ] as const
          ).map(([key, label]) => (
            <label className="field" key={key}>
              <span>{label} (cm)</span>
              <input type="number" name={`${prefix}.${key}`} min={1} step={1} />
            </label>
          ))}
        </div>
      </details>
      {onRemove && (
        <button
          className="button button-secondary"
          type="button"
          onClick={onRemove}
          aria-label={`Remove slot batch ${number}`}
        >
          <Trash2 size={15} aria-hidden="true" /> Remove batch
        </button>
      )}
    </fieldset>
  );
}

export function CreateGarageForm() {
  const [state, submit, pending] = useActionState(
    createGarageAction,
    initialState,
  );
  const [batchIds, setBatchIds] = useState([0]);
  const nextId = useRef(1);

  function addBatch() {
    const id = nextId.current++;
    setBatchIds((previous) => [...previous, id]);
  }

  return (
    <form
      action={submit}
      className={styles.stack}
      onSubmit={(event) => submitDraft(event, submit)}
    >
      <section
        className={`card ${styles.formCard}`}
        aria-labelledby="garage-details-heading"
      >
        <h2 id="garage-details-heading">Garage details</h2>
        <div className={styles.fields}>
          <label className="field">
            <span>Garage name</span>
            <input
              name="name"
              required
              minLength={2}
              maxLength={75}
              placeholder="e.g. Mission Street Garage"
            />
          </label>
          <label className="field">
            <span>Area</span>
            <input
              name="zone"
              required
              minLength={2}
              maxLength={60}
              placeholder="e.g. Waterfront"
            />
          </label>
        </div>
        <label className="field">
          <span>Description</span>
          <textarea
            name="description"
            rows={3}
            maxLength={400}
            placeholder="Entrance details and useful information for drivers"
          />
        </label>
        <label className="field">
          <span>Street address</span>
          <input
            name="address"
            required
            minLength={2}
            maxLength={160}
            placeholder="e.g. 550 Mission Street, San Francisco"
          />
        </label>
        <div className={styles.fields}>
          <label className="field">
            <span>Latitude</span>
            <input
              name="latitude"
              type="number"
              step="any"
              min={-90}
              max={90}
              placeholder="37.7919"
              required
            />
          </label>
          <label className="field">
            <span>Longitude</span>
            <input
              name="longitude"
              type="number"
              step="any"
              min={-180}
              max={180}
              placeholder="-122.3937"
              required
            />
          </label>
        </div>
      </section>
      <section
        className={`card ${styles.formCard}`}
        aria-labelledby="garage-slots-heading"
      >
        <div className={styles.sectionHeading}>
          <div>
            <h2 id="garage-slots-heading">Parking inventory</h2>
            <p className="muted">
              Group spaces that share a vehicle type and hourly rate.
            </p>
          </div>
          <button
            className="button button-secondary"
            type="button"
            onClick={addBatch}
            disabled={pending || batchIds.length >= 20}
          >
            <Plus size={16} aria-hidden="true" /> Add slot batch
          </button>
        </div>
        {batchIds.map((id, index) => (
          <SlotBatchFields
            key={id}
            id={id}
            number={index + 1}
            onRemove={
              batchIds.length > 1 && !pending
                ? () =>
                    setBatchIds((previous) =>
                      previous.filter((value) => value !== id),
                    )
                : undefined
            }
          />
        ))}
      </section>
      <Feedback state={state} />
      <div>
        <button className="button" type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create garage"}
        </button>
      </div>
    </form>
  );
}

export function AddSlotsForm({ garageId }: { garageId: string }) {
  const [state, submit, pending] = useActionState(
    addSlotsAction.bind(null, garageId),
    initialState,
  );
  return (
    <form
      action={submit}
      className={styles.stack}
      onSubmit={(event) => submitDraft(event, submit)}
    >
      <SlotBatchFields id={0} number={1} />
      <Feedback state={state} />
      <div>
        <button className="button" type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add slots"}
        </button>
      </div>
    </form>
  );
}

export function VisitControl({
  bookingId,
  action,
}: {
  bookingId: string;
  action: "check-in" | "check-out";
}) {
  const [state, submit, pending] = useActionState(
    recordVisitAction.bind(null, bookingId, action),
    initialState,
  );
  return (
    <form action={submit} className={styles.visitForm}>
      <button
        className="button button-secondary"
        type="submit"
        disabled={pending}
      >
        {pending ? "Saving…" : action === "check-in" ? "Check in" : "Check out"}
      </button>
      <Feedback state={state} />
    </form>
  );
}
