import { ServiceUnavailableException } from '@nestjs/common';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerStatus {
  service: string;
  state: CircuitState;
  failureCount: number;
  failureThreshold: number;
  totalCalls: number;
  totalFailures: number;
  lastFailureTime: string | null;
}

/**
 * Mẫu thiết kế Ngắt mạch (Circuit Breaker) theo Bài giảng SOA - Mục 5.3.2.2 (Hình 5-6)
 */
export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failureCount = 0;
  private lastFailureTime: number | null = null;
  private totalCalls = 0;
  private totalFailures = 0;

  constructor(
    private readonly serviceName: string,
    private readonly failureThreshold = 3,
    private readonly resetTimeoutMs = 15000,
  ) {}

  getStatus(): CircuitBreakerStatus {
    if (
      this.state === 'OPEN' &&
      this.lastFailureTime !== null &&
      Date.now() - this.lastFailureTime >= this.resetTimeoutMs
    ) {
      this.state = 'HALF_OPEN';
    }

    return {
      service: this.serviceName,
      state: this.state,
      failureCount: this.failureCount,
      failureThreshold: this.failureThreshold,
      totalCalls: this.totalCalls,
      totalFailures: this.totalFailures,
      lastFailureTime: this.lastFailureTime
        ? new Date(this.lastFailureTime).toISOString()
        : null,
    };
  }

  async execute<T>(action: () => Promise<T>): Promise<T> {
    this.totalCalls += 1;

    if (this.state === 'OPEN') {
      const elapsed = this.lastFailureTime ? Date.now() - this.lastFailureTime : 0;
      if (elapsed < this.resetTimeoutMs) {
        throw new ServiceUnavailableException(
          `[Circuit Breaker OPEN] Dịch vụ ${this.serviceName} đang tạm ngắt mạch để bảo vệ hệ thống`,
        );
      }
      this.state = 'HALF_OPEN';
    }

    try {
      const result = await action();
      this.failureCount = 0;
      this.state = 'CLOSED';
      return result;
    } catch (error: any) {
      // Lỗi kết nối / timeout / 5xx mới tăng bộ đếm ngắt mạch; lỗi nghiệp vụ 4xx không ngắt mạch
      const status = error?.response?.status ?? error?.getStatus?.();
      if (!status || status >= 500) {
        this.failureCount += 1;
        this.totalFailures += 1;
        this.lastFailureTime = Date.now();
        if (this.failureCount >= this.failureThreshold) {
          this.state = 'OPEN';
        }
      }
      throw error;
    }
  }
}
