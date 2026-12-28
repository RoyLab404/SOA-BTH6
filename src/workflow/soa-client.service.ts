import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { CircuitBreaker, CircuitBreakerStatus } from './circuit-breaker';

export interface RemoteProduct {
  id: number;
  name: string;
  category: string;
  description: string;
  price: number;
  cost: number;
  quantity: number;
}

export interface RemoteOrderItem {
  id: number;
  order_id: number;
  product_id: number;
  product_name?: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
}

export interface RemoteOrder {
  id: number;
  customer_name: string;
  customer_email: string;
  status: string;
  total_amount: number;
  created_at: string;
  updated_at: string;
  items: RemoteOrderItem[];
}

export interface ServiceCallResult<T> {
  data: T;
  status: number;
  durationMs: number;
  url: string;
}

export interface ServiceHealthInfo {
  key: string;
  name: string;
  port: number;
  url: string;
  swaggerUrl: string;
  online: boolean;
  responseTimeMs?: number;
  error?: string;
  circuitBreaker: CircuitBreakerStatus;
}

@Injectable()
export class SoaClientService {
  readonly authUrl: string;
  readonly productUrl: string;
  readonly orderUrl: string;
  readonly reportUrl: string;

  private readonly breakers: Record<'auth' | 'product' | 'order' | 'report', CircuitBreaker>;

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {
    this.authUrl = this.config.get<string>('AUTH_URL') || 'http://localhost:3000';
    this.productUrl = this.config.get<string>('PRODUCT_URL') || 'http://localhost:3001';
    this.orderUrl = this.config.get<string>('ORDER_URL') || 'http://localhost:3002';
    this.reportUrl = this.config.get<string>('REPORT_URL') || 'http://localhost:3003';

    this.breakers = {
      auth: new CircuitBreaker('auth-service'),
      product: new CircuitBreaker('product-service'),
      order: new CircuitBreaker('order-service'),
      report: new CircuitBreaker('report-service'),
    };
  }

  private translateError(serviceName: string, err: any): never {
    if (err instanceof HttpException) {
      throw err;
    }
    const status = err?.response?.status;
    const message =
      err?.response?.data?.message ||
      err?.message ||
      `Lỗi khi gọi dịch vụ ${serviceName}`;

    if (status === 400) throw new BadRequestException(message);
    if (status === 401) throw new UnauthorizedException(message);
    if (status === 404) throw new NotFoundException(message);
    if (status === 409) throw new ConflictException(message);
    throw new ServiceUnavailableException(
      `Không thể kết nối đến ${serviceName}: ${message}`,
    );
  }

  private async request<T>(
    key: 'auth' | 'product' | 'order' | 'report',
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    authHeader?: string,
    body?: any,
  ): Promise<ServiceCallResult<T>> {
    const start = Date.now();
    try {
      const response = await this.breakers[key].execute(() =>
        firstValueFrom(
          this.http.request<T>({
            method,
            url,
            data: body,
            headers: authHeader ? { Authorization: authHeader } : undefined,
            timeout: 5000,
          }),
        ),
      );
      return {
        data: response.data,
        status: response.status,
        durationMs: Date.now() - start,
        url,
      };
    } catch (err) {
      this.translateError(`${key}-service`, err);
    }
  }

  // ===== HEALTH CHECK 4 DỊCH VỤ (3000 - 3003) =====
  async checkServicesHealth(): Promise<ServiceHealthInfo[]> {
    const targets: Array<{
      key: 'auth' | 'product' | 'order' | 'report';
      name: string;
      port: number;
      baseUrl: string;
    }> = [
      { key: 'auth', name: 'Auth Service (Bài 2)', port: 3000, baseUrl: this.authUrl },
      { key: 'product', name: 'Product Service (Bài 3)', port: 3001, baseUrl: this.productUrl },
      { key: 'order', name: 'Order Service (Bài 4)', port: 3002, baseUrl: this.orderUrl },
      { key: 'report', name: 'Report Service (Bài 5)', port: 3003, baseUrl: this.reportUrl },
    ];

    return Promise.all(
      targets.map(async (t) => {
        const healthUrl = `${t.baseUrl}/health`;
        const start = Date.now();
        try {
          await firstValueFrom(this.http.get(healthUrl, { timeout: 3000 }));
          return {
            key: t.key,
            name: t.name,
            port: t.port,
            url: t.baseUrl,
            swaggerUrl: `${t.baseUrl}/api-docs`,
            online: true,
            responseTimeMs: Date.now() - start,
            circuitBreaker: this.breakers[t.key].getStatus(),
          };
        } catch (err: any) {
          return {
            key: t.key,
            name: t.name,
            port: t.port,
            url: t.baseUrl,
            swaggerUrl: `${t.baseUrl}/api-docs`,
            online: false,
            error: err?.message || 'Service unreachable',
            circuitBreaker: this.breakers[t.key].getStatus(),
          };
        }
      }),
    );
  }

