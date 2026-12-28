import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { WorkflowModule } from './workflow/workflow.module';
import { WorkflowExecution } from './workflow/workflow-execution.entity';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const dbType = (config.get<string>('DB_TYPE') || 'sqljs').toLowerCase();

        // Chế độ MySQL (MySQL Workbench)
        if (dbType === 'mysql') {
          return {
            type: 'mysql' as const,
            host: config.get<string>('DB_HOST') || 'localhost',
            port: Number(config.get<string>('DB_PORT') || '3306'),
            username: config.get<string>('DB_USER') || 'root',
            password: config.get<string>('DB_PASS') || '123456',
            database: config.get<string>('DB_NAME') || 'workflow_db',
            entities: [WorkflowExecution],
            synchronize: true,
          };
        }

        // Chế độ sqljs mặc định: lưu bền vững ra file data/workflow_db.sqlite (không cần cài MySQL server)
        const dataDir = path.join(process.cwd(), 'data');
        if (!fs.existsSync(dataDir)) {
          fs.mkdirSync(dataDir, { recursive: true });
        }
        const location = path.join(dataDir, 'workflow_db.sqlite');

        return {
          type: 'sqljs' as const,
          location,
          autoSave: true,
          entities: [WorkflowExecution],
          synchronize: true,
        };
      },
    }),
    WorkflowModule,
  ],
})
export class AppModule {}
