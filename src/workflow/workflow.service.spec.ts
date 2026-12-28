import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CircuitBreaker } from './circuit-breaker';
import { WorkflowService } from './workflow.service';

describe('WorkflowService & CircuitBreaker', () => {
  it('CircuitBreaker chuyển trạng thái CLOSED -> OPEN sau 3 lỗi liên tiếp', async () => {
    const cb = new CircuitBreaker('test-service', 3, 10000);
    expect(cb.getStatus().state).toBe('CLOSED');

    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(() => Promise.reject(new Error('ECONNREFUSED')))).rejects.toThrow();
    }

    expect(cb.getStatus().state).toBe('OPEN');
    await expect(cb.execute(() => Promise.resolve('ok'))).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('Tạo đơn hàng thành công, trừ tồn kho và lưu vào workflow_db', async () => {
    const savedRecords: any[] = [];
    const mockRepo: any = {
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => {
        const rec = { id: 1, ...x };
        savedRecords.push(rec);
        return rec;
      }),
      findOneBy: jest.fn(),
      find: jest.fn(),
    };

    const mockSoa: any = {
      getProduct: jest.fn(async () => ({
        status: 200,
        durationMs: 5,
        url: 'http://localhost:3001/products/3',
        data: { id: 3, name: 'Chuột Logitech', price: 1890000, cost: 1450000, quantity: 10 },
      })),
      createOrder: jest.fn(async () => ({
        status: 201,
        durationMs: 6,
        url: 'http://localhost:3002/orders',
        data: { id: 101, customer_name: 'Khang', customer_email: 'k@a.vn', status: 'pending', total_amount: 0, items: [] },
      })),
      addOrderItems: jest.fn(async () => ({
        status: 201,
        durationMs: 7,
        url: 'http://localhost:3002/order_items',
        data: { order: { id: 101, status: 'pending', total_amount: 3780000, items: [{ product_id: 3, quantity: 2, unit_price: 1890000 }] } },
      })),
      updateProduct: jest.fn(async () => ({
        status: 200,
        durationMs: 4,
        url: 'http://localhost:3001/products/3',
        data: { id: 3, name: 'Chuột Logitech', quantity: 8 },
      })),
    };

    const service = new WorkflowService(mockRepo, mockSoa, new ConfigService());
    const result = await service.createOrderWorkflow(
      {
        customer_name: 'Huỳnh Ngọc Khang',
        customer_email: 'khang@student.edu.vn',
        items: [{ product_id: 3, quantity: 2 }],
      },
      'Bearer test-token',
    );

    expect(result.order.id).toBe(101);
    expect(result.steps.length).toBe(4);
    expect(mockSoa.updateProduct).toHaveBeenCalledWith(3, { quantity: 8 }, 'Bearer test-token');
    expect(savedRecords.length).toBe(1);
    expect(savedRecords[0].status).toBe('created');
  });

  it('Từ chối đơn hàng nếu vượt quá số lượng tồn kho', async () => {
    const mockRepo: any = { create: jest.fn(), save: jest.fn() };
    const mockSoa: any = {
      getProduct: jest.fn(async () => ({
        status: 200,
        durationMs: 3,
        url: 'http://localhost:3001/products/1',
        data: { id: 1, name: 'Laptop Dell', price: 28500000, cost: 24000000, quantity: 2 },
      })),
    };

    const service = new WorkflowService(mockRepo, mockSoa, new ConfigService());
    await expect(
      service.createOrderWorkflow(
        {
          customer_name: 'Khang',
          customer_email: 'khang@student.edu.vn',
          items: [{ product_id: 1, quantity: 5 }],
        },
        'Bearer test-token',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('Hoàn tồn kho tự động khi hủy đơn hàng từ pending sang cancelled', async () => {
    const mockRepo: any = {
      findOneBy: jest.fn(async () => ({ id: 1, orderId: 101, status: 'created', stepsLog: [] })),
      save: jest.fn(async (x) => x),
    };
    const mockSoa: any = {
      getOrder: jest.fn(async () => ({
        status: 200,
        durationMs: 4,
        url: 'http://localhost:3002/orders/101',
        data: { id: 101, status: 'pending', items: [{ product_id: 3, quantity: 2 }] },
      })),
      updateOrderStatus: jest.fn(async () => ({
        status: 200,
        durationMs: 4,
        url: 'http://localhost:3002/orders/101',
        data: { id: 101, status: 'cancelled', items: [{ product_id: 3, quantity: 2 }] },
      })),
      getProduct: jest.fn(async () => ({
        status: 200,
        durationMs: 3,
        url: 'http://localhost:3001/products/3',
        data: { id: 3, name: 'Chuột Logitech', quantity: 8 },
      })),
      updateProduct: jest.fn(async () => ({
        status: 200,
        durationMs: 4,
        url: 'http://localhost:3001/products/3',
        data: { id: 3, name: 'Chuột Logitech', quantity: 10 },
      })),
    };

    const service = new WorkflowService(mockRepo, mockSoa, new ConfigService());
    const result = await service.updateOrderStatusWorkflow(
      101,
      { status: 'cancelled' },
      'Bearer test-token',
    );

    expect(result.order.status).toBe('cancelled');
    expect(mockSoa.updateProduct).toHaveBeenCalledWith(3, { quantity: 10 }, 'Bearer test-token');
  });
});
