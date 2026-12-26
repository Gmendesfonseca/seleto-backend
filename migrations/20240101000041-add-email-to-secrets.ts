import { QueryInterface } from 'sequelize';

// An open email key carries no address, and without the column a change key would accept any: both
// directions drop them, so the change is asked for again.
export = {
  up: async (query: QueryInterface, Sequelize: any): Promise<void> => {
    await query.sequelize.transaction(async (transaction) => {
      await query.bulkDelete('secrets', { type: 'EMAIL' }, { transaction });
      await query.addColumn(
        'secrets',
        'email',
        { type: Sequelize.STRING(255), allowNull: true },
        { transaction },
      );
    });
  },

  down: async (query: QueryInterface): Promise<void> => {
    await query.sequelize.transaction(async (transaction) => {
      await query.bulkDelete('secrets', { type: 'EMAIL' }, { transaction });
      await query.removeColumn('secrets', 'email', { transaction });
    });
  },
};
