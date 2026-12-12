import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  RawBodyRequest,
  Req,
  UseGuards,
} from "@nestjs/common";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import type { CurrentUser } from "../auth/current-user.model";
import { createCheckoutSchema } from "../bookings/booking.input";
import { StripeGateway } from "./stripe.gateway";
import { StripeService } from "./stripe.service";

@Controller("stripe")
export class StripeController {
  constructor(
    private readonly stripe: StripeService,
    private readonly gateway: StripeGateway,
  ) {}

  @Post("checkouts")
  @UseGuards(AuthGuard)
  @Roles(["customer"])
  start(@GetUser() user: CurrentUser, @Body() body: unknown) {
    const parsed = createCheckoutSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues.map(({ path, message }) =>
          path.length ? path.join(".") + ": " + message : message,
        ),
      );
    }
    return this.stripe.start(user.id, parsed.data);
  }

  @Get("checkouts/:id")
  @UseGuards(AuthGuard)
  @Roles(["customer"])
  get(@GetUser() user: CurrentUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.stripe.findForCustomer(user.id, id);
  }

  @Get("return")
  browserReturn() {
    return {
      message: "Check your reservation status in the customer workspace.",
    };
  }

  @Post("webhook")
  @HttpCode(200)
  async webhook(
    @Req() request: RawBodyRequest<object>,
    @Headers("stripe-signature") signature?: string,
  ) {
    const event = this.gateway.verifyWebhook(request.rawBody, signature);
    await this.stripe.onWebhook(event);
    return { received: true };
  }
}
