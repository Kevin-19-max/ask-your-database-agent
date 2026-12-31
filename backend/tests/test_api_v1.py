from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import ApiSettings
from app.main import create_app
from app.seed import apply_seed, load_seed
from app.targets.factory import TargetDatabaseSettings
from app.targets.sample import create_sample

SEED = Path(__file__).resolve().parents[2] / "database" / "seeds" / "v1_demo.json"
OWNER = "amara.owner@demo.local"
REGULAR = "jonas.weber@demo.local"
OTHER_REGULAR = "priya.nair@demo.local"
PENDING_APPLICANT = "lena.fischer@demo.local"
NEW_APPLICANT = "noor.haddad@demo.local"
DEV = ApiSettings(environment="development", dev_personas=True)


class FixedGenerator:
    def generate(self, question, schema):
        return {
            "Which products are in stock?": "SELECT name, units_in_stock FROM products WHERE units_in_stock > 0 ORDER BY name",
            "Which products are out of stock?": "SELECT name,category FROM products WHERE units_in_stock=0",
            "Where are our customers located?": "SELECT name,country FROM customers ORDER BY country,name",
            "How many orders are there by status?": "SELECT status, COUNT(*) AS orders FROM orders GROUP BY status ORDER BY status",
            "Remove all products": "DELETE FROM products",
        }.get(question)


@pytest.fixture
def seeded(sqlite_database, tmp_path, monkeypatch):
    apply_seed(sqlite_database, load_seed(SEED))
    monkeypatch.setenv("AYDA_TARGET_SQLITE_ROOT", str(tmp_path / "targets"))
    create_sample()
    return TargetDatabaseSettings(sqlite_root=tmp_path / "targets", sqlite_database="sample.db")


@pytest.fixture
def client(sqlite_settings, seeded):
    application = create_app(
        sqlite_settings, api_settings=DEV, target_settings=seeded, provider=FixedGenerator()
    )
    with TestClient(application) as test_client:
        yield test_client


def as_(identifier):
    return {"X-AYDA-Dev-Persona": identifier}


def assert_error(response, status, code):
    assert response.status_code == status, response.text
    body = response.json()["error"]
    assert body["code"] == code
    assert body["correlation_id"] == response.headers["X-Correlation-ID"]


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/me",
        "/api/v1/workspace",
        "/api/v1/workspace/members",
        "/api/v1/queries",
        "/api/v1/access-requests/mine",
    ],
)
def test_requests_without_a_known_identity_are_unauthenticated(client, path):
    assert_error(client.get(path), 401, "not_authenticated")
    assert_error(client.get(path, headers=as_("nobody@demo.local")), 401, "not_authenticated")


def test_without_dev_personas_every_request_is_unauthenticated(sqlite_settings, seeded):
    application = create_app(
        sqlite_settings,
        api_settings=ApiSettings(environment="development"),
        target_settings=seeded,
    )
    with TestClient(application) as test_client:
        assert_error(test_client.get("/api/v1/me", headers=as_(OWNER)), 401, "not_authenticated")
        assert_error(test_client.get("/api/v1/dev/personas"), 404, "not_found")


def test_dev_personas_are_refused_outside_development():
    with pytest.raises(ValidationError):
        ApiSettings(environment="production", dev_personas=True)
    with pytest.raises(ValidationError):
        ApiSettings(environment="test", dev_personas=True)


def test_persona_list_comes_from_the_seeded_database(client):
    personas = {
        p["sign_in_identifier"]: p["role"] for p in client.get("/api/v1/dev/personas").json()
    }
    assert personas[OWNER] == "owner"
    assert sorted(personas.values()).count("regular_user") == 3
    assert sorted(personas.values()).count("applicant") == 3


