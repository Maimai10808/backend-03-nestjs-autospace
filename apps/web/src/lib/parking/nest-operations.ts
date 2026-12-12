import "server-only";

import type { Company, Garage, ValetTask } from "@autospace/types";
import type {
  AdminGarage,
  ManagerBooking,
  Page,
  ParkingAdapter,
} from "./adapter";
import { gql } from "./http";

type Operations = Pick<
  ParkingAdapter,
  | "getCompany"
  | "createCompany"
  | "listCompanyGarages"
  | "getCompanyGarage"
  | "createGarage"
  | "addSlots"
  | "listCompanyBookings"
  | "recordVisit"
  | "listValetTasks"
  | "claimValetTask"
  | "completeValetTask"
  | "listAdminGarages"
  | "getAdminGarage"
  | "setGarageVerified"
>;

type OrderRow = Omit<ManagerBooking, "timeline"> & {
  timeline: (Omit<ManagerBooking["timeline"][number], "actorName"> & {
    actorName: string | null;
  })[];
};
type TaskRow = Omit<ValetTask, "leg"> & { leg: "PICKUP" | "RETURN" };
type AdminDetail = Awaited<
  ReturnType<NonNullable<Operations["getAdminGarage"]>>
>;

// 库存组件只读取车型和费率，审核记录仅在管理员打开单个车库时请求。
const garageFields = `
  id companyId name description address zone latitude longitude verified
  slots { id type hourlyRateCents }
`;
const legName = { pickup: "PICKUP", return: "RETURN" } as const;
const visitAction = {
  "check-in": "CHECK_IN",
  "check-out": "CHECK_OUT",
} as const;

// 身份只来自请求的服务端会话。不要把 Actor 或前端指定的公司 ID 发给 Nest。
export const nestOperations = {
  async getCompany() {
    const data = await gql<{ myCompany: Company | null }>(
      "query MyCompany { myCompany { id name } }",
    );
    return data.myCompany;
  },

  async createCompany(_actor, name) {
    const data = await gql<{ createCompany: Company }>(
      `mutation CreateCompany($input: CreateCompanyInput!) {
        createCompany(input: $input) { id name }
      }`,
      { input: { name } },
    );
    return data.createCompany;
  },

  async listCompanyGarages() {
    const data = await gql<{ myGarages: Garage[] }>(
      `query MyGarages { myGarages { ${garageFields} } }`,
    );
    return data.myGarages;
  },

  async getCompanyGarage(_actor, id) {
    const data = await gql<{ myGarage: Garage | null }>(
      `query MyGarage($id: ID!) { myGarage(id: $id) { ${garageFields} } }`,
      { id },
    );
    return data.myGarage;
  },

  async createGarage(_actor, input) {
    const data = await gql<{ createGarage: Garage }>(
      `mutation CreateGarage($input: CreateGarageInput!) {
        createGarage(input: $input) { ${garageFields} }
      }`,
      { input },
    );
    return data.createGarage;
  },

  async addSlots(_actor, garageId, batch) {
    const data = await gql<{ addSlots: Garage }>(
      `mutation AddSlots($garageId: ID!, $batch: SlotBatchInput!) {
        addSlots(garageId: $garageId, batch: $batch) { ${garageFields} }
      }`,
      { garageId, batch },
    );
    return data.addSlots;
  },

  async listCompanyBookings(_actor, garageId, skip = 0, take = 20) {
    const { companyBookings } = await gql<{ companyBookings: Page<OrderRow> }>(
      `query CompanyBookings($garageId: ID, $skip: Int!, $take: Int!) {
        companyBookings(garageId: $garageId, skip: $skip, take: $take) {
          total
          items {
            id garageName customerName vehiclePlate type startsAt endsAt
            status hasPickup hasDropoff
            timeline { id status at: occurredAt actorName }
          }
        }
      }`,
      { garageId, skip, take },
    );
    return {
      total: companyBookings.total,
      items: companyBookings.items.map(({ timeline, ...row }) => ({
        ...row,
        timeline: timeline.map((event) => ({
          ...event,
          actorName: event.actorName ?? "System",
        })),
      })),
    };
  },

  async recordVisit(_actor, bookingId, action) {
    const data = await gql<{ recordVisit: { id: string } }>(
      `mutation RecordVisit($bookingId: ID!, $action: VisitAction!) {
        recordVisit(bookingId: $bookingId, action: $action) { id }
      }`,
      { bookingId, action: visitAction[action] },
    );
    return data.recordVisit;
  },

  async listValetTasks() {
    const { valetTasks } = await gql<{ valetTasks: TaskRow[] }>(
      `query ValetTasks {
        valetTasks {
          bookingId leg location garageName status bookingStatus scheduledAt assignedToMe
        }
      }`,
    );
    return valetTasks.map(({ leg, ...task }): ValetTask => ({
      ...task,
      leg: leg === "PICKUP" ? "pickup" : "return",
    }));
  },

  async claimValetTask(_actor, bookingId, leg) {
    await gql(
      `mutation Claim($bookingId: ID!, $leg: ValetLeg!) {
        claimValetTask(bookingId: $bookingId, leg: $leg) { bookingId }
      }`,
      { bookingId, leg: legName[leg] },
    );
  },

  async completeValetTask(_actor, bookingId, leg, code) {
    await gql(
      `mutation Complete($bookingId: ID!, $leg: ValetLeg!, $code: String!) {
        completeValetTask(bookingId: $bookingId, leg: $leg, code: $code) { bookingId }
      }`,
      { bookingId, leg: legName[leg], code },
    );
  },

  async listAdminGarages(_actor, verified, skip = 0, take = 20) {
    const data = await gql<{ adminGarages: Page<AdminGarage> }>(
      `query AdminGarages($verified: Boolean!, $skip: Int!, $take: Int!) {
        adminGarages(verified: $verified, skip: $skip, take: $take) {
          total
          items { id name verified companyName slotCount }
        }
      }`,
      { verified, skip, take },
    );
    return data.adminGarages;
  },

  async getAdminGarage(_actor, id) {
    const data = await gql<{ adminGarage: AdminDetail }>(
      `query AdminGarage($id: ID!) {
        adminGarage(id: $id) {
          ${garageFields}
          reviews { adminName verified reviewedAt }
        }
      }`,
      { id },
    );
    return data.adminGarage;
  },

  async setGarageVerified(_actor, garageId, verified) {
    const data = await gql<{ setGarageVerified: { id: string } }>(
      `mutation ReviewGarage($garageId: ID!, $verified: Boolean!) {
        setGarageVerified(garageId: $garageId, verified: $verified) { id }
      }`,
      { garageId, verified },
    );
    return data.setGarageVerified;
  },
} satisfies Operations;
