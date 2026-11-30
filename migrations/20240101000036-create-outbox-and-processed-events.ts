import { QueryInterface } from 'sequelize';

export = {
  up: async (query: QueryInterface, Sequelize: any): Promise<void> => {
    await query.createTable('outbox_events', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      aggregate_type: { type: Sequelize.STRING(100), allowNull: false },
      aggregate_id: { type: Sequelize.UUID, allowNull: false },
      event_type: { type: Sequelize.STRING(100), allowNull: false },
      payload: { type: Sequelize.JSONB, allowNull: false },
      traceparent: {
        type: Sequelize.STRING(128),
        allowNull: true,
        comment: 'W3C trace context of the request that wrote the event',
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      published_at: { type: Sequelize.DATE, allowNull: true },
    });

    // The relay only reads unpublished rows, so index just those.
    await query.sequelize.query(
      'CREATE INDEX outbox_events_unpublished_idx ON outbox_events (created_at) WHERE published_at IS NULL',
    );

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

  down: async (query: QueryInterface): Promise<void> => {
    await query.dropTable('processed_events');
    await query.dropTable('outbox_events');
  },
};
