import type { NextFunction, Request, RequestHandler, Response } from 'express';

import {
  DEFAULT_OPTIONS,
  isSchemaError,
  parse,
  parseAsync,
  type ParseOptions,
  type Result,
  type Schema,
} from './engine.ts';
import { RequestValidationError, ResponseValidationError } from './errors.ts';
import type {
  ValidatedHandler,
  ValidatedProps,
  ValidationConfigs,
  ValidationErrors,
  ValidationKey,
  ValidationOptions,
  ValidationProps,
  ValidationRequest,
} from './types.ts';

type Middleware<S extends ValidationProps> = (
  request: ValidationRequest<S>,
  response: Response,
  next: NextFunction,
) => void;

type AsyncMiddleware<S extends ValidationProps> = (
  request: ValidationRequest<S>,
  response: Response,
  next: NextFunction,
) => Promise<void>;

type Results = [key: ValidationKey, result: Result][];

const KEYS: readonly ValidationKey[] = [
  'headers',
  'params',
  'query',
  'body',
  'cookies',
  'signedCookies',
];

function getSchemas(props: ValidationProps): [ValidationKey, Schema][] {
  for (const key of Object.keys(props)) {
    if (!KEYS.includes(key as ValidationKey)) {
      throw new TypeError(`Cannot validate "${key}", which is not one of ${KEYS.join(', ')}`);
    }
  }
  return Object.entries(props).filter((entry): entry is [ValidationKey, Schema] => !!entry[1]);
}

/** Separates the options of this library from the ones of the library of the schemas. */
function splitOptions(
  options: ValidationOptions | undefined,
  request: Request,
): [ValidationConfigs, ParseOptions] {
  const given = typeof options === 'function' ? options(request) : options;
  const { throwErrors, overwriteRequest, ...parseOptions } = given ?? {};
  const configs: ValidationConfigs = {};
  if (throwErrors !== undefined) configs.throwErrors = throwErrors;
  if (overwriteRequest !== undefined) configs.overwriteRequest = overwriteRequest;
  return [configs, parseOptions as ParseOptions];
}

function overwrite(request: ValidationRequest, key: ValidationKey, value: unknown): void {
  if (key === 'headers') {
    // The schema can remove the headers it does not know, which others need, such as `host`
    Object.assign(request.headers, value);
    return;
  }
  // Not an assignment, because `query` is a getter in Express 5
  Object.defineProperty(request, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/** Saves all the results, or throws before saving any of them. */
function applyResults(
  request: ValidationRequest,
  results: Results,
  configs: ValidationConfigs,
): void {
  const failures: ValidationErrors = {};
  for (const [key, result] of results) if (!result.success) failures[key] = result.error;
  const [first] = Object.entries(failures);
  if (first && configs.throwErrors) {
    // An error chosen with the `error` method of a schema stays the same
    if (!isSchemaError(first[1])) throw first[1];
    throw new RequestValidationError(first[0], first[1], failures);
  }

  const errors: ValidationErrors = (request.validationErrors ??= {});
  const values: Partial<Record<ValidationKey, unknown>> = (request.validationValues ??= {});
  for (const [key, result] of results) {
    if (result.success) {
      delete errors[key];
      values[key] = result.data;
      if (configs.overwriteRequest) overwrite(request, key, result.data);
    } else {
      errors[key] = result.error;
      delete values[key];
    }
  }
}

/** Sets the default options of the middleware that come after it. */
export function expressJoiValidations(
  configs: ValidationConfigs = {},
): Middleware<ValidationProps> {
  return (request, _, next) => {
    request.validationConfigs = { ...configs };
    next();
  };
}

/** Validates the parts of a request. Use `validateAsync` if a schema is asynchronous. */
export function validate<S extends ValidationProps>(
  props: S,
  options?: ValidationOptions,
): Middleware<S> {
  const schemas = getSchemas(props);

  return (request, _, next) => {
    try {
      const [ownConfigs, parseOptions] = splitOptions(options, request);
      const configs = { ...(request.validationConfigs ??= {}), ...ownConfigs };
      const results = schemas.map(([key, schema]): Results[number] => [
        key,
        parse(schema, request[key], { ...DEFAULT_OPTIONS[key], ...parseOptions }),
      ]);
      applyResults(request, results, configs);
    } catch (error) {
      next(error);
      return;
    }
    next();
  };
}

/** Validates the parts of a request, also with asynchronous schemas. */
export function validateAsync<S extends ValidationProps>(
  props: S,
  options?: ValidationOptions,
): AsyncMiddleware<S> {
  const schemas = getSchemas(props);

  return async (request, _, next) => {
    try {
      const [ownConfigs, parseOptions] = splitOptions(options, request);
      const configs = { ...(request.validationConfigs ??= {}), ...ownConfigs };
      const results = await Promise.all(
        schemas.map(async ([key, schema]): Promise<Results[number]> => [
          key,
          await parseAsync(schema, request[key], { ...DEFAULT_OPTIONS[key], ...parseOptions }),
        ]),
      );
      applyResults(request, results, configs);
    } catch (error) {
      next(error);
      return;
    }
    next();
  };
}

/**
 * Validates what the next handlers send with `response.json` and a 2xx status. It sends the result of
 * the schema, so it also removes the properties that the schema does not have.
 */
export function validateResponse(schema: Schema, options?: ParseOptions): RequestHandler {
  return (_, response, next) => {
    const { json } = response;
    response.json = function validatedJson(this: Response, body: unknown) {
      // The error handler can use `response.json` too
      response.json = json;
      if (response.statusCode < 200 || response.statusCode > 299) return json.call(this, body);

      let result: Result;
      try {
        result = parse(schema, body, { ...DEFAULT_OPTIONS['response'], ...options });
      } catch (error) {
        next(error);
        return this;
      }
      if (result.success) return json.call(this, result.data);
      next(new ResponseValidationError(result.error));
      return this;
    };
    next();
  };
}

/**
 * Creates a handler that runs only if the request is valid. Its request has the values and the types
 * of the schemas. An invalid request, and an error of the handler, go to the error handler of Express.
 *
 * @example
 *   app.post(
 *     '/posts',
 *     validated({ body: post }, async (request, response) => {
 *       response.json(await createPost(request.body));
 *     }),
 *   );
 */
export function validated<const S extends ValidatedProps>(
  props: S,
  handler: ValidatedHandler<S>,
  options?: ParseOptions | ((request: Request) => ParseOptions),
  // Express adds its own types to the ones of the path
  // oxlint-disable-next-line typescript/no-explicit-any
): RequestHandler<any, any, any, any> {
  const { response: responseSchema, ...requestProps } = props;
  const validateRequest = validateAsync(requestProps as ValidationProps, (request) => ({
    ...(typeof options === 'function' ? options(request) : options),
    throwErrors: true,
    overwriteRequest: true,
  }));
  const watchResponse = responseSchema && validateResponse(responseSchema);

  return async (request: Request, response, next) => {
    let isValid = false;
    let failure: unknown;
    await validateRequest(request as ValidationRequest, response, (error?: unknown) => {
      isValid = error === undefined;
      failure = error;
    });
    if (!isValid) {
      next(failure);
      return;
    }
    try {
      watchResponse?.(request, response, (error?: unknown) => {
        if (error !== undefined) next(error);
      });
      await handler(request as never, response as never, next);
    } catch (error) {
      // Without an error, Express would run the next route
      next(error || new Error('The handler failed without an error'));
    }
  };
}
