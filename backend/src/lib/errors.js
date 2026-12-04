export class AppError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (msg, code) => new AppError(400, msg, code);
export const unauthorized = (msg = 'No autenticado', code) => new AppError(401, msg, code);
export const forbidden = (msg = 'No tienes permiso para esta acción', code) => new AppError(403, msg, code);
export const notFound = (msg = 'Recurso no encontrado') => new AppError(404, msg);
export const conflict = (msg, code) => new AppError(409, msg, code);
