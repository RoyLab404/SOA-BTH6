import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { WorkflowService } from './workflow.service';
import {
  AddWorkflowOrderItemDto,
  CreateProductProxyDto,
  CreateWorkflowOrderDto,
  UpdateWorkflowOrderStatusDto,
} from './dto/workflow.dto';

@ApiBearerAuth('JWT-auth')
@Controller('workflow')
export class WorkflowController {
  constructor(private readonly service: WorkflowService) {}

  private authOf(req: Request): string {
    return req.headers['authorization'] || '';
  }

  // ===== BƯỚC 1: CHỌN SẢN PHẨM =====
  @ApiTags('1. Sản phẩm (Product Service :3001)')
  @Get('products')
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'category', required: false })
  @ApiOperation({ summary: 'Bước 1: Lấy danh sách sản phẩm (GET localhost:3001/products)' })
  listProducts(
    @Req() req: Request,
    @Query('search') search?: string,
    @Query('category') category?: string,
  ) {
    return this.service.listProducts(this.authOf(req), search, category);
  }

  @ApiTags('1. Sản phẩm (Product Service :3001)')
  @Get('products/:id')
  @ApiOperation({ summary: 'Xem chi tiết sản phẩm (GET localhost:3001/products/:id)' })
  getProduct(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.service.getProduct(id, this.authOf(req));
  }

  @ApiTags('1. Sản phẩm (Product Service :3001)')
  @Post('products')
  @ApiOperation({ summary: 'Thêm sản phẩm mới (POST localhost:3001/products)' })
  createProduct(@Body() dto: CreateProductProxyDto, @Req() req: Request) {
    return this.service.createProduct(dto, this.authOf(req));
  }

  @ApiTags('1. Sản phẩm (Product Service :3001)')
  @Put('products/:id')
  @ApiOperation({ summary: 'Cập nhật sản phẩm / tồn kho (PUT localhost:3001/products/:id)' })
  updateProduct(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateProductProxyDto,
    @Req() req: Request,
  ) {
    return this.service.updateProduct(id, dto, this.authOf(req));
  }

  // ===== BƯỚC 2: TẠO ĐƠN HÀNG & TRỪ KHO =====
  @ApiTags('2. Đơn hàng & Thanh toán (Order :3002 + Product :3001)')
  @Post('orders')
  @ApiOperation({
    summary: 'Bước 2: Tạo đơn hàng (POST /orders + POST /order_items + PUT /products/:id trừ kho)',
  })
  createOrder(@Body() dto: CreateWorkflowOrderDto, @Req() req: Request) {
    return this.service.createOrderWorkflow(dto, this.authOf(req));
  }

  @ApiTags('2. Đơn hàng & Thanh toán (Order :3002 + Product :3001)')
  @Post('orders/:id/items')
  @ApiOperation({
    summary: 'Bổ sung sản phẩm vào đơn pending (POST /order_items + PUT /products/:id trừ kho)',
  })
  addOrderItem(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AddWorkflowOrderItemDto,
    @Req() req: Request,
  ) {
    return this.service.addOrderItemWorkflow(id, dto, this.authOf(req));
  }

  @ApiTags('2. Đơn hàng & Thanh toán (Order :3002 + Product :3001)')
  @Get('orders')
  @ApiQuery({ name: 'status', required: false })
  @ApiOperation({ summary: 'Danh sách đơn hàng (GET localhost:3002/orders)' })
  listOrders(@Req() req: Request, @Query('status') status?: string) {
    return this.service.listOrders(this.authOf(req), status);
  }

  @ApiTags('2. Đơn hàng & Thanh toán (Order :3002 + Product :3001)')
  @Get('orders/:id')
  @ApiOperation({ summary: 'Chi tiết đơn hàng (GET localhost:3002/orders/:id)' })
  getOrder(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.service.getOrder(id, this.authOf(req));
  }

  // ===== BƯỚC 3: CẬP NHẬT TRẠNG THÁI ĐƠN HÀNG =====
  @ApiTags('2. Đơn hàng & Thanh toán (Order :3002 + Product :3001)')
  @Put('orders/:id/status')
  @ApiOperation({
    summary:
      'Bước 3: Cập nhật trạng thái thanh toán & vận chuyển (PUT /orders/:id, hoàn kho nếu cancelled)',
  })
  updateOrderStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateWorkflowOrderStatusDto,
    @Req() req: Request,
  ) {
    return this.service.updateOrderStatusWorkflow(id, dto, this.authOf(req));
  }

  // ===== BƯỚC 4: TẠO BÁO CÁO =====
  @ApiTags('3. Báo cáo & Thống kê (Report Service :3003)')
  @Post('orders/:id/reports')
  @ApiOperation({
    summary:
      'Bước 4: Tạo báo cáo đơn hàng & báo cáo sản phẩm (POST /reports/orders + POST /reports/products)',
  })
  createReports(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.service.createReportsWorkflow(id, this.authOf(req));
  }

  // ===== QUY TRÌNH TRỌN GÓI 1-CLICK =====
  @ApiTags('4. Quy trình trọn gói & Nhật ký (workflow_db)')
  @Post('purchase')
  @ApiOperation({
    summary:
      'Chạy trọn vẹn quy trình 4 bước: Kiểm tra SP → Tạo đơn & order_items → Trừ kho → Completed → Tạo báo cáo',
  })
  runFullPurchase(@Body() dto: CreateWorkflowOrderDto, @Req() req: Request) {
    return this.service.runFullPurchaseWorkflow(dto, this.authOf(req));
  }

  // ===== BƯỚC 5: THỐNG KÊ BÁN HÀNG =====
  @ApiTags('3. Báo cáo & Thống kê (Report Service :3003)')
  @Get('reports/summary')
  @ApiOperation({
    summary: 'Bước 5: Tổng hợp KPI doanh thu, chi phí, lợi nhuận, tồn kho và sản phẩm bán chạy',
  })
  getSalesSummary(@Req() req: Request) {
    return this.service.getSalesSummary(this.authOf(req));
  }

  @ApiTags('3. Báo cáo & Thống kê (Report Service :3003)')
  @Get('reports/orders')
  @ApiOperation({ summary: 'Bước 5: Danh sách báo cáo đơn hàng (GET localhost:3003/reports/orders)' })
  getOrderReports(@Req() req: Request) {
    return this.service.getOrderReports(this.authOf(req));
  }

  @ApiTags('3. Báo cáo & Thống kê (Report Service :3003)')
  @Get('reports/orders/:id')
  @ApiOperation({
    summary: 'Bước 5: Chi tiết báo cáo đơn hàng (GET localhost:3003/reports/orders/:id)',
  })
  getOrderReport(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.service.getOrderReport(id, this.authOf(req));
  }

  @ApiTags('3. Báo cáo & Thống kê (Report Service :3003)')
  @Get('reports/products')
  @ApiOperation({
    summary: 'Bước 5: Danh sách báo cáo sản phẩm (GET localhost:3003/reports/products)',
  })
  getProductReports(@Req() req: Request) {
    return this.service.getProductReports(this.authOf(req));
  }

  @ApiTags('3. Báo cáo & Thống kê (Report Service :3003)')
  @Get('reports/products/:id')
  @ApiQuery({ name: 'by', required: false })
  @ApiOperation({
    summary: 'Bước 5: Chi tiết báo cáo sản phẩm (GET localhost:3003/reports/products/:id)',
  })
  getProductReport(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Query('by') by?: string,
  ) {
    return this.service.getProductReport(id, this.authOf(req), by === 'product_id');
  }

  // ===== LỊCH SỬ THỰC THI QUY TRÌNH (workflow_db) =====
  @ApiTags('4. Quy trình trọn gói & Nhật ký (workflow_db)')
  @Get('history')
  @ApiOperation({ summary: 'Xem danh sách nhật ký quy trình đã lưu trong workflow_db' })
  getHistory() {
    return this.service.getWorkflowHistory();
  }

  @ApiTags('4. Quy trình trọn gói & Nhật ký (workflow_db)')
  @Get('history/:id')
  @ApiOperation({ summary: 'Xem chi tiết nhật ký bước gọi API của một phiên chạy quy trình' })
  getHistoryById(@Param('id', ParseIntPipe) id: number) {
    return this.service.getWorkflowHistoryById(id);
  }
}
