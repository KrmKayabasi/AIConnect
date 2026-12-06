"""FR-55 & FR-56 "Who to follow" user recommendations: ranking, fallback, bounds, and safety."""

from unittest.mock import patch

import pytest
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import AppException
from app.modules.account import repository as account_repository
from app.modules.account import service as account_service
from app.modules.account.models import UserInterest
from app.modules.post import repository as post_repository
from app.modules.post import service as post_service
from app.modules.post.models import Follow
from app.modules.recommendation import service as recommendation_service
from tests.factories import make_tag
from tests.postgres import requires_postgres

pytestmark = requires_postgres
ENDPOINT = "/api/v1/recommendations/users"
DEFAULT_PASSWORD = "Test_password_123"


def _add_interests(session: Session, user, tags) -> None:
    session.add_all([UserInterest(user_id=user.id, tag_id=tag.id) for tag in tags])
    session.flush()


def _add_follow(session: Session, follower, followee) -> None:
    session.add(Follow(follower_id=follower.id, followee_id=followee.id))
    session.flush()


def test_recommendations_fr55_inclusion_exclusion_ranking_tiebreak_and_determinism(
    client, session: Session, make_member, auth_headers
) -> None:
    tag_llm, tag_rag, tag_cv, tag_other = [make_tag(session) for _ in range(4)]

    caller = make_member(username="caller_u")
    _add_interests(session, caller, [tag_llm, tag_rag, tag_cv])

    # Followees of caller (excluded from recommendations)
    followee_1 = make_member(username="followee_1")
    followee_2 = make_member(username="followee_2")
    already_followed_star = make_member(username="followed_star")
    _add_interests(session, already_followed_star, [tag_llm, tag_rag, tag_cv])
    _add_follow(session, caller, followee_1)
    _add_follow(session, caller, followee_2)
    _add_follow(session, caller, already_followed_star)

    # Extra unrelated fans used to tune total follower counts
    fans = [make_member(username=f"fan_{i}") for i in range(6)]
    for fan in fans:
        _add_follow(session, fan, already_followed_star)

    # 1) Combined signals: 1 shared tag + 2 mutual follows = score 3, 2 followers
    cand_both = make_member(username="cand_both")
    _add_interests(session, cand_both, [tag_llm])
    _add_follow(session, followee_1, cand_both)
    _add_follow(session, followee_2, cand_both)

    # 2) Shared interests only: 2 shared tags + 0 mutual = score 2, 5 followers
    cand_tags = make_member(username="cand_tags")
    _add_interests(session, cand_tags, [tag_llm, tag_rag])
    for fan in fans[:5]:
        _add_follow(session, fan, cand_tags)

    # 3) Second-degree follow only: 0 shared + 2 mutual = score 2, 3 followers
    cand_mutual = make_member(username="cand_mutual")
    _add_follow(session, followee_1, cand_mutual)
    _add_follow(session, followee_2, cand_mutual)
    _add_follow(session, fans[0], cand_mutual)

    # 4 & 5) Equal combined score (1) AND equal follower_count (2): tie-breaker must use user_id asc
    tie_pair = sorted(
        [make_member(username="tie_a"), make_member(username="tie_b")],
        key=lambda u: u.id,
    )
    tie_low, tie_high = tie_pair
    for candidate in (tie_low, tie_high):
        _add_interests(session, candidate, [tag_cv])
        for fan in fans[:2]:
            _add_follow(session, fan, candidate)

    # 6) Second-degree follow only via 1 followee: score 1, 1 follower
    cand_one_mutual = make_member(username="cand_one_mutual")
    _add_follow(session, followee_1, cand_one_mutual)

    # 7) Unrelated user with many followers & non-matching tag -> MUST NOT appear under FR-55
    unrelated_popular = make_member(username="unrelated_popular")
    _add_interests(session, unrelated_popular, [tag_other])
    for fan in fans:
        _add_follow(session, fan, unrelated_popular)

    headers = auth_headers(caller)
    first_response = client.get(ENDPOINT, headers=headers)
    assert first_response.status_code == 200
    payload = first_response.json()

    expected_order = [
        str(cand_both.id),  # score=3, followers=2
        str(cand_tags.id),  # score=2, followers=5
        str(cand_mutual.id),  # score=2, followers=3
        str(tie_low.id),  # score=1, followers=2, lower UUID
        str(tie_high.id),  # score=1, followers=2, higher UUID
        str(cand_one_mutual.id),  # score=1, followers=1
    ]
    returned_ids = [item["id"] for item in payload["items"]]
    assert returned_ids == expected_order

    excluded_ids = {
        str(caller.id),
        str(followee_1.id),
        str(followee_2.id),
        str(already_followed_star.id),
        str(unrelated_popular.id),
    }
    assert set(returned_ids).isdisjoint(excluded_ids)

    for item in payload["items"]:
        assert set(item.keys()) == {
            "id",
            "username",
            "display_name",
            "avatar_url",
            "followed_by_me",
        }
        assert item["followed_by_me"] is False

    # Every returned candidate meets at least one FR-55 condition; repeat calls are identical
    for _ in range(4):
        repeat = client.get(ENDPOINT, headers=headers)
        assert repeat.status_code == 200
        assert repeat.json() == payload


