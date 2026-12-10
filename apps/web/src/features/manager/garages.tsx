import Link from "next/link";
import { ArrowUpRight, ParkingSquare } from "lucide-react";
import { VEHICLE_LABELS, VEHICLE_TYPES, type Garage } from "@autospace/types";
import styles from "./workbench.module.css";

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

export function Inventory({ garage }: { garage: Garage }) {
  return (
    <ul className={styles.chipRow} aria-label="Vehicle spaces">
      {VEHICLE_TYPES.map((type) => {
        const slots = garage.slots.filter((slot) => slot.type === type);
        if (slots.length === 0) return null;
        const rate = Math.min(...slots.map((slot) => slot.hourlyRateCents));
        return (
          <li className="chip" key={type}>
            {VEHICLE_LABELS[type]} · {slots.length} · {money.format(rate / 100)}
            /h
          </li>
        );
      })}
    </ul>
  );
}

export function GarageCard({ garage }: { garage: Garage }) {
  return (
    <article className={`card ${styles.garageTile}`}>
      <div className={styles.garagePrimary}>
        <ParkingSquare size={21} aria-hidden="true" />
        <span className="chip">
          {garage.verified ? "Verified" : "Awaiting review"}
        </span>
      </div>
      <div>
        <h3>{garage.name}</h3>
        <p className="muted">{garage.address}</p>
      </div>
      <Inventory garage={garage} />
      <div>
        <Link
          className="button button-secondary"
          href={`/manager/garages/${encodeURIComponent(garage.id)}`}
        >
          Manage garage <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
