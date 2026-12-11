import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';

/** Consistent JSON errors; never leaks stack traces or SQL to clients. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<{ method: string; url: string }>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Something went wrong. Please try again.';
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse() as any;
      message = typeof body === 'string' ? body : body?.message ?? exception.message;
      // Rate limits: the throttler's own text ("ThrottlerException: Too Many Requests") is not meant for customers.
      if (status === HttpStatus.TOO_MANY_REQUESTS) message = 'Too many attempts. Please wait a few minutes and try again.';
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') { status = HttpStatus.CONFLICT; message = 'A record with these details already exists.'; }
      else if (exception.code === 'P2025') { status = HttpStatus.NOT_FOUND; message = 'Record not found.'; }
      else if (exception.code === 'P2003') { status = HttpStatus.CONFLICT; message = 'This record is linked to other data and cannot be changed.'; }
      else this.log.error(`${req.method} ${req.url} prisma ${exception.code}: ${exception.message}`);
    } else {
      this.log.error(`${req.method} ${req.url}: ${(exception as Error)?.stack ?? exception}`);
    }
    if (res.headersSent) return;
    res.status(status).json({ statusCode: status, message });
  }
}
