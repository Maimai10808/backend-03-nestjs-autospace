import {
  ApiTags,
  ApiBody,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiParam,
  ApiOkResponse,
  ApiUnauthorizedResponse,
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiServiceUnavailableResponse,
} from "@nestjs/swagger";
import { checkout, checkoutInput, failure } from "../platform/swagger";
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

@ApiTags("Stripe")
@Controller("stripe")
export class StripeController {
  constructor(
    private readonly stripe: StripeService,
    private readonly gateway: StripeGateway,
  ) {}

  @Post("checkouts")
  @ApiBearerAuth()
  @ApiBody({ schema: checkoutInput })
  @ApiCreatedResponse({
    schema: checkout,
    description: "Create or reuse a customer checkout.",
  })
  @ApiUnauthorizedResponse({ schema: failure })
  @ApiForbiddenResponse({ schema: failure })
  @ApiNotFoundResponse({ schema: failure })
  @ApiConflictResponse({ schema: failure })
  @ApiServiceUnavailableResponse({ schema: failure })
  @ApiBadRequestResponse({ schema: failure })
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
  @ApiBearerAuth()
  @ApiParam({ name: "id", type: "string", format: "uuid" })
  @ApiOkResponse({ schema: checkout })
  @ApiUnauthorizedResponse({ schema: failure })
  @ApiForbiddenResponse({ schema: failure })
  @ApiNotFoundResponse({ schema: failure })
  @ApiBadRequestResponse({ schema: failure })
  @UseGuards(AuthGuard)
  @Roles(["customer"])
  get(@GetUser() user: CurrentUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.stripe.findForCustomer(user.id, id);
  }

  @Get("return")
  @ApiOkResponse({
    schema: { type: "object", properties: { message: { type: "string" } } },
    description: "The return URL does not confirm payment.",
  })
  browserReturn() {
    return {
      message: "Check your reservation status in the customer workspace.",
    };
  }

  @Post("webhook")
  @ApiHeader({ name: "Stripe-Signature", required: true })
  @ApiBody({
    schema: {
      type: "object",
      description:
        "Signed Stripe event. Verification requires the exact raw body.",
    },
  })
  @ApiOkResponse({
    schema: { type: "object", properties: { received: { type: "boolean" } } },
  })
  @ApiServiceUnavailableResponse({ schema: failure })
  @ApiBadRequestResponse({ schema: failure })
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
