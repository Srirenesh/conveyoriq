from collections import defaultdict
import threading
import time

import redis

from app.config import get_settings

MAX_ACCOUNT_FAILURES = 5
MAX_IP_FAILURES = 20
WINDOW_SECONDS = 300


class LoginRateLimiter:
    """Rate limiter for failed login attempts backed by pooled Redis with in-memory fallback."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._attempts: dict[str, list[float]] = defaultdict(list)
        self._pool_url: str | None = None
        self._pool: redis.ConnectionPool | None = None

    def _get_pool(self, redis_url: str) -> redis.ConnectionPool:
        with self._lock:
            if self._pool is None or self._pool_url != redis_url:
                if self._pool is not None:
                    self._pool.disconnect()
                self._pool_url = redis_url
                self._pool = redis.ConnectionPool.from_url(
                    redis_url,
                    max_connections=32,
                    socket_connect_timeout=0.3,
                    socket_timeout=0.3,
                    health_check_interval=30,
                )
            return self._pool

    def _redis_client(self) -> redis.Redis | None:
        settings = get_settings()
        try:
            client = redis.Redis(connection_pool=self._get_pool(settings.redis_url))
            client.ping()
            return client
        except Exception:
            return None

    @staticmethod
    def _keys(username: str, client_ip: str | None) -> tuple[str, str]:
        ip = (client_ip or "unknown").strip()
        user = username.strip().lower()
        return f"ciq:rl:acct:{user}:{ip}", f"ciq:rl:ip:{ip}"

    def _prune_mem(self, key: str, now: float) -> list[float]:
        cutoff = now - WINDOW_SECONDS
        kept = [ts for ts in self._attempts[key] if ts > cutoff]
        if kept:
            self._attempts[key] = kept
        else:
            self._attempts.pop(key, None)
        return kept

    def check_blocked(self, username: str, client_ip: str | None) -> int:
        """Return remaining lockout seconds if blocked, else 0."""
        acct_key, ip_key = self._keys(username, client_ip)
        client = self._redis_client()
        if client is not None:
            try:
                acct_count = int(client.get(acct_key) or 0)
                ip_count = int(client.get(ip_key) or 0)
                if acct_count >= MAX_ACCOUNT_FAILURES:
                    ttl = int(client.ttl(acct_key) or WINDOW_SECONDS)
                    return max(1, ttl)
                if ip_count >= MAX_IP_FAILURES:
                    ttl = int(client.ttl(ip_key) or WINDOW_SECONDS)
                    return max(1, ttl)
                return 0
            except Exception:
                pass
            finally:
                client.close()

        now = time.monotonic()
        with self._lock:
            acct_list = self._prune_mem(acct_key, now)
            ip_list = self._prune_mem(ip_key, now)
            if len(acct_list) >= MAX_ACCOUNT_FAILURES:
                return max(1, int(WINDOW_SECONDS - (now - acct_list[0])))
            if len(ip_list) >= MAX_IP_FAILURES:
                return max(1, int(WINDOW_SECONDS - (now - ip_list[0])))
        return 0

    def record_failure(self, username: str, client_ip: str | None) -> None:
        acct_key, ip_key = self._keys(username, client_ip)
        client = self._redis_client()
        if client is not None:
            try:
                pipe = client.pipeline()
                for key in (acct_key, ip_key):
                    pipe.incr(key)
                    pipe.expire(key, WINDOW_SECONDS, nx=True)
                pipe.execute()
                return
            except Exception:
                pass
            finally:
                client.close()

        now = time.monotonic()
        with self._lock:
            self._prune_mem(acct_key, now)
            self._prune_mem(ip_key, now)
            self._attempts[acct_key].append(now)
            self._attempts[ip_key].append(now)

    def clear_failures(self, username: str, client_ip: str | None) -> None:
        acct_key, _ = self._keys(username, client_ip)
        client = self._redis_client()
        if client is not None:
            try:
                client.delete(acct_key)
                return
            except Exception:
                pass
            finally:
                client.close()

        with self._lock:
            self._attempts.pop(acct_key, None)

    def reset_all(self) -> None:
        """Clear rate-limit counters in memory and Redis (for test isolation)."""
        with self._lock:
            self._attempts.clear()
        client = self._redis_client()
        if client is not None:
            try:
                keys = list(client.scan_iter("ciq:rl:*"))
                if keys:
                    client.delete(*keys)
            except Exception:
                pass
            finally:
                client.close()


login_rate_limiter = LoginRateLimiter()
