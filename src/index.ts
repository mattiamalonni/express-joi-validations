import Joi, { type ValidationError as JoiValidationError } from 'joi';

export {
  ResponseValidationError,
  RequestValidationError,
  toProblemDetails,
  validationErrorHandler,
  type ProblemDetails,
  type ProblemDetailsError,
} from './errors.ts';
export * from './helpers.ts';
export {
  expressJoiValidations,
  validate,
  validate as default,
  validateAsync,
  validated,
  validateResponse,
} from './middleware.ts';
export type * from './types.ts';

export { Joi };
/** The error of Joi, which is the class of all the errors of the requests. */
export type ValidationError = JoiValidationError;
export const ValidationError: typeof Joi.ValidationError = Joi.ValidationError;
