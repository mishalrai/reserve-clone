import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';

/** Postgres SQLSTATE for an exclusion-constraint violation (overlapping allocation). */
const EXCLUSION_VIOLATION = '23P01';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      res.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, code: 'CONFLICT', message: 'Already exists' });
        return;
      }
      if (exception.code === 'P2025') {
        res.status(HttpStatus.NOT_FOUND).json({ statusCode: 404, message: 'Not found' });
        return;
      }
      // The database could not start or finish the transaction in time: the server is busy, the
      // request did nothing, and it is safe to try again.
      if (exception.code === 'P2028' || exception.code === 'P2024') {
        res.setHeader('Retry-After', '2');
        res.status(HttpStatus.SERVICE_UNAVAILABLE).json({ statusCode: 503, code: 'BUSY', message: 'We are busy right now. Please try again in a moment.' });
        return;
      }
      if (exception.code === 'P2003') {
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, code: 'IN_USE', message: 'Referenced by other records' });
        return;
      }
    }

    // The request passed validation but still did not fit the data model (typically `null` for a
    // field that cannot be empty). That is the caller's mistake, not a server fault.
    if (exception instanceof Prisma.PrismaClientValidationError) {
      res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, code: 'INVALID_VALUE', message: 'One of the values sent is not allowed for its field' });
      return;
    }

    if (isExclusionViolation(exception)) {
      res.status(HttpStatus.CONFLICT).json({ statusCode: 409, code: 'UNAVAILABLE', message: 'Vehicle is not available for the selected time' });
      return;
    }

    // Never leak internals; the detail goes to the log only. The request id is the one thing
    // returned, so that whoever reports the failure can quote it and we can find the log line.
    const id = http.getRequest<Request>()?.id;
    const requestId = typeof id === 'string' || typeof id === 'number' ? String(id) : undefined;
    this.logger.error({ requestId, err: exception instanceof Error ? exception : new Error(String(exception)) }, 'Unhandled exception');
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Internal server error', ...(requestId ? { requestId } : {}) });
  }
}

export function isExclusionViolation(e: unknown): boolean {
  const text = e instanceof Error ? `${(e as any).code ?? ''} ${(e as any).meta?.code ?? ''} ${e.message}` : '';
  return text.includes(EXCLUSION_VIOLATION) || text.includes('VehicleAllocation_no_overlap');
}
