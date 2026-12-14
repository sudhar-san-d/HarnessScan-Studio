# HarnessScan Synthetic Harness Library

> **Notice:** Synthetic data, illustrative only, not OEM data.

This directory contains a 25-harness synthetic benchmark library across 5 Indian market vehicles (`Maruti Swift`, `Hyundai Creta`, `Tata Nexon`, `Mahindra Thar`, `Toyota Innova`) and 5 engineering quality tiers (`T1 Worse` through `T5 Best`).

Every harness shares the 7-net, 4-connector (`C1` ECU 6p, `C2` Front 4p, `C3` Sensors 4p, `C4` Actuator 2p), 16-test-pin (`P1..P16`) architecture of Golden Harness A. Within each car, net membership is identical across `T1..T5`; across cars, pin numbering (`cavity -> test_port`) is uniquely permuted.

## Tier Recipe

| Tier | Label | Gauges | Length Slack | Redundant Wires | Splices |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `T1 Worse` | Oversized (`1.5 mm2` signal, `2.5 mm2` power/GND/PWM) | ~38% | 2 (`PWR_12V`, `GND`) | 4 (`S1..S4`) |
| 2 | `T2 Bad` | Oversized (`0.75/1.5/2.5 mm2`) | ~25% | 1 (`PWR_12V`) | 3 (`S1..S3`) |
| 3 | `T3 Good` | Mostly right-sized (`SIG_SPD` `0.5 mm2`) | ~15% | 0 | 3 (`S1..S3`, 1 avoidable) |
| 4 | `T4 Better` | Right-sized per current | ~8% | 0 | 2 (`S1, S2`) |
| 5 | `T5 Best` | Right-sized (`0.35/0.5/0.75/1.5 mm2`) | ~3% | 0 | 2 (`S1, S2`) |

## CSV Schemas & Examples

### `harnesses.csv`
Columns: `harness_id,car,model_year,tier_rank,tier_label,description,source,notes`

```csv
harness_id,car,model_year,tier_rank,tier_label,description,source,notes
swift_t1_worse,Maruti Swift,2024,1,T1 Worse,Maruti Swift — Oversized gauges (1.5/2.5 mm2), ~38% slack, redundant parallel PWR/GND wires, 4 splices.,synthetic_generator_v1,Synthetic data, illustrative only, not OEM data.
swift_t5_best,Maruti Swift,2024,5,T5 Best,Maruti Swift — Right-sized gauges per current, ~3% slack, minimum 2 splices, shortest routing.,synthetic_generator_v1,Synthetic data, illustrative only, not OEM data.
```

### `connectors.csv`
Columns: `harness_id,connector_id,name,cavity_count,cost_inr`

```csv
harness_id,connector_id,name,cavity_count,cost_inr
swift_t1_worse,C1,ECU,6,45.0
swift_t1_worse,C2,Front,4,45.0
```

### `wires.csv`
Columns: `harness_id,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name,test_port_from,test_port_to`

```csv
harness_id,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name,test_port_from,test_port_to
swift_t1_worse,W1,C1.1,S1,Red,2.5,290,PWR_12V,P2,
swift_t1_worse,W2,S1,C2.1,Red,2.5,359,PWR_12V,,P10
```
