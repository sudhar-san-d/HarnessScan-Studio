from __future__ import annotations

from collections import defaultdict

from contracts.models import NetInfo, NetlistResult

NUM_PINS = 16


class UnionFind:
    """Disjoint-set (Union-Find) data structure with path compression and union by rank."""

    def __init__(self, n: int = NUM_PINS) -> None:
        self.parent: list[int] = list(range(n))
        self.rank: list[int] = [0] * n

    def find(self, x: int) -> int:
        """Return the canonical root of element x."""
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        """Merge the sets containing a and b."""
        ra = self.find(a)
        rb = self.find(b)
        if ra == rb:
            return
        if self.rank[ra] < self.rank[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        if self.rank[ra] == self.rank[rb]:
            self.rank[ra] += 1


def build_netlist(
    harness_id: str,
    adc_matrix: list[list[int]],
    res_matrix: list[list[float]],
    suspect_pairs: list[list[int]],
    scan_duration_ms: float,
    seed: int,
    connected_thresh_ohm: float = 2.5,
    pin_to_circuit: dict[int, str] | None = None,
) -> NetlistResult:
    """Build a NetlistResult from 16x16 ADC and resistance matrices using Union-Find.

    A net is any connected component with >= 2 pins.
    A splice is any net with >= 3 pins.
    """
    uf = UnionFind(NUM_PINS)

    for i in range(NUM_PINS):
        for j in range(i + 1, NUM_PINS):
            if res_matrix[i][j] <= connected_thresh_ohm:
                uf.union(i, j)

    normalized_suspects: list[list[int]] = []
    seen_suspects: set[tuple[int, int]] = set()
    for pair in suspect_pairs:
        if len(pair) != 2:
            continue
        u, v = min(pair[0], pair[1]), max(pair[0], pair[1])
        if 0 <= u < v < NUM_PINS and (u, v) not in seen_suspects:
            seen_suspects.add((u, v))
            normalized_suspects.append([u, v])
            uf.union(u, v)
    normalized_suspects.sort()

    groups: dict[int, list[int]] = defaultdict(list)
    for pin in range(NUM_PINS):
        groups[uf.find(pin)].append(pin)

    # Keep only connected nets (>= 2 pins) and sort deterministically by lowest pin index.
    components = sorted(
        (sorted(pins) for pins in groups.values() if len(pins) >= 2),
        key=lambda pins: pins[0],
    )

    nets: list[NetInfo] = []
    for idx, pins in enumerate(components, start=1):
        pin_set = set(pins)
        pair_resistances = [
            res_matrix[pins[a]][pins[b]]
            for a in range(len(pins))
            for b in range(a + 1, len(pins))
        ]
        avg_res = (
            round(sum(pair_resistances) / len(pair_resistances), 4)
            if pair_resistances
            else 0.0
        )

        net_suspects = [
            [u, v] for u, v in normalized_suspects if u in pin_set and v in pin_set
        ]

        circuit_name = ""
        if pin_to_circuit:
            for p in pins:
                if p in pin_to_circuit and pin_to_circuit[p]:
                    circuit_name = pin_to_circuit[p]
                    break

        nets.append(
            NetInfo(
                id=f"N{idx}",
                pins=pins,
                is_splice=len(pins) >= 3,
                suspect_joints=net_suspects,
                circuit_name=circuit_name,
                avg_resistance_ohm=avg_res,
            )
        )

    return NetlistResult(
        harness_id=harness_id,
        nets=nets,
        adc_matrix=adc_matrix,
        resistance_matrix=res_matrix,
        suspect_pairs=normalized_suspects,
        scan_duration_ms=round(scan_duration_ms, 2),
        seed=seed,
        is_simulated=True,
    )
