import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export interface WorkflowStepLog {
  step: string;
  service: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  summary?: string;
}

@Entity('workflow_executions')
export class WorkflowExecution {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'order_id', type: 'int', nullable: true })
  orderId: number | null;

  @Column({ name: 'order_report_id', type: 'int', nullable: true })
  orderReportId: number | null;

  @Column({ name: 'customer_name', length: 255 })
  customerName: string;

  @Column({ name: 'customer_email', length: 255 })
  customerEmail: string;

  @Column({
    name: 'total_amount',
    type: 'decimal',
    precision: 14,
    scale: 2,
    default: 0,
    transformer: {
      to: (v: number) => v,
      from: (v: string | number) => (v !== null && v !== undefined ? Number(v) : 0),
    },
  })
  totalAmount: number;

  @Column({ name: 'payment_method', type: 'varchar', length: 100, nullable: true })
  paymentMethod: string | null;

  @Column({ name: 'shipping_provider', type: 'varchar', length: 100, nullable: true })
  shippingProvider: string | null;

  @Column({ name: 'shipping_address', type: 'varchar', length: 255, nullable: true })
  shippingAddress: string | null;

  @Column({ length: 50, default: 'created' })
  status: string;

  // Lưu steps_log dạng JSON chuỗi để tương thích đồng thời cả MySQL và SQLite (sqljs)
  @Column({
    name: 'steps_log',
    type: 'text',
    nullable: true,
    transformer: {
      to: (v: WorkflowStepLog[] | null) => (v ? JSON.stringify(v) : null),
      from: (v: string | WorkflowStepLog[] | null) => {
        if (!v) return [];
        if (Array.isArray(v)) return v;
        try {
          return JSON.parse(v) as WorkflowStepLog[];
        } catch {
          return [];
        }
      },
    },
  })
  stepsLog: WorkflowStepLog[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