  // ===== AUTH SERVICE (3000) =====
  login(userName: string, password: string) {
    return this.request<any>('auth', 'POST', `${this.authUrl}/login`, undefined, {
      userName,
      password,
    });
  }

  register(userName: string, password: string, fullName?: string) {
    return this.request<any>('auth', 'POST', `${this.authUrl}/register`, undefined, {
      userName,
      password,
      fullName,
    });
  }

  verifyAuth(authHeader: string) {
    return this.request<any>('auth', 'GET', `${this.authUrl}/auth`, authHeader);
  }

  // ===== PRODUCT SERVICE (3001) =====
  getProducts(authHeader: string, search?: string, category?: string) {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (category) params.set('category', category);
    const qs = params.toString();
    const url = qs ? `${this.productUrl}/products?${qs}` : `${this.productUrl}/products`;
    return this.request<RemoteProduct[]>('product', 'GET', url, authHeader);
  }

  getProduct(id: number, authHeader: string) {
    return this.request<RemoteProduct>('product', 'GET', `${this.productUrl}/products/${id}`, authHeader);
  }

  createProduct(payload: any, authHeader: string) {
    return this.request<RemoteProduct>('product', 'POST', `${this.productUrl}/products`, authHeader, payload);
  }

  updateProduct(id: number, payload: any, authHeader: string) {
    return this.request<RemoteProduct>('product', 'PUT', `${this.productUrl}/products/${id}`, authHeader, payload);
  }

  // ===== ORDER SERVICE (3002) =====
  getOrders(authHeader: string, status?: string) {
    const url = status
      ? `${this.orderUrl}/orders?status=${encodeURIComponent(status)}`
      : `${this.orderUrl}/orders`;
    return this.request<RemoteOrder[]>('order', 'GET', url, authHeader);
  }

  getOrder(id: number, authHeader: string) {
    return this.request<RemoteOrder>('order', 'GET', `${this.orderUrl}/orders/${id}`, authHeader);
  }

  createOrder(payload: { customer_name: string; customer_email: string }, authHeader: string) {
    return this.request<RemoteOrder>('order', 'POST', `${this.orderUrl}/orders`, authHeader, payload);
  }

  addOrderItems(payload: any, authHeader: string) {
    return this.request<any>('order', 'POST', `${this.orderUrl}/order_items`, authHeader, payload);
  }

  updateOrderStatus(id: number, status: string, authHeader: string) {
    return this.request<RemoteOrder>('order', 'PUT', `${this.orderUrl}/orders/${id}`, authHeader, {
      status,
    });
  }

  deleteOrder(id: number, authHeader: string) {
    return this.request<any>('order', 'DELETE', `${this.orderUrl}/orders/${id}`, authHeader);
  }

  // ===== REPORT SERVICE (3003) =====
  createOrderReport(payload: any, authHeader: string) {
    return this.request<any>('report', 'POST', `${this.reportUrl}/reports/orders`, authHeader, payload);
  }

  createProductReports(payload: any, authHeader: string) {
    return this.request<any>('report', 'POST', `${this.reportUrl}/reports/products`, authHeader, payload);
  }

  getOrderReports(authHeader: string) {
    return this.request<any>('report', 'GET', `${this.reportUrl}/reports/orders`, authHeader);
  }

  getOrderReport(id: number, authHeader: string) {
    return this.request<any>('report', 'GET', `${this.reportUrl}/reports/orders/${id}`, authHeader);
  }

  getProductReports(authHeader: string) {
    return this.request<any>('report', 'GET', `${this.reportUrl}/reports/products`, authHeader);
  }

  getProductReport(id: number, authHeader: string, byProductId = false) {
    const url = byProductId
      ? `${this.reportUrl}/reports/products/${id}?by=product_id`
      : `${this.reportUrl}/reports/products/${id}`;
    return this.request<any>('report', 'GET', url, authHeader);
  }
}
