import type { Schema } from './engine.ts';
import { validate, validateAsync } from './middleware.ts';
import type { ValidationOptions } from './types.ts';

/** Validates the headers. */
export const validateHeaders = <S extends Schema>(
  headers: S,
  options?: ValidationOptions,
): ReturnType<typeof validate<{ headers: S }>> => validate({ headers }, options);

/** Validates the headers, also with an asynchronous schema. */
export const validateHeadersAsync = <S extends Schema>(
  headers: S,
  options?: ValidationOptions,
): ReturnType<typeof validateAsync<{ headers: S }>> => validateAsync({ headers }, options);

/** Validates the parameters of the path. */
export const validateParams = <S extends Schema>(
  params: S,
  options?: ValidationOptions,
): ReturnType<typeof validate<{ params: S }>> => validate({ params }, options);

/** Validates the parameters of the path, also with an asynchronous schema. */
export const validateParamsAsync = <S extends Schema>(
  params: S,
  options?: ValidationOptions,
): ReturnType<typeof validateAsync<{ params: S }>> => validateAsync({ params }, options);

/** Validates the query string. */
export const validateQuery = <S extends Schema>(
  query: S,
  options?: ValidationOptions,
): ReturnType<typeof validate<{ query: S }>> => validate({ query }, options);

/** Validates the query string, also with an asynchronous schema. */
export const validateQueryAsync = <S extends Schema>(
  query: S,
  options?: ValidationOptions,
): ReturnType<typeof validateAsync<{ query: S }>> => validateAsync({ query }, options);

/** Validates the body. */
export const validateBody = <S extends Schema>(
  body: S,
  options?: ValidationOptions,
): ReturnType<typeof validate<{ body: S }>> => validate({ body }, options);

/** Validates the body, also with an asynchronous schema. */
export const validateBodyAsync = <S extends Schema>(
  body: S,
  options?: ValidationOptions,
): ReturnType<typeof validateAsync<{ body: S }>> => validateAsync({ body }, options);

/** Validates the cookies, which need `cookie-parser`. */
export const validateCookies = <S extends Schema>(
  cookies: S,
  options?: ValidationOptions,
): ReturnType<typeof validate<{ cookies: S }>> => validate({ cookies }, options);

/** Validates the cookies, which need `cookie-parser`, also with an asynchronous schema. */
export const validateCookiesAsync = <S extends Schema>(
  cookies: S,
  options?: ValidationOptions,
): ReturnType<typeof validateAsync<{ cookies: S }>> => validateAsync({ cookies }, options);
