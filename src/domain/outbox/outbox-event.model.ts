import { Column, DataType, Model, Table } from 'sequelize-typescript';

@Table({ tableName: 'outbox_events', underscored: true, updatedAt: false })
export class OutboxEvent extends Model<OutboxEvent> {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  id: string;

  @Column({ type: DataType.STRING(100), allowNull: false })
  aggregateType: string;

  @Column({ type: DataType.UUID, allowNull: false })
  aggregateId: string;

  @Column({ type: DataType.STRING(100), allowNull: false })
  eventType: string;

  @Column({ type: DataType.JSONB, allowNull: false })
  payload: Record<string, unknown>;

  @Column({ type: DataType.STRING(128), allowNull: true })
  traceparent: string | null;

  @Column({ type: DataType.DATE, allowNull: true })
  publishedAt: Date | null;
}