@pytest.mark.parametrize(
    "identifier, role, has_request",
    [
        (OWNER, "owner", False),
        (REGULAR, "regular_user", False),
        (PENDING_APPLICANT, "applicant", True),
        (NEW_APPLICANT, "applicant", False),
    ],
)
def test_me_reports_server_derived_role(client, identifier, role, has_request):
    body = client.get("/api/v1/me", headers=as_(identifier)).json()
    assert body["role"] == role and body["user"]["sign_in_identifier"] == identifier
    if role == "applicant":
        assert body["workspace"] is None
    else:
        assert body["workspace"]["name"] == "Northwind Trading"
    assert (body["access_request"] is not None) == has_request
    assert body["identity_mode"] == "development_persona"


def test_workspace_connection_details_are_owner_only_and_never_secret(client):
    owner = client.get("/api/v1/workspace", headers=as_(OWNER)).json()
    regular = client.get("/api/v1/workspace", headers=as_(REGULAR)).json()
    assert owner["connection"] == {
        "status": "connected",
        "provider": "sqlite",
        "database": "sample.db",
    }
    assert regular["connection"] == {"status": "connected", "provider": None, "database": None}
    assert "targets" not in str(owner)
    assert_error(
        client.get("/api/v1/workspace", headers=as_(PENDING_APPLICANT)),
        403,
        "workspace_access_denied",
    )


def test_members_are_visible_to_the_owner_only(client):
    members = client.get("/api/v1/workspace/members", headers=as_(OWNER)).json()
    assert {m["sign_in_identifier"]: m["role"] for m in members}[OWNER] == "owner"
    assert len(members) == 4
    for identifier in (REGULAR, PENDING_APPLICANT):
        assert_error(
            client.get("/api/v1/workspace/members", headers=as_(identifier)),
            403,
            "workspace_access_denied",
        )


