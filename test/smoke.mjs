// Runs on the oldest supported version of Node.js, where the development tools do not work
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';

import express from 'express';
import Joi from 'joi';

import * as esm from '../dist/index.js';

const cjs = createRequire(import.meta.url)('../dist/index.cjs');

assert.deepEqual(new Set(Object.keys(cjs)), new Set(Object.keys(esm)));
for (const { default: validate, validated, validationErrorHandler } of [esm, cjs]) {
  const query = Joi.object({ page: Joi.number().required() });
  const app = express();
  app.get(
    '/',
    validated({ query }, (request, response) => {
      response.json(request.query);
    }),
  );
  app.get('/errors', validate({ query }), (request, response) => {
    response.json(Object.keys(request.validationErrors));
  });
  app.use(validationErrorHandler());

  const server = app.listen(0);
  await once(server, 'listening');
  const url = `http://localhost:${server.address().port}`;
  assert.deepEqual(await (await fetch(`${url}/?page=2`)).json(), { page: 2 });
  assert.equal((await fetch(`${url}/?page=a`)).status, 400);
  assert.deepEqual(await (await fetch(`${url}/errors?page=a`)).json(), ['query']);
  server.closeAllConnections();
  server.close();
}
console.log(`OK on Node.js ${process.version}`);
