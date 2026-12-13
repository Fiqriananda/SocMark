import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { CheckoutPreviewDto } from './dto/checkout-preview.dto.js';
import { CreateCheckoutDto } from './dto/create-checkout.dto.js';
import { PayOrderDto } from './dto/pay-order.dto.js';
import { CheckoutCourier, PaymentMethod } from './dto/shipping-address.dto.js';

describe('CheckoutController', () => {
  let controller: CheckoutController;
  let checkoutService: {
    preview: ReturnType<typeof vi.fn>;
    checkout: ReturnType<typeof vi.fn>;
    payOrder: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    checkoutService = {
      preview: vi.fn(),
      checkout: vi.fn(),
      payOrder: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CheckoutController],
      providers: [{ provide: CheckoutService, useValue: checkoutService }],
    })
      .overrideGuard(RbacGuard)
      .useValue({ canActivate: vi.fn(() => true) })
      .compile();

    controller = module.get<CheckoutController>(CheckoutController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates preview to CheckoutService with user id and dto', async () => {
    const dto: CheckoutPreviewDto = {
      courier: CheckoutCourier.EXPRESS,
      paymentMethod: PaymentMethod.VA,
    };
    const expected = { shopCount: 2, summary: { totalAmount: 98.5 } };
    checkoutService.preview.mockResolvedValue(expected);

    await expect(controller.preview({ id: 'buyer-1' }, dto)).resolves.toEqual(
      expected,
    );
    expect(checkoutService.preview).toHaveBeenCalledWith('buyer-1', dto);
  });

  it('delegates checkout to CheckoutService with user id and dto', async () => {
    const dto: CreateCheckoutDto = {
      shippingAddress: {
        name: 'John Doe',
        phone: '+62 812-3456-7890',
        full: 'Jl. Sudirman No. 45',
      },
      paymentMethod: PaymentMethod.CARD,
      courier: CheckoutCourier.STANDARD,
    };
    const expected = { orderCount: 1, orders: [] };
    checkoutService.checkout.mockResolvedValue(expected);

    await expect(controller.checkout({ id: 'buyer-1' }, dto)).resolves.toEqual(
      expected,
    );
    expect(checkoutService.checkout).toHaveBeenCalledWith('buyer-1', dto);
  });

  it('delegates payOrder to CheckoutService with user id, orderId, and dto', async () => {
    const dto: PayOrderDto = { paymentMethod: PaymentMethod.WALLET };
    const expected = { id: 'order-1', status: 'paid', escrowStatus: 'in_escrow' };
    checkoutService.payOrder.mockResolvedValue(expected);

    await expect(
      controller.payOrder({ id: 'buyer-1' }, 'order-1', dto),
    ).resolves.toEqual(expected);
    expect(checkoutService.payOrder).toHaveBeenCalledWith(
      'buyer-1',
      'order-1',
      dto,
    );
  });
});