def test_owner_approves_request_and_applicant_becomes_regular_user(client):
    pending = client.get(
        "/api/v1/workspace/access-requests?status=pending", headers=as_(OWNER)
    ).json()
    assert len(pending) == 2
    lena = next(r for r in pending if r["requester"] == PENDING_APPLICANT)
    assert_error(
        client.post(
            f"/api/v1/workspace/access-requests/{lena['id']}/approve", headers=as_(REGULAR)
        ),
        403,
        "workspace_access_denied",
    )
    approved = client.post(
        f"/api/v1/workspace/access-requests/{lena['id']}/approve", headers=as_(OWNER)
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved" and approved.json()["decided_at"]
    assert client.get("/api/v1/me", headers=as_(PENDING_APPLICANT)).json()["role"] == "regular_user"
    assert_error(
        client.post(f"/api/v1/workspace/access-requests/{lena['id']}/reject", headers=as_(OWNER)),
        404,
        "not_found",
    )


def test_owner_rejects_request_and_applicant_can_request_again(client):
    pending = client.get(
        "/api/v1/workspace/access-requests?status=pending", headers=as_(OWNER)
    ).json()
    sam = next(r for r in pending if r["requester"] != PENDING_APPLICANT)
    rejected = client.post(
        f"/api/v1/workspace/access-requests/{sam['id']}/reject", headers=as_(OWNER)
    ).json()
    assert rejected["status"] == "rejected"
    mine = client.get("/api/v1/access-requests/mine", headers=as_(sam["requester"])).json()
    assert mine["status"] == "rejected"
    assert client.post("/api/v1/access-requests", headers=as_(sam["requester"])).status_code == 201


def test_applicant_creates_one_pending_request(client):
    assert client.get("/api/v1/access-requests/mine", headers=as_(NEW_APPLICANT)).json() is None
    created = client.post("/api/v1/access-requests", headers=as_(NEW_APPLICANT))
    assert created.status_code == 201 and created.json()["status"] == "pending"
    assert_error(
        client.post("/api/v1/access-requests", headers=as_(NEW_APPLICANT)),
        409,
        "access_request_conflict",
    )
    assert_error(
        client.post("/api/v1/access-requests", headers=as_(PENDING_APPLICANT)),
        409,
        "access_request_conflict",
    )
    assert_error(
        client.post("/api/v1/access-requests", headers=as_(REGULAR)), 409, "access_request_conflict"
    )
    mine = client.get("/api/v1/access-requests/mine", headers=as_(NEW_APPLICANT)).json()
    assert mine["status"] == "pending"


def test_applicants_cannot_query_or_read_history(client):
    for request in (
        client.post(
            "/api/v1/queries",
            json={"question": "Which products are in stock?"},
            headers=as_(PENDING_APPLICANT),
        ),
        client.get("/api/v1/queries", headers=as_(PENDING_APPLICANT)),
        client.get("/api/v1/queries/1", headers=as_(PENDING_APPLICANT)),
        client.get("/api/v1/workspace/access-requests", headers=as_(PENDING_APPLICANT)),
    ):
        assert_error(request, 403, "workspace_access_denied")


def test_regular_user_runs_select_and_gets_typed_result(client):
    response = client.post(
        "/api/v1/queries", json={"question": "Which products are in stock?"}, headers=as_(REGULAR)
    )
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "succeeded" and body["requester"] == REGULAR
    assert body["validation_status"] == "passed" and body["stopped_at"] is None
    assert body["sql"].startswith("SELECT name, units_in_stock")
    assert body["result"]["columns"] == ["name", "units_in_stock"]
    assert body["result"]["rows"][0] == [
        {"kind": "text", "value": "Chai"},
        {"kind": "number", "value": "39"},
    ]
    assert body["result"]["row_count"] == 3 and body["result"]["truncated"] is False


def test_unrecognized_and_unsafe_questions_are_recorded_not_executed(client):
    unknown = client.post(
        "/api/v1/queries", json={"question": "What is our churn?"}, headers=as_(OWNER)
    ).json()
    assert (unknown["status"], unknown["sql"], unknown["result"]) == ("not_generated", None, None)
    unsafe = client.post(
        "/api/v1/queries", json={"question": "Remove all products"}, headers=as_(OWNER)
    ).json()
    assert (unsafe["validation_status"], unsafe["stopped_at"]) == ("rejected", "checked")
    assert (unsafe["status"], unsafe["error_code"]) == ("blocked", "target_query_rejected")
    still = client.post(
        "/api/v1/queries", json={"question": "Which products are in stock?"}, headers=as_(OWNER)
    ).json()
    assert still["result"]["row_count"] == 3


@pytest.mark.parametrize(
    "payload",
    [{}, {"question": ""}, {"question": "   "}, {"question": "x" * 2001}, {"question": 5}],
)
def test_invalid_questions_return_field_errors(client, payload):
    response = client.post("/api/v1/queries", json=payload, headers=as_(OWNER))
    assert_error(response, 422, "validation_failed")
    assert response.json()["error"]["field_errors"][0]["field"] in ("question", "")


def test_history_scope_and_pagination(client):
    def ask(identifier, question):
        return client.post(
            "/api/v1/queries", json={"question": question}, headers=as_(identifier)
        ).json()["id"]

    mine = [ask(REGULAR, f"Regular question {n}") for n in range(3)]
    other = ask(OTHER_REGULAR, "Someone else's question")
    owners = ask(OWNER, "Owner question")

    regular_items = client.get("/api/v1/queries", headers=as_(REGULAR)).json()["items"]
    assert [item["id"] for item in regular_items] == mine[::-1]
    owner_items = client.get("/api/v1/queries", headers=as_(OWNER)).json()["items"]
    assert [item["id"] for item in owner_items][:2] == [owners, other]
    assert {item["requester"] for item in owner_items} == {REGULAR, OTHER_REGULAR, OWNER}

    assert_error(client.get(f"/api/v1/queries/{other}", headers=as_(REGULAR)), 404, "not_found")
    assert_error(client.get(f"/api/v1/queries/{owners}", headers=as_(REGULAR)), 404, "not_found")
    assert client.get(f"/api/v1/queries/{other}", headers=as_(OWNER)).status_code == 200
    assert_error(client.get("/api/v1/queries/999999", headers=as_(OWNER)), 404, "not_found")

    first = client.get("/api/v1/queries?limit=2", headers=as_(REGULAR)).json()
    assert [i["id"] for i in first["items"]] == [mine[2], mine[1]]
    second = client.get(
        f"/api/v1/queries?limit=2&before={first['next_before']}", headers=as_(REGULAR)
    ).json()
    assert [i["id"] for i in second["items"]] == [mine[0]] and second["next_before"] is None


def test_history_storage_is_refused_in_production(sqlite_settings, seeded):
    application = create_app(sqlite_settings, api_settings=ApiSettings(), target_settings=seeded)
    with TestClient(application) as test_client:
        assert application.state.v1.codec is None
        assert application.state.v1.identity.name == "none"
        assert_error(test_client.get("/api/v1/queries"), 401, "not_authenticated")


def test_unconfigured_target_reports_status_and_records_failure(sqlite_settings, seeded):
    unconfigured = TargetDatabaseSettings(sqlite_root=seeded.sqlite_root)
    application = create_app(
        sqlite_settings, api_settings=DEV, target_settings=unconfigured, provider=FixedGenerator()
    )
    with TestClient(application) as test_client:
        workspace = test_client.get("/api/v1/workspace", headers=as_(OWNER)).json()
        assert workspace["connection"]["status"] == "not_configured"
        failed = test_client.post(
            "/api/v1/queries", json={"question": "Which products are in stock?"}, headers=as_(OWNER)
        ).json()
        assert (failed["status"], failed["error_code"]) == ("failed", "target_unavailable")


def test_missing_azure_settings_are_not_a_demo_fallback(sqlite_settings, seeded):
    with TestClient(create_app(sqlite_settings, api_settings=DEV, target_settings=seeded)) as api:
        result = api.post(
            "/api/v1/queries",
            headers=as_(REGULAR),
            json={"question": "Which products are in stock?"},
        ).json()
        assert result["status"] == "failed" and result["error_code"] == "llm_not_configured"
        assert (result["validation_status"], result["stopped_at"]) == ("not_run", "sql")
        assert result["execution_started_at"] is None and result["sql"] is None
        assert (
            api.post(
                "/api/v1/queries", headers=as_(REGULAR), json={"question": "q", "sql": "SELECT 1"}
            ).status_code
            == 422
        )


def test_example_questions_through_graph(sqlite_settings, seeded):
    application = create_app(
        sqlite_settings, api_settings=DEV, target_settings=seeded, provider=FixedGenerator()
    )
    with TestClient(application) as api:
        examples = api.get("/api/v1/workspace", headers=as_(REGULAR)).json()["examples"]
        assert "Which products are in stock?" in examples
        for question in examples:
            response = api.post(
                "/api/v1/queries", headers=as_(REGULAR), json={"question": question}
            )
            detail = response.json()
            assert detail["status"] == "succeeded" and detail["result"]["row_count"] > 0
            snapshot = api.get(f"/api/v1/queries/{detail['id']}", headers=as_(OWNER)).json()
            assert snapshot == detail
        history = api.get("/api/v1/queries", headers=as_(OWNER)).json()["items"]
        assert all(row["operation"] == "select" for row in history)
        unknown = api.post("/api/v1/queries", headers=as_(OWNER), json={"question": "SELECT 1"})
        assert unknown.json()["status"] == "not_generated"


def test_target_configuration_rejects_paths_and_the_app_database(sqlite_settings):
    with pytest.raises(ValidationError):
        TargetDatabaseSettings(sqlite_database="data/application.db")
    path = sqlite_settings.sqlite_file()
    duplicate = TargetDatabaseSettings(sqlite_root=path.parent, sqlite_database=path.name)
    with pytest.raises(RuntimeError, match="must be different files"):
        with TestClient(create_app(sqlite_settings, api_settings=DEV, target_settings=duplicate)):
            pytest.fail("Startup should have refused a shared file")
