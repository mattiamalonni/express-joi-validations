import Joi, {
  type AnySchema,
  type AsyncValidationOptions,
  type ValidationError as JoiError,
} from 'joi';

export type Schema = AnySchema;
/** The type of a schema created with `Joi.object<Type>()`, or `any`. */
export type Output<S> = S extends AnySchema<infer Type> ? Type : never;
export type Input<S> = Output<S>;

export type SchemaError = JoiError;
export type ParseOptions = AsyncValidationOptions;

export type Result = { success: true; data: unknown } | { success: false; error: SchemaError };

/** The options of each part. The others that the caller gives replace them. */
export const DEFAULT_OPTIONS: Record<string, ParseOptions> = {
  // A browser or a proxy can add others
  headers: { allowUnknown: true },
  cookies: { allowUnknown: true },
  signedCookies: { allowUnknown: true },
  body: { allowUnknown: false, stripUnknown: true },
  response: { allowUnknown: false, stripUnknown: true },
};

/** Not `instanceof`, because the application can have another copy of Joi. */
export const isSchemaError = (error: unknown): error is SchemaError =>
  (error as Partial<SchemaError> | undefined)?.isJoi === true;

/** The base of the errors of the validation, which are also errors of Joi. */
export class BaseError extends Joi.ValidationError {
  constructor(error: SchemaError) {
    // oxlint-disable-next-line no-underscore-dangle
    super(error.message, error.details, error._original);
  }
}

/**
 * Prepares the value for the schema. For Joi a missing value is valid, unless the schema is
 * required, so a request without a body would skip the validation of a body.
 */
function getInput(schema: Schema, value: unknown): [schema: Schema, value: unknown] {
  if (value !== undefined) return [schema, value];
  const { type, flags } = schema.describe() as { type: string; flags?: { presence?: string } };
  if (flags?.presence) return [schema, value];
  // An empty object shows which keys are missing, and gives the default values
  return type === 'object' ? [schema, {}] : [schema.required(), value];
}

export function parse(schema: Schema, value: unknown, options?: ParseOptions): Result {
  const [requiredSchema, input] = getInput(schema, value);
  const { error, value: data } = requiredSchema.validate(input, options);
  return error ? { success: false, error } : { success: true, data };
}

export async function parseAsync(
  schema: Schema,
  value: unknown,
  options?: ParseOptions,
): Promise<Result> {
  const [requiredSchema, input] = getInput(schema, value);
  try {
    const result = await requiredSchema.validateAsync(input, { ...options, warnings: true });
    return { success: true, data: (result as unknown as { value: unknown }).value };
  } catch (error) {
    if (isSchemaError(error)) return { success: false, error };
    throw error;
  }
}

export interface Issue {
  path: readonly PropertyKey[];
  message: string;
  code: string;
}

export const getIssues = (error: SchemaError): Issue[] =>
  // The `error` method of a schema can replace the error of Joi with any other
  isSchemaError(error)
    ? error.details.map(({ path, message, type }) => ({ path, message, code: type }))
    : [{ path: [], message: (error as Error).message, code: 'custom' }];
