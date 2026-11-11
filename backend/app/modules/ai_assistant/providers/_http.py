"""Shared HTTP execution, bounded retries, and error mapping for external model APIs.

Implements exponential backoff with jitter, retryable vs. non-retryable status filtering,
and mapping of HTTP/network exceptions to domain ProviderError instances.
"""

import asyncio
import random
from typing import Any

import httpx

from .errors import (
    ProviderBadResponse,
    ProviderRateLimited,
    ProviderTimeout,
    ProviderUnavailable,
)


async def execute_http_request(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    headers: dict[str, str],
    json_data: dict[str, Any],
    timeout_seconds: float = 60.0,
    max_retries: int = 2,
    base_backoff: float = 0.5,
) -> dict[str, Any]:
    """Execute an HTTP request with bounded retries and status/exception mapping.

    Retries only on:
    - Timeouts (httpx.TimeoutException)
    - 429 Rate limited (HTTP 429)
    - 5xx Server errors (HTTP 500-599) and network connection drops (httpx.NetworkError)

    Never retried:
    - 400 Bad Request and all other 4xx client errors
    - Malformed response JSON
    """
    total_attempts = 1 + max(0, max_retries)
    attempt = 0

    while attempt < total_attempts:
        attempt += 1
        is_last_attempt = attempt >= total_attempts

        try:
            response = await client.request(
                method=method,
                url=url,
                headers=headers,
                json=json_data,
                timeout=timeout_seconds,
            )

            # 2xx: Success (200 OK, 201 Created, 204 No Content, etc.)
            if 200 <= response.status_code < 300:
                if response.status_code == 204:
                    return {}
                try:
                    return response.json()
                except Exception as exc:
                    msg = (
                        f"Provider returned HTTP {response.status_code} with non-JSON body: "
                        f"{response.text[:200]}"
                    )
                    raise ProviderBadResponse(
                        msg,
                        status_code=response.status_code,
                        retryable=False,
                    ) from exc

            # 429: Rate limited -> Retryable with backoff
            if response.status_code == 429:
                if is_last_attempt:
                    msg = f"Provider rate limit exceeded (HTTP 429): {response.text[:200]}"
                    raise ProviderRateLimited(
                        msg,
                        status_code=429,
                        retryable=False,
                    )
                retry_after = 0.0
                retry_after_header = response.headers.get("retry-after")
                if retry_after_header:
                    try:
                        retry_after = float(retry_after_header)
                    except ValueError:
                        pass
                computed_backoff = base_backoff * (2 ** (attempt - 1)) + random.uniform(0.01, 0.05)
                backoff = max(retry_after, computed_backoff)
                await asyncio.sleep(backoff)
                continue

            # 5xx: Server errors -> Retryable with backoff
            if 500 <= response.status_code < 600:
                if is_last_attempt:
                    msg = (
                        f"Provider unavailable (HTTP {response.status_code}): "
                        f"{response.text[:200]}"
                    )
                    raise ProviderUnavailable(
                        msg,
                        status_code=response.status_code,
                        retryable=True,
                    )
                backoff = base_backoff * (2 ** (attempt - 1)) + random.uniform(0.01, 0.05)
                await asyncio.sleep(backoff)
                continue

            # 4xx: Client errors (400, 401, 403, 404, 422, etc.) -> NEVER RETRIED
            # 3xx: Unexpected redirects -> NEVER RETRIED
            msg = (
                f"Provider rejected request with HTTP {response.status_code}: "
                f"{response.text[:200]}"
            )
            raise ProviderBadResponse(
                msg,
                status_code=response.status_code,
                retryable=False,
            )

        except (ProviderBadResponse, ProviderRateLimited, ProviderUnavailable, ProviderTimeout):
            raise

        except httpx.TimeoutException as exc:
            if is_last_attempt:
                msg = f"Provider request timed out after {timeout_seconds}s"
                raise ProviderTimeout(
                    msg,
                    status_code=408,
                    retryable=True,
                ) from exc
            backoff = base_backoff * (2 ** (attempt - 1)) + random.uniform(0.01, 0.05)
            await asyncio.sleep(backoff)

        except (httpx.NetworkError, httpx.RequestError) as exc:
            if is_last_attempt:
                msg = f"Network connection error contacting provider: {exc}"
                raise ProviderUnavailable(
                    msg,
                    status_code=503,
                    retryable=True,
                ) from exc
            backoff = base_backoff * (2 ** (attempt - 1)) + random.uniform(0.01, 0.05)
            await asyncio.sleep(backoff)

        except Exception as exc:
            if is_last_attempt:
                msg = f"Unexpected error contacting provider: {exc}"
                raise ProviderUnavailable(
                    msg,
                    status_code=500,
                    retryable=False,
                ) from exc
            backoff = base_backoff * (2 ** (attempt - 1)) + random.uniform(0.01, 0.05)
            await asyncio.sleep(backoff)

    # Fallback guard
    msg = f"Provider call failed after {total_attempts} attempts"
    raise ProviderUnavailable(msg, status_code=503)
