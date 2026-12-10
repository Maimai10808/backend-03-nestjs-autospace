"use client";

import type { GarageResult } from "@autospace/types";
import { Compass, MapPin } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { formatMoney } from "./presentation";
import type { SearchValues } from "./search-query";
import { searchPath } from "./search-query";
import styles from "./search-map.module.css";

function scaledPosition(
  value: number,
  min: number,
  max: number,
  scale: number,
  offset: number,
) {
  return Math.max(0, Math.min(1, (value - min) / (max - min))) * scale + offset;
}

const markerOffsets = [
  [0, 0],
  [0, 10],
  [0, -10],
  [17, 0],
  [-17, 0],
  [17, 10],
  [-17, 10],
];

function placeMarkers(garages: GarageResult[]) {
  const positions: { left: number; top: number }[] = [];
  return garages.map((garage) => {
    const left = scaledPosition(garage.longitude, -122.44, -122.39, 58, 14);
    const top = 76 - scaledPosition(garage.latitude, 37.76, 37.82, 53, 0);
    const position = markerOffsets
      .map(([x, y]) => ({ left: left + x, top: top + y }))
      .find(
        (point) =>
          point.left >= 10 &&
          point.left <= 88 &&
          point.top >= 20 &&
          point.top <= 79 &&
          positions.every(
            (other) =>
              Math.abs(other.left - point.left) >= 17 ||
              Math.abs(other.top - point.top) >= 9,
          ),
      ) ?? { left, top };
    positions.push(position);
    return { garage, ...position };
  });
}

export function SearchMap({
  garages,
  filters,
}: {
  garages: GarageResult[];
  filters: SearchValues;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const selected = garages.find((garage) => garage.id === selectedId);

  return (
    <section className={styles.map + " card"} aria-label="Parking map">
      <div className={styles.water} aria-hidden="true" />
      <div className={styles.ground} aria-hidden="true">
        <div className={styles.streets} />
        <div className={styles.mainRoads} />
        <div className={styles.park} />
      </div>
      <div className="pointer-events-none absolute left-4 top-4 z-10 rounded-lg bg-white/95 px-3 py-2 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#153f32]">
          <Compass size={16} aria-hidden="true" />
          San Francisco
        </div>
        <p className="mt-0.5 text-xs text-[#61706a]">Illustrated map</p>
      </div>
      {placeMarkers(garages).map(({ garage, left, top }) => {
        const minimum = Math.min(
          ...garage.availability.map((option) => option.hourlyRateCents),
        );
        const active = selectedId === garage.id;
        return (
          <button
            key={garage.id}
            type="button"
            aria-label={"Show " + garage.name + " on map"}
            aria-pressed={active}
            onClick={() => setSelectedId(garage.id)}
            className={
              styles.pin +
              " z-10 grid min-h-9 min-w-14 place-items-center rounded-full border-2 border-white px-2 text-xs font-bold shadow-md outline-offset-2 " +
              (active
                ? "bg-[#d9ef8b] text-[#153f32]"
                : "bg-[#153f32] text-white")
            }
            style={{ left: left + "%", top: top + "%" }}
          >
            {formatMoney(minimum)}
          </button>
        );
      })}
      {selected ? (
        <div className="absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dfe7db] bg-white p-3 shadow-sm">
          <div>
            <p className="text-sm font-semibold">{selected.name}</p>
            <p className="flex items-center gap-1 text-xs text-[#61706a]">
              <MapPin size={12} aria-hidden="true" />
              {selected.zone}
            </p>
          </div>
          <Link
            href={searchPath("/garages/" + selected.id, filters)}
            className="button button-secondary"
          >
            View garage
          </Link>
        </div>
      ) : null}
    </section>
  );
}
