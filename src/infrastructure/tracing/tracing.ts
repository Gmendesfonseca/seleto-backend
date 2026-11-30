import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';

/**
 * Starts OpenTelemetry when OTEL_TRACING_ENABLED=true. It must run before any other import in
 * main.ts so the http and pg instrumentations can patch those modules. Off by default, which
 * leaves the @opentelemetry/api calls as no-ops.
 */
export function startTracing(): NodeSDK | null {
  if (process.env.OTEL_TRACING_ENABLED !== 'true') {
    return null;
  }

  const baseUrl = process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'http://localhost:4318';
  const sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME ?? 'seleto-backend',
    traceExporter: new OTLPTraceExporter({ url: `${baseUrl.replace(/\/$/, '')}/v1/traces` }),
    instrumentations: [
      new HttpInstrumentation(),
      new PgInstrumentation({ requireParentSpan: true }),
    ],
  });
  sdk.start();

  // Flush pending spans, then re-send the signal now that this once-handler is gone.
  process.once('SIGTERM', () => {
    void sdk.shutdown().finally(() => process.kill(process.pid, 'SIGTERM'));
  });
  return sdk;
}
