import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../common/decorators/roles.decorator.js';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { OrderStatus } from '../generated/prisma/enums.js';
import { DisputeOrderDto } from './dto/dispute-order.dto.js';
import { ListOrdersDto } from './dto/list-orders.dto.js';
import { ShipOrderDto } from './dto/ship-order.dto.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

describe('OrdersController', () => {
  let controller: OrdersController;
  let ordersService: {
    listOrders: ReturnType<typeof vi.fn>;
    getOrderById: ReturnType<typeof vi.fn>;
    shipOrder: ReturnType<typeof vi.fn>;
    confirmDelivery: ReturnType<typeof vi.fn>;
    disputeOrder: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    ordersService = {
      listOrders: vi.fn(),
      getOrderById: vi.fn(),
      shipOrder: vi.fn(),
      confirmDelivery: vi.fn(),
      disputeOrder: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: ordersService }],
    })
      .overrideGuard(RbacGuard)
      .useValue({ canActivate: vi.fn(() => true) })
      .compile();

    controller = module.get<OrdersController>(OrdersController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates listOrders with user id, activeRole, and query', async () => {
    const query = Object.assign(new ListOrdersDto(), {
      status: OrderStatus.shipped,
      page: 1,
      limit: 10,
    });
    const expected = { data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } };
    ordersService.listOrders.mockResolvedValue(expected);

    await expect(
      controller.listOrders({ id: 'user-1' }, 'MERCHANT', query),
    ).resolves.toEqual(expected);
    expect(ordersService.listOrders).toHaveBeenCalledWith(
      'user-1',
      'MERCHANT',
      query,
    );
  });

  it('delegates getOrderById with user id, activeRole, and order id', async () => {
    const order = { id: 'order-1', orderNumber: 'SOC-2026-9081' };
    ordersService.getOrderById.mockResolvedValue(order);

    await expect(
      controller.getOrderById({ id: 'user-1' }, 'REGULAR_USER', 'order-1'),
    ).resolves.toEqual(order);
    expect(ordersService.getOrderById).toHaveBeenCalledWith(
      'user-1',
      'REGULAR_USER',
      'order-1',
    );
  });

  it('delegates shipOrder and requires MERCHANT role metadata', async () => {
    const reflector = new Reflector();
    const descriptor = Object.getOwnPropertyDescriptor(
      OrdersController.prototype,
      'shipOrder',
    );
    const roles = reflector.get<string[]>(ROLES_KEY, descriptor?.value);
    expect(roles).toEqual(['MERCHANT']);

    const dto: ShipOrderDto = {
      shippingCarrier: 'J&T Express',
      trackingNumber: 'JT889210293',
    };
    const updated = { id: 'order-1', status: OrderStatus.shipped };
    ordersService.shipOrder.mockResolvedValue(updated);

    await expect(
      controller.shipOrder({ id: 'merchant-1' }, 'order-1', dto),
    ).resolves.toEqual(updated);
    expect(ordersService.shipOrder).toHaveBeenCalledWith(
      'merchant-1',
      'order-1',
      dto,
    );
  });

  it('delegates confirmDelivery and restricts to buyer roles', async () => {
    const reflector = new Reflector();
    const descriptor = Object.getOwnPropertyDescriptor(
      OrdersController.prototype,
      'confirmDelivery',
    );
    const roles = reflector.get<string[]>(ROLES_KEY, descriptor?.value);
    expect(roles).toEqual(['REGULAR_USER', 'CONTENT_CREATOR']);

    const updated = { id: 'order-1', status: OrderStatus.completed };
    ordersService.confirmDelivery.mockResolvedValue(updated);

    await expect(
      controller.confirmDelivery({ id: 'buyer-1' }, 'order-1'),
    ).resolves.toEqual(updated);
    expect(ordersService.confirmDelivery).toHaveBeenCalledWith(
      'buyer-1',
      'order-1',
    );
  });

  it('delegates disputeOrder and restricts to buyer roles', async () => {
    const reflector = new Reflector();
    const descriptor = Object.getOwnPropertyDescriptor(
      OrdersController.prototype,
      'disputeOrder',
    );
    const roles = reflector.get<string[]>(ROLES_KEY, descriptor?.value);
    expect(roles).toEqual(['REGULAR_USER', 'CONTENT_CREATOR']);

    const dto: DisputeOrderDto = {
      reason: 'Barang tidak sesuai deskripsi produk.',
    };
    const updated = { id: 'order-1', status: OrderStatus.disputed };
    ordersService.disputeOrder.mockResolvedValue(updated);

    await expect(
      controller.disputeOrder({ id: 'buyer-1' }, 'order-1', dto),
    ).resolves.toEqual(updated);
    expect(ordersService.disputeOrder).toHaveBeenCalledWith(
      'buyer-1',
      'order-1',
      dto,
    );
  });
});
