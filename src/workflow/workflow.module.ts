import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthMiddleware } from '../auth/auth.middleware';
import { WorkflowExecution } from './workflow-execution.entity';
import { SoaClientService } from './soa-client.service';
import { WorkflowService } from './workflow.service';
import { WorkflowController } from './workflow.controller';
import { AuthProxyController } from './auth-proxy.controller';

@Module({
  imports: [HttpModule, TypeOrmModule.forFeature([WorkflowExecution])],
  controllers: [AuthProxyController, WorkflowController],
  providers: [SoaClientService, WorkflowService],
})
export class WorkflowModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Áp dụng AuthMiddleware (xác thực JWT qua cổng 3000) cho toàn bộ API /workflow/*
    consumer.apply(AuthMiddleware).forRoutes(WorkflowController);
  }
}
