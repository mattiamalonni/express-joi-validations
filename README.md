# express-joi-validations

[![npm](https://img.shields.io/npm/v/express-joi-validations)](https://www.npmjs.com/package/express-joi-validations)
[![CI](https://github.com/mattiamalonni/express-joi-validations/actions/workflows/ci.yml/badge.svg)](https://github.com/mattiamalonni/express-joi-validations/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/express-joi-validations)](LICENSE)

Validates the requests and the responses of [Express](https://expressjs.com) with [Joi](https://joi.dev), and gives their types to your handlers.

```ts
import express from 'express';
import { Joi, validated, validationErrorHandler } from 'express-joi-validations';

const app = express();
app.use(express.json());

const params = Joi.object<{ id: number }>({ id: Joi.number() });
const body = Joi.object<{ title: string }>({ title: Joi.string().min(2).required() });

app.put(
  '/posts/:id',
  validated({ params, body }, async (request, response) => {
    request.params.id; // number
    request.body.title; // string
    response.json(await updatePost(request.params.id, request.body));
  }),
);

app.use(validationErrorHandler());
```

The handler runs only if the request is valid. Otherwise the client receives a 400, in the [standard format](https://www.rfc-editor.org/rfc/rfc9457) of the errors of an API:

```json
{
  "type": "about:blank",
  "title": "The request is not valid",
  "status": 400,
  "errors": [
    {
      "in": "body",
      "pointer": "#/title",
      "detail": ""title" length must be at least 2 characters long",
      "code": "string.min"
    }
  ]
}
```

## Installation

```sh
npm install express-joi-validations express joi
```

It needs Express 4.17 or 5, Joi 17.3 or 18 and Node.js 18 or later. It works with both `import` and `require`.

## `validated`

```ts
validated(schemas, handler, options?)
```

`schemas` can have `params`, `query`, `body`, `headers`, `cookies` and `signedCookies`, which need [cookie-parser](https://github.com/expressjs/cookie-parser), and [`response`](#responses).

- `request` has the values returned by the schemas, with their types. They are also in `request.validationValues`.
- The schemas can be asynchronous.
- The errors of the handler go to the error handler of Express, also in Express 4 and if it is asynchronous.
- `options` are the ones of Joi, such as `abortEarly`, or a function that returns them from the request.

## Middleware

Use `validate` when you cannot wrap the handler, for example to protect a whole router:

```ts
import { validate, validateHeaders, validateQuery } from 'express-joi-validations';

router.use(validateHeaders(headers, { throwErrors: true }));
router.get('/posts', validateQuery(query, { throwErrors: true }), listPosts);
router.put('/posts/:id', validate({ params, body }, { throwErrors: true }), updatePost);
```

There are `validateHeaders`, `validateParams`, `validateQuery`, `validateBody` and `validateCookies`. If a schema is asynchronous, which means that it uses `external`, add `Async` to the name, such as `validateAsync` and `validateBodyAsync`.

### Options

| Option             | Default | Description                                                                                      |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------ |
| `throwErrors`      | `false` | Sends an error to the error handler of Express, and does not run the next handlers.              |
| `overwriteRequest` | `false` | Replaces the values of the request with the validated ones. The headers are added to the others. |

> [!IMPORTANT]
> Without `throwErrors`, the next handler runs **also if the request is not valid**, and it must check `request.validationErrors`.

Set them once for all the middleware that comes later:

```ts
import { expressJoiValidations } from 'express-joi-validations';

app.use(expressJoiValidations({ throwErrors: true, overwriteRequest: true }));
```

The same argument accepts the options of Joi. It can be a function, for example to use the request in a schema with `Joi.ref('$user')`:

```ts
validateBody(body, (request) => ({ context: { user: request.user }, abortEarly: false }));
```

By default, unknown keys are accepted in the headers and in the cookies, removed from the body and refused in the parameters and in the query string. The options of Joi change it: `{ stripUnknown: false }` refuses them in the body too, and `{ allowUnknown: true, stripUnknown: false }` keeps them.

Joi considers a missing value valid. Here a missing body is not, unless its schema is `optional()`: an object is validated as an empty one, and anything else is required.

### Without `throwErrors`

```ts
import { validateBody, type ValidationRequest } from 'express-joi-validations';

app.post(
  '/posts',
  validateBody(body),
  (request: ValidationRequest<{ body: typeof body }>, response) => {
    if (request.validationErrors?.body) {
      response.status(400).render('form', { error: request.validationErrors.body });
      return;
    }
    const post = request.validationValues?.body; // { title: string } | undefined
  },
);
```

`validationErrors` has the errors of Joi, and `validationValues` has only the values that are valid.

## Responses

A `response` schema makes sure that you never send something that you did not mean to, such as a password. It removes the properties that it does not have, and gives its type to `response.json`:

```ts
const user = Joi.object<{ id: number; name: string }>({
  id: Joi.number().required(),
  name: Joi.string().required(),
});

app.get(
  '/users/:id',
  validated({ params, response: user }, async (request, response) => {
    response.json(await findUser(request.params.id)); // sends only id and name
  }),
);
```

It is about the responses with a 2xx status, sent with `response.json` or `response.send` and an object. If one is not valid, Express receives a `ResponseValidationError` with the status 500, because the bug is in the server. `validateResponse(schema)` does the same as a middleware. The schema cannot be asynchronous.

## Errors

`validationErrorHandler()` answers to the requests that are not valid, and leaves every other error to the next error handler. You can choose another status or title:

```ts
app.use(validationErrorHandler({ status: 422, title: 'Check your data' }));
```

For another format, write your own error handler:

```ts
import { RequestValidationError } from 'express-joi-validations';

app.use((error, request, response, next) => {
  if (!(error instanceof RequestValidationError)) return next(error);
  response.status(error.status).json({ message: 'Check your data', errors: error.errors });
});
```

| Property | Description                                                           |
| -------- | --------------------------------------------------------------------- |
| `errors` | The errors of Joi for each part of the request that is not valid.     |
| `key`    | The first of those parts. `message` and `details` are about this one. |
| `status` | `400`, which Express uses without an error handler.                   |

It is also a `ValidationError` of Joi. `toProblemDetails(error)`, or `toProblemDetails(request.validationErrors)`, returns the standard format without sending it.

The errors that you choose with the [`error`](https://github.com/hapijs/joi/blob/master/API.md#anyerrorerr) method of a schema reach the error handler as they are.

## Types

Joi does not infer the type of a schema, so write it in `Joi.object<Type>()`. Without it, the values are `any`.

`Joi` is also exported from this package, and it is the one that you installed.

## Upgrading from 0.1

See the [changelog](CHANGELOG.md#100).

## Development

```sh
npm install
npm run check # formatting, lint, types and tests
npm run build
```

Publishing a GitHub release whose tag is the version in `package.json` publishes the package to npm.

## License

[MIT](LICENSE)
