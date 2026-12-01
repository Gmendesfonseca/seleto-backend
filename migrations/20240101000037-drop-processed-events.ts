import { QueryInterface } from 'sequelize';

export = {
  up: async (query: QueryInterface): Promise<void> => {
    await query.dropTable('processed_events');
  },

  down: async (query: QueryInterface, Sequelize: any): Promise<void> => {
    await query.createTable('processed_events', {
      outbox_id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
      consumer: { type: Sequelize.STRING(50), primaryKey: true, allowNull: false },
      processed_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
    });
  },
};
