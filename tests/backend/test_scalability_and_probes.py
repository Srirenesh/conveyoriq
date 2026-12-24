from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from services.rate_limit import LoginRateLimiter


def test_liveness_and_readiness_probes_and_served_by_header(client: TestClient) -> None:
    live = client.get("/api/v1/health/live")
    assert live.status_code == 200
    assert live.json()["status"] == "alive"
    assert live.headers.get("x-served-by")

    ready = client.get("/api/v1/health/ready")
    assert ready.status_code == 200
    assert ready.json() == {"status": "ready", "database": "connected"}
    assert ready.headers.get("x-served-by")


def test_concurrent_health_requests_succeed(client: TestClient) -> None:
    def fetch_once(_: int) -> int:
        return client.get("/api/v1/health").status_code

    with ThreadPoolExecutor(max_workers=8) as pool:
        codes = list(pool.map(fetch_once, range(20)))

    assert codes == [200] * 20


def test_rate_limiter_reuses_connection_pool() -> None:
    limiter = LoginRateLimiter()
    pool_a = limiter._get_pool("redis://127.0.0.1:6379/0")
    pool_b = limiter._get_pool("redis://127.0.0.1:6379/0")
    assert pool_a is pool_b
