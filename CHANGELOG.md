# Changelog

## 1.0.0

Rewritten, with the same functions. Most applications need no changes, but read the first section.

### Changed

- **Breaking:** `express` and `joi` are peer dependencies, so the application chooses their versions: Express 4.17 or 5, and Joi 17.3 or 18. Before, this package always installed its own Express 4.
- **Breaking:** a missing body is not valid any more, unless its schema is `optional()`. Joi accepts a missing value, so in Express 5, or without `express.json()`, a request without a body skipped the validation.
- **Breaking:** the values that are not valid are never saved in `validationValues`, nor in the request with `overwriteRequest`.
- **Breaking:** the keys of the valid parts are missing from `validationErrors`, instead of being `undefined`.
- With `throwErrors`, nothing changes in the request if a part is not valid, and the error has the errors of every part. It is still a `ValidationError` of Joi. Without an error handler, the status is 400 instead of 500.
- An unknown part of the request, such as `validate({ boby: schema })`, throws an error instead of failing at each request.
- It needs Node.js 18 or later.

### Added

- `validated`, which runs a handler only with valid values, and gives it their types.
- `validationErrorHandler` and `toProblemDetails`, for the standard format of errors, RFC 9457.
- `validateResponse`, and the `response` schema of `validated`, which check what you send.
- `validateCookies` and `validateSignedCookies`.
- `throwErrors` and `overwriteRequest` also as options of each middleware.
- `validateAsync` and the other functions with the `Async` suffix, for the schemas that use `external`.
- The options can be a function of the request, for example to set the `context`.
- `validationValues` has the types of the schemas.

### Fixed

- With `overwriteRequest`, the unknown keys removed by the schema stayed in the request. For example, `request.body` still had an `isAdmin` that the schema did not have.
- `overwriteRequest` did not change the query string in Express 5.
- `import validate from 'express-joi-validations'` did not return the function in the ES modules of Node.js.

## 0.1.0

- First version.
