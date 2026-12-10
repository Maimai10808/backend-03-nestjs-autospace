import type { ValetTask } from "@autospace/types";
import { ArrowDownUp, MapPin } from "lucide-react";
import { ClaimTaskForm, HandoffForm } from "./forms";
import styles from "./valet.module.css";

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});

function taskKey(task: ValetTask) {
  return `${task.bookingId}-${task.leg}`;
}

function TaskCard({ task }: { task: ValetTask }) {
  const pickup = task.leg === "pickup";
  const complete = task.status === "COMPLETED";
  const checkoutPending = !pickup && task.bookingStatus !== "CHECKED_OUT";
  return (
    <article className={`card ${styles.task}`}>
      <div className={styles.taskHeading}>
        <span className={styles.leg}>
          <ArrowDownUp size={16} aria-hidden="true" />{" "}
          {pickup ? "Pickup" : "Return"}
        </span>
        <span className="chip">
          {complete
            ? "Completed"
            : task.assignedToMe
              ? "Assigned to you"
              : "Available"}
        </span>
      </div>
      <div>
        <h3>{task.garageName}</h3>
        <time className="muted" dateTime={task.scheduledAt}>
          {dateTime.format(new Date(task.scheduledAt))}
        </time>
      </div>
      <div className={styles.location}>
        <MapPin size={17} aria-hidden="true" />
        <div>
          <strong>
            {pickup ? "Meet the customer at" : "Return the vehicle to"}
          </strong>
          <p>{task.location}</p>
        </div>
      </div>
      {task.status === "AVAILABLE" && (
        <ClaimTaskForm bookingId={task.bookingId} leg={task.leg} />
      )}
      {!complete &&
        task.assignedToMe &&
        (checkoutPending ? (
          <p className={styles.waiting}>
            Waiting for the garage manager to check out the vehicle.
          </p>
        ) : (
          <HandoffForm bookingId={task.bookingId} leg={task.leg} />
        ))}
    </article>
  );
}

export function TaskList({
  id,
  title,
  items,
  empty,
}: {
  id: string;
  title: string;
  items: ValetTask[];
  empty: string;
}) {
  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.sectionHeading}>
        <h2 id={id}>{title}</h2>
        <span className="chip">{items.length}</span>
      </div>
      {items.length ? (
        <div className={styles.taskGrid}>
          {items.map((task) => (
            <TaskCard key={taskKey(task)} task={task} />
          ))}
        </div>
      ) : (
        <p className={`card ${styles.empty}`}>{empty}</p>
      )}
    </section>
  );
}
