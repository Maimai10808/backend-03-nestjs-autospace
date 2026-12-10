"use client";

import type { ValetTask } from "@autospace/types";
import { startTransition, useActionState } from "react";
import {
  claimTaskAction,
  completeTaskAction,
  type TaskActionState,
} from "./actions";
import styles from "./valet.module.css";

const initialState: TaskActionState = {};

export function ClaimTaskForm({
  bookingId,
  leg,
}: Pick<ValetTask, "bookingId" | "leg">) {
  const [state, submit, pending] = useActionState(
    claimTaskAction.bind(null, bookingId, leg),
    initialState,
  );
  return (
    <form action={submit} className={styles.taskForm}>
      <button className="button" type="submit" disabled={pending}>
        {pending
          ? "Claiming…"
          : leg === "pickup"
            ? "Claim pickup"
            : "Claim return"}
      </button>
      {state.error && (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      )}
    </form>
  );
}

export function HandoffForm({
  bookingId,
  leg,
}: Pick<ValetTask, "bookingId" | "leg">) {
  const [state, submit, pending] = useActionState(
    completeTaskAction.bind(null, bookingId, leg),
    initialState,
  );
  return (
    <form
      action={submit}
      className={styles.taskForm}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => submit(form));
      }}
    >
      <label className="field">
        <span>Handoff code</span>
        <input
          name="code"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          placeholder="6 digits from customer"
          required
        />
      </label>
      <button className="button" type="submit" disabled={pending}>
        {pending
          ? "Confirming…"
          : leg === "pickup"
            ? "Confirm pickup"
            : "Confirm return"}
      </button>
      {state.error && (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      )}
      {state.success && <p role="status">{state.success}</p>}
    </form>
  );
}
