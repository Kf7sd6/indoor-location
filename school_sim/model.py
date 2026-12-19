"""Standalone school traffic simulation from the graphical school map.

Source: itspoint7/school-presence-map, app.js, main tree
51609beab469a2097cd6f0d3fe51b432a2dfe054.
SVG coordinates are diagram units, NOT square metres.
The project's 83/59 rates are distinct from the source demo's 4/2 per second.
"""
from __future__ import annotations
from collections import Counter, deque
from dataclasses import dataclass, field
import random
from typing import Literal

@dataclass(frozen=True)
class Zone:
    id: str
    name: str
    floor: int
    area_m2: int
    capacity: int

@dataclass(frozen=True)
class Transition:
    a: str
    b: str
    kind: Literal["door", "stair"]
    people_per_minute: int

ZONES = (
    Zone("V0", "Вестибюль", 1, 30, 100),
    Zone("R1", "Рекреация, 1 этаж", 1, 24, 40),
    Zone("C101", "Кабинет 101", 1, 45, 18),
    Zone("C102", "Кабинет 102", 1, 45, 18),
    Zone("R2", "Рекреация, 2 этаж", 2, 60, 30),
    Zone("C201", "Кабинет 201", 2, 45, 18),
    Zone("C202", "Кабинет 202", 2, 45, 18),
)
# Source R1--S12--R2 becomes a single staircase EDGE, not an occupied zone.
# 83 and 59 are user-specified; the minute basis needs normative confirmation.
TRANSITIONS = (
    Transition("V0", "R1", "door", 83),
    Transition("R1", "C101", "door", 83),
    Transition("R1", "C102", "door", 83),
    Transition("R1", "R2", "stair", 59),
    Transition("R2", "C201", "door", 83),
    Transition("R2", "C202", "door", 83),
)
FLOOR_RECTS = {
    1: {"V0": (24, 28, 150, 118), "R1": (174, 28, 298, 118),
        "C101": (24, 146, 224, 154), "C102": (248, 146, 224, 154),
        "S12": (472, 28, 104, 272)},
    2: {"R2": (24, 28, 448, 118), "C201": (24, 146, 224, 154),
        "C202": (248, 146, 224, 154), "S12": (472, 28, 104, 272)},
}
DEFAULT_POPULATION = {"C101": 15, "C102": 15, "C201": 15, "C202": 3}

class SchoolModel:
    def __init__(self, zones=ZONES, transitions=TRANSITIONS):
        self.zones = {z.id: z for z in zones}
        if len(self.zones) != len(zones):
            raise ValueError("Duplicate zone identifier")
        self.transitions = tuple(transitions)
        self.adj = {z: [] for z in self.zones}
        for edge in self.transitions:
            if edge.a not in self.zones or edge.b not in self.zones or edge.a == edge.b:
                raise ValueError("Transition endpoints must be different occupied zones")
            if edge.people_per_minute <= 0:
                raise ValueError("Transition capacity must be positive")
            self.adj[edge.a].append(edge.b)
            self.adj[edge.b].append(edge.a)
        if "S12" in self.zones:
            raise ValueError("Stairs must be modeled as a transition, not a zone")

    def path(self, source: str, destination: str) -> list[str]:
        if source not in self.zones or destination not in self.zones:
            raise ValueError("Unknown zone")
        queue = deque([(source, [source])])
        seen = {source}
        while queue:
            here, route = queue.popleft()
            if here == destination:
                return route
            for nxt in self.adj[here]:
                if nxt not in seen:
                    seen.add(nxt)
                    queue.append((nxt, route + [nxt]))
        raise ValueError("Disconnected graph")

@dataclass
class Person:
    id: str
    home: str
    zone: str
    destination: str
    history: list[tuple[int, str]] = field(default_factory=list)

