import { Column, CreatedAt, DataType, Model, Table } from 'sequelize-typescript';

@Table({ tableName: 'processed_events', underscored: true, updatedAt: false })
export class ProcessedEvent extends Model<ProcessedEvent> {
  @Column({ type: DataType.UUID, primaryKey: true })
  outboxId: string;

  @Column({ type: DataType.STRING(50), primaryKey: true })
  consumer: string;

  @CreatedAt
  processedAt: Date;
}
