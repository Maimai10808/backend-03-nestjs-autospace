import type { INestApplication } from "@nestjs/common";
import {
  DocumentBuilder,
  SwaggerModule,
  type SchemaObject,
} from "@nestjs/swagger";
import {
  BookingStatus,
  UserRole,
  VehicleType,
} from "../generated/prisma/client";

export function setupSwagger(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle("Autospace REST API")
    .setVersion("1.0")
    .setDescription(
      "Use POST /graphql for garage, booking, visit, review and valet operations.",
    )
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    "docs",
    app,
    () => SwaggerModule.createDocument(app, config),
    {
      swaggerOptions: { persistAuthorization: false, validatorUrl: null },
    },
  );
}

export const credentials: SchemaObject = {
  type: "object",
  required: ["email", "password"],
  additionalProperties: false,
  properties: {
    email: { type: "string", format: "email", maxLength: 254 },
    password: {
      type: "string",
      format: "password",
      minLength: 12,
      maxLength: 72,
      description: "At most 72 UTF-8 bytes",
      writeOnly: true,
    },
  },
};

const id = { type: "string", format: "uuid" };
const cents = { type: "integer", minimum: 0 };
const timestamp = { type: "string", format: "date-time" };
export const user: SchemaObject = {
  type: "object",
  required: ["id", "email", "name", "role"],
  properties: {
    id,
    email: { type: "string", format: "email" },
    name: { type: "string" },
    role: { type: "string", enum: Object.values(UserRole) },
  },
};
export const checkoutInput: SchemaObject = {
  type: "object",
  additionalProperties: false,
  required: [
    "requestId",
    "garageId",
    "type",
    "startsAt",
    "endsAt",
    "vehiclePlate",
    "phone",
  ],
  properties: {
    requestId: {
      ...id,
      description: "Reuse the same UUID on retries with identical input.",
    },
    garageId: id,
    type: { type: "string", enum: Object.values(VehicleType) },
    startsAt: timestamp,
    endsAt: timestamp,
    expectedTotalCents: {
      ...cents,
      nullable: true,
      maximum: 2_147_483_647,
      description:
        "Optional quoted amount. A different server total returns HTTP 409 before charging.",
    },
    vehiclePlate: { type: "string", minLength: 1, maxLength: 16 },
    phone: { type: "string", minLength: 7, maxLength: 24 },
    pickupLocation: { type: "string", nullable: true, maxLength: 160 },
    dropoffLocation: { type: "string", nullable: true, maxLength: 160 },
  },
};
export const checkout: SchemaObject = {
  type: "object",
  required: [
    "id",
    "bookingId",
    "status",
    "sessionId",
    "url",
    "totalCents",
    "currency",
  ],
  properties: {
    id,
    bookingId: id,
    status: { type: "string", enum: Object.values(BookingStatus) },
    sessionId: { type: "string", nullable: true },
    url: { type: "string", format: "uri", nullable: true },
    totalCents: cents,
    currency: { type: "string", enum: ["USD"] },
  },
};
export const health: SchemaObject = {
  type: "object",
  required: ["status"],
  properties: { status: { type: "string", enum: ["ok"] } },
};
export const failure: SchemaObject = {
  type: "object",
  required: ["statusCode", "message", "code", "requestId"],
  properties: {
    statusCode: { type: "integer" },
    message: {
      oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
    },
    code: { type: "string" },
    requestId: id,
  },
};
