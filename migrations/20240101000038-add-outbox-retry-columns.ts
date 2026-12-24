import { QueryInterface } from 'sequelize';

export = {
  up: async (query: QueryInterface, Sequelize: any): Promise<void> => {
    await query.addColumn('outbox_events', 'attempts', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
    });
    await query.addColumn('outbox_events', 'last_error', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await query.addColumn('outbox_events', 'next_attempt_at', {
      type: Sequelize.DATE,
      allowNull: true,
    });
  },

  down: async (query: QueryInterface): Promise<void> => {
    await query.removeColumn('outbox_events', 'next_attempt_at');
    await query.removeColumn('outbox_events', 'last_error');
    await query.removeColumn('outbox_events', 'attempts');
  },
};
