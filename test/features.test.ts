import cookieParser from 'cookie-parser';
import express5, { type ErrorRequestHandler, type RequestHandler } from 'express';
// @ts-expect-error -- the types of Express 4 are not installed
import express4 from 'express-4';
import request from 'supertest';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import validateDefault, {
  expressJoiValidations,
  Joi,
  RequestValidationError,
  ResponseValidationError,
  toProblemDetails,
  validate,
  validateAsync,
  validateBody,
  validateCookies,
  validated,
  validateHeaders,
  validateParams,
  validateQuery,
  validateQueryAsync,
  validateResponse,
  ValidationError,
  validationErrorHandler,
  type ValidationRequest,
} from '../src/index.ts';

const page = Joi.object<{ page: number }>({ page: Joi.number().integer().required() });
const post = Joi.object<{ title: string }>({ title: Joi.string().min(2).required() });

const sendState: RequestHandler = (req: ValidationRequest, res) => {
  res.json({
    values: req.validationValues,
    errors: Object.keys(req.validationErrors ?? {}),
    body: req.body,
    query: req.query,
    params: req.params,
  });
};

const sendError: ErrorRequestHandler = (error: Error & { status?: number }, _, res, __) => {
  res.status(error.status ?? 500).json({ name: error.name });
};

describe.each([
  ['4', express4 as unknown as typeof express5],
  ['5', express5],
])('Express %s', (version, express) => {
  const createApp = () => {
    const app = express();
    app.use(express.json());
    app.use(cookieParser('secret'));
    const errors: unknown[] = [];
    const saveError: ErrorRequestHandler = (error, _, __, next) => {
      errors.push(error);
      next(error);
    };
    /** The error handlers must be the last ones. */
    const finish = (...handlers: ErrorRequestHandler[]) => {
      app.use(saveError, ...handlers, sendError);
      return request(app);
    };
    return { app, errors, finish };
  };

  it('replaces every part with overwriteRequest', async () => {
    const { app, finish } = createApp();
    app.use(expressJoiValidations({ overwriteRequest: true }));
    app.post(
      '/:id',
      validate({
        params: Joi.object<{ id: number }>({ id: Joi.number() }),
        query: page,
        body: post,
      }),
      validateHeaders(Joi.object({ 'x-count': Joi.number() })),
      (req, res) => {
        const headers = { count: req.headers['x-count'], type: req.headers['content-type'] };
        res.json({ body: req.body, query: req.query, params: req.params, headers });
      },
    );
    const { body } = await finish()
      .post('/7?page=2')
      .set('X-Count', '3')
      .send({ title: 'ab', isAdmin: true });
    expect(body).toEqual({
      body: { title: 'ab' },
      query: { page: 2 },
      params: { id: 7 },
      headers: { count: 3, type: 'application/json' },
    });
  });

  it('accepts its own options in each middleware', async () => {
    const { app, errors, finish } = createApp();
    app.use(expressJoiValidations({ throwErrors: true }));
    app.get('/saved', validateQuery(page, { throwErrors: false }), sendState);
    app.get('/thrown', validateQuery(page), sendState);
    app.get('/overwritten', validateQueryAsync(page, { overwriteRequest: true }), sendState);
    const agent = finish();
    expect((await agent.get('/saved')).body).toMatchObject({ errors: ['query'], values: {} });
    expect((await agent.get('/thrown')).status).toBe(400);
    expect((await agent.get('/overwritten?page=2')).body.query).toEqual({ page: 2 });
    expect(errors).toHaveLength(1);
  });

  it('validates cookies', async () => {
    const { app, finish } = createApp();
    const theme = Joi.object({ theme: Joi.valid('dark', 'light') });
    app.get('/', validateCookies(theme), sendState);
    const agent = finish();
    expect((await agent.get('/').set('Cookie', 'theme=dark; other=1')).body.values).toEqual({
      cookies: { theme: 'dark', other: '1' },
    });
    expect((await agent.get('/').set('Cookie', 'theme=red')).body.errors).toEqual(['cookies']);
  });

  it('fails without a body, which Joi considers valid', async () => {
    const { app, finish } = createApp();
    app.post('/', validateBody(post), sendState);
    app.post('/array', validateBody(Joi.array().items(Joi.string())), sendState);
    app.post('/optional', validateBody(post.optional()), sendState);
    app.post(
      '/async',
      validateAsync({ body: Joi.object({ title: Joi.string().default('ab') }) }),
      sendState,
    );
    const agent = finish();
    expect((await agent.post('/')).body.errors).toEqual(['body']);
    expect((await agent.post('/async')).body.values).toEqual({ body: { title: 'ab' } });
    // The parser of Express 4 creates an empty object
    if (version === '4') return;
    expect((await agent.post('/array')).body.errors).toEqual(['body']);
    expect((await agent.post('/optional')).body.errors).toEqual([]);
  });

  it('does not keep the values that are not valid', async () => {
    const { app, finish } = createApp();
    app.use(expressJoiValidations({ overwriteRequest: true }));
    app.post('/', validateBody(post), sendState);
    const { body } = await finish().post('/').send({ title: 'a', isAdmin: true });
    expect(body).toMatchObject({ values: {}, errors: ['body'], body: { isAdmin: true } });
  });

  it('follows the options of Joi', async () => {
    const { app, finish } = createApp();
    app.post('/unknown', validateBody(post, { stripUnknown: false }), sendState);
    app.post(
      '/context',
      validateDefault({ body: Joi.object({ title: Joi.valid(Joi.ref('$name')) }) }, (req) => ({
        context: { name: req.get('x-name') },
      })),
      sendState,
    );
    app.get('/query', validateQuery(page), sendState);
    const agent = finish();
    const values = { title: 'ab', other: 1 };
    expect((await agent.post('/unknown').send(values)).body.errors).toEqual(['body']);
    const send = (title: string) => agent.post('/context').set('X-Name', 'ada').send({ title });
    expect((await send('ada')).body.errors).toEqual([]);
    expect((await send('bob')).body.errors).toEqual(['body']);
    expect((await agent.get('/query?page=1&other=1')).body.errors).toEqual(['query']);
  });

  it('keeps the errors chosen by a schema', async () => {
    const { app, errors, finish } = createApp();
    class CustomError extends Error {}
    const schema = Joi.object({ page: Joi.number().error(new CustomError('Wrong page')) });
    app.get('/', validateQuery(schema, { throwErrors: true }), sendState);
    app.get('/saved', validateQuery(schema), (req: ValidationRequest, res) => {
      res.json(toProblemDetails(req.validationErrors!).errors);
    });
    const agent = finish(validationErrorHandler());
    expect((await agent.get('/?page=a')).status).toBe(500);
    expect(errors[0]).toBeInstanceOf(CustomError);
    expect((await agent.get('/saved?page=a')).body).toEqual([
      { in: 'query', pointer: '#', detail: 'Wrong page', code: 'custom' },
    ]);
  });

  it('runs external rules', async () => {
    const { app, errors, finish } = createApp();
    const schema = Joi.object({
      title: Joi.string().external(async (value: string, helpers) => {
        if (value === 'crash') throw new Error('Database');
        return value === 'taken' ? helpers.error('any.invalid') : `${value}!`;
      }),
    });
    app.post('/', validateAsync({ body: schema }, { throwErrors: true }), sendState);
    const agent = finish(validationErrorHandler());
    expect((await agent.post('/').send({ title: 'ab' })).body.values.body.title).toBe('ab!');
    expect((await agent.post('/').send({ title: 'taken' })).status).toBe(400);
    expect((await agent.post('/').send({ title: 'crash' })).status).toBe(500);
    expect(errors).toHaveLength(2);
  });

  it('collects every error before failing', async () => {
    const { app, errors, finish } = createApp();
    app.post('/', validate({ query: page, body: post }, { throwErrors: true }), sendState);
    expect((await finish().post('/').send({ title: 'a' })).status).toBe(400);
    const [error] = errors as [RequestValidationError];
    expect(error).toBeInstanceOf(RequestValidationError);
    expect(error.key).toBe('query');
    expect(Object.keys(error.errors)).toEqual(['query', 'body']);
  });

  it('answers with problem details', async () => {
    const { app, finish } = createApp();
    app.use(expressJoiValidations({ throwErrors: true }));
    app.post('/', validate({ query: page, body: post }), sendState);
    app.get('/broken', () => {
      throw new Error('Broken');
    });
    app.get('/zod', () => {
      Joi.assert({}, post);
    });
    app.get('/response', validateResponse(post), (_, res) => {
      res.json({});
    });
    const agent = finish(validationErrorHandler());
    const response = await agent.post('/').send({ title: 'a' });
    expect(response.status).toBe(400);
    expect(response.type).toBe('application/problem+json');
    expect(JSON.parse(response.text)).toEqual({
      type: 'about:blank',
      title: 'The request is not valid',
      status: 400,
      errors: [
        { in: 'query', pointer: '#/page', detail: expect.any(String), code: 'any.required' },
        { in: 'body', pointer: '#/title', detail: expect.any(String), code: 'string.min' },
      ],
    });
    // The bugs of the server are not errors of the request
    expect((await agent.get('/broken')).status).toBe(500);
    expect((await agent.get('/zod')).status).toBe(500);
    expect((await agent.get('/response')).status).toBe(500);
  });

  describe('validated', () => {
    it('runs the handler with valid and converted values', async () => {
      const { app, finish } = createApp();
      app.post(
        '/posts/:id',
        validated(
          { params: Joi.object<{ id: number }>({ id: Joi.number() }), query: page, body: post },
          (req, res) => {
            expectTypeOf(req.params).toEqualTypeOf<{ id: number }>();
            expectTypeOf(req.query).toEqualTypeOf<{ page: number }>();
            expectTypeOf(req.body).toEqualTypeOf<{ title: string }>();
            expectTypeOf(req.validationValues.body.title).toBeString();
            expectTypeOf(req.headers.host).toEqualTypeOf<string | undefined>();
            res.json([req.params, req.query, req.body, req.validationValues, req.get('x-a')]);
          },
        ),
      );
      const values = { params: { id: 1 }, query: { page: 2 }, body: { title: 'ab' } };
      const { body } = await finish()
        .post('/posts/1?page=2')
        .set('X-A', 'b')
        .send({ title: 'ab', isAdmin: true });
      expect(body).toEqual([values.params, values.query, values.body, values, 'b']);
    });

    it('never runs the handler with invalid values', async () => {
      const { app, errors, finish } = createApp();
      const handler = vi.fn<() => void>();
      app.use(expressJoiValidations({ throwErrors: false }));
      app.post('/', validated({ body: post }, handler));
      const agent = finish();
      expect((await agent.post('/').send({})).status).toBe(400);
      expect((await agent.post('/')).status).toBe(400);
      expect(handler).not.toHaveBeenCalled();
      expect(errors).toHaveLength(2);
    });

    it('sends the errors of the handler to Express, once', async () => {
      const { app, errors, finish } = createApp();
      app.get(
        '/async',
        validated({}, async () => {
          await Promise.resolve();
          throw new Error('async');
        }),
      );
      app.get(
        '/sync',
        validated({}, () => {
          throw new Error('sync');
        }),
      );
      app.get(
        '/empty',
        validated({}, () => Promise.reject()),
        (_, res) => {
          res.json('The next handler');
        },
      );
      app.get(
        '/next',
        validated({}, (_req, _res, next) => next()),
        (_, res) => {
          res.json('The next handler');
        },
      );
      const agent = finish();
      expect((await agent.get('/async')).status).toBe(500);
      expect((await agent.get('/sync')).status).toBe(500);
      expect((await agent.get('/empty')).status).toBe(500);
      expect((await agent.get('/next')).body).toBe('The next handler');
      expect(errors).toHaveLength(3);
    });

    it('validates and types the response', async () => {
      const { app, errors, finish } = createApp();
      const user = Joi.object<{ name: string }>({ name: Joi.string() });
      app.get(
        '/:name',
        validated({ params: user, response: user }, (req, res) => {
          const secret = { name: req.params.name, password: 'x' };
          if (req.params.name === 'none') res.status(404).json({ error: 'Not found' } as never);
          else if (req.params.name === 'wrong') {
            // @ts-expect-error -- the name is a string
            res.json({ name: 1 });
          } else res.json(secret);
        }),
      );
      const agent = finish();
      expect((await agent.get('/ada')).body).toEqual({ name: 'ada' });
      expect((await agent.get('/none')).body).toEqual({ error: 'Not found' });
      const wrong = await agent.get('/wrong');
      expect([wrong.status, wrong.body]).toEqual([500, { name: 'ResponseValidationError' }]);
      expect(errors).toEqual([expect.any(ResponseValidationError)]);
    });
  });

  it('validates what is sent with send and json', async () => {
    const { app, finish } = createApp();
    app.use(validateResponse(post));
    app.get('/send', (_, res) => {
      res.send({ title: 'ab', secret: 1 });
    });
    app.get('/text', (_, res) => {
      res.send('text');
    });
    app.get('/created', (_, res) => {
      res.status(201).json({ title: 'ab', secret: 1 });
    });
    const agent = finish();
    expect((await agent.get('/send')).body).toEqual({ title: 'ab' });
    expect((await agent.get('/text')).text).toBe('text');
    expect((await agent.get('/created')).body).toEqual({ title: 'ab' });
  });

  it('keeps the requests separate', async () => {
    const { app, finish } = createApp();
    const slow = Joi.object({
      page: Joi.number().external(async (value: number) => {
        await new Promise((resolve) => setTimeout(resolve, 10 - value));
        return value;
      }),
    });
    app.get('/', validateQueryAsync(slow, { overwriteRequest: true }), sendState);
    const agent = finish();
    const pages = Array.from({ length: 10 }, (_, index) => index);
    const responses = await Promise.all(pages.map((value) => agent.get(`/?page=${value}`)));
    expect(responses.map(({ body }) => body.query.page)).toEqual(pages);
  });

  it('sends an asynchronous schema in the wrong middleware to the error handler', async () => {
    const { app, errors, finish } = createApp();
    const schema = Joi.object({ a: Joi.string().external(async () => undefined) });
    app.get('/', validateQuery(schema), sendState);
    expect((await finish().get('/?a=1')).status).toBe(500);
    expect(errors[0]).not.toBeInstanceOf(ValidationError);
  });
});

describe('errors', () => {
  it('are errors of Joi', () => {
    const cause = post.validate({}).error!;
    const error = new RequestValidationError('body', cause);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({
      isJoi: true,
      name: 'ValidationError',
      message: '"title" is required',
      details: cause.details,
    });
    expect(error.stack).toContain('features.test');
    expect(cause).toBeInstanceOf(ValidationError);
    expect(cause).not.toBeInstanceOf(RequestValidationError);
    expect(new ResponseValidationError(cause)).not.toBeInstanceOf(RequestValidationError);
  });

  it('have a JSON Pointer', () => {
    const { error } = Joi.object({
      'a/b~c d': Joi.array().items(Joi.object({ n: Joi.number().required() })),
    }).validate({ 'a/b~c d': [{ n: 1 }, {}] });
    const details = toProblemDetails({ body: error! }, { status: 422, title: 'No' });
    expect(details).toMatchObject({ status: 422, title: 'No' });
    expect(details.errors[0]!.pointer).toBe('#/a~1b~0c%20d/1/n');
  });

  it('refuse a part that does not exist', () => {
    expect(() => validate({ boby: post } as never)).toThrow('Cannot validate "boby"');
    expect(() => validateParams(undefined as never)).not.toThrow();
  });
});
