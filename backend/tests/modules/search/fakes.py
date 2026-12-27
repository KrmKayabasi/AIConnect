"""In-memory stand-ins for Elasticsearch and the Kafka consumer used by the search tests.

`FakeElasticsearch` implements the part of the client API the search repository uses and
enforces `dynamic: strict` mappings, so a document with an unmapped (for example private)
field fails here exactly as it would on a real cluster. Its `search` is a small stand-in for
the keyword search: whole-word, case-insensitive matching with the requested field boosts,
term filters, the requested sort, and highlights escaped as the `html` encoder escapes them.
"""

from __future__ import annotations

import re
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from elastic_transport import ApiResponseMeta, HttpHeaders, NodeConfig
from elastic_transport import ConnectionError as ESConnectionError
from elasticsearch import ApiError, BadRequestError, NotFoundError

from app.core.kafka import ConsumedMessage, EventEnvelope, build_event_envelope


def api_error(cls: type[ApiError], status: int, error_type: str) -> ApiError:
    """An Elasticsearch error as the client raises it for an HTTP error response."""
    meta = ApiResponseMeta(
        status=status,
        http_version="1.1",
        headers=HttpHeaders(),
        duration=0.0,
        node=NodeConfig("http", "localhost", 9200),
    )
    return cls(error_type, meta, {"error": {"type": error_type, "reason": error_type}})


def connection_error() -> ESConnectionError:
    return ESConnectionError("Connection refused")


@dataclass
class FakeIndex:
    mappings: dict[str, Any]
    docs: dict[str, dict[str, Any]] = field(default_factory=dict)


@dataclass
class FakeState:
    indices: dict[str, FakeIndex] = field(default_factory=dict)
    # Every operation raises a connection error while the cluster is "down".
    down: bool = False
    # Errors raised by the next write operations, one per operation.
    fail_next: deque[Exception] = field(default_factory=deque)
    writes: list[tuple[str, str]] = field(default_factory=list)
    refreshes: int = 0
    # Errors raised by the next searches, one per search.
    fail_search: deque[Exception] = field(default_factory=deque)
    # The keyword arguments of every search call, and the timeout of its client view.
    searches: list[dict[str, Any]] = field(default_factory=list)
    request_timeouts: list[float | None] = field(default_factory=list)


_WORD = re.compile(r"\w+")
# What Lucene's SimpleHTMLEncoder (`encoder: "html"`) escapes.
_HTML_ESCAPES = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
    "/": "&#x2F;",
}


def html_encode(text: str) -> str:
    return "".join(_HTML_ESCAPES.get(char, char) for char in text)


def _words(text: str) -> list[str]:
    return [word.lower() for word in _WORD.findall(text)]


def _hit(word: str, terms: set[str], prefix: str | None) -> bool:
    word = word.lower()
    return word in terms or (prefix is not None and word.startswith(prefix))


def _highlighted(
    value: str, terms: set[str], pre: str, post: str, prefix: str | None = None
) -> str:
    out: list[str] = []
    position = 0
    for found in _WORD.finditer(value):
        out.append(html_encode(value[position : found.start()]))
        word = found.group()
        out.append(
            f"{pre}{html_encode(word)}{post}" if _hit(word, terms, prefix) else html_encode(word)
        )
        position = found.end()
    out.append(html_encode(value[position:]))
    return "".join(out)


def _matches(source: dict[str, Any], query: dict[str, Any]) -> bool:
    if "term" in query:
        ((name, value),) = query["term"].items()
        stored = source.get(name)
        return value in stored if isinstance(stored, list) else stored == value
    if "range" in query:
        ((name, bounds),) = query["range"].items()
        stored = source.get(name)
        return stored is not None and datetime.fromisoformat(stored) < datetime.fromisoformat(
            bounds["lt"]
        )
    raise AssertionError(f"Unsupported fake query: {query}")


class FakeIndices:
    def __init__(self, client: FakeElasticsearch) -> None:
        self._client = client

    @property
    def _state(self) -> FakeState:
        return self._client.state

    def exists(self, *, index: str) -> bool:
        self._client.check_up()
        return index in self._state.indices

    def create(self, *, index: str, settings: dict[str, Any], mappings: dict[str, Any]) -> dict:
        self._client.check_up()
        if index in self._state.indices:
            raise api_error(BadRequestError, 400, "resource_already_exists_exception")
        assert mappings["dynamic"] == "strict"
        self._state.indices[index] = FakeIndex(mappings=mappings)
        return {"acknowledged": True}

    def delete(self, *, index: str) -> dict:
        self._client.check_up()
        if index not in self._state.indices:
            return self._client.missing("index_not_found_exception")
        del self._state.indices[index]
        return {"acknowledged": True}

    def refresh(self, *, index: list[str] | str) -> dict:
        self._client.check_up()
        self._state.refreshes += 1
        return {}


