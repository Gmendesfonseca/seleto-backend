// Measurement-only preload (node -r perf/no-throttle.js dist/main): the app ships a global
// ThrottlerGuard of 60 requests/minute per IP, which would answer a load test with 429s.
const { ThrottlerGuard } = require('@nestjs/throttler');
ThrottlerGuard.prototype.canActivate = async () => true;
