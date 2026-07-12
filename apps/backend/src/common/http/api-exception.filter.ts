import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';

type RequestWithId = Request & { id?: string };

interface ValidationMessage {
  field?: string;
  code: string;
  message: string;
}

interface NestErrorResponse {
  error?: string;
  message?: string | string[];
  statusCode?: number;
}

const isNestErrorResponse = (value: unknown): value is NestErrorResponse =>
  typeof value === 'object' && value !== null;

const hasHttpStatus = (value: unknown): value is { status: number } => {
  if (typeof value !== 'object' || value === null || !('status' in value)) {
    return false;
  }

  const status = value.status;
  return (
    typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
  );
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<RequestWithId>();
    const response = context.getResponse<Response>();

    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : hasHttpStatus(exception)
          ? exception.status
          : HttpStatus.INTERNAL_SERVER_ERROR;
    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const body = this.normaliseResponse(statusCode, exceptionResponse);

    response.status(statusCode).json({
      statusCode,
      code: body.code,
      message: body.message,
      ...(body.details.length > 0 ? { details: body.details } : {}),
      path: request.originalUrl,
      timestamp: new Date().toISOString(),
      requestId: request.id,
    });
  }

  private normaliseResponse(
    statusCode: number,
    exceptionResponse: string | object | undefined,
  ): { code: string; message: string; details: ValidationMessage[] } {
    if (statusCode === 500) {
      return {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
        details: [],
      };
    }

    if (statusCode === 503) {
      return {
        code: 'SERVICE_UNAVAILABLE',
        message: 'A required service is temporarily unavailable.',
        details: [],
      };
    }

    if (typeof exceptionResponse === 'string') {
      return {
        code: this.defaultCode(statusCode),
        message: exceptionResponse,
        details: [],
      };
    }

    if (isNestErrorResponse(exceptionResponse)) {
      const messages = Array.isArray(exceptionResponse.message)
        ? exceptionResponse.message
        : [];

      return {
        code:
          messages.length > 0
            ? 'VALIDATION_FAILED'
            : this.defaultCode(statusCode),
        message: this.resolveMessage(exceptionResponse, messages),
        details: messages.map((message) => ({
          code: 'INVALID_FIELD',
          message,
        })),
      };
    }

    return {
      code: this.defaultCode(statusCode),
      message: 'The request could not be completed.',
      details: [],
    };
  }

  private defaultCode(statusCode: number): string {
    if (statusCode === 413) {
      return 'PAYLOAD_TOO_LARGE';
    }

    return HttpStatus[statusCode] ?? 'HTTP_ERROR';
  }

  private resolveMessage(
    exceptionResponse: NestErrorResponse,
    validationMessages: string[],
  ): string {
    if (validationMessages.length > 0) {
      return 'The request contains invalid fields.';
    }

    if (typeof exceptionResponse.message === 'string') {
      return exceptionResponse.message;
    }

    return exceptionResponse.error ?? 'The request could not be completed.';
  }
}
