import { context, propagation, Span, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';

const tracer = trace.getTracer('seleto-backend');

/** W3C traceparent of the active span, or null when tracing is off (no SDK registered). */
export function currentTraceparent(): string | null {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent ?? null;
}

interface SpanOptions {
  kind?: SpanKind;
  parentTraceparent?: string | null;
  attributes?: Record<string, string | number>;
}

/** Runs `work` inside a new span, parented to `parentTraceparent` when given. */
export async function withSpan<T>(
  name: string,
  options: SpanOptions,
  work: (span: Span) => Promise<T>,
): Promise<T> {
  const parent = options.parentTraceparent
    ? propagation.extract(context.active(), { traceparent: options.parentTraceparent })
    : context.active();

  return tracer.startActiveSpan(
    name,
    { kind: options.kind ?? SpanKind.INTERNAL, attributes: options.attributes },
    parent,
    async (span) => {
      try {
        return await work(span);
      } catch (error) {
        span.recordException(error as Error);
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    },
  );
}