class FakeElasticsearch:
    """Shares one `FakeState` between the client and its `options(...)` views."""

    def __init__(
        self,
        state: FakeState | None = None,
        *,
        ignore: tuple[int, ...] = (),
        request_timeout: float | None = None,
    ) -> None:
        self.state = state or FakeState()
        self._ignore = ignore
        self._request_timeout = request_timeout
        self.indices = FakeIndices(self)

    # --- Helpers ---------------------------------------------------------------------

    def options(
        self,
        *,
        ignore_status: int | tuple[int, ...] = (),
        request_timeout: float | None = None,
    ) -> FakeElasticsearch:
        ignore = (ignore_status,) if isinstance(ignore_status, int) else tuple(ignore_status)
        return FakeElasticsearch(self.state, ignore=ignore, request_timeout=request_timeout)

    def check_up(self) -> None:
        if self.state.down:
            raise connection_error()

    def _before_write(self, operation: str, target: str) -> None:
        self.check_up()
        if self.state.fail_next:
            raise self.state.fail_next.popleft()
        self.state.writes.append((operation, target))

    def missing(self, error_type: str) -> dict:
        if 404 in self._ignore:
            return {"result": "not_found"}
        raise api_error(NotFoundError, 404, error_type)

    def _index(self, name: str) -> FakeIndex:
        try:
            return self.state.indices[name]
        except KeyError:
            raise api_error(NotFoundError, 404, "index_not_found_exception") from None

    def _validate(self, index: FakeIndex, source: dict[str, Any]) -> None:
        unmapped = set(source) - set(index.mappings["properties"])
        if unmapped:
            raise api_error(BadRequestError, 400, "strict_dynamic_mapping_exception")

    # --- Client API ------------------------------------------------------------------

    def ping(self) -> bool:
        return not self.state.down

    def index(self, *, index: str, id: str, document: dict[str, Any]) -> dict:
        self._before_write("index", id)
        target = self._index(index)
        self._validate(target, document)
        target.docs[id] = dict(document)
        return {"result": "created"}

    def delete(self, *, index: str, id: str) -> dict:
        self._before_write("delete", id)
        target = self._index(index)
        if target.docs.pop(id, None) is None:
            return self.missing("not_found")
        return {"result": "deleted"}

    def delete_by_query(
        self, *, index: list[str], query: dict[str, Any], conflicts: str, refresh: bool
    ) -> dict:
        assert conflicts == "proceed"
        self._before_write("delete_by_query", ",".join(index))
        deleted = 0
        for name in index:
            target = self._index(name)
            for doc_id in [i for i, s in target.docs.items() if _matches(s, query)]:
                del target.docs[doc_id]
                deleted += 1
        return {"deleted": deleted, "failures": []}

    def bulk(self, *, operations: list[dict[str, Any]]) -> dict:
        self._before_write("bulk", str(len(operations) // 2))
        items: list[dict[str, Any]] = []
        errors = False
        for action, source in zip(operations[::2], operations[1::2], strict=True):
            meta = action["index"]
            target = self._index(meta["_index"])
            try:
                self._validate(target, source)
            except ApiError as exc:
                errors = True
                items.append({"index": {"_id": meta["_id"], "status": 400, "error": exc.error}})
                continue
            target.docs[meta["_id"]] = dict(source)
            items.append({"index": {"_id": meta["_id"], "status": 201}})
        return {"errors": errors, "items": items}

    def search(
        self,
        *,
        index: list[str],
        query: dict[str, Any],
        sort: list[dict[str, Any]],
        from_: int,
        size: int,
        track_total_hits: bool,
        source: bool,
        highlight: dict[str, Any],
    ) -> dict:
        self.check_up()
        self.state.searches.append(
            {
                "index": list(index),
                "query": query,
                "sort": sort,
                "from_": from_,
                "size": size,
                "track_total_hits": track_total_hits,
                "source": source,
                "highlight": highlight,
            }
        )
        self.state.request_timeouts.append(self._request_timeout)
        if self.state.fail_search:
            raise self.state.fail_search.popleft()

        ((dis_max),) = [clause["dis_max"] for clause in query["bool"]["must"]]
        full = dis_max["queries"][0]["multi_match"]
        assert full["type"] == "best_fields"
        filters = query["bool"]["filter"]
        terms = set(_words(full["query"]))

        def _boosts(clause: dict[str, Any]) -> dict[str, float]:
            out: dict[str, float] = {}
            for spec in clause["fields"]:
                name, _, boost = spec.partition("^")
                out[name] = float(boost or 1)
            return out

        boosts = _boosts(full)
        # `bool_prefix`: every word but the last matches whole, the last also as a prefix.
        prefix_boosts: dict[str, float] = {}
        prefix: str | None = None
        for extra in dis_max["queries"][1:]:
            clause = extra["multi_match"]
            assert clause["type"] == "bool_prefix"
            prefix_boosts = _boosts(clause)
            words = _words(clause["query"])
            prefix = words[-1] if words else None
        pre, post = highlight["pre_tags"][0], highlight["post_tags"][0]

        matches: list[dict[str, Any]] = []
        for name in index:
            target = self._index(name)
            mapped = target.mappings["properties"]
            for doc_id, source_doc in target.docs.items():
                if not all(_matches(source_doc, clause) for clause in filters):
                    continue
                score = 0.0
                prefix_score = 0.0
                fragments: dict[str, list[str]] = {}
                for field_name, boost in boosts.items():
                    value = source_doc.get(field_name)
                    if field_name not in mapped or not isinstance(value, str):
                        continue
                    hits = sum(1 for word in _words(value) if word in terms)
                    if hits:
                        score += boost * hits
                        if field_name in highlight["fields"]:
                            fragments[field_name] = [_highlighted(value, terms, pre, post)]
                for field_name, boost in prefix_boosts.items():
                    value = source_doc.get(field_name)
                    if field_name not in mapped or not isinstance(value, str):
                        continue
                    hits = sum(1 for word in _words(value) if _hit(word, terms, prefix))
                    if hits:
                        prefix_score += boost * hits
                        if field_name in highlight["fields"]:
                            fragments[field_name] = [_highlighted(value, terms, pre, post, prefix)]
                score = max(score, prefix_score)
                if score:
                    matches.append(
                        {
                            "_index": name,
                            "_id": doc_id,
                            "_score": score,
                            "highlight": fragments,
                            "created_at": datetime.fromisoformat(source_doc["created_at"]),
                        }
                    )

        assert [list(item) for item in sort] == [["_score"], ["created_at"], ["id"]]
        matches.sort(key=lambda hit: hit["_id"])
        matches.sort(key=lambda hit: (hit["_score"], hit["created_at"]), reverse=True)
        page = [
            {key: value for key, value in hit.items() if key != "created_at"}
            for hit in matches[from_ : from_ + size]
        ]
        return {"hits": {"total": {"value": len(matches), "relation": "eq"}, "hits": page}}

    # --- Test helpers ----------------------------------------------------------------

    def docs(self, index: str) -> dict[str, dict[str, Any]]:
        return self.state.indices[index].docs


class FakeConsumer:
    """A Kafka consumer over a fixed list of messages, with commits and seeks."""

    def __init__(self, messages: list[ConsumedMessage] | None = None) -> None:
        self.pending: deque[ConsumedMessage] = deque(messages or [])
        self.committed: list[int] = []
        self.seeks: list[int] = []
        self.closed = False
        self.fail_poll: deque[Exception] = deque()
        self.fail_seek = False
        self.fail_commit = False

    def add(self, message: ConsumedMessage) -> None:
        self.pending.append(message)

    def poll(self, timeout_seconds: float = 1.0) -> ConsumedMessage | None:
        if self.fail_poll:
            raise self.fail_poll.popleft()
        return self.pending.popleft() if self.pending else None

    def commit(self, message: ConsumedMessage | None = None, *, asynchronous: bool = False) -> None:
        assert message is not None and asynchronous is False
        if self.fail_commit:
            from app.core.kafka import KafkaConsumeError

            raise KafkaConsumeError("commit failed")
        self.committed.append(message.offset)

    def seek(self, message: ConsumedMessage) -> None:
        if self.fail_seek:
            from app.core.kafka import KafkaConsumeError

            raise KafkaConsumeError("seek failed")
        self.seeks.append(message.offset)
        self.pending.appendleft(message)

    def close(self) -> None:
        self.closed = True


def message_for(
    envelope: EventEnvelope | None = None,
    *,
    offset: int = 0,
    value: bytes | None = None,
    partition: int = 0,
) -> ConsumedMessage:
    """A consumed `content.events` message carrying `envelope` (or raw `value`)."""
    raw = value if value is not None else envelope.model_dump_json().encode()  # type: ignore[union-attr]
    return ConsumedMessage(
        topic="content.events",
        partition=partition,
        offset=offset,
        key=envelope.entity_id if envelope is not None else None,
        value=raw,
        raw=None,
    )


def event(event_type: str, entity_id: object) -> EventEnvelope:
    entity_type = event_type.split(".", 1)[0]
    return build_event_envelope(
        event_type=event_type, entity_type=entity_type, entity_id=str(entity_id)
    )
