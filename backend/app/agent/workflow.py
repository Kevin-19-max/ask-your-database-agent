"""An acyclic graph: one isolated invocation per recorded question, no execution retry."""

import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime
from langsmith import tracing_context

from app.agent.provider import GenerationError, SqlProvider
from app.targets.base import ReadOnlyResult, TargetDatabaseError, TargetQueryRejected
from app.targets.schema import Schema

MAX_QUESTION_LENGTH = 2000


class State(TypedDict, total=False):
    question: str
    schema: Schema
    sql: str | None
    statement: str
    status: str
    error_code: str
    started: datetime
    duration_ms: int
    result: ReadOnlyResult


@dataclass(frozen=True)
class Operations:
    # Bound service operations stay out of graph state and provider inputs.
    retrieve: Callable[[str], Schema]
    provider: SqlProvider
    validate: Callable[[str, Schema], str]
    execute: Callable[[str], State]
    persist: Callable[[State], None]


def question_validation(state: State) -> State:
    question = state["question"].strip()
    if (
        not question
        or len(question) > MAX_QUESTION_LENGTH
        or any(ord(c) < 32 and c not in "\t\r\n" for c in question)
    ):
        return {"status": "blocked", "error_code": "invalid_question"}
    if re.match(
        r"(?is)^(?:select\b.+\bfrom\b|select\s+[0-9*]|with\s+\w+\s+as\s*[(]|insert\s+into\b|delete\s+from\b|update\s+\w+\s+set\b|drop\s+table\b)",
        question,
    ):
        return {"status": "not_generated", "error_code": "question_requires_text"}
    return {"question": question}


def schema_retrieval(state: State, runtime: Runtime[Operations]) -> State:
    try:
        return {"schema": runtime.context.retrieve(state["question"])}
    except TargetDatabaseError:
        return {"status": "failed", "error_code": "target_unavailable"}


def sql_generation(state: State, runtime: Runtime[Operations]) -> State:
    try:
        sql = runtime.context.provider.generate(state["question"], state["schema"])
    except GenerationError as error:
        return {"status": "failed", "error_code": error.code}
    except Exception:
        # Provider exceptions can carry request bodies. Never surface them or retry.
        return {"status": "failed", "error_code": "llm_unavailable"}
    if sql is None:
        return {"status": "not_generated", "error_code": "sql_not_generated"}
    return {"sql": sql}


def sql_validation(state: State, runtime: Runtime[Operations]) -> State:
    try:
        return {"statement": runtime.context.validate(state["sql"], state["schema"])}
    except TargetQueryRejected as error:
        return {"status": "blocked", "error_code": error.code}


def execution(state: State, runtime: Runtime[Operations]) -> State:
    return runtime.context.execute(state["statement"])


def result_handling(state: State, runtime: Runtime[Operations]) -> State:
    runtime.context.persist(state)
    return {"status": state["status"]}


def _route(state: State) -> str:
    return "stop" if "status" in state else "next"


def _compile():
    graph = StateGraph(State, context_schema=Operations)
    nodes = [
        question_validation,
        schema_retrieval,
        sql_generation,
        sql_validation,
        execution,
        result_handling,
    ]
    for node in nodes:
        graph.add_node(node)
    graph.add_edge(START, "question_validation")
    for current, following in zip(nodes[:4], nodes[1:5], strict=True):
        graph.add_conditional_edges(
            current.__name__, _route, {"next": following.__name__, "stop": "result_handling"}
        )
    graph.add_edge("execution", "result_handling")
    graph.add_edge("result_handling", END)
    return graph.compile()


_WORKFLOW = _compile()


def run_question(question: str, operations: Operations) -> State:
    with tracing_context(enabled=False):
        return _WORKFLOW.invoke(
            {"question": question}, context=operations, config={"recursion_limit": 10}
        )
