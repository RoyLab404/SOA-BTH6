import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class AuthCredentialsDto {
  @ApiProperty({ example: 'khang', description: 'Tên đăng nhập' })
  @IsString({ message: 'Tên đăng nhập phải là chuỗi' })
  @IsNotEmpty({ message: 'Tên đăng nhập không được để trống' })
  userName: string;

  @ApiProperty({ example: '123456', description: 'Mật khẩu (hỗ trợ cả plain text và Base64)' })
  @IsString({ message: 'Mật khẩu phải là chuỗi' })
  @IsNotEmpty({ message: 'Mật khẩu không được để trống' })
  password: string;

  @ApiPropertyOptional({ example: 'Huỳnh Ngọc Khang', description: 'Họ tên khi đăng ký' })
  @IsOptional()
  @IsString()
  fullName?: string;

  @ApiPropertyOptional({ example: false, description: 'Đánh dấu mật khẩu đã mã hóa Base64 sẵn' })
  @IsOptional()
  @IsBoolean()
  isBase64?: boolean;
}

export class CreateProductProxyDto {
  @ApiProperty({ example: 'Webcam Logitech C922 Pro' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Phụ kiện' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ example: 'Full HD 1080p 30fps' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 2490000 })
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({ example: 1950000 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cost?: number;

  @ApiProperty({ example: 18 })
  @IsInt()
  @Min(0)
  quantity: number;
}

export class WorkflowOrderItemDto {
  @ApiProperty({ example: 3, description: 'ID sản phẩm từ Product Service (3001)' })
  @IsInt({ message: 'product_id phải là số nguyên' })
  @Min(1, { message: 'product_id phải >= 1' })
  product_id: number;

  @ApiProperty({ example: 2, description: 'Số lượng khách hàng đặt mua' })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity phải >= 1' })
  quantity: number;
}

export class CreateWorkflowOrderDto {
  @ApiProperty({ example: 'Huỳnh Ngọc Khang' })
  @IsString({ message: 'Tên khách hàng phải là chuỗi' })
  @IsNotEmpty({ message: 'Tên khách hàng không được để trống' })
  customer_name: string;

  @ApiProperty({ example: 'huynhkhang@student.edu.vn' })
  @IsEmail({}, { message: 'Email khách hàng không hợp lệ' })
  customer_email: string;

  @ApiPropertyOptional({ example: 'Chuyển khoản ngân hàng (VNPay)' })
  @IsOptional()
  @IsString()
  payment_method?: string;

  @ApiPropertyOptional({ example: 'Giao Hàng Nhanh (GHN)' })
  @IsOptional()
  @IsString()
  shipping_provider?: string;

  @ApiPropertyOptional({ example: '170 An Dương Vương, TP. Quy Nhơn' })
  @IsOptional()
  @IsString()
  shipping_address?: string;

  @ApiProperty({ type: [WorkflowOrderItemDto] })
  @IsArray({ message: 'Danh sách sản phẩm phải là mảng' })
  @ArrayMinSize(1, { message: 'Cần chọn ít nhất 1 sản phẩm' })
  @ValidateNested({ each: true })
  @Type(() => WorkflowOrderItemDto)
  items: WorkflowOrderItemDto[];
}

export class AddWorkflowOrderItemDto {
  @ApiProperty({ example: 4 })
  @IsInt()
  @Min(1)
  product_id: number;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  quantity: number;
}

export class UpdateWorkflowOrderStatusDto {
  @ApiProperty({
    example: 'completed',
    enum: ['pending', 'paid', 'shipping', 'completed', 'cancelled'],
  })
  @IsIn(['pending', 'paid', 'shipping', 'completed', 'cancelled'], {
    message: 'Trạng thái phải thuộc: pending, paid, shipping, completed, cancelled',
  })
  status: string;

  @ApiPropertyOptional({ example: 'Chuyển khoản ngân hàng (VNPay)' })
  @IsOptional()
  @IsString()
  payment_method?: string;

  @ApiPropertyOptional({ example: 'Giao Hàng Nhanh (GHN)' })
  @IsOptional()
  @IsString()
  shipping_provider?: string;
}
