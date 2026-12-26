import { Relation } from '../../../shared/types/relation';
import {
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';
import { User } from '../../users/user.model';
import { DateTime } from 'luxon';

@Table({ tableName: 'refresh_tokens', underscored: true, paranoid: false })
export class RefreshToken extends Model<RefreshToken> {
  @PrimaryKey
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4 })
  id: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false })
  user_id: string;

  @BelongsTo(() => User)
  user: Relation<User>;

  @Column({ type: DataType.STRING(64), allowNull: false, unique: true })
  tokenHash: string;

  @Column({ type: DataType.UUID, allowNull: false })
  sessionId: string;

  @Column({ type: DataType.DATE, allowNull: true })
  rotatedAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  revokedAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: false, field: 'expires_at' })
  expiresAt: DateTime;

  @Column({ type: DataType.DATE, allowNull: false })
  createdAt: DateTime;

  @Column({ type: DataType.DATE, allowNull: false })
  updatedAt: DateTime;
}
