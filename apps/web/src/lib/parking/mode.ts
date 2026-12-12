import "server-only";

const mode = process.env.PARKING_MODE ?? "mock";
if (!["mock", "nest"].includes(mode)) throw new Error("Invalid PARKING_MODE.");
export const nestMode = mode === "nest";
export const checkoutMode = process.env.AUTOSPACE_CHECKOUT_MODE ?? "off";
if (!["off", "mock", "test"].includes(checkoutMode))
  throw new Error("Invalid AUTOSPACE_CHECKOUT_MODE.");
export const sessionSecure =
  process.env.AUTOSPACE_COOKIE_SECURE !== undefined
    ? process.env.AUTOSPACE_COOKIE_SECURE !== "false"
    : process.env.NODE_ENV === "production";
export const accessCookie = "autospace-access";
