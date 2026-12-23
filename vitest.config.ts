import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'Joi 18' } },
      { test: { name: 'Joi 17' }, resolve: { alias: { joi: 'joi-17' } } },
    ],
  },
});
