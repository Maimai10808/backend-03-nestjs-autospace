"use client";

import { useActionState } from "react";
import { verifyGarageAction, type VerificationState } from "./actions";
import styles from "./review.module.css";

const initialState: VerificationState = {};

export function VerificationForm({
  garageId,
  verified,
}: {
  garageId: string;
  verified: boolean;
}) {
  const [state, submit, pending] = useActionState(
    verifyGarageAction.bind(null, garageId, !verified),
    initialState,
  );
  return (
    <form action={submit} className={styles.verifyForm}>
      <button
        className={verified ? "button button-secondary" : "button"}
        type="submit"
        disabled={pending}
      >
        {pending ? "Saving…" : verified ? "Unverify garage" : "Verify garage"}
      </button>
      {state.error && (
        <p className={styles.error} role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className={styles.success} role="status">
          {state.success}
        </p>
      )}
    </form>
  );
}