class SchoolSimulation:
    """One-second ticks, shared two-way edge throughput; staircase not counted."""
    def __init__(self, model: SchoolModel | None = None, *, seed: int = 0,
                 exit_probability: float = 0.65,
                 break_minutes: tuple[int, ...] = (5, 6, 7, 8, 9, 10),
                 population: dict[str, int] | None = None):
        if not 0 <= exit_probability <= 1:
            raise ValueError("exit_probability must be in [0,1]")
        if not break_minutes or any(not 5 <= x <= 10 for x in break_minutes):
            raise ValueError("Break duration must be 5–10 minutes")
        self.model = model or SchoolModel()
        self.rng = random.Random(seed)
        self.exit_probability = exit_probability
        self.break_minutes = tuple(break_minutes)
        self.people: list[Person] = []
        for home, count in (DEFAULT_POPULATION if population is None else population).items():
            if home not in self.model.zones or not home.startswith("C") or count < 0:
                raise ValueError("Invalid classroom or population")
            for _ in range(count):
                ident = f"A-{len(self.people) + 1:03}"
                self.people.append(Person(ident, home, home, home, [(0, home)]))
        self.seconds = 0
        self.phase: Literal["lesson", "break"] = "lesson"
        self.phase_remaining = 40 * 60
        self.current_break_minutes: int | None = None
        self.flow_credit = [0] * len(self.model.transitions)
        self.last_flows: dict[tuple[str, str], int] = {}
        self.total_flows: Counter[tuple[str, str]] = Counter()

    def counts(self) -> dict[str, int]:
        result = dict.fromkeys(self.model.zones, 0)
        for person in self.people:
            result[person.zone] += 1
        return result

    def states(self) -> dict[str, str]:
        result = {}
        for zone_id, n in self.counts().items():
            cap = self.model.zones[zone_id].capacity
            result[zone_id] = ("empty" if n == 0 else "over" if n > cap
                               else "warn" if n >= cap * 0.8 else "ok")
        return result

    def _begin_break(self):
        self.phase = "break"
        self.current_break_minutes = self.rng.choice(self.break_minutes)
        self.phase_remaining = self.current_break_minutes * 60
        for person in self.people:
            person.destination = person.home
            if self.rng.random() < self.exit_probability:
                person.destination = "R1" if person.home in {"C101", "C102"} else "R2"
                if self.rng.random() < 0.2:
                    person.destination = "R2" if person.destination == "R1" else "R1"

    def _begin_lesson(self):
        self.phase = "lesson"
        self.phase_remaining = 40 * 60
        for person in self.people:
            person.destination = person.home

    def step(self):
        self.seconds += 1
        self.phase_remaining -= 1
        if self.phase_remaining == 0:
            if self.phase == "lesson":
                self._begin_break()
            else:
                self._begin_lesson()
        self.last_flows = {}
        ordered = sorted(self.people, key=lambda p: p.id)
        moved: set[str] = set()
        for i, edge in enumerate(self.model.transitions):
            self.flow_credit[i] += edge.people_per_minute
            allowance, self.flow_credit[i] = divmod(self.flow_credit[i], 60)
            if allowance == 0:
                continue
            candidates = []
            for person in ordered:
                if person.id in moved or person.zone == person.destination:
                    continue
                route = self.model.path(person.zone, person.destination)
                if len(route) > 1 and {route[0], route[1]} == {edge.a, edge.b}:
                    candidates.append((person, route[1]))
            for person, nxt in candidates[:allowance]:
                old = person.zone
                person.zone = nxt
                person.history.append((self.seconds, nxt))
                moved.add(person.id)
                key = (old, nxt)
                self.last_flows[key] = self.last_flows.get(key, 0) + 1
                self.total_flows[key] += 1
        assert sum(self.counts().values()) == len(self.people)
        return self.counts()

    def run(self, seconds: int):
        if seconds < 0:
            raise ValueError("seconds must be >= 0")
        for _ in range(seconds):
            self.step()
        return self.counts()
