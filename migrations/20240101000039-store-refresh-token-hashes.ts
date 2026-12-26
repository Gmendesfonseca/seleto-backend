import { QueryInterface } from 'sequelize';

// Plain-text rows cannot carry a session, so both directions drop them: users sign in again.
export = {
  up: async (query: QueryInterface, Sequelize: any): Promise<void> => {
    await query.sequelize.transaction(async (transaction) => {
      await query.bulkDelete('refresh_tokens', {}, { transaction });
      await query.removeColumn('refresh_tokens', 'token', { transaction });
      await query.addColumn(
        'refresh_tokens',
        'token_hash',
        { type: Sequelize.STRING(64), allowNull: false, unique: true },
        { transaction },
      );
      await query.addColumn(
        'refresh_tokens',
        'session_id',
        { type: Sequelize.UUID, allowNull: false },
        { transaction },
      );
      await query.addColumn(
        'refresh_tokens',
        'rotated_at',
        { type: Sequelize.DATE, allowNull: true },
        { transaction },
      );
      await query.addColumn(
        'refresh_tokens',
        'revoked_at',
        { type: Sequelize.DATE, allowNull: true },
        { transaction },
      );
      await query.addIndex('refresh_tokens', ['session_id'], { transaction });
    });
  },

  down: async (query: QueryInterface, Sequelize: any): Promise<void> => {
    await query.sequelize.transaction(async (transaction) => {
      await query.bulkDelete('refresh_tokens', {}, { transaction });
      for (const column of ['token_hash', 'session_id', 'rotated_at', 'revoked_at']) {
        await query.removeColumn('refresh_tokens', column, { transaction });
      }
      await query.addColumn(
        'refresh_tokens',
        'token',
        { type: Sequelize.STRING(500), allowNull: false, unique: true },
        { transaction },
      );
      await query.addIndex('refresh_tokens', ['token'], { transaction });
    });
  },
};
