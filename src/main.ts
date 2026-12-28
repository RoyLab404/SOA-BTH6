import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  // Phục vụ giao diện Web Client thân thiện tại http://localhost:3004/
  const publicDir = join(process.cwd(), 'public');
  app.useStaticAssets(publicDir);

  // Cấu hình Swagger UI với xác thực JWT Bearer (http://localhost:3004/api-docs)
  const swaggerConfig = new DocumentBuilder()
    .setTitle('SOA Workflow Service - Bài thực hành số 6')
    .setDescription(
      'Dịch vụ điều phối quy trình bán hàng (cổng 3004, CSDL riêng workflow_db) kết nối Auth (3000), Product (3001), Order (3002), Report (3003) qua RESTful API + JWT + Circuit Breaker.',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Nhập JWT access_token nhận được từ POST /api/auth/login',
      },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  // Loại bỏ tag mặc định "Workflow" nếu endpoint đã có @ApiTags chi tiết
  for (const pathItem of Object.values(document.paths || {})) {
    for (const op of Object.values(pathItem || {})) {
      if (op && typeof op === 'object' && Array.isArray((op as any).tags) && (op as any).tags.length > 1) {
        (op as any).tags = (op as any).tags.filter((t: string) => t !== 'Workflow');
      }
    }
  }
  SwaggerModule.setup('api-docs', app, document);

  const port = Number(process.env.PORT) || 3004;
  await app.listen(port);
  console.log(`[Workflow-Service] Đang chạy tại http://localhost:${port}`);
  console.log(`[Workflow-Service] Web Client : http://localhost:${port}/`);
  console.log(`[Workflow-Service] Swagger UI : http://localhost:${port}/api-docs`);
}

void bootstrap();
