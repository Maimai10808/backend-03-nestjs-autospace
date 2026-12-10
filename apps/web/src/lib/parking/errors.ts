import type { ParkingErrorCode } from "@autospace/types";

export class ParkingError extends Error {
  constructor(
    public readonly code: ParkingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ParkingError";
  }
}
