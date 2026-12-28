import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { WorkflowService } from './workflow.service';
import { AuthCredentialsDto } from './dto/workflow.dto';

@ApiTags('0. Hệ thống & Xác thực JWT (Auth Service :3000)')
@Controller('api')
export class AuthProxyController {
  constructor(private readonly service: WorkflowService) {}

  @Get('health')
  @ApiOperation({
    summary: 'Kiểm tra trạng thái hoạt động của 4 dịch vụ (3000–3003) và Circuit Breaker',
  })
  getHealth() {
    return this.service.getHealth();
  }

  @Post('auth/login')
  @ApiOperation({
    summary: 'Đăng nhập qua Auth Service (POST localhost:3000/login) lấy JWT access_token',
  })
  login(@Body() dto: AuthCredentialsDto) {
    return this.service.login(dto);
  }

  @Post('auth/register')
  @ApiOperation({
    summary: 'Đăng ký tài khoản mới qua Auth Service (POST localhost:3000/register)',
  })
  register(@Body() dto: AuthCredentialsDto) {
    return this.service.register(dto);
  }

  @ApiBearerAuth('JWT-auth')
  @Get('auth/verify')
  @ApiOperation({
    summary: 'Kiểm tra tính hợp lệ của JWT token qua Auth Service (GET localhost:3000/auth)',
  })
  verify(@Req() req: Request) {
    return this.service.verifyToken(req.headers['authorization'] || '');
  }
}
