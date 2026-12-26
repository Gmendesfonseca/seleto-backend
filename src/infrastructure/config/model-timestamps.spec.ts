import { Model, ModelStatic } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { models } from './database.module';

describe('model columns', () => {
  const sequelize = new Sequelize({ dialect: 'postgres', logging: false, models });

  afterAll(async () => {
    await sequelize.close();
  });

  // A second attribute on a column Sequelize already fills stays empty, and NOT NULL rejects it.
  it.each(models.map((model) => [model.name, model] as const))(
    '%s has no required attribute shadowing a managed timestamp',
    (_name, model) => {
      const attributes = Object.entries((model as unknown as ModelStatic<Model>).getAttributes());
      // Sequelize's own createdAt and updatedAt fill their column; a same-column twin does not.
      const twins = attributes.filter(
        ([name, attribute]) =>
          !['createdAt', 'updatedAt'].includes(name) &&
          ['created_at', 'updated_at'].includes(attribute.field!) &&
          attribute.allowNull === false &&
          attribute.defaultValue === undefined &&
          attributes.some(([other, value]) => other !== name && value.field === attribute.field),
      );

      expect(twins.map(([name]) => name)).toEqual([]);
    },
  );
});
