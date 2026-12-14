from __future__ import annotations
from enum import Enum
from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class FaultType(str, Enum):
    OPEN = "OPEN"
    SHORT = "SHORT"
    SWAP = "SWAP"
    EXTRA_SPLICE = "EXTRA_SPLICE"


class MatchStatus(str, Enum):
    MATCHED = "MATCHED"
    MATCHED_WITH_EXTRAS = "MATCHED_WITH_EXTRAS"
    EXTRA = "EXTRA"
    MISSING = "MISSING"


class ConnectorSpec(BaseModel):
    id: str
    name: str
    pins: List[int]  # 0-based global test-point indices (0..15)
    cavity_count: int


class WireSpec(BaseModel):
    id: str
    from_pin: int
    to_pin: int
    color: str
    color_hex: str
    gauge_mm2: float
    length_mm: float
    circuit_name: str
    current_a: float = 1.0
    is_redundant: bool = False


class HarnessSpec(BaseModel):
    id: str
    name: str
    description: str
    connectors: List[ConnectorSpec]
    wires: List[WireSpec]
    splices: List[List[int]] = Field(default_factory=list)  # explicit splice pin groups
    pin_labels: Dict[int, str] = Field(default_factory=dict)  # pin -> "C1.1"
    is_simulated: bool = True


class FaultConfig(BaseModel):
    open_wire_ids: List[str] = Field(default_factory=list)
    short_pin_pairs: List[List[int]] = Field(default_factory=list)
    swap_pin_pairs: List[List[int]] = Field(default_factory=list)
    extra_splice_pins: List[List[int]] = Field(default_factory=list)


class ScanPairEvent(BaseModel):
    type: str = "scan.pair"
    i: int
    j: int
    adc: int
    resistance_ohm: float
    connected: bool
    suspect: bool = False
    t_virtual: float


class NetInfo(BaseModel):
    id: str
    pins: List[int]
    is_splice: bool
    suspect_joints: List[List[int]] = Field(default_factory=list)
    circuit_name: str = ""
    avg_resistance_ohm: float = 0.0


class NetlistResult(BaseModel):
    harness_id: str
    nets: List[NetInfo]
    adc_matrix: List[List[int]]  # 16x16
    resistance_matrix: List[List[float]]  # 16x16
    suspect_pairs: List[List[int]] = Field(default_factory=list)
    scan_duration_ms: float
    seed: int
    is_simulated: bool = True


class NetMatchEntry(BaseModel):
    ref_net_id: Optional[str] = None
    target_net_id: Optional[str] = None
    status: MatchStatus
    confidence: float
    note: str = ""


class PinMappingEntry(BaseModel):
    ref_pin: int
    ref_label: str
    target_pin: int
    target_label: str
    net_name: str


class MatchResult(BaseModel):
    ref_harness_id: str
    target_harness_id: str
    overall_status: MatchStatus
    is_isomorphic: bool
    method: str  # "VF2" or "WL+LAP"
    net_matches: List[NetMatchEntry]
    pin_mapping: List[PinMappingEntry]
    extra_wires_count: int = 0
    is_simulated: bool = True


class FaultItem(BaseModel):
    fault_type: FaultType
    description: str
    pins: List[int]
    net_id: Optional[str] = None


class FaultReport(BaseModel):
    ref_harness_id: str
    target_harness_id: str
    faults: List[FaultItem]
    total_faults: int
    is_simulated: bool = True


class BenchmarkSettings(BaseModel):
    copper_price_per_g: float = 0.85
    connector_cost_rs: float = 45.0
    splice_cost_rs: float = 12.0
    wire_termination_cost_rs: float = 8.0
    weight_circuits: float = 1.0
    weight_splices: float = 2.0
    weight_connectors: float = 1.0


class BenchmarkMetrics(BaseModel):
    harness_id: str
    circuits_count: int
    connectors_count: int
    splices_count: int
    wires_count: int
    copper_mass_g: float
    total_length_mm: float
    copper_cost_rs: float
    connector_cost_rs: float
    splice_cost_rs: float
    termination_cost_rs: float
    total_cost_rs: float
    hand_calc_cost_rs: float
    cost_diff_pct: float
    complexity_score: float
    is_simulated: bool = True


class SuggestionItem(BaseModel):
    id: str
    rule: str  # "SHARE_SPLICE" | "REDUCE_GAUGE" | "REMOVE_REDUNDANT"
    title: str
    description: str
    affected_wire_ids: List[str]
    savings_g: float
    savings_rs: float
    applied: bool = False


class ValidationCheckRow(BaseModel):
    name: str
    target: str
    measured: str
    passed: bool
    duration_ms: float


class ValidationReport(BaseModel):
    rows: List[ValidationCheckRow]
    all_passed: bool
    total_duration_ms: float
    is_simulated: bool = True