def test_recommendations_fr56_fallback_for_new_and_nomatch_members(
    client, session: Session, make_member, auth_headers
) -> None:
    tag_a, tag_b = [make_tag(session) for _ in range(2)]

    # Users with varying follower counts; tie pair shares 1 follower for user_id tie-break
    popular_3 = make_member(username="popular_3")
    _add_interests(session, popular_3, [tag_b])

    popular_2 = make_member(username="popular_2")
    tie_pair = sorted(
        [make_member(username="zero_or_one_a"), make_member(username="zero_or_one_b")],
        key=lambda u: u.id,
    )
    tie_low, tie_high = tie_pair

    zero_followers = sorted(
        [make_member(username="fan_zero_1"), make_member(username="fan_zero_2")],
        key=lambda u: u.id,
    )

    # Create exact follower totals: popular_3=3, popular_2=2, tie_low=1, tie_high=1
    for fan in [popular_2, tie_low, tie_high]:
        _add_follow(session, fan, popular_3)
    for fan in [popular_3, zero_followers[0]]:
        _add_follow(session, fan, popular_2)
    _add_follow(session, popular_3, tie_low)
    _add_follow(session, popular_2, tie_high)

    # 1) New member: zero interests and zero follows -> FR-56 most-followed fallback
    newcomer = make_member(username="newcomer")
    res_newcomer = client.get(ENDPOINT, headers=auth_headers(newcomer))
    assert res_newcomer.status_code == 200
    assert [item["id"] for item in res_newcomer.json()["items"]] == [
        str(popular_3.id),
        str(popular_2.id),
        str(tie_low.id),
        str(tie_high.id),
        str(zero_followers[0].id),
        str(zero_followers[1].id),
    ]
    assert all(item["id"] != str(newcomer.id) for item in res_newcomer.json()["items"])

    # 2) Member with an unshared tag and a followee who follows nobody -> still falls back to FR-56
    no_match = make_member(username="nomatch")
    _add_interests(session, no_match, [tag_a])
    # Follow a member who follows nobody so no 2nd-degree candidates exist, yet they stay excluded.
    _add_follow(session, no_match, zero_followers[1])

    res_nomatch = client.get(ENDPOINT, headers=auth_headers(no_match))
    assert res_nomatch.status_code == 200
    nomatch_ids = [item["id"] for item in res_nomatch.json()["items"]]
    assert str(no_match.id) not in nomatch_ids
    assert str(zero_followers[1].id) not in nomatch_ids
    assert str(newcomer.id) in nomatch_ids
    assert nomatch_ids[:4] == [
        str(popular_3.id),
        str(popular_2.id),
        str(tie_low.id),
        str(tie_high.id),
    ]

    # When limit is smaller than number of followed candidates, only top-N followed users return
    res_top2 = client.get(ENDPOINT, params={"limit": 2}, headers=auth_headers(newcomer))
    assert res_top2.status_code == 200
    assert [item["id"] for item in res_top2.json()["items"]] == [
        str(popular_3.id),
        str(popular_2.id),
    ]


def test_recommendations_empty_when_no_eligible_users(
    client, session: Session, make_member, auth_headers
) -> None:
    caller = make_member(username="solo_user")
    res_solo = client.get(ENDPOINT, headers=auth_headers(caller))
    assert res_solo.status_code == 200
    assert res_solo.json() == {"items": []}

    only_other = make_member(username="only_other")
    _add_follow(session, caller, only_other)
    res_all_followed = client.get(ENDPOINT, headers=auth_headers(caller))
    assert res_all_followed.status_code == 200
    assert res_all_followed.json() == {"items": []}


