import type { ErrorRequestHandler } from 'express';

import { BaseError, getIssues, type SchemaError } from './engine.ts';
import type { ValidationErrors, ValidationKey } from './types.ts';

/** The error that the error handler of Express receives when a request is not valid. */
export class RequestValidationError extends BaseError {
  /** The first part of the request that is not valid. */
  readonly key: string;
  /** The errors of all the parts that are not valid. */
  readonly errors: ValidationErrors;
  /** The status that Express gives to the response. */
  readonly status: number = 400;

  constructor(key: string, cause: SchemaError, errors: ValidationErrors = { [key]: cause }) {
    super(cause);
    this.key = key;
    this.errors = errors;
  }
}

/** The error of a response that does not follow its schema, which is a bug of the server. */
export class ResponseValidationError extends BaseError {
  readonly status: number = 500;

  constructor(cause: SchemaError) {
    super(cause);
    Object.defineProperty(this, 'name', { value: 'ResponseValidationError' });
  }
}

export interface ProblemDetailsError {
  /** The part of the request. */
  in: ValidationKey;
  /** The JSON Pointer of the value inside that part, such as `#/items/0/name`. */
  pointer: string;
  detail: string;
  code: string;
}

/** The standard format of the errors of an API, which is RFC 9457. */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  errors: ProblemDetailsError[];
}

const toPointer = (path: readonly PropertyKey[]): string =>
  ['#', ...path]
    .map((key, index) => {
      if (index === 0) return key;
      return encodeURIComponent(String(key).replaceAll('~', '~0').replaceAll('/', '~1'));
    })
    .join('/');

/** Converts an error, or `request.validationErrors`, to the standard format. */
export function toProblemDetails(
  source: RequestValidationError | ValidationErrors,
  options: Partial<Omit<ProblemDetails, 'errors'>> = {},
): ProblemDetails {
  const errors = source instanceof RequestValidationError ? source.errors : source;
  return {
    type: options.type ?? 'about:blank',
    title: options.title ?? 'The request is not valid',
    status: options.status ?? 400,
    errors: Object.entries(errors).flatMap(([key, error]) =>
      getIssues(error).map(({ path, message, code }) => ({
        in: key as ValidationKey,
        pointer: toPointer(path),
        detail: message,
        code,
      })),
    ),
  };
}

/**
 * Creates an error handler that answers with the standard format when a request is not valid. Every
 * other error goes to the next error handler.
 *
 * @example
 *   app.use(validationErrorHandler());
 */
export function validationErrorHandler(
  options?: Partial<Omit<ProblemDetails, 'errors'>>,
): ErrorRequestHandler {
  return (error, _, response, next) => {
    if (!(error instanceof RequestValidationError) || response.headersSent) {
      next(error);
      return;
    }
    const details = toProblemDetails(error, options);
    response.status(details.status).type('application/problem+json').send(JSON.stringify(details));
  };
}
