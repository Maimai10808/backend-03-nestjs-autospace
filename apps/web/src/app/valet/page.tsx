import Link from "next/link";
import { TaskList } from "@/features/valet/tasks";
import styles from "@/features/valet/valet.module.css";
import { parking } from "@/lib/parking/adapter";
import { requireActor } from "@/lib/parking/session";

export default async function ValetPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const [actor, { view }] = await Promise.all([
    requireActor("valet"),
    searchParams,
  ]);
  const tasks = await parking.listValetTasks(actor);
  const mine = view === "mine";
  const available = tasks.filter((task) => task.status === "AVAILABLE");
  const assigned = tasks.filter((task) => task.assignedToMe);
  return (
    <div className={`wrap ${styles.stack}`}>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Valet</p>
          <h1>Vehicle handoffs</h1>
          <p className="muted">
            Claim pickups and returns for your company and confirm the handoff
            with the customer.
          </p>
        </div>
      </header>
      <nav className={styles.tabs} aria-label="Valet views">
        <Link href="/valet" aria-current={mine ? undefined : "page"}>
          Available tasks
        </Link>
        <Link href="/valet?view=mine" aria-current={mine ? "page" : undefined}>
          My tasks
        </Link>
      </nav>
      {mine ? (
        <>
          <TaskList
            id="assigned-tasks-heading"
            title="Assigned to you"
            items={assigned.filter((task) => task.status === "ASSIGNED")}
            empty="Claim an available task to start a pickup or return."
          />
          <TaskList
            id="completed-tasks-heading"
            title="Completed tasks"
            items={assigned.filter((task) => task.status === "COMPLETED")}
            empty="Your completed handoffs will appear here."
          />
        </>
      ) : (
        <>
          <TaskList
            id="pickup-tasks-heading"
            title="Pending pickups"
            items={available.filter((task) => task.leg === "pickup")}
            empty="There are no pickups to claim for your company."
          />
          <TaskList
            id="return-tasks-heading"
            title="Pending returns"
            items={available.filter((task) => task.leg === "return")}
            empty="Returns become available after the vehicle is checked in."
          />
        </>
      )}
    </div>
  );
}
