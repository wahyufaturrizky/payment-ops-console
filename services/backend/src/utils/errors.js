class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (msg, details) => new AppError(400, 'VALIDATION_ERROR', msg, details);
const notFound = (what) => new AppError(404, 'NOT_FOUND', `${what} not found`);
const conflict = (code, msg, details) => new AppError(409, code, msg, details);

module.exports = { AppError, badRequest, notFound, conflict };
