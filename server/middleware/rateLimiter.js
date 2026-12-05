/**
 * Bon Lavazza - Sliding-Window Rate Limiter & DoS Prevention
 * Lightweight, zero-dependency, in-memory bucket limiter with automatic garbage collection.
 */

class RateLimiter {
  constructor(windowMs = 60000, maxRequests = 100, message = 'تم تجاوز الحد المسموح من الطلبات، يرجى المحاولة لاحقاً.') {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.message = message;
    this.hits = new Map();

    // Clean up expired buckets every 2 minutes
    setInterval(() => this.cleanup(), 2 * 60 * 1000).unref();
  }

  cleanup() {
    const now = Date.now();
    for (const [ip, timestamps] of this.hits.entries()) {
      const active = timestamps.filter(t => now - t < this.windowMs);
      if (active.length === 0) {
        this.hits.delete(ip);
      } else {
        this.hits.set(ip, active);
      }
    }
  }

  middleware() {
    return (req, res, next) => {
      // Get real client IP (supports proxies e.g. Cloudflare, Vercel, Nginx)
      const ip = req.headers['cf-connecting-ip'] || 
                 req.headers['x-forwarded-for']?.split(',')[0].trim() || 
                 req.socket.remoteAddress || 
                 'unknown';

      const now = Date.now();
      const timestamps = this.hits.get(ip) || [];
      const activeTimestamps = timestamps.filter(t => now - t < this.windowMs);

      if (activeTimestamps.length >= this.maxRequests) {
        const oldest = activeTimestamps[0];
        const retryAfterSec = Math.ceil((this.windowMs - (now - oldest)) / 1000);

        res.setHeader('Retry-After', retryAfterSec);
        return res.status(429).json({
          success: false,
          error: this.message,
          retryAfter: retryAfterSec
        });
      }

      activeTimestamps.push(now);
      this.hits.set(ip, activeTimestamps);

      res.setHeader('X-RateLimit-Limit', this.maxRequests);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, this.maxRequests - activeTimestamps.length));

      next();
    };
  }
}

module.exports = {
  createLimiter: (windowMs, max, msg) => new RateLimiter(windowMs, max, msg).middleware()
};