def test_deleted_accounts_never_appear_in_candidates_or_fallback(
    client, session: Session, make_member, auth_headers
) -> None:
    tag = make_tag(session)
    caller = make_member(username="viewer_del")
    _add_interests(session, caller, [tag])

    # Shared-interest candidate who deletes their account
    deleted_cand = make_member(username="deleted_cand")
    _add_interests(session, deleted_cand, [tag])

    # Followee bridge -> mutual_target; deleting bridge removes second-degree path
    bridge = make_member(username="bridge_user")
    mutual_target = make_member(username="mutual_target")
    _add_follow(session, caller, bridge)
    _add_follow(session, bridge, mutual_target)

    # Newcomer observer and extra fan so `deleted_cand` appears ranked before deletion
    newcomer = make_member(username="newcomer_del")
    fan = make_member(username="fan_del")
    _add_follow(session, fan, deleted_cand)

    # Both `deleted_cand` and `mutual_target` have score=1 and follower_count=1
    expected_before = [str(id_) for id_ in sorted([deleted_cand.id, mutual_target.id])]
    assert [
        item["id"] for item in client.get(ENDPOINT, headers=auth_headers(caller)).json()["items"]
    ] == expected_before

    # Delete `deleted_cand` via real account deletion endpoint
    del_resp = client.post(
        "/api/v1/users/me/deletion",
        headers=auth_headers(deleted_cand),
        json={"password": DEFAULT_PASSWORD},
    )
    assert del_resp.status_code == 204

    after_cand_del = [
        item["id"] for item in client.get(ENDPOINT, headers=auth_headers(caller)).json()["items"]
    ]
    assert after_cand_del == [str(mutual_target.id)]

    # Verify deleted_cand is absent from FR-56 fallback too
    fallback_ids = [
        item["id"] for item in client.get(ENDPOINT, headers=auth_headers(newcomer)).json()["items"]
    ]
    assert str(deleted_cand.id) not in fallback_ids

    # Delete sole bridge followee -> mutual_target loses FR-55 match, falls back to FR-56
    del_bridge = client.post(
        "/api/v1/users/me/deletion",
        headers=auth_headers(bridge),
        json={"password": DEFAULT_PASSWORD},
    )
    assert del_bridge.status_code == 204

    final_ids = [
        item["id"] for item in client.get(ENDPOINT, headers=auth_headers(caller)).json()["items"]
    ]
    assert str(deleted_cand.id) not in final_ids
    assert str(bridge.id) not in final_ids


def test_recommendations_limit_validation_default_bounds_and_auth(
    client, session: Session, make_member, make_admin, auth_headers
) -> None:
    # Unauthenticated access -> 401
    guest_res = client.get(ENDPOINT)
    assert guest_res.status_code == 401

    tag = make_tag(session)
    caller = make_member(username="limit_caller")
    _add_interests(session, caller, [tag])
    for i in range(25):
        cand = make_member(username=f"cand_lim_{i:02d}")
        _add_interests(session, cand, [tag])

    headers = auth_headers(caller)

    # Default limit = 20
    default_res = client.get(ENDPOINT, headers=headers)
    assert default_res.status_code == 200
    assert len(default_res.json()["items"]) == 20

    # Valid lower & upper boundaries
    min_res = client.get(ENDPOINT, params={"limit": 1}, headers=headers)
    assert min_res.status_code == 200
    assert len(min_res.json()["items"]) == 1

    max_res = client.get(ENDPOINT, params={"limit": 50}, headers=headers)
    assert max_res.status_code == 200
    assert len(max_res.json()["items"]) == 25

    # Admin role is allowed cleanly (FR-55 applies to all authenticated users)
    admin = make_admin(username="admin_rec")
    admin_res = client.get(ENDPOINT, headers=auth_headers(admin))
    assert admin_res.status_code == 200
    assert len(admin_res.json()["items"]) == 20

    # Invalid limits -> 422 validation_error
    for bad_limit in (0, -1, 51, "not-an-int"):
        bad_res = client.get(ENDPOINT, params={"limit": bad_limit}, headers=headers)
        assert bad_res.status_code == 422, f"Expected 422 for limit={bad_limit}"
        assert bad_res.json()["code"] == "validation_error"


def test_recommendations_service_guards_and_error_translation(
    client, session: Session, make_member, auth_headers
) -> None:
    caller = make_member(username="err_caller")
    tag = make_tag(session)
    other = make_member(username="err_other")
    _add_interests(session, caller, [tag])
    _add_interests(session, other, [tag])
    headers = auth_headers(caller)

    for bad in (0, 51):
        with pytest.raises(AppException) as exc_info:
            recommendation_service.recommend_users(session, user_id=caller.id, limit=bad)
        assert exc_info.value.status_code == 422

    # Service-level 0-limit / empty helper guards
    assert account_service.list_user_ids(session, limit=0) == []
    assert post_service.most_followed_user_ids(session, limit=0) == []
    assert post_service.second_degree_follow_counts(session, follower_ids=[]) == {}
    assert post_service.follower_counts(session, []) == {}

    # Simulated DB errors in each underlying helper translate to 503 via HTTP
    for target in (
        (post_repository, "get_following_ids"),
        (account_repository, "count_shared_interest_users"),
        (post_repository, "count_followed_by_users"),
        (post_repository, "get_follower_counts"),
    ):
        mod, attr = target
        if attr == "count_followed_by_users":
            _add_follow(session, caller, make_member())
        with patch.object(mod, attr, side_effect=SQLAlchemyError("boom")):
            res = client.get(ENDPOINT, headers=headers)
            assert res.status_code == 503
            assert res.json()["code"] == "service_unavailable"

    no_cand = make_member(username="err_fallback")
    with patch.object(
        post_repository, "list_most_followed_user_ids", side_effect=SQLAlchemyError("boom")
    ):
        res = client.get(ENDPOINT, headers=auth_headers(no_cand))
        assert res.status_code == 503

    with (
        patch.object(post_repository, "list_most_followed_user_ids", return_value=[]),
        patch.object(account_repository, "list_user_ids", side_effect=SQLAlchemyError("boom")),
    ):
        res = client.get(ENDPOINT, headers=auth_headers(no_cand))
        assert res.status_code == 503
