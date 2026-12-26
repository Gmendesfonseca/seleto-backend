import { QueryInterface } from 'sequelize';

// Existing rows hold plain values with no expiry, so both directions drop them: request a new key.
export = {
  up: async (query: QueryInterface, Sequelize: any): Promise<void> => {
    await query.sequelize.transaction(async (transaction) => {
      await query.bulkDelete('secrets', {}, { transaction });
      await query.addColumn(
        'secrets',
        'expires_at',
        { type: Sequelize.DATE, allowNull: false },
        { transaction },
      );
      await query.addIndex('secrets', ['secret'], { transaction });
    });
  },

  down: async (query: QueryInterface): Promise<void> => {
    await query.sequelize.transaction(async (transaction) => {
      await query.bulkDelete('secrets', {}, { transaction });
      await query.removeIndex('secrets', ['secret'], { transaction });
      await query.removeColumn('secrets', 'expires_at', { transaction });
    });
  },
};
