import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { WorkflowExecution, WorkflowStepLog } from './workflow-execution.entity';
import { RemoteOrder, RemoteProduct, SoaClientService } from './soa-client.service';
import {
  AddWorkflowOrderItemDto,
  AuthCredentialsDto,
  CreateProductProxyDto,
  CreateWorkflowOrderDto,
  UpdateWorkflowOrderStatusDto,
  WorkflowOrderItemDto,
} from './dto/workflow.dto';

const round2 = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class WorkflowService {
  private readonly defaultCostRate: number;

  constructor(
    @InjectRepository(WorkflowExecution)
    private readonly executions: Repository<WorkflowExecution>,
    private readonly soa: SoaClientService,
    private readonly config: ConfigService,
  ) {
    this.defaultCostRate = Number(this.config.get<string>('COST_RATE') || '0.75');
  }

  // ===== HEALTH & AUTH PROXY =====
  async getHealth() {
    const services = await this.soa.checkServicesHealth();
    return {
      service: 'workflow-service',
      port: Number(process.env.PORT || 3004),
      status: services.every((s) => s.online) ? 'healthy' : 'degraded',
      checkedAt: new Date().toISOString(),
      services,
    };
  }

  private toBase64Password(password: string, isBase64?: boolean): string {
    return isBase64 ? password : Buffer.from(password, 'utf-8').toString('base64');
  }

  async login(dto: AuthCredentialsDto) {
    const encoded = this.toBase64Password(dto.password, dto.isBase64);
    const res = await this.soa.login(dto.userName, encoded);
    return {
      ...res.data,
      userName: dto.userName,
      encodedPasswordUsed: encoded,
    };
  }

  async register(dto: AuthCredentialsDto) {
    const encoded = this.toBase64Password(dto.password, dto.isBase64);
    const res = await this.soa.register(dto.userName, encoded, dto.fullName);
    return res.data;
  }

  async verifyToken(authHeader: string) {
    const res = await this.soa.verifyAuth(authHeader);
    return res.data;
  }

  // ===== BƯỚC 1: CHỌN SẢN PHẨM =====
  async listProducts(authHeader: string, search?: string, category?: string) {
    const res = await this.soa.getProducts(authHeader, search, category);
    return res.data.map((p) => ({
      ...p,
      stockStatus:
        p.quantity <= 0 ? 'out_of_stock' : p.quantity <= 5 ? 'low_stock' : 'in_stock',
    }));
  }

  async getProduct(id: number, authHeader: string) {
    const res = await this.soa.getProduct(id, authHeader);
    return res.data;
  }

  async createProduct(dto: CreateProductProxyDto, authHeader: string) {
    const res = await this.soa.createProduct(dto, authHeader);
    return res.data;
  }

  async updateProduct(id: number, dto: CreateProductProxyDto, authHeader: string) {
    const res = await this.soa.updateProduct(id, dto, authHeader);
    return res.data;
  }

  private mergeItems(items: WorkflowOrderItemDto[]): WorkflowOrderItemDto[] {
    const map = new Map<number, number>();
    for (const item of items) {
      map.set(item.product_id, (map.get(item.product_id) ?? 0) + item.quantity);
    }
    return Array.from(map.entries()).map(([product_id, quantity]) => ({
      product_id,
      quantity,
    }));
  }

  // ===== BƯỚC 2: TẠO ĐƠN HÀNG + THÊM ORDER_ITEMS + TRỪ TỒN KHO (CÓ BỒI THƯỜNG SAGA) =====
  private async executeOrderCreation(
    dto: CreateWorkflowOrderDto,
    authHeader: string,
    steps: WorkflowStepLog[],
  ): Promise<{ order: RemoteOrder; updatedProducts: RemoteProduct[] }> {
    const mergedItems = this.mergeItems(dto.items);

    // 1. Kiểm tra tồn kho từ Product Service (3001)
    const verifiedItems: Array<{ product: RemoteProduct; quantity: number }> = [];
    for (const item of mergedItems) {
      const prodRes = await this.soa.getProduct(item.product_id, authHeader);
      steps.push({
        step: `Kiểm tra tồn kho sản phẩm #${item.product_id}`,
        service: 'product-service:3001',
        method: 'GET',
        url: prodRes.url,
        status: prodRes.status,
        durationMs: prodRes.durationMs,
        summary: `${prodRes.data.name} (tồn: ${prodRes.data.quantity}, đặt: ${item.quantity})`,
      });

      if (prodRes.data.quantity < item.quantity) {
        throw new BadRequestException(
          `Sản phẩm "${prodRes.data.name}" chỉ còn ${prodRes.data.quantity} sản phẩm trong kho (yêu cầu ${item.quantity})`,
        );
      }

      verifiedItems.push({ product: prodRes.data, quantity: item.quantity });
    }

    // 2. Tạo đơn hàng mới qua POST :3002/orders
    const orderRes = await this.soa.createOrder(
      { customer_name: dto.customer_name, customer_email: dto.customer_email },
      authHeader,
    );
    const createdOrder = orderRes.data;
    steps.push({
      step: 'Tạo đơn hàng mới',
      service: 'order-service:3002',
      method: 'POST',
      url: orderRes.url,
      status: orderRes.status,
      durationMs: orderRes.durationMs,
      summary: `Đơn hàng #${createdOrder.id} (${createdOrder.status})`,
    });

    // 3. Thêm danh sách sản phẩm vào đơn qua POST :3002/order_items
    let orderWithItems: RemoteOrder = createdOrder;
    try {
      const itemsRes = await this.soa.addOrderItems(
        {
          order_id: createdOrder.id,
          items: verifiedItems.map(({ product, quantity }) => ({
            product_id: product.id,
            product_name: product.name,
            quantity,
            unit_price: product.price,
          })),
        },
        authHeader,
      );
      orderWithItems = itemsRes.data.order || createdOrder;
      steps.push({
        step: 'Thêm danh sách sản phẩm vào đơn hàng',
        service: 'order-service:3002',
        method: 'POST',
        url: itemsRes.url,
        status: itemsRes.status,
        durationMs: itemsRes.durationMs,
        summary: `${verifiedItems.length} mặt hàng — Tổng tiền: ${Number(orderWithItems.total_amount).toLocaleString('vi-VN')}đ`,
      });
    } catch (err) {
      // Bồi thường (Compensation): xóa đơn hàng rỗng vừa tạo
      await this.soa.deleteOrder(createdOrder.id, authHeader).catch(() => undefined);
      throw err;
    }

    // 4. Cập nhật trừ số lượng tồn kho từng sản phẩm qua PUT :3001/products/:id
    const updatedProducts: RemoteProduct[] = [];
    const rollbackList: Array<{ id: number; previousQty: number }> = [];
    try {
      for (const { product, quantity } of verifiedItems) {
        const nextQty = product.quantity - quantity;
        const updRes = await this.soa.updateProduct(
          product.id,
          { quantity: nextQty },
          authHeader,
        );
        rollbackList.push({ id: product.id, previousQty: product.quantity });
        updatedProducts.push(updRes.data);
        steps.push({
          step: `Trừ tồn kho sản phẩm #${product.id}`,
          service: 'product-service:3001',
          method: 'PUT',
          url: updRes.url,
          status: updRes.status,
          durationMs: updRes.durationMs,
          summary: `${product.name}: ${product.quantity} → ${nextQty}`,
        });
      }
    } catch (err) {
      // Saga Compensation (LRT - Mục 4.3.2.1): hoàn kho các sản phẩm đã trừ và xóa đơn hàng
      for (const rb of rollbackList) {
        await this.soa
          .updateProduct(rb.id, { quantity: rb.previousQty }, authHeader)
          .catch(() => undefined);
      }
      await this.soa.deleteOrder(createdOrder.id, authHeader).catch(() => undefined);
      throw err;
    }

    return { order: orderWithItems, updatedProducts };
  }

  async createOrderWorkflow(dto: CreateWorkflowOrderDto, authHeader: string) {
    const steps: WorkflowStepLog[] = [];
    const { order, updatedProducts } = await this.executeOrderCreation(dto, authHeader, steps);

    // Lưu nhật ký quy trình vào cơ sở dữ liệu riêng workflow_db
    const execution = this.executions.create({
      orderId: order.id,
      orderReportId: null,
      customerName: dto.customer_name,
      customerEmail: dto.customer_email,
      totalAmount: Number(order.total_amount),
      paymentMethod: dto.payment_method || 'Chuyển khoản ngân hàng (VNPay)',
      shippingProvider: dto.shipping_provider || 'Giao Hàng Nhanh (GHN)',
      shippingAddress: dto.shipping_address || '170 An Dương Vương, TP. Quy Nhơn',
      status: 'created',
      stepsLog: steps,
    });
    const savedExecution = await this.executions.save(execution);

    return {
      message: `Tạo đơn hàng #${order.id} và cập nhật tồn kho thành công`,
      workflowExecutionId: savedExecution.id,
      order,
      updatedProducts,
      steps,
    };
  }

  // Bổ sung sản phẩm vào đơn hàng đang ở trạng thái pending
  async addOrderItemWorkflow(
    orderId: number,
    dto: AddWorkflowOrderItemDto,
    authHeader: string,
  ) {
    const steps: WorkflowStepLog[] = [];
    const orderRes = await this.soa.getOrder(orderId, authHeader);
    if (orderRes.data.status !== 'pending') {
      throw new BadRequestException(
        `Chỉ có thể thêm sản phẩm vào đơn đang ở trạng thái pending (hiện tại: ${orderRes.data.status})`,
      );
    }

    const prodRes = await this.soa.getProduct(dto.product_id, authHeader);
    if (prodRes.data.quantity < dto.quantity) {
      throw new BadRequestException(
        `Sản phẩm "${prodRes.data.name}" chỉ còn ${prodRes.data.quantity} sản phẩm trong kho`,
      );
    }

    const addRes = await this.soa.addOrderItems(
      {
        order_id: orderId,
        product_id: prodRes.data.id,
        product_name: prodRes.data.name,
        quantity: dto.quantity,
        unit_price: prodRes.data.price,
      },
      authHeader,
    );
    steps.push({
      step: `Thêm SP #${prodRes.data.id} vào đơn #${orderId}`,
      service: 'order-service:3002',
      method: 'POST',
      url: addRes.url,
      status: addRes.status,
      durationMs: addRes.durationMs,
    });

    const nextQty = prodRes.data.quantity - dto.quantity;
    const updRes = await this.soa.updateProduct(prodRes.data.id, { quantity: nextQty }, authHeader);
    steps.push({
      step: `Cập nhật tồn kho SP #${prodRes.data.id}`,
      service: 'product-service:3001',
      method: 'PUT',
      url: updRes.url,
      status: updRes.status,
      durationMs: updRes.durationMs,
      summary: `${prodRes.data.quantity} → ${nextQty}`,
    });

    const updatedOrder = addRes.data.order || (await this.soa.getOrder(orderId, authHeader)).data;
    const existingExec = await this.executions.findOneBy({ orderId });
    if (existingExec) {
      existingExec.totalAmount = Number(updatedOrder.total_amount);
      existingExec.stepsLog = [...(existingExec.stepsLog || []), ...steps];
      await this.executions.save(existingExec);
    }

    return {
      message: `Đã bổ sung sản phẩm "${prodRes.data.name}" vào đơn #${orderId}`,
      order: updatedOrder,
      steps,
    };
  }

  async listOrders(authHeader: string, status?: string) {
    const res = await this.soa.getOrders(authHeader, status);
    return res.data;
  }

  async getOrder(id: number, authHeader: string) {
    const res = await this.soa.getOrder(id, authHeader);
    return res.data;
  }

  // ===== BƯỚC 3: CẬP NHẬT TRẠNG THÁI THANH TOÁN & VẬN CHUYỂN =====
  async updateOrderStatusWorkflow(
    orderId: number,
    dto: UpdateWorkflowOrderStatusDto,
    authHeader: string,
  ) {
    const steps: WorkflowStepLog[] = [];
    const currentOrderRes = await this.soa.getOrder(orderId, authHeader);
    const currentOrder = currentOrderRes.data;

    const updOrderRes = await this.soa.updateOrderStatus(orderId, dto.status, authHeader);
    steps.push({
      step: `Cập nhật trạng thái đơn hàng #${orderId} (${currentOrder.status} → ${dto.status})`,
      service: 'order-service:3002',
      method: 'PUT',
      url: updOrderRes.url,
      status: updOrderRes.status,
      durationMs: updOrderRes.durationMs,
      summary: `status = "${dto.status}"`,
    });

    // Nếu hủy đơn từ pending -> cancelled, tự động hoàn trả số lượng tồn kho về Product Service
    if (currentOrder.status === 'pending' && dto.status === 'cancelled') {
      for (const item of currentOrder.items || []) {
        const prodRes = await this.soa.getProduct(item.product_id, authHeader);
        const restoredQty = prodRes.data.quantity + item.quantity;
        const restoreRes = await this.soa.updateProduct(
          item.product_id,
          { quantity: restoredQty },
          authHeader,
        );
        steps.push({
          step: `Hoàn tồn kho SP #${item.product_id} do hủy đơn`,
          service: 'product-service:3001',
          method: 'PUT',
          url: restoreRes.url,
          status: restoreRes.status,
          durationMs: restoreRes.durationMs,
          summary: `${prodRes.data.quantity} → ${restoredQty}`,
        });
      }
    }

    const existingExec = await this.executions.findOneBy({ orderId });
    if (existingExec) {
      existingExec.status = dto.status;
      if (dto.payment_method) existingExec.paymentMethod = dto.payment_method;
      if (dto.shipping_provider) existingExec.shippingProvider = dto.shipping_provider;
      existingExec.stepsLog = [...(existingExec.stepsLog || []), ...steps];
      await this.executions.save(existingExec);
    }

    return {
      message: `Cập nhật trạng thái đơn hàng #${orderId} thành "${dto.status}"`,
      order: updOrderRes.data,
      steps,
    };
  }

  // ===== BƯỚC 4: TẠO BÁO CÁO ĐƠN HÀNG & BÁO CÁO SẢN PHẨM =====
  async createReportsWorkflow(orderId: number, authHeader: string) {
    const steps: WorkflowStepLog[] = [];
    const orderRes = await this.soa.getOrder(orderId, authHeader);
    const order = orderRes.data;

    if (order.status !== 'completed') {
      throw new BadRequestException(
        `Đơn hàng #${orderId} phải ở trạng thái "completed" trước khi tạo báo cáo (hiện tại: "${order.status}")`,
      );
    }
    if (!order.items || order.items.length === 0) {
      throw new BadRequestException(`Đơn hàng #${orderId} không có sản phẩm nào để tạo báo cáo`);
    }

    // Kiểm tra tránh tạo báo cáo trùng cho cùng một đơn hàng
    const existingExec = await this.executions.findOneBy({ orderId });
    if (existingExec?.orderReportId) {
      throw new ConflictException(
        `Đơn hàng #${orderId} đã được lập báo cáo trước đó (order_report_id = ${existingExec.orderReportId})`,
      );
    }

    // Tra cứu giá gốc (cost) từng sản phẩm từ Product Service (3001)
    const reportItems = [];
    for (const item of order.items) {
      let productData: RemoteProduct | null = null;
      try {
        const prodRes = await this.soa.getProduct(item.product_id, authHeader);
        productData = prodRes.data;
        steps.push({
          step: `Tra cứu giá gốc SP #${item.product_id}`,
          service: 'product-service:3001',
          method: 'GET',
          url: prodRes.url,
          status: prodRes.status,
          durationMs: prodRes.durationMs,
          summary: `${productData.name} — giá gốc: ${Number(productData.cost).toLocaleString('vi-VN')}đ`,
        });
      } catch {
        productData = null;
      }

      const unitCost = productData
        ? Number(productData.cost)
        : round2(Number(item.unit_price) * this.defaultCostRate);

      reportItems.push({
        product_id: item.product_id,
        product_name: item.product_name || productData?.name || `Sản phẩm #${item.product_id}`,
        total_sold: item.quantity,
        revenue: Number(item.unit_price),
        cost: unitCost,
      });
    }

    // 1. Tạo báo cáo đơn hàng qua POST :3003/reports/orders
    const orderReportRes = await this.soa.createOrderReport(
      {
        order_id: order.id,
        customer_name: order.customer_name,
        customer_email: order.customer_email,
        status: order.status,
        items: reportItems,
      },
      authHeader,
    );
    steps.push({
      step: `Tạo báo cáo cho đơn hàng #${order.id}`,
      service: 'report-service:3003',
      method: 'POST',
      url: orderReportRes.url,
      status: orderReportRes.status,
      durationMs: orderReportRes.durationMs,
      summary: `Doanh thu: ${Number(orderReportRes.data.total_revenue).toLocaleString('vi-VN')}đ | Lợi nhuận: ${Number(orderReportRes.data.total_profit).toLocaleString('vi-VN')}đ`,
    });

    // 2. Tạo báo cáo sản phẩm qua POST :3003/reports/products
    const productReportsRes = await this.soa.createProductReports(
      {
        order_id: order.id,
        items: reportItems,
      },
      authHeader,
    );
    steps.push({
      step: `Tạo báo cáo cho ${reportItems.length} sản phẩm`,
      service: 'report-service:3003',
      method: 'POST',
      url: productReportsRes.url,
      status: productReportsRes.status,
      durationMs: productReportsRes.durationMs,
      summary: productReportsRes.data.message,
    });

    // Cập nhật trạng thái trong workflow_db
    if (existingExec) {
      existingExec.orderReportId = orderReportRes.data.id;
      existingExec.status = 'reported';
      existingExec.stepsLog = [...(existingExec.stepsLog || []), ...steps];
      await this.executions.save(existingExec);
    } else {
      await this.executions.save(
        this.executions.create({
          orderId: order.id,
          orderReportId: orderReportRes.data.id,
          customerName: order.customer_name,
          customerEmail: order.customer_email,
          totalAmount: Number(order.total_amount),
          status: 'reported',
          stepsLog: steps,
        }),
      );
    }

    return {
      message: `Đã tạo báo cáo đơn hàng #${order.id} và báo cáo sản phẩm thành công`,
      orderReport: orderReportRes.data,
      productReports: productReportsRes.data,
      steps,
    };
  }

  // ===== QUY TRÌNH TRỌN GÓI 1-CLICK (BƯỚC 1 -> 2 -> 3 -> 4) =====
  async runFullPurchaseWorkflow(dto: CreateWorkflowOrderDto, authHeader: string) {
    const createResult = await this.createOrderWorkflow(dto, authHeader);
    const orderId = createResult.order.id;

    const statusResult = await this.updateOrderStatusWorkflow(
      orderId,
      {
        status: 'completed',
        payment_method: dto.payment_method,
        shipping_provider: dto.shipping_provider,
      },
      authHeader,
    );

    const reportResult = await this.createReportsWorkflow(orderId, authHeader);

    const allSteps = [
      ...createResult.steps,
      ...statusResult.steps,
      ...reportResult.steps,
    ];

    return {
      message: `Hoàn tất trọn gói quy trình mua hàng cho đơn #${orderId} (${allSteps.length} lời gọi dịch vụ SOA)`,
      workflowExecutionId: createResult.workflowExecutionId,
      order: statusResult.order,
      updatedProducts: createResult.updatedProducts,
      orderReport: reportResult.orderReport,
      productReports: reportResult.productReports,
      steps: allSteps,
    };
  }

  // ===== BƯỚC 5: THỐNG KÊ BÁN HÀNG =====
  async getOrderReports(authHeader: string) {
    const res = await this.soa.getOrderReports(authHeader);
    return res.data;
  }

  async getOrderReport(id: number, authHeader: string) {
    const res = await this.soa.getOrderReport(id, authHeader);
    return res.data;
  }

  async getProductReports(authHeader: string) {
    const res = await this.soa.getProductReports(authHeader);
    return res.data;
  }

  async getProductReport(id: number, authHeader: string, byProductId = false) {
    const res = await this.soa.getProductReport(id, authHeader, byProductId);
    return res.data;
  }

  async getSalesSummary(authHeader: string) {
    const [orderReportsRes, productReportsRes, productsRes, ordersRes] = await Promise.all([
      this.soa.getOrderReports(authHeader),
      this.soa.getProductReports(authHeader),
      this.soa.getProducts(authHeader),
      this.soa.getOrders(authHeader),
    ]);

    const orderSummary = orderReportsRes.data.summary || {};
    const productByGroup = productReportsRes.data.by_product || [];
    const products = productsRes.data || [];
    const orders = ordersRes.data || [];
    const reportedOrderIds = (orderReportsRes.data.data || []).map((r: any) => r.order_id);
    const reportedSet = new Set(reportedOrderIds);

    const totalRevenue = round2(Number(orderSummary.total_revenue || 0));
    const totalCost = round2(Number(orderSummary.total_cost || 0));
    const totalProfit = round2(Number(orderSummary.total_profit || 0));
    const totalInventoryUnits = products.reduce((sum, p) => sum + Number(p.quantity), 0);
    const inventoryValue = round2(
      products.reduce((sum, p) => sum + Number(p.price) * Number(p.quantity), 0),
    );

    return {
      overview: {
        totalOrders: orders.length,
        pendingOrders: orders.filter((o) => o.status === 'pending').length,
        completedOrders: orders.filter((o) => o.status === 'completed').length,
        cancelledOrders: orders.filter((o) => o.status === 'cancelled').length,
        reportedOrders: Number(orderSummary.total_orders || 0),
        unreportedCompletedOrders: orders.filter(
          (o) => o.status === 'completed' && !reportedSet.has(o.id),
        ).length,
        totalProducts: products.length,
        totalUnitsSold: Number(orderSummary.total_items || 0),
        totalInventoryUnits,
        inventoryValue,
        totalRevenue,
        totalCost,
        totalProfit,
        profitMarginPercent:
          totalRevenue > 0 ? round2((totalProfit / totalRevenue) * 100) : 0,
      },
      topProducts: productByGroup,
      reportedOrderIds,
    };
  }

  // ===== LỊCH SỬ THỰC THI QUY TRÌNH TỪ CSDL RIÊNG (workflow_db) =====
  getWorkflowHistory() {
    return this.executions.find({
      order: { id: 'DESC' },
      take: 50,
    });
  }

  async getWorkflowHistoryById(id: number) {
    const record = await this.executions.findOneBy({ id });
    if (!record) {
      throw new NotFoundException(`Không tìm thấy nhật ký quy trình #${id}`);
    }
    return record;
  }
}
