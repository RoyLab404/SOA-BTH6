import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';

const TOKEN = 'test-soa-bth6-jwt-token';

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

describe('WorkflowService E2E (TypeScript + JWT + workflow_db)', () => {
  let app: INestApplication;
  const mockServers: http.Server[] = [];

  const products = new Map<number, any>([
    [3, { id: 3, name: 'Chuột Logitech MX Master 3S', category: 'Phụ kiện', price: 1890000, cost: 1450000, quantity: 45 }],
    [4, { id: 4, name: 'Bàn phím Keychron K2 Pro', category: 'Bàn phím', price: 2150000, cost: 1650000, quantity: 30 }],
  ]);
  const orders = new Map<number, any>();
  const orderReports: any[] = [];
  const productReports: any[] = [];
  let nextOrderId = 1;
  let nextOrderReportId = 1;
  let nextProductReportId = 1;

  beforeAll(async () => {
    const dbFile = path.join(process.cwd(), 'data', 'workflow_db.sqlite');
    if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);

    // Mock 4 dịch vụ SOA (3000-3003) viết thuần TypeScript để kiểm thử E2E độc lập
    const authSrv = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/health') {
        res.writeHead(200);
        return res.end(JSON.stringify({ status: 'UP' }));
      }
      if (req.url === '/login' && req.method === 'POST') {
        res.writeHead(200);
        return res.end(JSON.stringify({ access_token: TOKEN }));
      }
      if (req.url === '/auth' && req.headers.authorization === `Bearer ${TOKEN}`) {
        res.writeHead(200);
        return res.end(JSON.stringify({ valid: true, payload: { sub: 1, userName: 'khang' } }));
      }
      res.writeHead(401);
      return res.end(JSON.stringify({ message: 'Unauthorized' }));
    });

    const prodSrv = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/health') {
        res.writeHead(200);
        return res.end(JSON.stringify({ status: 'UP' }));
      }
      if (req.url?.startsWith('/products') && req.method === 'GET') {
        const m = req.url.match(/^\/products\/(\d+)$/);
        if (m) {
          const p = products.get(Number(m[1]));
          res.writeHead(p ? 200 : 404);
          return res.end(JSON.stringify(p || { message: 'Not found' }));
        }
        res.writeHead(200);
        return res.end(JSON.stringify(Array.from(products.values())));
      }
      const mPut = req.url?.match(/^\/products\/(\d+)$/);
      if (mPut && req.method === 'PUT') {
        const p = products.get(Number(mPut[1]));
        const body = await readBody(req);
        if (!p) {
          res.writeHead(404);
          return res.end(JSON.stringify({ message: 'Not found' }));
        }
        Object.assign(p, body);
        res.writeHead(200);
        return res.end(JSON.stringify(p));
      }
      res.writeHead(404);
      return res.end(JSON.stringify({ message: 'Not found' }));
    });

    const ordSrv = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/health') {
        res.writeHead(200);
        return res.end(JSON.stringify({ status: 'UP' }));
      }
      if (req.url === '/orders' && req.method === 'POST') {
        const body = await readBody(req);
        const ord = {
          id: nextOrderId++,
          customer_name: body.customer_name,
          customer_email: body.customer_email,
          status: 'pending',
          total_amount: 0,
          items: [],
        };
        orders.set(ord.id, ord);
        res.writeHead(201);
        return res.end(JSON.stringify(ord));
      }
      if (req.url === '/order_items' && req.method === 'POST') {
        const body = await readBody(req);
        const ord = orders.get(Number(body.order_id));
        const items = Array.isArray(body.items) ? body.items : [body];
        for (const item of items) {
          ord.items.push({ ...item, subtotal: item.quantity * item.unit_price });
        }
        ord.total_amount = ord.items.reduce((s: number, i: any) => s + i.subtotal, 0);
        res.writeHead(201);
        return res.end(JSON.stringify({ order: ord }));
      }
      if (req.url?.startsWith('/orders') && req.method === 'GET') {
        const m = req.url.match(/^\/orders\/(\d+)$/);
        if (m) {
          const ord = orders.get(Number(m[1]));
          res.writeHead(ord ? 200 : 404);
          return res.end(JSON.stringify(ord || { message: 'Not found' }));
        }
        res.writeHead(200);
        return res.end(JSON.stringify(Array.from(orders.values())));
      }
      const mOrd = req.url?.match(/^\/orders\/(\d+)$/);
      if (mOrd && req.method === 'PUT') {
        const ord = orders.get(Number(mOrd[1]));
        const body = await readBody(req);
        ord.status = body.status;
        res.writeHead(200);
        return res.end(JSON.stringify(ord));
      }
      res.writeHead(404);
      return res.end(JSON.stringify({ message: 'Not found' }));
    });

    const repSrv = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/health') {
        res.writeHead(200);
        return res.end(JSON.stringify({ status: 'UP' }));
      }
      if (req.url === '/reports/orders' && req.method === 'POST') {
        const body = await readBody(req);
        const items = body.items || [];
        const totalRevenue = items.reduce((s: number, i: any) => s + i.revenue * i.total_sold, 0);
        const totalCost = items.reduce((s: number, i: any) => s + i.cost * i.total_sold, 0);
        const rec = {
          id: nextOrderReportId++,
          order_id: body.order_id,
          total_items: items.reduce((s: number, i: any) => s + i.total_sold, 0),
          total_revenue: totalRevenue,
          total_cost: totalCost,
          total_profit: totalRevenue - totalCost,
        };
        orderReports.push(rec);
        res.writeHead(201);
        return res.end(JSON.stringify(rec));
      }
      if (req.url === '/reports/products' && req.method === 'POST') {
        const body = await readBody(req);
        const created = (body.items || []).map((i: any) => ({
          id: nextProductReportId++,
          order_id: body.order_id,
          product_id: i.product_id,
          total_sold: i.total_sold,
          total_revenue: i.revenue * i.total_sold,
          total_cost: i.cost * i.total_sold,
          profit: (i.revenue - i.cost) * i.total_sold,
        }));
        productReports.push(...created);
        res.writeHead(201);
        return res.end(JSON.stringify({ message: 'ok', data: created }));
      }
      if (req.url === '/reports/orders' && req.method === 'GET') {
        res.writeHead(200);
        return res.end(
          JSON.stringify({
            summary: {
              total_orders: orderReports.length,
              total_items: orderReports.reduce((s, r) => s + r.total_items, 0),
              total_revenue: orderReports.reduce((s, r) => s + r.total_revenue, 0),
              total_cost: orderReports.reduce((s, r) => s + r.total_cost, 0),
              total_profit: orderReports.reduce((s, r) => s + r.total_profit, 0),
            },
            data: orderReports,
          }),
        );
      }
      if (req.url === '/reports/products' && req.method === 'GET') {
        res.writeHead(200);
        return res.end(JSON.stringify({ by_product: productReports, data: productReports }));
      }
      res.writeHead(404);
      return res.end(JSON.stringify({ message: 'Not found' }));
    });

    await Promise.all([
      new Promise<void>((r) => authSrv.listen(3000, r)),
      new Promise<void>((r) => prodSrv.listen(3001, r)),
      new Promise<void>((r) => ordSrv.listen(3002, r)),
      new Promise<void>((r) => repSrv.listen(3003, r)),
    ]);
    mockServers.push(authSrv, prodSrv, ordSrv, repSrv);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    for (const srv of mockServers) srv.close();
    const dbFile = path.join(process.cwd(), 'data', 'workflow_db.sqlite');
    if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
  });

  it('GET /api/health trả trạng thái 4 dịch vụ ONLINE', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.services).toHaveLength(4);
  });

  it('Chặn truy cập /workflow/products không có JWT token (HTTP 401)', async () => {
    await request(app.getHttpServer()).get('/workflow/products').expect(401);
  });

  it('Chạy trọn vẹn quy trình BTH6 (Đăng nhập -> Đặt hàng -> Hoàn tất -> Báo cáo -> Lịch sử workflow_db)', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ userName: 'khang', password: '123456' })
      .expect(201);
    const bearer = `Bearer ${loginRes.body.access_token}`;

    const fullRes = await request(app.getHttpServer())
      .post('/workflow/purchase')
      .set('Authorization', bearer)
      .send({
        customer_name: 'Huỳnh Ngọc Khang',
        customer_email: 'huynhkhang@student.edu.vn',
        items: [
          { product_id: 3, quantity: 2 },
          { product_id: 4, quantity: 1 },
        ],
      })
      .expect(201);

    expect(fullRes.body.order.status).toBe('completed');
    expect(fullRes.body.orderReport.total_revenue).toBe(5930000);
    expect(fullRes.body.orderReport.total_profit).toBe(1380000);
    expect(products.get(3).quantity).toBe(43);

    const historyRes = await request(app.getHttpServer())
      .get('/workflow/history')
      .set('Authorization', bearer)
      .expect(200);
    expect(historyRes.body.length).toBe(1);
    expect(historyRes.body[0].status).toBe('reported');
  });
});
